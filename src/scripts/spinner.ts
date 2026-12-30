const ROUND = 2 * Math.PI;
/** Seconds it takes to lose most of its speed. */
const LOSE = 0.7;

/** Something on the counter that a hand sets turning. It runs on after a push and slows down by itself. */
export class Spinner {
  angle = 0;
  speed = 0;
  held = false;
  #to: number | undefined;
  #pull = 6;
  #step: number;

  /** pictures: how many there are of the whole turn. It comes to rest on one of them. */
  constructor(pictures: number) {
    this.#step = ROUND / pictures;
  }

  grab() {
    this.held = true;
    this.speed = 0;
    this.#to = undefined;
  }
  drag(by: number, seconds: number) {
    this.angle += by;
    const now = by / Math.max(0.004, seconds);
    this.speed += (Math.max(-14, Math.min(14, now)) - this.speed) * 0.4;
  }
  /** quiet: seconds since the hand last moved. Held still first, it stays where it was put. */
  release(quiet: number) {
    this.held = false;
    this.push(quiet > 0.08 ? 0 : this.speed);
  }
  /** Sets it turning, a little faster or slower than asked, so that it ends on a whole picture. */
  push(speed: number) {
    const end = Math.round((this.angle + speed * LOSE) / this.#step) * this.#step;
    this.#to = undefined;
    this.speed = (end - this.angle) / LOSE;
  }
  /** Turns the shorter way round until this side is in front. */
  face(angle: number) {
    const off = angle - this.angle;
    this.#to = this.angle + off - ROUND * Math.round(off / ROUND);
    this.#pull = 6;
  }
  /** Round to the front, at least a quarter turn, starting and ending gently. */
  around() {
    this.#to = ROUND * Math.ceil((this.angle + ROUND / 4) / ROUND);
    this.#pull = 2.2;
  }
  step(dt: number) {
    if (this.held) return;
    if (this.#to === undefined) {
      // Exact at any frame rate, or it would end beside the picture it was aimed at.
      const left = Math.exp(-dt / LOSE);
      this.angle += this.speed * LOSE * (1 - left);
      this.speed *= left;
      if (Math.abs(this.speed) < 0.006) {
        this.angle += this.speed * LOSE;
        this.speed = 0;
      }
      return;
    }
    // A spring that never swings past, exact at any frame rate.
    const pull = this.#pull;
    const off = this.angle - this.#to;
    const b = this.speed + pull * off;
    const fade = Math.exp(-pull * dt);
    this.angle = this.#to + (off + b * dt) * fade;
    this.speed = (this.speed - pull * b * dt) * fade;
    if (Math.abs(off) > 0.002 || Math.abs(this.speed) > 0.01) return;
    [this.angle, this.speed, this.#to] = [this.#to, 0, undefined];
  }
  get still() {
    return !this.held && !this.speed && this.#to === undefined;
  }
}
