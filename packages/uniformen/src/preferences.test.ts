import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { saveUniformenPreferences, type UniformenPreferences } from "./index";

const globals = globalThis as { document?: unknown };
const originalDocument = globals.document;

function mockResponse(status: number) {
  return jest
    .spyOn(globalThis, "fetch")
    .mockImplementation((() =>
      Promise.resolve(new Response(null, { status }))) as unknown as typeof fetch);
}

/** Returns the parsed body of the first request. */
function sentBody(fetchSpy: ReturnType<typeof mockResponse>): unknown {
  const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
  return JSON.parse(init.body as string);
}

beforeEach(() => {
  globals.document = {
    querySelector: () => ({ getAttribute: () => "/uniformen/api" }),
  };
});

afterEach(() => {
  jest.restoreAllMocks();
  globals.document = originalDocument;
});

describe("saveUniformenPreferences", () => {
  it("sends a PATCH to <proxyUrl>/preferences with both values", async () => {
    const fetchSpy = mockResponse(204);

    const result = await saveUniformenPreferences({ locale: "en-GB", colorMode: "dark" });

    expect(result).toEqual({ ok: true });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/uniformen/api/preferences");
    expect(init.method).toBe("PATCH");
    expect(sentBody(fetchSpy)).toEqual({ locale: "en-GB", colorMode: "dark" });
  });

  it("passes the options on", async () => {
    const fetchSpy = mockResponse(204);

    await saveUniformenPreferences({ colorMode: "auto" }, { proxyUrl: "/bff" });

    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/bff/preferences");
  });

  it("sends only the fields that are set", async () => {
    const fetchSpy = mockResponse(204);

    await saveUniformenPreferences({ locale: "nn-NO", colorMode: undefined });

    expect(sentBody(fetchSpy)).toEqual({ locale: "nn-NO" });
  });

  it("leaves out keys Uniformen does not accept", async () => {
    const fetchSpy = mockResponse(204);
    const preferences = { locale: "nb-NO", sidebar: "collapsed" } as UniformenPreferences;

    await saveUniformenPreferences(preferences);

    expect(sentBody(fetchSpy)).toEqual({ locale: "nb-NO" });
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

  it("returns the result of the call", async () => {
    mockResponse(503);

    expect(await saveUniformenPreferences({ locale: "en-GB" })).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });
});
