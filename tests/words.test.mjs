import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

test("the cafe takes orders: no page offers a table or calls it a restaurant", () => {
  const files = readdirSync("src", { recursive: true })
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /^(components|layouts|pages)\/.*\.astro$/.test(f));
  assert.ok(files.length > 10);
  for (const f of files)
    assert.doesNotMatch(
      readFileSync(`src/${f}`, "utf8"),
      /book (a|this|your) table|save my seat|open tables|href="\/book|restaurant/i,
      f,
    );
});
