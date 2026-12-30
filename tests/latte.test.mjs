import assert from "node:assert/strict";
import test from "node:test";
import place from "../src/data/pour.json" with { type: "json" };
import {
  Jug,
  Pourer,
  STEP,
  Stroke,
  surfaceFrom,
  through,
  tulipStrokes,
} from "../src/scripts/latte.ts";

const flat = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];
test("a finger on the picture finds the right spot on the coffee, and back", () => {
  const [seen, back] = [surfaceFrom(place.surface, flat), surfaceFrom(flat, place.surface)];
  place.surface.forEach((p, i) => {
    through(seen, p).forEach((n, k) => {
      assert.ok(Math.abs(n - flat[i][k]) < 1e-6);
    });
  });
  const [x, y] = through(seen, through(back, [0.3, -0.4]));
  assert.ok(Math.hypot(x - 0.3, y + 0.4) < 1e-6);
});

/** Runs strokes to the end on a screen of the given speed, as the page does. */
function run(strokes, hz = 60) {
  const jug = new Jug([1.1, 1.2]);
  jug.strokes = strokes;
  const drops = [];
  let owed = 0;
  for (let i = 0; i < 60 * hz && !jug.idle; i++)
    for (owed += 1 / hz; owed >= STEP; owed -= STEP) {
      const d = jug.step();
      if (d) drops.push(d);
    }
  assert.ok(jug.idle, "the jug goes back to its place");
  return drops;
}
const stroke = (from, to, long) => {
  const s = new Stroke(from);
  s.add(long, to);
  s.done = true;
  return s;
};

test("holding pours a blob, a quick line is thin and pulls the way the hand goes", () => {
  const held = run([stroke([0, 0], [0, 0], 0.5)]).at(-1);
  const drawn = run([stroke([0, 0.7], [0, -0.7], 0.5)]);
  const middle = drawn[drawn.length >> 1];
  assert.ok(held.area > 8 * middle.area && held.reach > 3 * middle.reach);
  assert.ok(held.push[1] < 0 && middle.push[1] < 0);
});

test("the finishing line is milk from end to end, never crema", () => {
  const drops = run([stroke([0, 0], [0, 0], 1), stroke([0, 0.7], [0, -0.7], 0.5)]);
  const line = drops.filter((d) => d.reach < 0.1);
  assert.ok(line.length > 30 && line.every((d) => d.milk));
});

test("a quick stroke is followed from where it began, though the jug arrives later", () => {
  const drops = run([stroke([0, 0.7], [0, -0.7], 0.3)]);
  assert.ok(Math.max(...drops.map((d) => d.at[1])) > 0.62);
  assert.ok(Math.min(...drops.map((d) => d.at[1])) < -0.62);
});

test("a slow and a fast screen pour the same picture", () => {
  const [slow, fast] = [30, 144].map((hz) => run(tulipStrokes(), hz));
  assert.deepEqual(slow, fast);
});

test("the second pour starts with crema, so the layers stay apart", () => {
  const drops = run([stroke([0, 0], [0, 0], 0.5), stroke([0, 0.4], [0, 0.4], 0.5)]);
  assert.equal(drops.find((d) => d.at[1] > 0.3).milk, false);
});

test("a full cup takes no more blobs, but still the finishing line", () => {
  const p = new Pourer();
  for (let i = 0; i < 2000; i++) p.step([0, 0]);
  assert.equal(p.step([0, 0]), undefined);
  assert.ok(p.step([0, -0.02]).area > 0);
});
