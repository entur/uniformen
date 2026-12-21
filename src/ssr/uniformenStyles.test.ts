import { expect, test } from "bun:test";
import { Glob } from "bun";
import { resolve } from "node:path";
import { breakpoints } from "@entur/tokens";
import { renderUniformenStyleTag } from "./uniformenStyles";

const srcDir = resolve(import.meta.dir, "..");
const stylesheets = [...new Glob("**/*.css").scanSync(srcDir)].toSorted();

test("the glob finds the stylesheets", () => {
  expect(stylesheets.length).toBeGreaterThan(0);
});

test.each(stylesheets)("every stylesheet under src/ is in the style tag once: %s", async (path) => {
  const css = (await Bun.file(resolve(srcDir, path)).text()).trim();
  expect(renderUniformenStyleTag().split(css).length - 1).toBe(1);
});

// The stylesheets copy this value into their @media conditions as 50rem.
test("breakpoints.rem.large is still 50", () => {
  expect(breakpoints.rem.large).toBe(50);
});
