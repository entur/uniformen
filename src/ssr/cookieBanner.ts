import { environment } from "../config";

// TODO ETU-79852: Replace this with a Usercentrics Settings-ID shared by all portals.
// This is the entur-partner banner, so it only lists the services entur-partner uses.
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
 */
export const renderCookieBannerScript = (nonce?: string) =>
  `<script id="usercentrics-cmp" src="https://web.cmp.usercentrics.eu/ui/loader.js" data-settings-id="${SETTINGS_ID}" data-draft="${environment !== "production"}"${nonce ? ` nonce="${nonce}"` : ""} async></script>`;

/** The Content-Security-Policy sources the cookie banner needs. */
export const cookieBannerCsp = {
  "script-src": ["https://web.cmp.usercentrics.eu"],
  "connect-src": ["https://*.usercentrics.eu"],
};
