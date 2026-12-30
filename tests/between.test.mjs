import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { inOrder, SHEET } from "../src/scripts/between.ts";

const flow = JSON.parse(readFileSync("src/data/flow.json", "utf8"));
// How many pictures, and whether the last is next to the first.
const sets = {
  spin: ["story/spin", 72, true],
  "p-grind": ["story/p-grind", 143, false],
  "l-grind": ["story/l-grind", 143, false],
  "p-near": ["bar/p-near", 36, false],
  "l-near": ["bar/l-near", 36, false],
  "p-served": ["story/p-served", 40, false],
  "l-served": ["story/l-served", 40, false],
  branches: ["table/l", 144, true],
};

test("every scene of the home page has all its pictures and a sheet with every gap", () => {
  for (const [name, [path, count, round]] of Object.entries(sets)) {
    const [folder, start] = path.split("/");
    const there = readdirSync(`public/${folder}`).filter((f) =>
      new RegExp(`^${start}-\\d{3}\\.webp$`).test(f),
    );
    assert.equal(there.length, count, name);
    assert.ok(existsSync(`public/flow/${name}.webp`), `${name} has a sheet`);
    const { across, down, tile } = flow[name];
    assert.ok(across * down >= (round ? count : count - 1) * 4, `${name} has every gap`);
    assert.ok(Math.max(across * tile[0], down * tile[1]) <= 4096, `${name} fits a phone's chip`);
  }
});
test("the first few pictures are ones that stay unpacked, so waiting for them ends", () => {
  // Products keep every fourth.
  for (const k of inOrder(96, 4)) assert.ok(k === SHEET || k % 4 === 0, String(k));
});
test("in the end every picture is fetched once", () => {
  for (const count of [36, 40, 72, 96, 143, 144]) {
    const ks = inOrder(count);
    assert.equal(ks.length, count + 1);
    assert.equal(new Set(ks).size, count + 1);
  }
});
