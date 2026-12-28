import { afterEach, describe, expect, jest, test } from "bun:test";
import localeHandlers from "./localeHandlers";
import proxyRequest from "../proxyRequest";

/**
 * The handler is sent to the browser as source text, so it only uses browser globals.
 * These fakes provide the parts of `document`, `window` and `Element` that it uses,
 * and the tests run the real handler against them.
 */
class FakeElement {
  constructor(
    private readonly attributes: Record<string, string> = {},
    private readonly container: FakeElement | null = null,
  ) {}

  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }

  /** Supports selectors of the form `[name]`, on this element and its container. */
  closest(selector: string): FakeElement | null {
    const name = selector.slice(1, -1);
    if (name in this.attributes) return this;
    return this.container?.closest(selector) ?? null;
  }
}

/** Fakes an element inside an option, such as the marker. */
class FakeChild extends FakeElement {
  constructor(private readonly parent: FakeElement | null) {
    super();
  }

  override closest(selector: string): FakeElement | null {
    return this.parent?.closest(selector) ?? null;
  }
}

class FakeDocument {
  private readonly listeners: ((event: unknown) => void)[] = [];

  constructor(private readonly bar: FakeElement) {}

  /** Supports selectors of the form `[name]` on the top bar. */
  querySelector(selector: string): FakeElement | null {
    return this.bar.closest(selector);
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    if (type === "click") this.listeners.push(listener);
  }

  fire(target: unknown): void {
    for (const listener of this.listeners) listener({ target });
  }
}

class FakeWindow {
  readonly announced: CustomEvent<{ locale: string }>[] = [];

  dispatchEvent(event: Event): boolean {
    this.announced.push(event as CustomEvent<{ locale: string }>);
    return true;
  }
}

const globals = globalThis as unknown as Record<string, unknown>;
const saved = {
  Element: globals["Element"],
  document: globals["document"],
  window: globals["window"],
};

/** Sets up the page. `header` holds the attributes of the top bar around the options. */
function install(header: Record<string, string> = {}) {
  const bar = new FakeElement(header);
  const doc = new FakeDocument(bar);
  const win = new FakeWindow();
  globals["Element"] = FakeElement;
  globals["document"] = doc;
  globals["window"] = win;

  localeHandlers(proxyRequest);

  const option = (locale: string, checked: boolean) =>
    new FakeElement(
      {
        "data-uniformen-locale": locale,
        "aria-checked": checked ? "true" : "false",
      },
      bar,
    );
  return {
    announced: win.announced,
    /** Returns the announced languages in the order they were picked. */
    locales: () => win.announced.map((event) => event.detail.locale),
    pick: (locale: string) => doc.fire(option(locale, false)),
    pickCurrent: (locale: string) => doc.fire(option(locale, true)),
    /** Clicks the radio marker inside the option, because that is where most clicks land. */
    pickMarker: (locale: string) => doc.fire(new FakeChild(option(locale, false))),
    clickElsewhere: () => doc.fire(new FakeElement({ class: "my-app" })),
    /** Picks an option that is not inside the header, as in a dialog. */
    pickOutsideHeader: (locale: string) =>
      doc.fire(new FakeElement({ "data-uniformen-locale": locale, "aria-checked": "false" })),
  };
}

/** Replaces `fetch` with a mock that answers 204. */
function mockFetch() {
  return jest
    .spyOn(globalThis, "fetch")
    .mockImplementation((() =>
      Promise.resolve(new Response(null, { status: 204 }))) as unknown as typeof fetch);
}

const SIGNED_IN_WITH_PROXY = {
  "data-uniformen-proxy-url": "/uniformen/api/",
  "data-uniformen-signed-in": "",
};

afterEach(() => {
  jest.restoreAllMocks();
  globals["Element"] = saved.Element;
  globals["document"] = saved.document;
  globals["window"] = saved.window;
});

describe("localeHandlers", () => {
  test("a pick announces the language, and nothing else", () => {
    const page = install();
    page.pick("en-GB");
    expect(page.locales()).toEqual(["en-GB"]);
    const [event] = page.announced;
    expect(event?.type).toBe("uniformen:locale");
  });

  test("a click on the marker inside an option counts as picking it", () => {
    const page = install();
    page.pickMarker("nn-NO");
    expect(page.locales()).toEqual(["nn-NO"]);
  });

  test("picking the language already rendered says nothing: no reload for nothing", () => {
    const page = install();
    page.pickCurrent("nb-NO");
    expect(page.announced).toBeEmpty();
  });

  test("clicks elsewhere in the app are not language picks", () => {
    const page = install();
    page.clickElsewhere();
    expect(page.announced).toBeEmpty();
  });

  test("saves the pick through the proxy for a signed-in user, before the event", () => {
    const fetchSpy = mockFetch();
    const page = install(SIGNED_IN_WITH_PROXY);
    page.pick("en-GB");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/uniformen/api/preferences");
    expect(init.method).toBe("PATCH");
    expect(init.keepalive).toBe(true);
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toEqual({ "Content-Type": "application/json", "X-Uniformen": "1" });
    expect(init.body).toBe('{"locale":"en-GB"}');
    expect(page.locales()).toEqual(["en-GB"]);
  });

  test.each([
    ["an anonymous user", { "data-uniformen-proxy-url": "/uniformen/api" }],
    ["a top bar without proxyUrl", { "data-uniformen-signed-in": "" }],
  ])("saves nothing for %s, but still announces the pick", (_name, header) => {
    const fetchSpy = mockFetch();
    const page = install(header);
    page.pick("en-GB");

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(page.locales()).toEqual(["en-GB"]);
  });

  test("saves a pick from an option outside the header, such as a dialog", () => {
    const fetchSpy = mockFetch();
    const page = install(SIGNED_IN_WITH_PROXY);
    page.pickOutsideHeader("en-GB");

    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/uniformen/api/preferences");
    expect(page.locales()).toEqual(["en-GB"]);
  });

  test("saves nothing when the language is already selected", () => {
    const fetchSpy = mockFetch();
    const page = install(SIGNED_IN_WITH_PROXY);
    page.pickCurrent("nb-NO");

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("a failed save still announces the pick", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    const page = install(SIGNED_IN_WITH_PROXY);
    page.pick("nn-NO");
    // Lets the rejected request settle, so an unhandled rejection would fail the test.
    await Promise.resolve();

    expect(page.locales()).toEqual(["nn-NO"]);
  });

  test("nothing is stored in the browser or navigated: the app owns both", () => {
    const source = localeHandlers.toString();
    expect(source).not.toContain("localStorage");
    expect(source).not.toContain("cookie");
    expect(source).not.toContain("location");
    expect(source).not.toContain("reload");
    expect(source).not.toContain("setAttribute");
  });
});
