import type { Locale, ColorMode } from "../types.js";

const LOCALES: ReadonlySet<unknown> = new Set<Locale>(["nb-NO", "nn-NO", "en-GB"]);
const COLOR_MODES: ReadonlySet<unknown> = new Set<ColorMode>(["light", "dark", "system"]);

/** Checks whether `value` is one of the language tags that Uniformen supports. */
export const isLocale = (value: unknown): value is Locale => LOCALES.has(value);

/** Checks whether `value` is one of the colour modes that Uniformen supports. */
export const isColorMode = (value: unknown): value is ColorMode => COLOR_MODES.has(value);
