import { afterEach, describe, expect, test } from "bun:test";
import notificationsHandler from "./notificationsHandler";
import proxyRequest from "../proxyRequest";

/**
 * The handler is sent to the browser as source text, so it only uses browser globals.
 * These fakes provide the parts the handler touches, and the tests run the real
 * handler against them. `setTimeout` is faked too, so a test can decide when the
 * handler gives up waiting instead of waiting a real second.
 */
class FakeElement {
  constructor(
    readonly attributes: Record<string, string> = {},
    private readonly parent: FakeElement | null = null,
  ) {}

  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  closest(selector: string): FakeElement | null {
    const attribute = selector.slice(1, -1);
    if (attribute in this.attributes) return this;
    return this.parent?.closest(selector) ?? null;
  }
}

class FakeAnchor extends FakeElement {
  constructor(
    readonly href: string,
    attributes: Record<string, string>,
    parent: FakeElement | null,
  ) {
    super(attributes, parent);
  }
}

class FakeMouseEvent {
  defaultPrevented = false;
  prevented = 0;
  button = 0;
  metaKey = false;
  ctrlKey = false;
  shiftKey = false;
  altKey = false;

  constructor(readonly target: unknown) {}

  preventDefault(): void {
    this.prevented++;
    this.defaultPrevented = true;
  }
}

class FakeDocument {
  private readonly listeners: ((event: unknown) => void)[] = [];

  constructor(private readonly header: Record<string, string>) {}

  /** Returns the header when it has the attribute in a `[name]` selector. */
  querySelector(selector: string): FakeElement | null {
    return selector.slice(1, -1) in this.header ? new FakeElement(this.header) : null;
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    if (type === "click") this.listeners.push(listener);
  }

  fire(event: unknown): void {
    for (const listener of this.listeners) listener(event);
  }
}

class FakeCustomEvent {
  defaultPrevented = false;

  constructor(
    readonly type: string,
    readonly init: { detail: unknown; cancelable?: boolean },
  ) {}

  get detail() {
    return this.init.detail;
  }

  preventDefault(): void {
    if (this.init.cancelable) this.defaultPrevented = true;
  }
}

/** Lets the test decide when a promise is done. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Runs the microtasks the handler queues after the request settles. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

const globals = globalThis as unknown as Record<string, unknown>;
const saved = {
  Element: globals["Element"],
  HTMLAnchorElement: globals["HTMLAnchorElement"],
  MouseEvent: globals["MouseEvent"],
  document: globals["document"],
  window: globals["window"],
  CustomEvent: globals["CustomEvent"],
  location: globals["location"],
  fetch: globals["fetch"],
  setTimeout: globals["setTimeout"],
};

const NOTIFICATIONS_PROXY_URL = "https://uniformen.dev.entur.no/notifications-proxy";
const DESTINATION = "https://entur-partner.dev.entur.org/permission-admin/requests/request/7";

/**
 * Installs the fakes and the handler. `header` holds the attributes of the element
 * around the list, for example `data-uniformen-proxy-url`. `onEvent` gets each
 * `uniformen:notification` event, like an app's listener.
 */
function install(
  header: Record<string, string> = {},
  onEvent: (event: FakeCustomEvent) => void = () => {},
) {
  const doc = new FakeDocument(header);
  const events: FakeCustomEvent[] = [];
  const assigned: string[] = [];
  const requests: { url: string; init: RequestInit }[] = [];
  const giveUp: (() => void)[] = [];
  const answer = deferred<Response>();

  globals["Element"] = FakeElement;
  globals["HTMLAnchorElement"] = FakeAnchor;
  globals["MouseEvent"] = FakeMouseEvent;
  globals["document"] = doc;
  globals["CustomEvent"] = FakeCustomEvent;
  globals["window"] = {
    dispatchEvent: (event: FakeCustomEvent) => {
      events.push(event);
      onEvent(event);
      return !event.defaultPrevented;
    },
  };
  globals["location"] = { assign: (href: string) => assigned.push(href) };
  globals["fetch"] = (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return answer.promise;
  };
  globals["setTimeout"] = (callback: () => void) => {
    giveUp.push(callback);
    return 0;
  };

  notificationsHandler(proxyRequest);

  const list = new FakeElement(
    { "data-uniformen-notifications-url": NOTIFICATIONS_PROXY_URL },
    new FakeElement(header),
  );
  const item = (attributes: Record<string, string>) =>
    new FakeAnchor(DESTINATION, attributes, list);

  let lastItem: FakeAnchor | undefined;

  return {
    assigned,
    requests,
    events,
    /** The notification that was clicked last. */
    item: () => lastItem,
    /** Clicks a notification. `event` can change the click, e.g. `{ ctrlKey: true }`. */
    click(
      event: Partial<FakeMouseEvent> = {},
      attributes: Record<string, string> = {
        "data-uniformen-notification-id": "123",
        "data-uniformen-notification-reference-id": "7",
        "data-uniformen-notification-token": "a-token",
      },
    ) {
      lastItem = item(attributes);
      const click = Object.assign(new FakeMouseEvent(lastItem), event);
      doc.fire(click);
      return click;
    },
    clickElsewhere: () => doc.fire(new FakeMouseEvent(new FakeElement({ class: "my-app" }))),
    /** Lets uniformen answer that the notification is read. */
    read: () => answer.resolve(new Response(null, { status: 204 })),
    /** Lets the server answer that the request failed. */
    failed: () => answer.resolve(new Response(null, { status: 502 })),
    /** Lets the server answer with `response`, for example a login page. */
    answer: (response: Response) => answer.resolve(response),
    /** Runs the wait the handler set up, as if the answer never came. */
    timeOut: () => giveUp.forEach((callback) => callback()),
  };
}

afterEach(() => {
  for (const [name, value] of Object.entries(saved)) globals[name] = value;
});

describe("notificationsHandler", () => {
  test("a click asks uniformen to mark the notification as read", async () => {
    const page = install();

    page.click();

    expect(page.requests).toHaveLength(1);
    expect(page.requests[0]?.url).toBe(NOTIFICATIONS_PROXY_URL);
    expect(page.requests[0]?.init.method).toBe("POST");
    expect(page.requests[0]?.init.headers).toEqual({ Authorization: "Bearer a-token" });
  });

  test("the page does not send cookies, and the request survives the navigation", () => {
    const page = install();

    page.click();

    expect(page.requests[0]?.init.credentials).toBe("omit");
    expect(page.requests[0]?.init.keepalive).toBe(true);
    expect(page.requests[0]?.init.redirect).toBe("manual");
  });

  test("the link waits for the answer, so the next page sees the notification as read", async () => {
    const page = install();

    const click = page.click();
    await settle();
    expect(click.prevented).toBe(1);
    expect(page.assigned).toBeEmpty();

    page.read();
    await settle();

    expect(page.assigned).toEqual([DESTINATION]);
  });

  test("the link is followed anyway when uniformen does not answer in time", async () => {
    const page = install();
    page.click();
    await settle();

    page.timeOut();
    await settle();

    expect(page.assigned).toEqual([DESTINATION]);
  });

  test("the page is left once, even after the answer arrives late", async () => {
    const page = install();
    page.click();
    await settle();

    page.timeOut();
    page.read();
    await settle();

    expect(page.assigned).toEqual([DESTINATION]);
  });

  test("a ctrl-click opens a new tab as usual, and still marks the notification as read", async () => {
    const page = install();

    const click = page.click({ ctrlKey: true });
    await settle();

    expect(click.prevented).toBe(0);
    expect(page.assigned).toBeEmpty();
    expect(page.requests).toHaveLength(1);
  });

  test("a middle click is left alone too", async () => {
    const page = install();

    const click = page.click({ button: 1 });
    await settle();

    expect(click.prevented).toBe(0);
    expect(page.assigned).toBeEmpty();
  });

  test("an item with no token is not marked and not held back", async () => {
    const page = install();

    const click = page.click({}, { "data-uniformen-notification-id": "123" });
    await settle();

    expect(page.requests).toBeEmpty();
    expect(click.prevented).toBe(0);
  });

  test("clicks elsewhere in the app do nothing", async () => {
    const page = install();

    page.clickElsewhere();
    await settle();

    expect(page.requests).toBeEmpty();
    expect(page.assigned).toBeEmpty();
  });

  test("with proxyUrl, the request goes to the app with the app's cookies", () => {
    const page = install({ "data-uniformen-proxy-url": "/uniformen/api/" });

    page.click();

    expect(page.requests).toHaveLength(1);
    expect(page.requests[0]?.url).toBe("/uniformen/api/notifications/123/read");
    expect(page.requests[0]?.init.method).toBe("POST");
    expect(page.requests[0]?.init.credentials).toBe("same-origin");
    expect(page.requests[0]?.init.keepalive).toBe(true);
    expect(page.requests[0]?.init.headers).toEqual({ "X-Uniformen": "1" });
  });

  test("with proxyUrl, an item without a token is still marked as read", () => {
    const page = install({ "data-uniformen-proxy-url": "/uniformen/api" });

    page.click({}, { "data-uniformen-notification-id": "123" });

    expect(page.requests[0]?.url).toBe("/uniformen/api/notifications/123/read");
  });

  test("the app gets an event about the click first, which it can cancel on a plain click", () => {
    const page = install();

    page.click();

    expect(page.events).toHaveLength(1);
    expect(page.events[0]?.type).toBe("uniformen:notification");
    expect(page.events[0]?.init.cancelable).toBe(true);
    expect(page.events[0]?.detail).toEqual({
      id: "123",
      referenceId: "7",
      href: DESTINATION,
    });
  });

  test("when the app cancels the event, the link is not followed, but the notification is still read", async () => {
    const page = install({ "data-uniformen-proxy-url": "/uniformen/api" }, (event) =>
      event.preventDefault(),
    );

    const click = page.click();
    page.read();
    await settle();

    expect(page.requests).toHaveLength(1);
    expect(click.prevented).toBe(1);
    expect(page.assigned).toBeEmpty();
    expect(page.item()?.getAttribute("data-uniformen-read")).toBe("");
  });

  test("the app cannot cancel a ctrl-click, so the new tab still opens", async () => {
    const page = install({}, (event) => event.preventDefault());

    const click = page.click({ ctrlKey: true });
    await settle();

    expect(page.events[0]?.init.cancelable).toBe(false);
    expect(click.prevented).toBe(0);
    expect(page.requests).toHaveLength(1);
  });

  test("no event is sent when there is nowhere to send the request", () => {
    const page = install();

    page.click({}, { "data-uniformen-notification-id": "123" });

    expect(page.events).toBeEmpty();
  });

  test("a read notification is marked, so the stylesheet shows it as read", async () => {
    const page = install();

    page.click({ ctrlKey: true });
    page.read();
    await settle();

    expect(page.item()?.getAttribute("data-uniformen-read")).toBe("");
  });

  test("a failed request leaves the notification as it is", async () => {
    const page = install();

    page.click({ ctrlKey: true });
    page.failed();
    await settle();

    expect(page.item()?.getAttribute("data-uniformen-read")).toBeNull();
  });

  test("a login page after an expired session does not count as read", async () => {
    const page = install({ "data-uniformen-proxy-url": "/uniformen/api" });

    page.click({ ctrlKey: true });
    page.answer(new Response("<html>Logg inn</html>", { status: 200 }));
    await settle();

    expect(page.item()?.getAttribute("data-uniformen-read")).toBeNull();
  });
});
