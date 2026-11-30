import type { Locale } from "../types";
import { CloseIcon } from "./icons/CloseIcon";
import { SettingsIcon } from "./icons/SettingsIcon";

const texts = {
  "nb-NO": {
    innstillinger: "Innstillinger",
    lukk: "Lukk",
  },
  "nn-NO": {
    innstillinger: "Innstillingar",
    lukk: "Lukk",
  },
  "en-GB": {
    innstillinger: "Settings",
    lukk: "Close",
  },
} as const;

/**
 * Renders the settings dialog. The settings item in the user menu opens it.
 */
export function SettingsDialog({ locale }: { locale: Locale }) {
  const txt = texts[locale];
  return (
    <dialog
      id="uniformen-settings-dialog"
      class="uniformen-settings"
      aria-labelledby="uniformen-settings-title"
    >
      <div class="uniformen-settings__header">
        <h2 id="uniformen-settings-title" class="uniformen-settings__title">
          <SettingsIcon />
          {txt.innstillinger}
        </h2>
        <button
          type="button"
          class="uniformen-icon-button uniformen-settings__close"
          data-uniformen-settings-close
        >
          <CloseIcon />
          {txt.lukk}
        </button>
      </div>
      <div class="uniformen-settings__body"></div>
    </dialog>
  );
}
