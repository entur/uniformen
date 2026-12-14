import { afterEach, beforeEach, expect, test } from "bun:test";
import colorModeHeadHandler from "./colorModeHeadHandler";
import settingsDialogHandlers from "./settingsDialogHandlers";

type Listener = (event: { target: unknown }) => void;

/** The parts of a DOM element that the handlers use. */
class FakeElement {
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, Listener>();
  focused = 0;
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, listener);
  }
  focus() {
    this.focused += 1;
  }
  fire(type: string, target: unknown = this) {
    this.listeners.get(type)?.({ target });
  }
}

class FakeInput extends FakeElement {
  checked = false;
  constructor(
    readonly name: string,
    readonly value: string,
  ) {
    super();
  }
}

class FakeDialog extends FakeElement {
  open = false;
  proxyUrl: string | null = null;
  closest() {
    return this.proxyUrl === null ? null : { getAttribute: () => this.proxyUrl };
  }
  readonly closeButton = new FakeElement();
  readonly cookieButton = new FakeElement();
  readonly light = new FakeInput("uniformen-color-mode", "light");
  readonly dark = new FakeInput("uniformen-color-mode", "dark");
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
    this.fire("close");
  }
  readonly pickedLocale = new FakeInput("uniformen-locale", "en-GB");
  querySelector(selector: string) {
    if (selector === "[data-uniformen-settings-close]") return this.closeButton;
    if (selector === "[data-uniformen-settings-cookies]") return this.cookieButton;
    if (selector.includes("uniformen-locale")) return this.pickedLocale;
    return selector.includes('"dark"') ? this.dark : this.light;
  }
}

let dialog: FakeDialog;
let toggle: FakeElement;
let openButton: FakeElement;
let root: FakeElement;
let cookie: string;
let events: { type: string; detail: unknown }[];
let storage: Map<string, string>;
let requests: { url: string; init: RequestInit }[];
const saved = { ...globalThis };

beforeEach(() => {
  dialog = new FakeDialog();
  toggle = new FakeElement();
  openButton = new FakeElement();
  root = new FakeElement();
  cookie = "";
  events = [];
  storage = new Map();
  requests = [];
  toggle.setAttribute("aria-expanded", "true");
  Object.assign(globalThis, {
    HTMLElement: FakeElement,
    HTMLInputElement: FakeInput,
    HTMLDialogElement: FakeDialog,
    location: { protocol: "https:" },
    fetch: (url: string, init: RequestInit) => {
      requests.push({ url, init });
      return Promise.resolve(new Response(null, { status: 204 }));
    },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    CustomEvent: class {
      constructor(
        readonly type: string,
        readonly init: { detail: unknown },
      ) {}
    },
    window: {
      __ucCmp: { showSecondLayer: () => events.push({ type: "showSecondLayer", detail: null }) },
      dispatchEvent: (event: { type: string; init: { detail: unknown } }) =>
        events.push({ type: event.type, detail: event.init.detail }),
    },
    document: {
      documentElement: root,
      get cookie() {
        return cookie;
      },
      set cookie(value: string) {
        cookie = value;
      },
      getElementById: () => dialog,
      querySelector: (selector: string) =>
        selector === "[data-uniformen-user-menu-toggle]" ? toggle : openButton,
    },
  });
  settingsDialogHandlers();
});

afterEach(() => {
  for (const name of [
    "HTMLElement",
    "HTMLInputElement",
    "HTMLDialogElement",
    "location",
    "fetch",
    "sessionStorage",
    "CustomEvent",
    "window",
    "document",
  ] as const) {
    Object.assign(globalThis, { [name]: saved[name] });
  }
});

test("the settings item closes the user menu and opens the dialog", () => {
  openButton.fire("click");
  expect(toggle.attributes.get("aria-expanded")).toBe("false");
  expect(dialog.open).toBe(true);
});

test("opening checks the colour mode the page has now", () => {
  root.setAttribute("data-color-mode", "dark");
  openButton.fire("click");
  expect(dialog.dark.checked).toBe(true);
  expect(dialog.light.checked).toBe(false);
});

test("the close button closes the dialog and focus goes to the user menu button", () => {
  openButton.fire("click");
  dialog.closeButton.fire("click");
  expect(dialog.open).toBe(false);
  expect(toggle.focused).toBe(1);
});

test("a click on the backdrop closes the dialog, a click inside it does not", () => {
  openButton.fire("click");
  dialog.fire("click", new FakeElement());
  expect(dialog.open).toBe(true);
  dialog.fire("click", dialog);
  expect(dialog.open).toBe(false);
});

test("picking a colour mode sets it on the page, saves it and announces it", () => {
  dialog.fire("change", dialog.dark);
  expect(root.getAttribute("data-color-mode")).toBe("dark");
  expect(cookie).toBe("entur_color_mode=dark; path=/; max-age=31536000; samesite=lax; secure");
  expect(events).toEqual([{ type: "uniformen:color-mode", detail: { colorMode: "dark" } }]);
});

test("picking a language announces it and saves no cookie", () => {
  dialog.fire("change", dialog.pickedLocale);
  expect(events).toEqual([{ type: "uniformen:locale", detail: { locale: "en-GB" } }]);
  expect(cookie).toBe("");
});

test("without proxyUrl, a change is not sent to uniformen", () => {
  dialog.fire("change", dialog.dark);
  dialog.fire("change", dialog.pickedLocale);
  expect(requests).toEqual([]);
});

test("with proxyUrl, a change is saved in the user's preferences through the proxy", () => {
  dialog.proxyUrl = "/uniformen/api/";
  dialog.fire("change", dialog.dark);
  dialog.fire("change", dialog.pickedLocale);
  expect(requests.map(({ url, init }) => [url, init.method, init.body])).toEqual([
    ["/uniformen/api/preferences", "PATCH", '{"theme":"dark"}'],
    ["/uniformen/api/preferences", "PATCH", '{"locale":"en-GB"}'],
  ]);
  expect(requests[0]?.init).toMatchObject({
    keepalive: true,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Uniformen": "1" },
  });
});

test("the head script sets the saved colour mode, and leaves the page alone without one", () => {
  cookie = "other=1; entur_color_mode=dark";
  colorModeHeadHandler();
  expect(root.getAttribute("data-color-mode")).toBe("dark");

  root = new FakeElement();
  Object.assign(globalThis.document, { documentElement: root });
  cookie = "entur_color_mode=purple";
  colorModeHeadHandler();
  expect(root.getAttribute("data-color-mode")).toBeNull();
});

test("after a change of language and a reload, the dialog opens again on the picked language", () => {
  dialog.fire("change", dialog.pickedLocale);
  expect(storage.get("uniformen:settings-open")).toBe("true");

  // The app reloads the page, and the handlers run again.
  dialog = new FakeDialog();
  settingsDialogHandlers();
  expect(dialog.open).toBe(true);
  expect(dialog.pickedLocale.focused).toBe(1);
  expect(storage.has("uniformen:settings-open")).toBe(false);
});

test("a page load without a change of language leaves the dialog closed", () => {
  expect(dialog.open).toBe(false);
});

test("closing the dialog removes the note, in case the app did not reload", () => {
  dialog.fire("change", dialog.pickedLocale);
  dialog.close();
  expect(storage.has("uniformen:settings-open")).toBe(false);
});

test("the cookie button closes the dialog and opens the banner", () => {
  openButton.fire("click");
  dialog.cookieButton.fire("click");
  expect(dialog.open).toBe(false);
  expect(events).toEqual([{ type: "showSecondLayer", detail: null }]);
});
