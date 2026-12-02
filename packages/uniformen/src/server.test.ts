import { afterEach, describe, expect, it, jest } from "bun:test";
import { handleUniformenAction } from "./server";

type Sent = { url: string; init: RequestInit };

/** Replaces `fetch` with a fake Uniformen. Returns the requests it gets. */
function fakeUniformen(
  answer: () => Response | Promise<Response> = () => new Response(null, { status: 204 }),
) {
  const sent: Sent[] = [];
  jest.spyOn(globalThis, "fetch").mockImplementation((async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return answer();
  }) as unknown as typeof fetch);
  return sent;
}

/** Returns a request like the one the top bar sends from the app's own page. */
function action(
  path = "/uniformen/actions/notifications/123/dismiss",
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
) {
  return new Request(`https://app.entur.no${path}`, {
    method: init.method ?? "POST",
    headers: {
      "X-Uniformen-Action": "1",
      "Sec-Fetch-Site": "same-origin",
      Cookie: "session=secret",
      ...init.headers,
    },
    body: init.body,
  });
}

afterEach(() => jest.restoreAllMocks());

describe("handleUniformenAction", () => {
  it("sends the action to Uniformen with the user's token", async () => {
    const sent = fakeUniformen();

    const res = await handleUniformenAction(action(), {
      accessToken: "user-token",
      environment: "dev",
    });

    expect(res.status).toBe(204);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe("https://uniformen.dev.entur.no/actions/notifications/123/dismiss");
    expect(sent[0]?.init.method).toBe("POST");
    expect(sent[0]?.init.redirect).toBe("manual");
    const headers = sent[0]?.init.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer user-token");
  });

  it("sends production by default", async () => {
    const sent = fakeUniformen();
    await handleUniformenAction(action(), { accessToken: "t" });
    expect(sent[0]?.url).toBe("https://uniformen.entur.no/actions/notifications/123/dismiss");
  });

  it("does not send the app's cookies or other headers", async () => {
    const sent = fakeUniformen();

    await handleUniformenAction(
      action("/uniformen/actions/chat", {
        headers: { "Content-Type": "application/json", "X-Correlation-Id": "c-1", "X-Other": "x" },
        body: "{}",
      }),
      { accessToken: "t" },
    );

    expect(Object.keys(sent[0]?.init.headers ?? {}).toSorted()).toEqual([
      "Authorization",
      "Content-Type",
      "X-Correlation-Id",
      "X-Uniformen-Client",
    ]);
  });

  it("sends the body on", async () => {
    const sent = fakeUniformen(() => Response.json({ reply: "svar", sessionId: "s" }));

    const res = await handleUniformenAction(
      action("/uniformen/actions/chat", {
        headers: { "Content-Type": "application/json" },
        body: '{"query":"Hei"}',
      }),
      { accessToken: "t" },
    );

    expect(new TextDecoder().decode(sent[0]?.init.body as Uint8Array)).toBe('{"query":"Hei"}');
    expect(await res.json()).toEqual({ reply: "svar", sessionId: "s" });
  });

  it("only passes on some response headers, and no cache may store the answer", async () => {
    fakeUniformen(
      () =>
        new Response("{}", {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "5", "Set-Cookie": "x=y" },
        }),
    );

    const res = await handleUniformenAction(action(), { accessToken: "t" });

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("5");
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(res.headers.get("Set-Cookie")).toBeNull();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("uses another base path", async () => {
    const sent = fakeUniformen();
    await handleUniformenAction(action("/api/bar/chat"), {
      accessToken: "t",
      basePath: "/api/bar/",
    });
    expect(sent[0]?.url).toBe("https://uniformen.entur.no/actions/chat");
  });

  it("answers 401 and sends nothing without a token", async () => {
    const sent = fakeUniformen();
    const res = await handleUniformenAction(action(), { accessToken: undefined });
    expect(res.status).toBe(401);
    expect(sent).toBeEmpty();
  });

  it("only accepts POST, and never answers a CORS preflight", async () => {
    const sent = fakeUniformen();
    for (const method of ["GET", "OPTIONS", "DELETE"]) {
      const res = await handleUniformenAction(action(undefined, { method }), { accessToken: "t" });
      expect(res.status).toBe(405);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
    expect(sent).toBeEmpty();
  });

  it("rejects a request without X-Uniformen-Action", async () => {
    const sent = fakeUniformen();
    const res = await handleUniformenAction(
      action(undefined, { headers: { "X-Uniformen-Action": "" } }),
      {
        accessToken: "t",
      },
    );
    expect(res.status).toBe(403);
    expect(sent).toBeEmpty();
  });

  it("rejects a request from another site", async () => {
    const sent = fakeUniformen();
    for (const site of ["cross-site", "same-site", "none"]) {
      const res = await handleUniformenAction(
        action(undefined, { headers: { "Sec-Fetch-Site": site } }),
        {
          accessToken: "t",
        },
      );
      expect(res.status).toBe(403);
    }
    expect(sent).toBeEmpty();
  });

  it("accepts a request without Sec-Fetch-Site, from an older browser", async () => {
    fakeUniformen();
    const request = new Request("https://app.entur.no/uniformen/actions/chat", {
      method: "POST",
      headers: { "X-Uniformen-Action": "1" },
    });
    expect((await handleUniformenAction(request, { accessToken: "t" })).status).toBe(204);
  });

  it("only sends paths under the base path, with plain segments", async () => {
    const sent = fakeUniformen();
    for (const path of [
      "/other/chat",
      "/uniformen/actions",
      "/uniformen/actions/",
      "/uniformen/actions/%2e%2e/ssr",
      "/uniformen/actions/a//b",
      "/uniformen/actionsx/chat",
    ]) {
      const res = await handleUniformenAction(action(path), { accessToken: "t" });
      expect(res.status).toBe(404);
    }
    expect(sent).toBeEmpty();
  });

  it("rejects a body larger than 16 KiB", async () => {
    const sent = fakeUniformen();
    const res = await handleUniformenAction(
      action("/uniformen/actions/chat", { body: "x".repeat(16 * 1024 + 1) }),
      { accessToken: "t" },
    );
    expect(res.status).toBe(413);
    expect(sent).toBeEmpty();
  });

  it("answers 502 for a redirect from Uniformen", async () => {
    fakeUniformen(
      () => new Response(null, { status: 302, headers: { Location: "https://evil.example" } }),
    );
    const res = await handleUniformenAction(action(), { accessToken: "t" });
    expect(res.status).toBe(502);
    expect(res.headers.get("Location")).toBeNull();
  });

  it("answers 502 when Uniformen cannot be reached", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    expect((await handleUniformenAction(action(), { accessToken: "t" })).status).toBe(502);
  });

  it("answers 504 when Uniformen is too slow", async () => {
    jest
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));
    expect((await handleUniformenAction(action(), { accessToken: "t" })).status).toBe(504);
  });
});
