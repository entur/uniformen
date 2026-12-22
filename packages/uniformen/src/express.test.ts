import { afterEach, describe, expect, it, jest } from "bun:test";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createUniformenExpressProxy } from "./express";

const realFetch = globalThis.fetch;

type Sent = { url: string; body: string; headers: Record<string, string> };

/**
 * Replaces `fetch` for Uniformen's URLs with `answer`, and returns the requests it
 * gets. Other URLs, such as the test's calls to the local server, use the real
 * `fetch`.
 */
function fakeUniformen(answer: () => Response) {
  const sent: Sent[] = [];
  jest.spyOn(globalThis, "fetch").mockImplementation((async (
    url: string | URL | Request,
    init?: RequestInit,
  ) => {
    const href = url instanceof Request ? url.url : url.toString();
    if (href.startsWith("https://uniformen.")) {
      sent.push({
        url: href,
        body: init?.body ? new TextDecoder().decode(init.body as Uint8Array) : "",
        headers: { ...(init?.headers as Record<string, string>) },
      });
      return answer();
    }
    return realFetch(url, init);
  }) as unknown as typeof fetch);
  return sent;
}

let server: Server | undefined;

/**
 * Starts a Node server that runs `handler` like Express runs a route handler, and
 * returns its base URL. `errors` gets what the handler passes to `next`.
 */
async function serve(handler: ReturnType<typeof createUniformenExpressProxy<IncomingMessage>>) {
  const errors: unknown[] = [];
  server = createServer((req, res) => {
    void handler(req, res, (error) => {
      errors.push(error);
      res.statusCode = 500;
      res.end();
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, errors };
}

afterEach(async () => {
  jest.restoreAllMocks();
  await new Promise((resolve) => server?.close(resolve));
  server = undefined;
});

describe("createUniformenExpressProxy", () => {
  it("sends the request and its body to Uniformen with the token, and returns the reply", async () => {
    const sent = fakeUniformen(() =>
      Response.json({ reply: "svar", sessionId: "s" }, { headers: { "Set-Cookie": "x=y" } }),
    );
    const { url } = await serve(
      createUniformenExpressProxy({ getAccessToken: () => "user-token", environment: "dev" }),
    );

    const res = await realFetch(`${url}/uniformen/api/chat`, {
      method: "POST",
      headers: {
        "X-Uniformen": "1",
        "Content-Type": "application/json",
        Cookie: "session=secret",
      },
      body: '{"query":"Hei"}',
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: "svar", sessionId: "s" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Set-Cookie")).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe("https://uniformen.dev.entur.no/api/chat");
    expect(sent[0]?.body).toBe('{"query":"Hei"}');
    expect(sent[0]?.headers["Authorization"]).toBe("Bearer user-token");
    expect(sent[0]?.headers["Cookie"]).toBeUndefined();
  });

  it("gets the token from the request", async () => {
    const sent = fakeUniformen(() => new Response(null, { status: 204 }));
    const { url } = await serve(
      createUniformenExpressProxy({
        getAccessToken: async (req) => `token-for-${String(req.headers["x-test-user"])}`,
        environment: "production",
      }),
    );

    await realFetch(`${url}/uniformen/api/notifications/1/read`, {
      method: "POST",
      headers: { "X-Uniformen": "1", "X-Test-User": "ola" },
    });

    expect(sent[0]?.headers["Authorization"]).toBe("Bearer token-for-ola");
  });

  it("sends the query string from originalUrl on unchanged", async () => {
    const sent = fakeUniformen(() => Response.json([]));
    const handler = createUniformenExpressProxy({
      getAccessToken: () => "t",
      environment: "production",
    });
    const { url } = await serve((req, res, next) => {
      // Inside a router, Express removes the mount path from `url` and keeps the full
      // path in `originalUrl`.
      const originalUrl = req.url;
      req.url = req.url?.replace("/uniformen/api", "");
      return handler(Object.assign(req, { originalUrl }), res, next);
    });

    await realFetch(`${url}/uniformen/api/notifications?limit=10&tag=a&tag=b&q=bl%C3%A5+tog`, {
      headers: { "X-Uniformen": "1" },
    });

    expect(sent.map((s) => s.url)).toEqual([
      "https://uniformen.entur.no/api/notifications?limit=10&tag=a&tag=b&q=bl%C3%A5+tog",
    ]);
  });

  it("uses the proxy's checks", async () => {
    const sent = fakeUniformen(() => new Response(null, { status: 204 }));
    const { url } = await serve(
      createUniformenExpressProxy({ getAccessToken: () => "t", environment: "production" }),
    );

    const res = await realFetch(`${url}/uniformen/api/chat`, { method: "POST" });

    expect(res.status).toBe(403);
    expect(sent).toBeEmpty();
  });

  it("answers 413 for a body larger than 8 KiB", async () => {
    const sent = fakeUniformen(() => new Response(null, { status: 204 }));
    const { url } = await serve(
      createUniformenExpressProxy({ getAccessToken: () => "t", environment: "production" }),
    );

    const res = await realFetch(`${url}/uniformen/api/chat`, {
      method: "POST",
      headers: { "X-Uniformen": "1", "Content-Type": "application/json" },
      body: "x".repeat(1024 * 1024),
    });

    expect(res.status).toBe(413);
    expect(sent).toBeEmpty();
  });

  it("passes an error to next when a body parser has already read the body", async () => {
    fakeUniformen(() => new Response(null, { status: 204 }));
    const handler = createUniformenExpressProxy({
      getAccessToken: () => "t",
      environment: "production",
    });
    const errors: unknown[] = [];
    server = createServer((req, res) => {
      // Read the body first, like express.json() does.
      req.resume();
      req.on("end", () => {
        void handler(req, res, (error) => {
          errors.push(error);
          res.statusCode = 500;
          res.end();
        });
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;

    const res = await realFetch(`http://127.0.0.1:${port}/uniformen/api/chat`, {
      method: "POST",
      headers: { "X-Uniformen": "1" },
      body: "{}",
    });

    expect(res.status).toBe(500);
    expect(String(errors[0])).toContain("before express.json()");
  });
});
