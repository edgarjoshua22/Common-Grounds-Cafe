import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const styles = readdirSync("src", { recursive: true })
  .map((f) => `src/${f.replaceAll("\\", "/")}`)
  .filter((f) => /\.(astro|css)$/.test(f))
  // Left over from the old home page and on no page now.
  .filter((f) => !/components\/(Bar|Pour|Spin)\.astro$/.test(f))
  .map((f) => [f, readFileSync(f, "utf8")]);
const tokens = readFileSync("src/styles/tokens.css", "utf8");

test("one theme: pages only use colours and fonts that the tokens have", () => {
  const known = new Set([...tokens.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]));
  for (const [f, text] of styles) {
    const own = new Set(
      [...text.matchAll(/(--[\w-]+):|@property (--[\w-]+)/g)].map((m) => m[1] ?? m[2]),
    );
    for (const [, name, spare] of text.matchAll(/var\((--[\w-]+)\s*(,)?/g))
      assert.ok(
        known.has(name) || own.has(name) || spare,
        `${f} uses ${name}, which is not a token`,
      );
  }
});
test("the fonts in the tokens are there, and none is handwriting", () => {
  for (const [, url] of tokens.matchAll(/url\("\/(fonts\/[^"]+)"\)/g))
    assert.ok(existsSync(`public/${url}`), url);
  assert.doesNotMatch(tokens, /marker|cursive/i);
});
test("GrabFood and foodpanda are offered on the order page and at the checkout", () => {
  for (const f of ["src/pages/menu.astro", "src/pages/pay/[code].astro"])
    assert.match(readFileSync(f, "utf8"), /<Deliver \/>/, f);
});
