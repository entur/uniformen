import { LOCALES, type Locale, THEMES, type Theme } from "../types";

/**
 * The custom Auth0 claims that hold the user's saved language and theme. A
 * post-login Action in the partner tenant copies them from `user_metadata`.
 */
export const LOCALE_CLAIM = "https://entur.io/locale";
export const THEME_CLAIM = "https://entur.io/theme";

/** The language and theme that a signed-in user has saved. */
export type UserPreferences = { locale?: Locale; theme?: Theme };

const isLocale = (value: unknown): value is Locale =>
  (LOCALES as readonly unknown[]).includes(value);
const isTheme = (value: unknown): value is Theme => (THEMES as readonly unknown[]).includes(value);

/**
 * Returns the user's saved language and theme from their userinfo. A claim that is
 * missing or has an unknown value is left out. Returns `undefined` when neither
 * claim has a known value.
 */
export function preferencesFromClaims(
  claims: Record<string, unknown> | undefined,
): UserPreferences | undefined {
  const locale = claims?.[LOCALE_CLAIM];
  const theme = claims?.[THEME_CLAIM];
  const preferences: UserPreferences = {
    ...(isLocale(locale) && { locale }),
    ...(isTheme(theme) && { theme }),
  };
  return Object.keys(preferences).length > 0 ? preferences : undefined;
}

/** Returns the claims that hold these preferences, with the same values. */
export function preferencesToClaims({ locale, theme }: UserPreferences): Record<string, string> {
  return {
    ...(locale && { [LOCALE_CLAIM]: locale }),
    ...(theme && { [THEME_CLAIM]: theme }),
  };
}
