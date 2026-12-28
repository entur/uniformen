export type Environment = "local" | "dev" | "staging" | "production";

/** A BCP 47 language tag: `nb-NO` is Norwegian bokmål, `nn-NO` is Norwegian nynorsk and `en-GB` is English. */
export type Locale = "nb-NO" | "nn-NO" | "en-GB";

/**
 * A colour mode. `system` means the user wants the colour mode of their operating
 * system. Read `prefers-color-scheme` in the browser to find it.
 */
export type ColorMode = "light" | "dark" | "system";

/** The language and colour mode that a signed-in user has saved in Uniformen. */
export type UniformenPreferences = {
  locale?: Locale;
  colorMode?: ColorMode;
};

/**
 * Parameters for fetching Uniformen layouts.
 */
export type FetchUniformenParams = {
  /**
   * The portal application that asks for the layout. The top bar shows its name
   * next to the Entur logo. An unknown value makes the service answer `400`, and the
   * call returns `null`.
   */
  app?:
    | "kiportal"
    | "backoffice"
    | "bedrift"
    | "cleos"
    | "miljokalkulator"
    | "nplan"
    | "omsetning"
    | "ops-center"
    | "partner"
    | "reisevaner"
    | "skoleskyss"
    | "sorvis"
    | "varslingssenter";

  /**
   * The language of the header. App names and environment labels are not
   * translated. Send it when the user has picked a language in your app. Leave it
   * out on the first visit and right after login. Uniformen then uses the user's
   * saved language if it is in `availableLocales`, and otherwise `nb-NO`, or the
   * first language in `availableLocales` when `nb-NO` is not in the list. The
   * layout's `locale` says which language the header uses.
   */
  locale?: Locale;

  /**
   * The languages to offer in the language switcher in the top bar, in this order.
   * If you leave it out or pass an empty list, no switcher is shown. Only list the
   * languages your own app is translated into.
   *
   * The switcher is a group of radio items. If a user is signed in, it is in the
   * settings dialog, which opens from "Innstillinger" in the user menu. With `simple`,
   * it is a section of the user menu instead. On the anonymous top bar it is a
   * separate control to the left of the login link, with a globe and the current
   * language. The language the header uses is shown as the selected option. If you
   * send `locale`, it must be in the list. If the list has a repeated tag, an unknown
   * tag or does not contain the `locale` you sent, the service answers `400` and the
   * call returns `null`.
   *
   * When the user picks a language, the top bar dispatches `uniformen:locale` on
   * `window`. With `proxyUrl`, the settings dialog also saves the language in the
   * user's profile. The top bar does not set a cookie, reload or change the labels
   * in the bar. Your app must store the choice and reload the page, because the
   * header is rendered on the server:
   *
   *   window.addEventListener("uniformen:locale", (event) => {
   *     const { locale } = event.detail;
   *     // persist however your app persists it, then:
   *     window.location.reload();
   *   });
   *
   * On the next render, send the stored choice as `locale` and set `<html lang>` to
   * the same value.
   */
  availableLocales?: Locale[];

  /**
   * Shows a button in the top bar that collapses and expands the side navigation.
   * The default is `false`. Only set it if your app has a sidebar.
   *
   * The state is stored in the `data-uniformen-sidebar` attribute on `<html>`, with
   * the value `"expanded"` or `"collapsed"`. The user's stored preference is set on
   * the attribute before the first paint. Style your sidebar based on the attribute,
   * so you need no JavaScript state:
   *
   *   :root[data-uniformen-sidebar="collapsed"] .my-sidebar {
   *     width: 0;
   *     visibility: hidden; // else the collapsed links stay focusable
   *   }
   *
   * To collapse the sidebar from other places in your app, write the attribute. To
   * react to changes in script, listen for `uniformen:sidebar` on `window`. To use a
   * different default, render the attribute on the server. Uniformen only writes the
   * attribute when the user has a stored preference or when the attribute is not set.
   */
  sidebar?: boolean;

  /**
   * The path that the "Logg inn" link in the top bar points to. The link is only
   * shown when no `token` is passed. If you leave it out, no login link is shown. It
   * must be a path on your own origin. An absolute URL, `//host` or `javascript:`
   * makes the service answer `400`, and the call returns `null`.
   */
  loginUrl?: string;

  /**
   * The path that the "Logg ut" row in the user menu points to. The user menu is
   * only shown when a `token` is passed. If you leave it out, no logout row is shown.
   * It must be a path on your own origin. An absolute URL, `//host` or `javascript:`
   * makes the service answer `400`, and the call returns `null`.
   */
  logoutUrl?: string;

  /**
   * The path in your app where the top bar sends its requests, such as marking a
   * notification as read or asking the chat a question. Mount `createUniformenProxy`
   * from `@entur/uniformen/proxy` (or `createUniformenExpressProxy` from
   * `@entur/uniformen/express`) on the same path. The browser then calls your own
   * origin with your session cookie, and your server adds the user's access token.
   *
   * If you leave it out, the browser calls Uniformen directly, and your page's
   * `connect-src` must allow Uniformen. It must be a path on your own origin. An
   * absolute URL, `//host` or `javascript:` makes the service answer `400`, and the
   * call returns `null`.
   */
  proxyUrl?: string;

  /**
   * Shows the top bar in a dark blue contrast colour scheme. The default is `false`.
   */
  contrast?: boolean;

  /**
   * Hides the notifications button in the top bar. The default is `false`. The
   * service then does not look up the user's notifications either. Use it in an app
   * that shows its own notifications, so the page does not have two lists. With
   * `simple` set, the button is hidden anyway.
   */
  hideNotifications?: boolean;

  /**
   * Shows a minimal top bar. The default is `false`. It hides the app switcher,
   * notifications, the sidebar button (even if `sidebar` is set) and "Mine
   * tilganger". The left side shows the logo, the app name and, for users who get
   * one, the environment badge. The right side shows the login link from `loginUrl`,
   * or the user's name with a menu that only has the `logoutUrl` row.
   *
   * Use it on login, error and terms pages. Set it per page, not for the whole app.
   */
  simple?: boolean;

  /**
   * Asks for the AI agent button in the top bar. The default is `false`.
   */
  aiAgent?: boolean;

  /**
   * Loads the Usercentrics cookie banner. The default is `false`.
   *
   * Merge every directive in `csp` into your Content-Security-Policy, and remove your
   * own Usercentrics script. If your `style-src` uses a hash or nonce, add your page
   * nonce to it and set `window.ucCmpConfig = { nonce }`.
   */
  cookieBanner?: boolean;

  /**
   * Lets a signed-in user pick light or dark mode in the settings dialog. The default
   * is `false`. Only set it if your app supports dark mode.
   *
   * The choice is saved in the `entur_color_mode` cookie and set as `data-color-mode`
   * on `<html>`. With `proxyUrl`, it is also saved in the user's profile. The cookie
   * is only on your host, so when it is missing, use `UniformenLayout.preferences`.
   */
  themeSwitcher?: boolean;
};

export type UniformenLayout = {
  headerHtml: string;
  headAssets: string;
  scripts: string;
  // CSP sources per directive. Merge them into the Content-Security-Policy header of your page.
  csp: Record<string, string[]>;
  /**
   * The language the header is rendered in. Render your page in the same language.
   * It is missing only when the service sends a value this version of the package
   * does not know.
   */
  locale?: Locale;
  /**
   * The language and colour mode the signed-in user has saved. It is missing for an
   * anonymous user and for a user who has saved nothing. A value this version of
   * the package does not know is left out.
   */
  preferences?: UniformenPreferences;
};

/**
 * Adds types for the events the top bar dispatches on `window`. They are
 * available after any import from the package, so `event.detail` is typed in a
 * plain `addEventListener` call without an import or a cast:
 *
 *   window.addEventListener("uniformen:sidebar", (event) => {
 *     setCollapsed(event.detail.collapsed);
 *   });
 */
declare global {
  interface WindowEventMap {
    /** Fires when the user picks a language in the switcher. See `FetchUniformenParams.availableLocales`. */
    "uniformen:locale": CustomEvent<{ locale: Locale }>;

    /** Fires when `data-uniformen-sidebar` changes, from the top bar button or from your app. See `FetchUniformenParams.sidebar`. */
    "uniformen:sidebar": CustomEvent<{ collapsed: boolean }>;

    /** Fires when the user picks a colour mode in the settings dialog. See `FetchUniformenParams.themeSwitcher`. */
    "uniformen:color-mode": CustomEvent<{ colorMode: "light" | "dark" }>;

    /**
     * Fires when the user clicks a notification, before the top bar marks it as
     * read. On a plain left click, call `preventDefault()` to navigate yourself. The
     * link is then not followed, but the notification is still marked as read. Call
     * it before your first `await`. `href` is an absolute URL and can point to
     * another app, so only call it when the link is on your own origin.
     */
    "uniformen:notification": CustomEvent<{
      id: string;
      referenceId: string | null;
      href: string;
    }>;
  }
}
