/// <reference lib="dom" />

/** What the `uniformen:notification` event tells the app about a clicked notification. */
export type UniformenNotificationDetail = {
  /** The notification center's id of the notification. */
  id: string;
  /** The id of the thing the notification is about, or `null` when it has none. */
  referenceId: string | null;
  /** Where the notification links to. */
  href: string;
  /** What uniformen does with the notification. */
  action: "read";
};

declare global {
  // Gives `window.addEventListener("uniformen:notification", ...)` the right event type.
  interface WindowEventMap {
    "uniformen:notification": CustomEvent<UniformenNotificationDetail>;
  }
}

/**
 * Marks a notification as read when the user clicks it.
 *
 * It sends the request to the app's `proxyUrl`, with the app's cookies. Without
 * `proxyUrl`, it sends the notification's token to uniformen's
 * `/notifications-proxy`. When the markup has neither, the click is left alone.
 *
 * Before it sends anything, it dispatches a `uniformen:notification` event on
 * `window`. On a plain left click, the event can be cancelled. When the app calls
 * `preventDefault()`, the page does not follow the link, so the app can navigate
 * itself, for example with its router. Uniformen still marks the notification as
 * read. The event is dispatched synchronously, so the app must call
 * `preventDefault()` before its first `await`.
 *
 * When the request works, the notification gets the `data-uniformen-read`
 * attribute, and the stylesheet shows it as read. The script only sets an
 * attribute, because the app may render the header with React.
 *
 * The click normally follows the link straight away, so the next page could load
 * before the request is done. The handler waits for the answer before it follows the
 * link. It stops waiting after a short time, so the link still works when the server
 * is slow.
 */
export default function notificationsHandler() {
  /** How long to wait for the answer before following the link anyway. */
  const WAIT_FOR_READ_MS = 1000;

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const item = target.closest("[data-uniformen-notification-id]");
    if (!item) return;
    const id = item.getAttribute("data-uniformen-notification-id");
    if (!id) return;

    const request = readRequest(item, id);
    if (!request) return;

    // A middle click or ctrl-click opens a new tab and leaves this page as it is.
    // Another handler may also have stopped the navigation. Then the page does not
    // navigate, and the app cannot stop a navigation.
    const isPlainClick =
      event instanceof MouseEvent &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey;
    const navigates = item instanceof HTMLAnchorElement && isPlainClick && !event.defaultPrevented;

    const detail: UniformenNotificationDetail = {
      id,
      referenceId: item.getAttribute("data-uniformen-notification-reference-id"),
      href: item instanceof HTMLAnchorElement ? item.href : "",
      action: "read",
    };
    const appNavigates = !window.dispatchEvent(
      new CustomEvent("uniformen:notification", { detail, cancelable: navigates }),
    );

    // `keepalive` lets the request finish even when we do follow the link first.
    // `redirect: "manual"` stops a redirect to a login page from looking like success.
    const reading = fetch(request.url, {
      ...request.init,
      method: "POST",
      keepalive: true,
      redirect: "manual",
    })
      .then((response) => {
        if (response.status === 204) item.setAttribute("data-uniformen-read", "");
        return undefined;
      })
      .catch(() => undefined);

    if (!navigates) return;
    event.preventDefault();
    if (appNavigates) return;

    const wait = new Promise((resolve) => setTimeout(resolve, WAIT_FOR_READ_MS));
    void Promise.race([reading, wait]).then(() => location.assign(detail.href));
  });

  /**
   * Returns where to send the request that marks the notification `item` as read,
   * and how. Returns `undefined` when the markup has neither a `proxyUrl` nor a
   * token.
   */
  function readRequest(item: Element, id: string): { url: string; init: RequestInit } | undefined {
    const proxyUrl = item
      .closest("[data-uniformen-proxy-url]")
      ?.getAttribute("data-uniformen-proxy-url");
    if (proxyUrl) {
      return {
        url: `${proxyUrl.replace(/\/+$/, "")}/notifications/${encodeURIComponent(id)}/read`,
        init: {
          // The app's session cookie is the credential. The app's server adds the token.
          credentials: "same-origin",
          // The app's server rejects requests without this header. A plain form on
          // another site cannot send it.
          headers: { "X-Uniformen": "1" },
        },
      };
    }

    const token = item.getAttribute("data-uniformen-notification-token");
    const notificationsUrl = item
      .closest("[data-uniformen-notifications-url]")
      ?.getAttribute("data-uniformen-notifications-url");
    if (!token || !notificationsUrl) return undefined;
    return {
      url: notificationsUrl,
      // The token is the only credential. Cookies for the page must not be sent.
      init: { credentials: "omit", headers: { Authorization: `Bearer ${token}` } },
    };
  }
}
