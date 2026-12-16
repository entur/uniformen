import { environment as runningEnvironment, type Environment } from "../config";
import type { Locale } from "../types";
import { LocaleMenu } from "./LocaleMenu";
import { UserIcon } from "./icons/UserIcon";
import { EyeIcon } from "./icons/EyeIcon";
import { LogOutIcon } from "./icons/LogOutIcon";
import { SettingsIcon } from "./icons/SettingsIcon";
import { portalApplicationUrl } from "./portalApplications";

const texts = {
  "nb-NO": {
    mineTilganger: "Mine tilganger",
    loggUt: "Logg ut",
    innstillinger: "Innstillinger",
    brukermeny: "Brukermeny",
  },
  "nn-NO": {
    mineTilganger: "Mine tilgangar",
    loggUt: "Logg ut",
    innstillinger: "Innstillingar",
    brukermeny: "Brukarmeny",
  },
  "en-GB": {
    mineTilganger: "My access",
    loggUt: "Log out",
    innstillinger: "Settings",
    brukermeny: "User menu",
  },
} as const;

/**
 * The signed-in user shown in the header. `subtitle` is the line under the
 * name. It is usually the name of the user's organisation, and it can be the email
 * when that name is not known.
 */
export type UserMenuUser = { name: string; subtitle?: string };

/** The Partner page where users see their own permissions and profile. */
const MY_PROFILE_PATH = "/permission-admin/my-profile";

/**
 * Renders the signed-in user's menu. It shows the user's name, a link to their
 * access, a button that opens the settings, and a logout link. It is only rendered
 * for signed-in users.
 *
 * The access link is an absolute URL in the current environment, so a dev header
 * links to dev Partner. The consuming app gives the logout URL, because the session
 * belongs to the app, not to Uniformen.
 *
 * `environment` defaults to the running environment. It is a prop so tests can
 * check the links for every environment.
 */
export function UserMenu({
  user,
  environment = runningEnvironment,
  simple,
  locale,
  availableLocales,
  logoutUrl,
  settings,
}: {
  user: UserMenuUser;
  environment?: Environment;
  /**
   * Renders a minimal menu with the user's name and the logout link, but without the
   * access link. The name stays, because at mobile widths the button only shows an
   * icon, and the panel is the only place to see who is signed in.
   */
  simple?: boolean;
  locale: Locale;
  /**
   * The languages to offer in the `simple` menu, in this order. When it is empty or
   * missing, no language switcher is shown.
   */
  availableLocales?: Locale[];
  /** The URL of the logout link. If it is missing, no logout link is shown. */
  logoutUrl?: string;
  /** Shows the item that opens the settings dialog. Only in the full menu. */
  settings?: boolean;
}) {
  const txt = texts[locale];
  return (
    // PostHog autocapture skips elements with `ph-no-capture` and everything inside
    // them. Apps that embed the bar would otherwise send the user's name, email and
    // organisation to PostHog when the user clicks in this menu.
    <div class="uniformen-user-menu ph-no-capture">
      {/* No aria-label, because the name inside the button is its accessible name.
          At mobile widths the name is only hidden visually, so screen readers still read it. */}
      <button
        type="button"
        class="uniformen-top-nav__user"
        aria-expanded="false"
        aria-haspopup="dialog"
        aria-controls="uniformen-user-menu-panel"
        data-uniformen-user-menu-toggle
      >
        <UserIcon />
        <span class="uniformen-top-nav__user-name">{user.name}</span>
      </button>
      <div
        id="uniformen-user-menu-panel"
        class={
          simple
            ? "uniformen-user-menu__panel uniformen-user-menu__panel--simple"
            : "uniformen-user-menu__panel"
        }
        role="dialog"
        aria-label={txt.brukermeny}
      >
        {/* This repeats the name from the button. At mobile widths the button only
            shows an icon, so this is the only place to see who is signed in. */}
        <div class="uniformen-user-menu__identity">
          <span class="uniformen-user-menu__name">{user.name}</span>
          {user.subtitle && <span class="uniformen-user-menu__subtitle">{user.subtitle}</span>}
        </div>
        {!simple && (
          <ul class="uniformen-user-menu__list">
            <li>
              <a
                class="uniformen-user-menu__item"
                href={`${portalApplicationUrl("partner", environment)}${MY_PROFILE_PATH}`}
              >
                <EyeIcon />
                {txt.mineTilganger}
              </a>
            </li>
            {settings && (
              <li>
                {/* Opens `SettingsDialog`. See `settingsDialogHandlers`. */}
                <button
                  type="button"
                  class="uniformen-user-menu__item uniformen-user-menu__button"
                  aria-haspopup="dialog"
                  data-uniformen-settings-open
                >
                  <SettingsIcon />
                  {txt.innstillinger}
                </button>
              </li>
            )}
          </ul>
        )}
        {/* Only the `simple` menu shows the languages here. The full menu shows them
            in `SettingsDialog`. */}
        {simple && availableLocales && availableLocales.length > 0 && (
          <LocaleMenu availableLocales={availableLocales} locale={locale} />
        )}
        {/* Logout is in its own group below a divider, because logging out is a
            different kind of action from the items above. */}
        {logoutUrl && (
          <a class="uniformen-user-menu__item uniformen-user-menu__logout" href={logoutUrl}>
            <LogOutIcon />
            {txt.loggUt}
          </a>
        )}
      </div>
    </div>
  );
}
