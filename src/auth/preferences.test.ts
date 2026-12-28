import { describe, expect, test } from "bun:test";
import {
  LOCALE_CLAIM,
  COLOR_MODE_CLAIM,
  preferencesFromClaims,
  preferencesToClaims,
} from "./preferences";

describe("preferencesFromClaims", () => {
  test("returns both values when both claims are known", () => {
    expect(preferencesFromClaims({ [LOCALE_CLAIM]: "en-GB", [COLOR_MODE_CLAIM]: "dark" })).toEqual({
      locale: "en-GB",
      colorMode: "dark",
    });
  });

  // The names are written out here because the Action in Auth0 must use the same ones.
  test("reads the claims that the Auth0 Action sets", () => {
    expect(
      preferencesFromClaims({ locale: "en-GB", "https://entur.io/color_mode": "system" }),
    ).toEqual({ locale: "en-GB", colorMode: "system" });
  });

  test("returns only the claim that is set", () => {
    expect(preferencesFromClaims({ [COLOR_MODE_CLAIM]: "system" })).toEqual({
      colorMode: "system",
    });
  });

  test.each([
    ["no claims", undefined],
    ["no preference claims", { name: "Ada" }],
    ["unknown values", { [LOCALE_CLAIM]: "de-DE", [COLOR_MODE_CLAIM]: "pink" }],
    ["values of the wrong type", { [LOCALE_CLAIM]: ["en-GB"], [COLOR_MODE_CLAIM]: 1 }],
  ])("returns undefined for %s", (_name, claims) => {
    expect(preferencesFromClaims(claims)).toBeUndefined();
  });

  test("leaves out an unknown value and keeps the known one", () => {
    expect(preferencesFromClaims({ [LOCALE_CLAIM]: "nn-NO", [COLOR_MODE_CLAIM]: "pink" })).toEqual({
      locale: "nn-NO",
    });
  });
});

describe("preferencesToClaims", () => {
  test("returns claims only for the values that are set", () => {
    expect(preferencesToClaims({ colorMode: "light" })).toEqual({ [COLOR_MODE_CLAIM]: "light" });
    expect(preferencesToClaims({ locale: "en-GB", colorMode: "dark" })).toEqual({
      [LOCALE_CLAIM]: "en-GB",
      [COLOR_MODE_CLAIM]: "dark",
    });
  });
});
