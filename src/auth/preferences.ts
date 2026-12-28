import { LOCALES, type Locale, COLOR_MODES, type ColorMode } from "../types";

/**
 * The Auth0 claims that hold the user's saved language and colour mode. A post-login
 * Action in the partner tenant copies them from `user_metadata`. `locale` is a
 * standard OpenID Connect claim, so it has no `https://entur.io/` prefix.
 */
export const LOCALE_CLAIM = "locale";
export const COLOR_MODE_CLAIM = "https://entur.io/color_mode";

/** The language and colour mode that a signed-in user has saved. */
export type UserPreferences = { locale?: Locale; colorMode?: ColorMode };

const isLocale = (value: unknown): value is Locale =>
  (LOCALES as readonly unknown[]).includes(value);
const isColorMode = (value: unknown): value is ColorMode =>
  (COLOR_MODES as readonly unknown[]).includes(value);

/**
 * Returns the user's saved language and colour mode from their userinfo. A claim that is
 * missing or has an unknown value is left out. Returns `undefined` when neither
 * claim has a known value.
 */
export function preferencesFromClaims(
  claims: Record<string, unknown> | undefined,
): UserPreferences | undefined {
  const locale = claims?.[LOCALE_CLAIM];
  const colorMode = claims?.[COLOR_MODE_CLAIM];
  const preferences: UserPreferences = {
    ...(isLocale(locale) && { locale }),
    ...(isColorMode(colorMode) && { colorMode }),
  };
  return Object.keys(preferences).length > 0 ? preferences : undefined;
}

/** Returns the claims that hold these preferences, with the same values. */
export function preferencesToClaims({
  locale,
  colorMode,
}: UserPreferences): Record<string, string> {
  return {
    ...(locale && { [LOCALE_CLAIM]: locale }),
    ...(colorMode && { [COLOR_MODE_CLAIM]: colorMode }),
  };
}
