/// <reference lib="dom" />

import type { ProxyRequest } from "../proxyRequest.ts";

/**
 * Dispatches a `uniformen:locale` event on `window` when the user picks a language.
 * It does not change the language itself. The header and the app's texts are
 * rendered in one language, so the app must save the choice and load a new page:
 *
 *   window.addEventListener("uniformen:locale", (e) => { persist(e.detail.locale); location.reload() });
 *
 * When the user is signed in and the app has a `proxyUrl`, it also saves the choice
 * in Uniformen, so it follows the user to other apps and devices. The request uses
 * `keepalive`, so it is not cancelled when the app reloads the page straight after
 * the event. A failed save does not stop the event.
 *
 * A click on the language that is already selected sends no event, so the app does
 * not reload for nothing. The listener is on `document`, so it works even when no
 * language options are rendered.
 */
declare global {
  // Gives `window.addEventListener("uniformen:locale", ...)` the right event type.
  interface WindowEventMap {
    "uniformen:locale": CustomEvent<{ locale: string }>;
  }
}

export default function localeHandlers(proxyRequest: ProxyRequest) {
  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const option = target.closest("[data-uniformen-locale]");
    if (!option || option.getAttribute("aria-checked") === "true") return;
    const locale = option.getAttribute("data-uniformen-locale");
    // The options we render always have a locale. Skip other markup, so the app
    // never gets an empty `detail.locale`.
    if (!locale) return;
    save(locale);
    window.dispatchEvent(new CustomEvent("uniformen:locale", { detail: { locale } }));
  });

  /** Saves `locale` for the signed-in user. Does nothing for an anonymous user or without `proxyUrl`. */
  function save(locale: string) {
    // Look in the whole page, because the options can be outside the header.
    if (!document.querySelector("[data-uniformen-signed-in]")) return;
    const request = proxyRequest("/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale }),
      keepalive: true,
    });
    if (!request) return;
    // The answer does not change anything in the bar. The next layout shows the saved value.
    fetch(request.url, request.init).catch(() => {});
  }
}
