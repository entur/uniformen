/// <reference lib="dom" />

/** What the `uniformen:notification` event tells the app about a clicked notification. */
export type UniformenNotificationDetail = {
  /** The notification center's id of the notification. */
  id: string;
  /** The id of the thing the notification is about, or `null` when it has none. */
  referenceId: string | null;
  /** Where the notification links to. */
  href: string;
  /** What uniformen does next. The notification center can only delete notifications. */
  action: "dismiss";
};

declare global {
  // Gives `window.addEventListener("uniformen:notification", ...)` the right event type.
  interface WindowEventMap {
    "uniformen:notification": CustomEvent<UniformenNotificationDetail>;
  }
}

/**
 * Dismisses a notification when the user clicks it.
 *
 * It sends the dismiss to the app's `actionsUrl`, with the app's cookies. Without
 * `actionsUrl`, it sends the notification's token to uniformen's
 * `/notifications-proxy`. When the markup has neither, the click is left alone.
 *
 * Before it sends anything, it dispatches a `uniformen:notification` event on
 * `window`. The event can be cancelled. When the app calls `preventDefault()`, the
 * click does not follow the link and uniformen sends nothing, so the app can handle
 * the click itself. The event is dispatched synchronously, so the app must call
 * `preventDefault()` before its first `await`.
 *
 * When the request works, the notification gets the `data-uniformen-dismissed`
 * attribute. The script does not remove the element, because the app may render the
 * header with React.
 *
 * The click normally follows the link straight away, so the next page could load
 * before the request is done. The handler waits for the answer before it follows the
 * link. It stops waiting after a short time, so the link still works when the server
 * is slow.
 */
export default function notificationsHandler() {
  /** How long to wait for the answer before following the link anyway. */
  const WAIT_FOR_DELETE_MS = 1000;

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const item = target.closest("[data-uniformen-notification-id]");
    if (!item) return;
    const id = item.getAttribute("data-uniformen-notification-id");
    if (!id) return;

    const request = dismissRequest(item, id);
    if (!request) return;

    const detail: UniformenNotificationDetail = {
      id,
      referenceId: item.getAttribute("data-uniformen-notification-reference-id"),
      href: item instanceof HTMLAnchorElement ? item.href : "",
      action: "dismiss",
    };
    const notCancelled = window.dispatchEvent(
      new CustomEvent("uniformen:notification", { detail, cancelable: true }),
    );
    if (!notCancelled) {
      event.preventDefault();
      return;
    }

    // `keepalive` lets the request finish even when we do follow the link first.
    const dismissing = fetch(request.url, { ...request.init, method: "POST", keepalive: true })
      .then((response) => {
        if (response.ok) item.setAttribute("data-uniformen-dismissed", "");
        return undefined;
      })
      .catch(() => undefined);

    // Leave the click alone when it is not a plain left click on a link, for example
    // a middle click or ctrl-click, which opens a new tab and leaves this page as it
    // is. Another handler may also have stopped the navigation. The request is already sent either way.
    const isPlainClick =
      event instanceof MouseEvent &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey;
    if (!(item instanceof HTMLAnchorElement) || !isPlainClick || event.defaultPrevented) return;

    const href = item.href;
    event.preventDefault();

    const wait = new Promise((resolve) => setTimeout(resolve, WAIT_FOR_DELETE_MS));
    void Promise.race([dismissing, wait]).then(() => location.assign(href));
  });

  /**
   * Returns where to send the dismiss for the notification `item`, and how. Returns
   * `undefined` when the markup has neither an `actionsUrl` nor a token.
   */
  function dismissRequest(
    item: Element,
    id: string,
  ): { url: string; init: RequestInit } | undefined {
    const actionsUrl = item
      .closest("[data-uniformen-actions-url]")
      ?.getAttribute("data-uniformen-actions-url");
    if (actionsUrl) {
      return {
        url: `${actionsUrl.replace(/\/+$/, "")}/notifications/${encodeURIComponent(id)}/dismiss`,
        init: {
          // The app's session cookie is the credential. The app's server adds the token.
          credentials: "same-origin",
          // The app's server rejects actions without this header. A plain form on
          // another site cannot send it.
          headers: { "X-Uniformen-Action": "1" },
        },
      };
    }

    const token = item.getAttribute("data-uniformen-notification-token");
    const proxyUrl = item
      .closest("[data-uniformen-notifications-url]")
      ?.getAttribute("data-uniformen-notifications-url");
    if (!token || !proxyUrl) return undefined;
    return {
      url: proxyUrl,
      // The token is the only credential. Cookies for the page must not be sent.
      init: { credentials: "omit", headers: { Authorization: `Bearer ${token}` } },
    };
  }
}
