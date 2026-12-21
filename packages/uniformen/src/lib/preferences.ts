import type { UniformenPreferences } from "../types.js";
import {
  callUniformenApi,
  type UniformenApiOptions,
  type UniformenApiResult,
} from "./apiClient.js";
import { isColorMode, isLocale } from "./knownValues.js";

/**
 * Saves the signed-in user's language, colour mode or both in Uniformen, so they
 * follow the user to other apps and devices. A value you leave out keeps its saved
 * value. Works only in the browser.
 *
 * The request is `PATCH <proxyUrl>/preferences` through the Uniformen proxy in your
 * app. Unknown values, or no values, return `invalid` without a request. See
 * `UniformenApiResult` for the other results.
 */
export async function saveUniformenPreferences(
  preferences: UniformenPreferences,
  options: UniformenApiOptions = {},
): Promise<UniformenApiResult> {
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

  return callUniformenApi("PATCH", "/preferences", { ...options, body });
}
