import { expect, test } from "bun:test";
import { Glob } from "bun";
import { resolve } from "node:path";
import { renderUniformenStyleTag } from "./uniformenStyles";

const srcDir = resolve(import.meta.dir, "..");
const stylesheets = [...new Glob("**/*.css").scanSync(srcDir)].toSorted();

test.each(stylesheets)("the style tag includes %s", async (path) => {
  const css = await Bun.file(resolve(srcDir, path)).text();
  expect(renderUniformenStyleTag().includes(css.trim())).toBe(true);
});
