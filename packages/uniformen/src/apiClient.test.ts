import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { callUniformenApi } from "./lib/apiClient";

const globals = globalThis as { document?: unknown };
const originalDocument = globals.document;

/** Gives the test a page whose top bar has `proxyUrl`, or a page without a top bar for `null`. */
function withTopBar(proxyUrl: string | null) {
  globals.document = {
    querySelector: (selector: string) =>
      selector === "[data-uniformen-proxy-url]" && proxyUrl !== null
        ? { getAttribute: () => proxyUrl }
        : null,
  };
}

function mockResponse(status: number, headers?: HeadersInit) {
  return jest
    .spyOn(globalThis, "fetch")
    .mockImplementation((() =>
      Promise.resolve(new Response(null, { status, headers }))) as unknown as typeof fetch);
}

beforeEach(() => {
  withTopBar("/uniformen/api");
});

afterEach(() => {
  jest.restoreAllMocks();
  globals.document = originalDocument;
});

describe("callUniformenApi", () => {
  it("sends the request to the top bar's proxyUrl with the cookie and the proxy header", async () => {
    const fetchSpy = mockResponse(204);

    const result = await callUniformenApi("PATCH", "/preferences", { body: { locale: "en-GB" } });

    expect(result).toEqual({ ok: true });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/uniformen/api/preferences");
    expect(init.method).toBe("PATCH");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toEqual({ "Content-Type": "application/json", "X-Uniformen": "1" });
    expect(init.body).toBe('{"locale":"en-GB"}');
  });

  it("sends no body and no Content-Type without a body", async () => {
    const fetchSpy = mockResponse(204);

    await callUniformenApi("POST", "/notifications/1/read");

    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(init.headers).toEqual({ "X-Uniformen": "1" });
    expect(init.body).toBeUndefined();
  });

  it("uses the proxyUrl option before the top bar's, and drops a trailing slash", async () => {
    const fetchSpy = mockResponse(204);

    await callUniformenApi("GET", "/x", { proxyUrl: "/bff/uniformen.v1/" });

    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/bff/uniformen.v1/x");
  });

  it("works with the proxyUrl option when there is no top bar", async () => {
    withTopBar(null);
    const fetchSpy = mockResponse(204);

    expect(await callUniformenApi("GET", "/x", { proxyUrl: "/bff" })).toEqual({ ok: true });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/bff/x");
  });

  it.each([
    ["no top bar", () => withTopBar(null)],
    ["a top bar with an invalid proxyUrl", () => withTopBar("//evil.example")],
    ["no document", () => (globals.document = undefined)],
  ])("returns unavailable without a request when there is %s", async (_name, setUp) => {
    setUp();
    const fetchSpy = mockResponse(204);

    expect(await callUniformenApi("GET", "/x")).toEqual({ ok: false, reason: "unavailable" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each<[number, string]>([
    [200, "ok"],
    [400, "invalid"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [503, "unavailable"],
    [502, "failed"],
    [500, "failed"],
    [413, "failed"],
  ])("maps status %d to %s", async (status, reason) => {
    mockResponse(status);

    const result: { ok: boolean; reason?: string } = await callUniformenApi("GET", "/x");
    expect(result).toEqual(reason === "ok" ? { ok: true } : { ok: false, reason });
  });

  it("returns the Retry-After seconds on 429", async () => {
    mockResponse(429, { "Retry-After": "42" });

    expect(await callUniformenApi("GET", "/x")).toEqual({
      ok: false,
      reason: "rate-limited",
      retryAfterSeconds: 42,
    });
  });

  it("returns rate-limited without seconds when Retry-After is not a number", async () => {
    mockResponse(429, { "Retry-After": "soon" });

    expect(await callUniformenApi("GET", "/x")).toEqual({ ok: false, reason: "rate-limited" });
  });

  it("returns failed when the request throws", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await callUniformenApi("GET", "/x")).toEqual({ ok: false, reason: "failed" });
  });

  it("returns failed when the request times out", async () => {
    jest.spyOn(globalThis, "fetch").mockImplementation(
      ((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        })) as unknown as typeof fetch,
    );

    expect(await callUniformenApi("GET", "/x", { timeoutMs: 10 })).toEqual({
      ok: false,
      reason: "failed",
    });
  });

  it.each([
    "https://evil.example/api",
    "//evil.example/api",
    "javascript:alert(1)",
    "relative",
    "/a b",
  ])("throws for proxyUrl %p", async (proxyUrl) => {
    const fetchSpy = mockResponse(204);

    const error = await callUniformenApi("GET", "/x", { proxyUrl }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(TypeError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
