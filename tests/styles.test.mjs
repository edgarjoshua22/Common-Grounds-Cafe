import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

test("scroll timelines go through a variable, or the CSS minifier drops them", () => {
  const files = readdirSync("src", { recursive: true }).filter((f) => /\.(css|astro)$/.test(f));
  assert.ok(files.length > 10);
  for (const f of files)
    assert.doesNotMatch(
      readFileSync(`src/${f}`, "utf8"),
      /^\s*animation-timeline:\s*(view|scroll)\(/m,
      `${f}: use --by-scroll: view(); animation-timeline: var(--by-scroll);`,
    );
});
