import type { Locale, Theme } from "../types.js";

const LOCALES: ReadonlySet<unknown> = new Set<Locale>(["nb-NO", "nn-NO", "en-GB"]);
const THEMES: ReadonlySet<unknown> = new Set<Theme>(["light", "dark", "auto"]);

/** Checks whether `value` is one of the language tags that Uniformen supports. */
export const isLocale = (value: unknown): value is Locale => LOCALES.has(value);

/** Checks whether `value` is one of the themes that Uniformen supports. */
export const isTheme = (value: unknown): value is Theme => THEMES.has(value);
