import { afterEach, describe, expect, test } from "bun:test";
import proxyRequest from "./proxyRequest";

const globals = globalThis as unknown as Record<string, unknown>;
const savedDocument = globals["document"];

/** Gives the test a page whose top bar has these attributes. */
function page(bar: Record<string, string>) {
  globals["document"] = {
    querySelector: (selector: string) =>
      selector === "[data-uniformen-proxy-url]" && "data-uniformen-proxy-url" in bar
        ? { getAttribute: (name: string) => bar[name] ?? null }
        : null,
  };
}

afterEach(() => {
  globals["document"] = savedDocument;
});

describe("proxyRequest", () => {
  test("builds the URL from the bar's proxyUrl and adds the cookie and the proxy header", () => {
    page({ "data-uniformen-proxy-url": "/uniformen/api" });
    const request = proxyRequest("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });

    expect(request).toEqual({
      url: "/uniformen/api/chat",
      init: {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Uniformen": "1" },
      },
    });
  });

  test("removes trailing slashes, also a long run of them", () => {
    page({ "data-uniformen-proxy-url": `/api${"/".repeat(50_000)}` });

    expect(proxyRequest("/x")?.url).toBe("/api/x");
  });

  test("returns undefined without a proxyUrl", () => {
    page({});
    expect(proxyRequest("/x")).toBeUndefined();
    page({ "data-uniformen-proxy-url": "" });
    expect(proxyRequest("/x")).toBeUndefined();
  });

  test("the caller cannot drop the proxy header or send other credentials", () => {
    page({ "data-uniformen-proxy-url": "/p" });
    const request = proxyRequest("/x", {
      credentials: "include",
      headers: { "X-Uniformen": "0" },
    });

    expect(request?.init.credentials).toBe("same-origin");
    expect(request?.init.headers).toEqual({ "X-Uniformen": "1" });
  });
});
