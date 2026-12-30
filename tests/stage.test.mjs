import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import menu from "../src/data/menu.json" with { type: "json" };
import { depthOf, FRAMES, frameOf, look, STAGE } from "../src/data/stage.ts";

test("everything on the stage is on the menu and has its whole turn of pictures", () => {
  const items = menu.sections.flatMap((s) => s.items);
  for (const id of Object.keys(STAGE)) {
    const item = items.find((i) => i.id === id);
    assert.ok(item, id);
    for (const z of item.sizes)
      for (const src of [
        depthOf(look(id, z.id)),
        ...Array.from({ length: FRAMES }, (_, k) => frameOf(look(id, z.id), k)),
      ])
        assert.ok(existsSync(`public${src}`), `missing public${src}`);
  }
});
