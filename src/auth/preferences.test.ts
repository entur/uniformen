import { describe, expect, test } from "bun:test";
import {
  LOCALE_CLAIM,
  THEME_CLAIM,
  preferencesFromClaims,
  preferencesToClaims,
} from "./preferences";

describe("preferencesFromClaims", () => {
  test("returns both values when both claims are known", () => {
    expect(preferencesFromClaims({ [LOCALE_CLAIM]: "en-GB", [THEME_CLAIM]: "dark" })).toEqual({
      locale: "en-GB",
      theme: "dark",
    });
  });

  test("returns only the claim that is set", () => {
    expect(preferencesFromClaims({ [THEME_CLAIM]: "auto" })).toEqual({ theme: "auto" });
  });

  test.each([
    ["no claims", undefined],
    ["no preference claims", { name: "Ada" }],
    ["unknown values", { [LOCALE_CLAIM]: "de-DE", [THEME_CLAIM]: "pink" }],
    ["values of the wrong type", { [LOCALE_CLAIM]: ["en-GB"], [THEME_CLAIM]: 1 }],
  ])("returns undefined for %s", (_name, claims) => {
    expect(preferencesFromClaims(claims)).toBeUndefined();
  });

  test("leaves out an unknown value and keeps the known one", () => {
    expect(preferencesFromClaims({ [LOCALE_CLAIM]: "nn-NO", [THEME_CLAIM]: "pink" })).toEqual({
      locale: "nn-NO",
    });
  });
});

describe("preferencesToClaims", () => {
  test("returns claims only for the values that are set", () => {
    expect(preferencesToClaims({ theme: "light" })).toEqual({ [THEME_CLAIM]: "light" });
    expect(preferencesToClaims({ locale: "en-GB", theme: "dark" })).toEqual({
      [LOCALE_CLAIM]: "en-GB",
      [THEME_CLAIM]: "dark",
    });
  });
});
