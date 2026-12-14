/// <reference lib="dom" />

declare global {
  // Gives `window.addEventListener("uniformen:color-mode", ...)` the right event type.
  interface WindowEventMap {
    "uniformen:color-mode": CustomEvent<{ colorMode: "light" | "dark" }>;
  }
  // The API of the Usercentrics cookie banner. It is missing until the banner loads.
  interface Window {
    __ucCmp?: { showSecondLayer?: () => unknown };
  }
}

/**
 * Handles the settings dialog. Does nothing if the dialog is not in the page.
 *
 * - The settings item in the user menu opens it. The close button, Escape and a
 *   click on the backdrop close it.
 * - A language change dispatches `uniformen:locale`. The app reloads the page, and
 *   the dialog opens again.
 * - A colour mode change sets `data-color-mode` on `<html>`, saves the
 *   `entur_color_mode` cookie for one year, and dispatches `uniformen:color-mode`.
 * - With `proxyUrl` on the header, both changes are also saved in the user's
 *   profile with `PATCH /api/preferences`.
 * - The cookie button opens the settings layer of the Usercentrics cookie banner,
 *   where the user can change each choice.
 *
 * This function is sent to the browser as source code, so it can only use browser
 * globals.
 */
export default function settingsDialogHandlers() {
  const dialog = document.getElementById("uniformen-settings-dialog");
  if (!(dialog instanceof HTMLDialogElement)) return;

  const root = document.documentElement;
  const userMenuToggle = document.querySelector("[data-uniformen-user-menu-toggle]");

  const REOPEN_KEY = "uniformen:settings-open";

  /**
   * Saves the user's choice through the app's proxy. Does nothing without
   * `proxyUrl`, because the markup has no token for this route.
   */
  const savePreference = (preference: { locale: string } | { theme: string }) => {
    const proxyUrl = dialog
      .closest("[data-uniformen-proxy-url]")
      ?.getAttribute("data-uniformen-proxy-url");
    if (!proxyUrl) return;
    // `keepalive` lets the request finish when the app reloads the page after a
    // language change. The choice already applies on this page, so a failed save
    // is ignored.
    fetch(`${proxyUrl.replace(/\/+$/, "")}/preferences`, {
      method: "PATCH",
      keepalive: true,
      redirect: "manual",
      // The app's session cookie is the credential. The app's server adds the token.
      credentials: "same-origin",
      // The app's server rejects requests without the X-Uniformen header. A plain
      // form on another site cannot send it.
      headers: { "Content-Type": "application/json", "X-Uniformen": "1" },
      body: JSON.stringify(preference),
    }).catch(() => undefined);
  };

  const open = () => {
    // Close the user menu, so it is not open behind the dialog.
    userMenuToggle?.setAttribute("aria-expanded", "false");
    // The server does not know the colour mode, so check the option that matches
    // the page.
    const current = root.getAttribute("data-color-mode") === "dark" ? "dark" : "light";
    const option = dialog.querySelector(`input[name="uniformen-color-mode"][value="${current}"]`);
    if (option instanceof HTMLInputElement) option.checked = true;
    dialog.showModal();
  };

  document.querySelector("[data-uniformen-settings-open]")?.addEventListener("click", open);

  // sessionStorage throws in some privacy modes. The dialog then stays closed after
  // the reload.
  let reopen = false;
  try {
    reopen = sessionStorage.getItem(REOPEN_KEY) === "true";
    sessionStorage.removeItem(REOPEN_KEY);
  } catch {}
  if (reopen) {
    open();
    // Put focus on the language the user just picked.
    const picked = dialog.querySelector('input[name="uniformen-locale"]:checked');
    if (picked instanceof HTMLElement) picked.focus();
  }

  // Move focus to the user menu button. The browser would focus the settings item,
  // but that item is hidden. Also remove the note, in case the app did not reload.
  dialog.addEventListener("close", () => {
    try {
      sessionStorage.removeItem(REOPEN_KEY);
    } catch {}
    if (userMenuToggle instanceof HTMLElement) userMenuToggle.focus();
  });

  dialog
    .querySelector("[data-uniformen-settings-close]")
    ?.addEventListener("click", () => dialog.close());

  // Close the dialog first. A modal dialog is drawn above everything else on the
  // page, so it would cover the banner.
  dialog.querySelector("[data-uniformen-settings-cookies]")?.addEventListener("click", () => {
    dialog.close();
    window.__ucCmp?.showSecondLayer?.();
  });

  // A click on the dialog element itself is a click on the backdrop, because the
  // dialog has no padding.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  // `change` only fires when the user picks an option that was not checked.
  dialog.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const value = input.value;

    if (input.name === "uniformen-locale") {
      try {
        sessionStorage.setItem(REOPEN_KEY, "true");
      } catch {}
      savePreference({ locale: value });
      window.dispatchEvent(new CustomEvent("uniformen:locale", { detail: { locale: value } }));
    }

    if (input.name === "uniformen-color-mode" && (value === "light" || value === "dark")) {
      root.setAttribute("data-color-mode", value);
      const secure = location.protocol === "https:" ? "; secure" : "";
      document.cookie = `entur_color_mode=${value}; path=/; max-age=31536000; samesite=lax${secure}`;
      savePreference({ theme: value });
      window.dispatchEvent(
        new CustomEvent("uniformen:color-mode", { detail: { colorMode: value } }),
      );
    }
  });
}
