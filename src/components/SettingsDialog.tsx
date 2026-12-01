import type { FC } from "hono/jsx";
import type { Locale } from "../types";
import { CloseIcon } from "./icons/CloseIcon";
import { CookieIcon } from "./icons/CookieIcon";
import { NorwayFlagIcon, UkFlagIcon } from "./icons/FlagIcons";
import { MoonIcon } from "./icons/MoonIcon";
import { SettingsIcon } from "./icons/SettingsIcon";
import { SunIcon } from "./icons/SunIcon";

const texts = {
  "nb-NO": {
    innstillinger: "Innstillinger",
    lukk: "Lukk",
    sprak: "Språk",
    fargemodus: "Fargemodus",
    lys: "Lys",
    mork: "Mørk",
    informasjonskapsler: "Informasjonskapsler",
    samtykke:
      "Du kan samtykke til valgfrie informasjonskapsler for å gjøre det lettere for oss å oppdage feil og lære hvordan du bruker nettstedet.",
    endreSamtykke: "Du kan alltid endre samtykket ditt.",
    endreInformasjonskapsler: "Endre informasjonskapsler",
  },
  "nn-NO": {
    innstillinger: "Innstillingar",
    lukk: "Lukk",
    sprak: "Språk",
    fargemodus: "Fargemodus",
    lys: "Lys",
    mork: "Mørk",
    informasjonskapsler: "Informasjonskapslar",
    samtykke:
      "Du kan samtykkje til valfrie informasjonskapslar for å gjere det lettare for oss å oppdage feil og lære korleis du brukar nettstaden.",
    endreSamtykke: "Du kan alltid endre samtykket ditt.",
    endreInformasjonskapsler: "Endre informasjonskapslar",
  },
  "en-GB": {
    innstillinger: "Settings",
    lukk: "Close",
    sprak: "Language",
    fargemodus: "Colour mode",
    lys: "Light",
    mork: "Dark",
    informasjonskapsler: "Cookies",
    samtykke:
      "You can consent to optional cookies. They make it easier for us to find errors and learn how you use the website.",
    endreSamtykke: "You can always change your consent.",
    endreInformasjonskapsler: "Change cookies",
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
 *
 * No colour mode is checked here, because the server does not know the saved one.
 * `settingsDialogHandlers` checks it when the dialog opens.
 */
export function SettingsDialog({
  locale,
  availableLocales,
  cookieBanner,
  themeSwitcher,
}: {
  locale: Locale;
  /**
   * The languages to offer, in this order. When it is empty or missing, the language
   * section is hidden.
   */
  availableLocales?: Locale[];
  /** Shows the cookie section. The page must load the cookie banner. */
  cookieBanner?: boolean;
  /** Shows the colour mode section. */
  themeSwitcher?: boolean;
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
        {themeSwitcher && (
          <div
            class="uniformen-settings__card"
            role="radiogroup"
            aria-labelledby="uniformen-settings-color-mode"
          >
            <span id="uniformen-settings-color-mode" class="uniformen-settings__heading">
              {txt.fargemodus}
            </span>
            <Option name="uniformen-color-mode" value="light" label={txt.lys} Icon={SunIcon} />
            <Option name="uniformen-color-mode" value="dark" label={txt.mork} Icon={MoonIcon} />
          </div>
        )}
        {cookieBanner && (
          <section class="uniformen-settings__card" aria-labelledby="uniformen-settings-cookies">
            <h3
              id="uniformen-settings-cookies"
              class="uniformen-settings__heading uniformen-settings__heading--subdued"
            >
              {txt.informasjonskapsler}
            </h3>
            <p class="uniformen-settings__text">{txt.samtykke}</p>
            <p class="uniformen-settings__text">{txt.endreSamtykke}</p>
            <button
              type="button"
              class="uniformen-settings__button"
              data-uniformen-settings-cookies
            >
              <CookieIcon />
              {txt.endreInformasjonskapsler}
            </button>
          </section>
        )}
      </div>
    </dialog>
  );
}
