/// <reference lib="dom" />

/**
 * Handles the settings dialog. Does nothing if the dialog is not in the page.
 *
 * - The settings item in the user menu opens it. The close button, Escape and a
 *   click on the backdrop close it.
 *
 * This function is sent to the browser as source code, so it can only use browser
 * globals.
 */
export default function settingsDialogHandlers() {
  const dialog = document.getElementById("uniformen-settings-dialog");
  if (!(dialog instanceof HTMLDialogElement)) return;

  const userMenuToggle = document.querySelector("[data-uniformen-user-menu-toggle]");

  const open = () => {
    // Close the user menu, so it is not open behind the dialog.
    userMenuToggle?.setAttribute("aria-expanded", "false");
    dialog.showModal();
  };

  document.querySelector("[data-uniformen-settings-open]")?.addEventListener("click", open);

  // Move focus to the user menu button. The browser would focus the settings item,
  // but that item is hidden.
  dialog.addEventListener("close", () => {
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
}
