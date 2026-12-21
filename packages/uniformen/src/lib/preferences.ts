import type { UniformenPreferences } from "../types.js";
import { isColorMode, isLocale } from "./knownValues.js";

/** The path the proxy is mounted on when the app does not choose one. */
const DEFAULT_PROXY_URL = "/uniformen/api";

/** How long to wait for the answer before the save counts as failed. */
const DEFAULT_TIMEOUT_MS = 10_000;

/** One or more path segments with only letters, digits, `-` and `_`. The proxy uses the same rule. */
const PROXY_PATH = /^(\/[A-Za-z0-9_-]+)+\/?$/;

export type SaveUniformenPreferencesOptions = {
  /**
   * The path in your app where the Uniformen proxy is mounted. Use the same value as
   * `params.proxyUrl` when you fetch the layout. The default is `/uniformen/api`.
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
 * - `unavailable`: saving is not turned on in this environment, or Uniformen cannot
 *   check tokens right now (`503`).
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
  const proxyUrl = options.proxyUrl ?? DEFAULT_PROXY_URL;
  if (!PROXY_PATH.test(proxyUrl)) {
    throw new TypeError(
      `saveUniformenPreferences: proxyUrl must be a path on your own origin, got ${JSON.stringify(proxyUrl)}`,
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
