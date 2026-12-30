import assert from "node:assert/strict";
import test from "node:test";
import menu from "../src/data/menu.json" with { type: "json" };
import { placeFrom } from "../src/data/places.ts";
import { front, LENGTH, LINES, pose, SCENES } from "../src/scripts/timeline.ts";

test("the scenes follow each other without a gap", () => {
  const all = Object.values(SCENES);
  for (let i = 1; i < all.length; i++) assert.equal(all[i][0], all[i - 1][1]);
});
test("the branches only turn forwards, without a jump, and the still poses have one in front", () => {
  const [a, b] = SCENES.branches;
  let last = front(a);
  for (let p = a; p < b; p += 0.005) {
    const now = front(p);
    assert.ok(now >= last - 1e-9 && now - last < 0.03, `at ${p}`);
    last = now;
    const still = front(pose(p));
    assert.ok(Math.abs(still - Math.round(still)) < 1e-6);
  }
});
test("one short line at a time, and no instructions", () => {
  for (const [i, l] of LINES.entries()) {
    assert.ok(l.from < l.to && (i === 0 || l.from > LINES[i - 1].to), l.text);
    assert.ok(l.text.split(" ").length <= 8, l.text);
    assert.doesNotMatch(l.text, /scroll|swipe|drag|tap|click|spin|turn the/i);
  }
});
test("Order leads to something that can be ordered", () => {
  for (const { href } of LINES.filter((l) => l.href)) {
    const q = new URL(href, "http://x").searchParams;
    const item = menu.sections.flatMap((s) => s.items).find((i) => i.id === q.get("add"));
    if (q.has("add"))
      assert.ok(
        item?.sizes.some((s) => s.id === q.get("size")),
        href,
      );
    else assert.equal(placeFrom(new URL(href, "http://x")).id, q.get("branch"));
  }
});
test("with less movement every pose is one you could scroll to", () => {
  for (let p = 0; p <= LENGTH; p += 0.05) assert.ok(pose(p) >= 0 && pose(p) <= LENGTH);
});
