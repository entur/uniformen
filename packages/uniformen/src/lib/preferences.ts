import type { UniformenPreferences } from "../types.js";
import { isColorMode, isLocale } from "./knownValues.js";

/** How long to wait for the answer before the save counts as failed. */
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * A path on the app's own origin. The service checks `params.proxyUrl` with the same
 * rule, so a path that works for the layout also works here.
 */
const PROXY_URL = /^\/(?![/\\])[^\s"'<>]*$/;

/** The attribute on the top bar that holds the `proxyUrl` the app sent with the layout. */
const PROXY_URL_ATTRIBUTE = "data-uniformen-proxy-url";

export type SaveUniformenPreferencesOptions = {
  /**
   * The path in your app where the Uniformen proxy is mounted. Leave it out when the
   * top bar is on the page. The function then uses the `proxyUrl` you sent when you
   * fetched the layout. Pass it only when you call the function before the top bar
   * is in the page.
   */
  proxyUrl?: string;
  /** How long to wait for the answer before giving up. The default is 10 seconds. */
  timeoutMs?: number;
};

/**
 * The result of `saveUniformenPreferences`. When `ok` is `false`, `reason` says why:
 *
 * - `invalid`: the values are not a language or colour mode that Uniformen knows, or
 *   both are missing. Nothing was sent, or Uniformen answered `400`.
 * - `unauthorized`: no user is signed in, or the session has expired (`401`).
 * - `forbidden`: the token does not belong to a user who can save preferences (`403`).
 * - `rate-limited`: the user has saved too often (`429`). `retryAfterSeconds` says
 *   when they may try again, if Uniformen sent it.
 * - `unavailable`: there is no `proxyUrl`, because the top bar is not on the page or
 *   was fetched without `params.proxyUrl`. Nothing was sent. Or saving is not turned
 *   on in this environment, or Uniformen cannot check tokens right now (`503`).
 * - `failed`: any other answer, a network error or a timeout.
 */
export type SaveUniformenPreferencesResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "unauthorized" | "forbidden" | "unavailable" | "failed" }
  | { ok: false; reason: "rate-limited"; retryAfterSeconds?: number };

/**
 * Saves the signed-in user's language, colour mode or both in Uniformen, so they
 * follow the user to other apps and devices. A value you leave out keeps its saved
 * value. Works only in the browser.
 *
 * The request goes to the Uniformen proxy in your app (`PATCH <proxyUrl>/preferences`)
 * with your session cookie, and your server adds the user's access token. The
 * function does not throw for an answer from the server or a network error. It
 * returns a result instead. See `SaveUniformenPreferencesResult`.
 */
export async function saveUniformenPreferences(
  preferences: UniformenPreferences,
  options: SaveUniformenPreferencesOptions = {},
): Promise<SaveUniformenPreferencesResult> {
  if (options.proxyUrl !== undefined && !PROXY_URL.test(options.proxyUrl)) {
    throw new TypeError(
      `saveUniformenPreferences: proxyUrl must be a path on your own origin, got ${JSON.stringify(options.proxyUrl)}`,
    );
  }

  // Build the body from known fields only. Uniformen rejects a body with other keys.
  const { locale, colorMode } = preferences ?? {};
  const body: UniformenPreferences = {};
  if (locale !== undefined) {
    if (!isLocale(locale)) return { ok: false, reason: "invalid" };
    body.locale = locale;
  }
  if (colorMode !== undefined) {
    if (!isColorMode(colorMode)) return { ok: false, reason: "invalid" };
    body.colorMode = colorMode;
  }
  if (body.locale === undefined && body.colorMode === undefined) {
    return { ok: false, reason: "invalid" };
  }

  const proxyUrl = options.proxyUrl ?? proxyUrlFromTopBar();
  if (proxyUrl === undefined) return { ok: false, reason: "unavailable" };

  let response: Response;
  try {
    response = await fetch(`${proxyUrl.replace(/\/+$/, "")}/preferences`, {
      method: "PATCH",
      // The app's session cookie is the credential. The app's server adds the token.
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        // The proxy rejects requests without this header. A plain form on another
        // site cannot send it.
        "X-Uniformen": "1",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: "failed" };
  }

  switch (response.status) {
    case 204:
      return { ok: true };
    case 400:
      return { ok: false, reason: "invalid" };
    case 401:
      return { ok: false, reason: "unauthorized" };
    case 403:
      return { ok: false, reason: "forbidden" };
    case 429: {
      const retryAfter = Number.parseInt(response.headers.get("Retry-After") ?? "", 10);
      return Number.isFinite(retryAfter) && retryAfter >= 0
        ? { ok: false, reason: "rate-limited", retryAfterSeconds: retryAfter }
        : { ok: false, reason: "rate-limited" };
    }
    case 503:
      return { ok: false, reason: "unavailable" };
    default:
      return { ok: false, reason: "failed" };
  }
}

/**
 * Returns the `proxyUrl` from the top bar on the page. Returns `undefined` outside the
 * browser, when the top bar is not on the page, or when it has no valid `proxyUrl`.
 */
function proxyUrlFromTopBar(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const value = document
    .querySelector(`[${PROXY_URL_ATTRIBUTE}]`)
    ?.getAttribute(PROXY_URL_ATTRIBUTE);
  return value && PROXY_URL.test(value) ? value : undefined;
}
