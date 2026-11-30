import { environment } from "../config";

// The Usercentrics configuration that all portals share. It allows every portal
// domain and shares consent between subdomains of the same root domain.
// TODO ETU-79852: Add the services of every portal that turns on the banner to this
// configuration. It started as the entur-partner configuration.
const SETTINGS_ID = "gx_kaT9FRRj6-2";

/**
 * Renders the script that loads the Usercentrics cookie banner. Outside production
 * it loads the draft version of the banner settings.
 *
 * The id is the same one entur-partner uses, so entur-partner does not load a second
 * copy of the banner. The script has no integrity hash, because Usercentrics changes
 * `loader.js` without changing its URL.
 *
 * The banner adds inline styles. With `nonce`, Usercentrics puts the nonce on them, so
 * a page whose Content-Security-Policy has no `'unsafe-inline'` for styles can allow
 * them with the nonce.
 *
 * The script uses `defer`, not `async`. The loader adds elements to `<head>`. With
 * `async` it can run before the browser has parsed all of `<head>`, and then React
 * apps fail to hydrate the head.
 */
export const renderCookieBannerScript = (nonce?: string) =>
  `<script id="usercentrics-cmp" src="https://web.cmp.usercentrics.eu/ui/loader.js" data-settings-id="${SETTINGS_ID}" data-draft="${environment !== "production"}"${nonce ? ` nonce="${nonce}"` : ""} defer></script>`;

/**
 * The Content-Security-Policy sources the cookie banner needs. They are exact origins,
 * not `*.usercentrics.eu`, because some apps do not accept wildcard hosts from
 * Uniformen.
 */
export const cookieBannerCsp = {
  "script-src": ["https://web.cmp.usercentrics.eu"],
  "connect-src": [
    "https://consent-api.service.consent.usercentrics.eu",
    "https://v1.api.service.cmp.usercentrics.eu",
  ],
  "img-src": [
    "https://app.usercentrics.eu",
    "https://uct.service.usercentrics.eu",
    // The banner's images are stored in Firebase Storage.
    "https://firebasestorage.googleapis.com",
  ],
  "frame-src": ["https://web.cmp.usercentrics.eu"],
};
