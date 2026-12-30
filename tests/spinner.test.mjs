import assert from "node:assert/strict";
import test from "node:test";
import { Spinner } from "../src/scripts/spinner.ts";

const run = (s, seconds, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) s.step(dt);
};
const whole = (angle) => {
  const k = angle / ((2 * Math.PI) / 96);
  return Math.abs(k - Math.round(k)) < 1e-6;
};
test("it slows down without a hold or a jump, and rests on a whole picture at any frame rate", () => {
  for (const dt of [1 / 144, 1 / 60, 1 / 30]) {
    const s = new Spinner(96);
    s.angle = 0.3;
    s.push(5);
    let [last, by] = [s.angle, Number.POSITIVE_INFINITY];
    while (!s.still) {
      s.step(dt);
      assert.ok(s.angle > last && s.angle - last <= by + 0.005);
      [by, last] = [s.angle - last, s.angle];
    }
    assert.ok(whole(s.angle));
  }
});
test("once around ends where it began", () => {
  const s = new Spinner(96);
  s.around();
  run(s, 8);
  assert.ok(s.still && Math.abs(s.angle - 2 * Math.PI) < 1e-9);
});
test("a push runs on and comes to a stop, a hand held still leaves it there", () => {
  const s = new Spinner(96);
  s.grab();
  for (let i = 0; i < 10; i++) s.drag(0.05, 0.016);
  s.release(0.01);
  const at = s.angle;
  run(s, 6);
  assert.ok(s.angle > at + 0.5 && s.still);
  assert.ok(whole(s.angle), "rests on a whole picture");
  s.grab();
  s.drag(0.3, 0.016);
  s.release(0.3);
  const put = s.angle;
  run(s, 6);
  assert.ok(Math.abs(s.angle - put) <= Math.PI / 96 + 1e-9);
});
test("a side comes to the front the shorter way, without going past, at any frame rate", () => {
  for (const dt of [1 / 144, 1 / 30]) {
    const s = new Spinner(96);
    s.angle = 6 * Math.PI + 0.2;
    s.face(Math.PI);
    let last = s.angle;
    for (let t = 0; t < 4; t += dt) {
      s.step(dt);
      assert.ok(s.angle >= last - 1e-9 && s.angle <= 7 * Math.PI + 1e-9);
      last = s.angle;
    }
    assert.ok(s.still && Math.abs(s.angle - 7 * Math.PI) < 1e-9);
  }
});
test("a hand stops it from turning to a side", () => {
  const s = new Spinner(96);
  s.face(2);
  s.step(0.05);
  s.grab();
  s.release(1);
  const at = s.angle;
  run(s, 6);
  assert.ok(Math.abs(s.angle - at) <= Math.PI / 96 + 1e-9 && s.still);
});
