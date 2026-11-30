import { environment } from "../config";

// The Usercentrics configuration that all portals share. Apps under the same root
// domain share consent.
// TODO ETU-79852: Add the services of every portal that turns on the banner to this
// configuration.
const SETTINGS_ID = "gx_kaT9FRRj6-2";

/**
 * Renders the script that loads the Usercentrics cookie banner. Outside production it
 * loads the draft banner settings.
 *
 * - The id is the one entur-partner uses, so entur-partner does not load the banner
 *   a second time.
 * - `nonce` goes on the banner's inline styles, so a strict `style-src` can allow them.
 * - It uses `defer`, not `async`. With `async` the loader can change `<head>` before
 *   the browser has parsed it, and React apps then fail to hydrate.
 * - It has no integrity hash, because Usercentrics changes `loader.js` without
 *   changing its URL.
 */
export const renderCookieBannerScript = (nonce?: string) =>
  `<script id="usercentrics-cmp" src="https://web.cmp.usercentrics.eu/ui/loader.js" data-settings-id="${SETTINGS_ID}" data-draft="${environment !== "production"}"${nonce ? ` nonce="${nonce}"` : ""} defer></script>`;

/**
 * The Content-Security-Policy sources the cookie banner needs. They are exact origins,
 * because some apps drop wildcard hosts from Uniformen.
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
