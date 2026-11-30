import type { FC } from "hono/jsx";
import type { Locale } from "../types";
import { CloseIcon } from "./icons/CloseIcon";
import { NorwayFlagIcon, UkFlagIcon } from "./icons/FlagIcons";
import { SettingsIcon } from "./icons/SettingsIcon";

const texts = {
  "nb-NO": {
    innstillinger: "Innstillinger",
    lukk: "Lukk",
    sprak: "Språk",
  },
  "nn-NO": {
    innstillinger: "Innstillingar",
    lukk: "Lukk",
    sprak: "Språk",
  },
  "en-GB": {
    innstillinger: "Settings",
    lukk: "Close",
    sprak: "Language",
  },
} as const;

// Each name is written in its own language, so users find their language even when
// they cannot read the page.
const LANGUAGE_NAMES: Record<Locale, string> = {
  "nb-NO": "Norsk",
  "nn-NO": "Nynorsk",
  "en-GB": "English",
};

const FLAGS: Record<Locale, FC> = {
  "nb-NO": NorwayFlagIcon,
  "nn-NO": NorwayFlagIcon,
  "en-GB": UkFlagIcon,
};

/** Renders one radio button row with its label and an icon at the right end. */
function Option({
  name,
  value,
  label,
  checked,
  lang,
  Icon,
}: {
  name: string;
  value: string;
  label: string;
  checked?: boolean;
  lang?: string;
  Icon: FC;
}) {
  return (
    <label class="uniformen-settings__option" lang={lang}>
      <input
        type="radio"
        class="uniformen-settings__radio"
        name={name}
        value={value}
        checked={checked}
      />
      <span class="uniformen-settings__option-label">{label}</span>
      <Icon />
    </label>
  );
}

/**
 * Renders the settings dialog. The settings item in the user menu opens it.
 */
export function SettingsDialog({
  locale,
  availableLocales,
}: {
  locale: Locale;
  /**
   * The languages to offer, in this order. When it is empty or missing, the language
   * section is hidden.
   */
  availableLocales?: Locale[];
}) {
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
      <div class="uniformen-settings__body">
        {availableLocales && availableLocales.length > 0 && (
          <div
            class="uniformen-settings__card"
            role="radiogroup"
            aria-labelledby="uniformen-settings-locale"
          >
            <span id="uniformen-settings-locale" class="uniformen-settings__heading">
              {txt.sprak}
            </span>
            {/* `lang` makes a screen reader pronounce each name in its own language. */}
            {availableLocales.map((option) => (
              <Option
                key={option}
                name="uniformen-locale"
                value={option}
                label={LANGUAGE_NAMES[option]}
                checked={option === locale}
                lang={option}
                Icon={FLAGS[option]}
              />
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}
