import { afterEach, describe, expect, it, jest } from "bun:test";
import { saveUniformenPreferences, type UniformenPreferences } from "./index";

function mockResponse(status: number, headers?: HeadersInit) {
  return jest
    .spyOn(globalThis, "fetch")
    .mockImplementation((() =>
      Promise.resolve(new Response(null, { status, headers }))) as unknown as typeof fetch);
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("saveUniformenPreferences", () => {
  it("sends a PATCH to the default proxy path with the cookie and the proxy header", async () => {
    const fetchSpy = mockResponse(204);

    const result = await saveUniformenPreferences({ locale: "en-GB", colorMode: "dark" });

    expect(result).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/uniformen/api/preferences");
    expect(init.method).toBe("PATCH");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toEqual({ "Content-Type": "application/json", "X-Uniformen": "1" });
    expect(JSON.parse(init.body as string)).toEqual({ locale: "en-GB", colorMode: "dark" });
  });

  it("uses proxyUrl and drops a trailing slash", async () => {
    const fetchSpy = mockResponse(204);

    await saveUniformenPreferences({ colorMode: "auto" }, { proxyUrl: "/bff/uniformen/" });

    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/bff/uniformen/preferences");
  });

  it("sends only the fields that are set", async () => {
    const fetchSpy = mockResponse(204);

    await saveUniformenPreferences({ locale: "nn-NO", colorMode: undefined });

    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({ locale: "nn-NO" });
  });

  it("leaves out keys Uniformen does not accept", async () => {
    const fetchSpy = mockResponse(204);
    const preferences = { locale: "nb-NO", sidebar: "collapsed" } as UniformenPreferences;

    await saveUniformenPreferences(preferences);

    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({ locale: "nb-NO" });
  });

  it.each([
    [{}],
    [{ locale: undefined, colorMode: undefined }],
    [{ locale: "sv-SE" }],
    [{ colorMode: "blue" }],
    [{ locale: "nb-NO", colorMode: "blue" }],
  ])("returns invalid without a request for %p", async (preferences) => {
    const fetchSpy = mockResponse(204);

    const result = await saveUniformenPreferences(preferences as UniformenPreferences);

    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each<[number, string]>([
    [400, "invalid"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [503, "unavailable"],
    [502, "failed"],
    [500, "failed"],
    [413, "failed"],
  ])("maps status %d to %s", async (status, reason) => {
    mockResponse(status);

    const result: { ok: boolean; reason?: string } = await saveUniformenPreferences({
      locale: "en-GB",
    });
    expect(result).toEqual({ ok: false, reason });
  });

  it("returns the Retry-After seconds on 429", async () => {
    mockResponse(429, { "Retry-After": "42" });

    expect(await saveUniformenPreferences({ locale: "en-GB" })).toEqual({
      ok: false,
      reason: "rate-limited",
      retryAfterSeconds: 42,
    });
  });

  it("returns rate-limited without seconds when Retry-After is missing or not a number", async () => {
    mockResponse(429, { "Retry-After": "soon" });

    expect(await saveUniformenPreferences({ locale: "en-GB" })).toEqual({
      ok: false,
      reason: "rate-limited",
    });
  });

  it("returns failed when the request throws", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await saveUniformenPreferences({ locale: "en-GB" })).toEqual({
      ok: false,
      reason: "failed",
    });
  });

  it("returns failed when the request times out", async () => {
    jest.spyOn(globalThis, "fetch").mockImplementation(
      ((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        })) as unknown as typeof fetch,
    );

    expect(await saveUniformenPreferences({ locale: "en-GB" }, { timeoutMs: 10 })).toEqual({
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

    const error = await saveUniformenPreferences({ locale: "en-GB" }, { proxyUrl }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(TypeError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
