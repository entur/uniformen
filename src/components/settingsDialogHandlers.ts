/// <reference lib="dom" />

/**
 * Handles the settings dialog. Does nothing if the dialog is not in the page.
 *
 * - The settings item in the user menu opens it. The close button, Escape and a
 *   click on the backdrop close it.
 * - A language change dispatches `uniformen:locale`. The app reloads the page, and
 *   the dialog opens again.
 *
 * This function is sent to the browser as source code, so it can only use browser
 * globals.
 */
export default function settingsDialogHandlers() {
  const dialog = document.getElementById("uniformen-settings-dialog");
  if (!(dialog instanceof HTMLDialogElement)) return;

  const userMenuToggle = document.querySelector("[data-uniformen-user-menu-toggle]");

  const REOPEN_KEY = "uniformen:settings-open";

  const open = () => {
    // Close the user menu, so it is not open behind the dialog.
    userMenuToggle?.setAttribute("aria-expanded", "false");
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
      window.dispatchEvent(new CustomEvent("uniformen:locale", { detail: { locale: value } }));
    }
  });
}
