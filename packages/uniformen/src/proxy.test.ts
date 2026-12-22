import { afterEach, describe, expect, it, jest } from "bun:test";
import { createUniformenProxy, type UniformenProxyOptions } from "./proxy";

type Sent = { url: string; init: RequestInit };

/** Replaces `fetch` with a fake Uniformen. Returns the requests it gets. */
function fakeUniformen(
  answer: (init: RequestInit) => Response | Promise<Response> = () =>
    new Response(null, { status: 204 }),
) {
  const sent: Sent[] = [];
  jest.spyOn(globalThis, "fetch").mockImplementation((async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return answer(init);
  }) as unknown as typeof fetch);
  return sent;
}

/** Returns a request like the one the top bar sends from the app's own page. */
function call(
  path = "/uniformen/api/notifications/123/read",
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
) {
  return new Request(`https://app.entur.no${path}`, {
    method: init.method ?? "POST",
    headers: {
      "X-Uniformen": "1",
      "Sec-Fetch-Site": "same-origin",
      Cookie: "session=secret",
      ...init.headers,
    },
    body: init.body,
  });
}

/** Returns a proxy that uses `t` as the token, unless `options` says otherwise. */
function proxy(options: Partial<UniformenProxyOptions> = {}) {
  return createUniformenProxy({ getAccessToken: () => "t", environment: "production", ...options });
}

afterEach(() => jest.restoreAllMocks());

describe("createUniformenProxy", () => {
  it("sends the request to Uniformen with the user's token", async () => {
    const sent = fakeUniformen();

    const res = await proxy({ getAccessToken: () => "user-token", environment: "dev" })(call());

    expect(res.status).toBe(204);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe("https://uniformen.dev.entur.no/api/notifications/123/read");
    expect(sent[0]?.init.method).toBe("POST");
    expect(sent[0]?.init.redirect).toBe("manual");
    const headers = sent[0]?.init.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer user-token");
  });

  it("sends the request to the Uniformen of the environment", async () => {
    const sent = fakeUniformen();
    await proxy({ environment: "staging" })(call());
    expect(sent[0]?.url).toBe("https://uniformen.staging.entur.no/api/notifications/123/read");
  });

  it("passes the request and the context to getAccessToken", async () => {
    const sent = fakeUniformen();
    const handler = createUniformenProxy<{ user: string }>({
      getAccessToken: (request, context) => `${new URL(request.url).hostname}:${context.user}`,
      environment: "production",
    });

    await handler(call(), { user: "ola" });

    const headers = sent[0]?.init.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer app.entur.no:ola");
  });

  it("forwards every method in the list unchanged", async () => {
    const sent = fakeUniformen();
    const handler = proxy();
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const res = await handler(call("/uniformen/api/notifications/123", { method }));
      expect(res.status).toBe(204);
    }
    expect(sent.map((s) => s.init.method)).toEqual(["GET", "POST", "PUT", "PATCH", "DELETE"]);
  });

  it("has the same handler for each method in routes", () => {
    const handler = proxy();
    expect(Object.keys(handler.routes)).toEqual(["GET", "POST", "PUT", "PATCH", "DELETE"]);
    expect(handler.routes.DELETE).toBe(handler);
  });

  it("answers 405 for other methods, and never answers a CORS preflight", async () => {
    const sent = fakeUniformen();
    for (const method of ["OPTIONS", "HEAD", "TRACE"]) {
      const res = await proxy()(call(undefined, { method }));
      expect(res.status).toBe(405);
      expect(res.headers.get("Allow")).toBe("GET, POST, PUT, PATCH, DELETE");
      expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
    expect(sent).toBeEmpty();
  });

  it("does not send the app's cookies or other headers", async () => {
    const sent = fakeUniformen();

    await proxy()(
      call("/uniformen/api/chat", {
        headers: {
          "Content-Type": "application/json",
          "If-None-Match": '"v1"',
          "X-Correlation-Id": "c-1",
          "X-Other": "x",
        },
        body: "{}",
      }),
    );

    expect(Object.keys(sent[0]?.init.headers ?? {}).toSorted()).toEqual([
      "Authorization",
      "Content-Type",
      "If-None-Match",
      "X-Correlation-Id",
      "X-Uniformen-Client",
    ]);
  });

  it("sends the body on", async () => {
    const sent = fakeUniformen(() => Response.json({ reply: "svar", sessionId: "s" }));

    const res = await proxy()(
      call("/uniformen/api/chat", {
        headers: { "Content-Type": "application/json" },
        body: '{"query":"Hei"}',
      }),
    );

    expect(new TextDecoder().decode(sent[0]?.init.body as Uint8Array)).toBe('{"query":"Hei"}');
    expect(await res.json()).toEqual({ reply: "svar", sessionId: "s" });
  });

  it("sends no body for GET", async () => {
    const sent = fakeUniformen(() => Response.json([]));
    await proxy()(call("/uniformen/api/notifications", { method: "GET" }));
    expect(sent[0]?.init.body).toBeUndefined();
  });

  it("only passes on some response headers, and no cache may store the answer", async () => {
    fakeUniformen(
      () =>
        new Response("{}", {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": "5",
            ETag: '"v1"',
            "Set-Cookie": "x=y",
          },
        }),
    );

    const res = await proxy()(call());

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("5");
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(res.headers.get("ETag")).toBe('"v1"');
    expect(res.headers.get("Set-Cookie")).toBeNull();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("passes on 304 Not Modified without a body", async () => {
    fakeUniformen(() => new Response(null, { status: 304, headers: { ETag: '"v1"' } }));

    const res = await proxy()(
      call("/uniformen/api/notifications", { method: "GET", headers: { "If-None-Match": '"v1"' } }),
    );

    expect(res.status).toBe(304);
    expect(res.headers.get("ETag")).toBe('"v1"');
    expect(res.body).toBeNull();
  });

  it("uses another proxyUrl", async () => {
    const sent = fakeUniformen();
    await proxy({ proxyUrl: "/bff/bar/" })(call("/bff/bar/chat"));
    expect(sent[0]?.url).toBe("https://uniformen.entur.no/api/chat");
  });

  it("sends the query string on unchanged", async () => {
    const sent = fakeUniformen();
    const query = "?limit=10&tag=a&tag=b&q=bl%C3%A5+tog%26buss&next=%2F..%2Fssr&empty=";
    for (const method of ["GET", "POST"]) {
      await proxy()(call(`/uniformen/api/notifications${query}`, { method }));
    }
    const url = `https://uniformen.entur.no/api/notifications${query}`;
    expect(sent.map((s) => s.url)).toEqual([url, url]);
  });

  it("answers 401 and sends nothing without a token", async () => {
    const sent = fakeUniformen();
    const res = await proxy({ getAccessToken: () => undefined })(call());
    expect(res.status).toBe(401);
    expect(sent).toBeEmpty();
  });

  it("does not look up the token for a request it rejects", async () => {
    const getAccessToken = jest.fn(() => "t");
    await proxy({ getAccessToken })(call(undefined, { headers: { "X-Uniformen": "" } }));
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it("rejects a request without X-Uniformen", async () => {
    const sent = fakeUniformen();
    const res = await proxy()(call(undefined, { headers: { "X-Uniformen": "" } }));
    expect(res.status).toBe(403);
    expect(sent).toBeEmpty();
  });

  it("rejects a request from another site", async () => {
    const sent = fakeUniformen();
    for (const site of ["cross-site", "same-site", "none"]) {
      const res = await proxy()(call(undefined, { headers: { "Sec-Fetch-Site": site } }));
      expect(res.status).toBe(403);
    }
    expect(sent).toBeEmpty();
  });

  it("accepts a request without Sec-Fetch-Site, from an older browser", async () => {
    fakeUniformen();
    const request = new Request("https://app.entur.no/uniformen/api/chat", {
      method: "POST",
      headers: { "X-Uniformen": "1" },
    });
    expect((await proxy()(request)).status).toBe(204);
  });

  it("only sends paths under the base path, with plain segments", async () => {
    const sent = fakeUniformen();
    for (const path of [
      "/other/chat",
      "/uniformen/api",
      "/uniformen/api/",
      "/uniformen/api/%2e%2e/ssr",
      "/uniformen/api/a//b",
      "/uniformen/apix/chat",
      "/uniformen/api?limit=10",
      "/uniformen/api/%2e%2e/ssr?limit=10",
      "/uniformen/api/a//b?limit=10",
    ]) {
      const res = await proxy()(call(path));
      expect(res.status).toBe(404);
    }
    expect(sent).toBeEmpty();
  });

  it("rejects a body larger than 8 KiB", async () => {
    const sent = fakeUniformen();
    const res = await proxy()(call("/uniformen/api/chat", { body: "x".repeat(8 * 1024 + 1) }));
    expect(res.status).toBe(413);
    expect(sent).toBeEmpty();
  });

  it("answers 502 for a redirect from Uniformen", async () => {
    fakeUniformen(
      () => new Response(null, { status: 302, headers: { Location: "https://evil.example" } }),
    );
    const res = await proxy()(call());
    expect(res.status).toBe(502);
    expect(res.headers.get("Location")).toBeNull();
  });

  it("answers 502 when Uniformen cannot be reached", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    expect((await proxy()(call())).status).toBe(502);
  });

  it("answers 504 when Uniformen does not start to answer in time", async () => {
    fakeUniformen(
      (init) =>
        new Promise((_resolve, reject) =>
          init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    );
    expect((await proxy({ timeoutMs: 10 })(call())).status).toBe(504);
  });

  it("does not cut off an answer that is still arriving after the timeout", async () => {
    let signal: AbortSignal | undefined;
    fakeUniformen((init) => {
      signal = init.signal ?? undefined;
      return new Response("svar");
    });

    const res = await proxy({ timeoutMs: 10 })(call());
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(signal?.aborted).toBe(false);
    expect(await res.text()).toBe("svar");
  });
});
