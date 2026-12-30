import bar from "../data/bar.json";
import flow from "../data/flow.json";
import place from "../data/pour.json";
import { Between, inOrder, SHEET } from "./between.ts";
import { nearest, picture } from "./hand.ts";
import { Jug, through as map, type Point, Surface, surfaceFrom, tulipStrokes } from "./latte.ts";
import { between, front, LENGTH, LINES, pose, SCENES, soft, through } from "./timeline.ts";

const box = document.querySelector<HTMLElement>(".story")!;
const stage = box.querySelector<HTMLElement>(".stage")!;
const canvas = box.querySelector("canvas")!;
const ctx = canvas.getContext("2d")!;
const words = [...box.querySelectorAll<HTMLElement>("[data-line]")];
const last = box.querySelector<HTMLElement>(".last")!;
const order = document.querySelector<HTMLAnchorElement>("[data-order]")!;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
/** Been here before in this tab: the pictures are stored and were checked then, so no cup and no asking again. */
const SEEN = "story-seen";
const again = (() => {
  try {
    return sessionStorage.getItem(SEEN) !== null;
  } catch {
    return false;
  }
})();
const three = (k: number) => String(k).padStart(3, "0");

// ---- where the page is, and how the scene follows it
let [w, h, tall] = [0, 0, false];
/** p is what is shown. It is pulled along by the scrolling, so it has some weight. */
let [p, speed, wanted] = [0, 0, 0];
/** A little extra swing when the page is thrown, and the beans dropping in when it opens. */
let [swing, then, raf, opened] = [0, 0, 0, 0];
const scrolled = () => Math.min(LENGTH, Math.max(0, (scrollY - box.offsetTop) / h));

// ---- what moves: any moment of it can be shown, also between two pictures
const SPIN = 72;
const GRIND = 143;
type Moving = { from: number; to: number; count: number; spot: (p: number) => number };
const MOVING: Record<string, Moving> = {
  spin: {
    from: SCENES.bean[0],
    to: SCENES.bean[1],
    count: SPIN,
    spot: (p) => soft(through(p, "bean")) * SPIN,
  },
  grind: {
    from: SCENES.grind[0],
    to: SCENES.land[1],
    count: GRIND,
    spot: (p) => through(p, "grind") * (GRIND - 1),
  },
  near: {
    from: SCENES.land[0],
    to: SCENES.cut[1],
    count: 36,
    spot: (p) => through(p, "near") * 35,
  },
  served: {
    from: SCENES.served[0],
    to: SCENES.swap[1],
    count: 40,
    spot: (p) => through(p, "served") * 39,
  },
  branches: {
    from: SCENES.swap[0],
    to: SCENES.quiet[1],
    count: 144,
    spot: (p) => (front(p) - (1 - soft(through(p, "swap"))) * 0.3) * 48,
  },
};
const away = (r: { from: number; to: number }, at: number) => Math.max(r.from - at, at - r.to, 0);
/** The nearest scene first: a few pictures of each, then the ones in between. */
function* plan(): Iterable<[string, number[]]> {
  const near = Object.entries(MOVING).sort(([, a], [, b]) => away(a, wanted) - away(b, wanted));
  for (const [name, m] of near) yield [name, inOrder(m.count, 8)];
  for (const [name, m] of near) yield [name, inOrder(m.count)];
}
const moving = new Between(1, 1, plan, () => wake());
if (again) moving.cache = "force-cache";
/** The other beans are small: they share one look at the graphics chip's canvas. */
const MOTE = 240;
function setMoving() {
  const side = tall ? "p" : "l";
  const big = w * Math.min(devicePixelRatio, 2) > 900 && !tall ? "l" : "s";
  const add = (
    name: string,
    sheet: keyof typeof flow,
    size: [number, number],
    hold: number,
    src: (k: number) => string,
    from?: string,
  ) =>
    moving.add(name, {
      count: MOVING[from ?? name].count,
      round: sheet === "spin" || sheet === "branches",
      size,
      hold,
      src,
      from,
      motion: { kind: "flow", src: `/flow/${sheet}.webp`, ...flow[sheet] },
    });
  moving.clear(tall ? 1000 : 1800, tall ? 1500 : 1000);
  const spin = (k: number) => `/story/spin-${three(k)}.webp`;
  add("spin", "spin", [720, 720], 8, spin);
  add("mote", "spin", [MOTE, MOTE], 1, spin, "spin");
  add(
    "grind",
    `${side}-grind`,
    tall ? [800, 1400] : [1000, 1000],
    16,
    (k) => `/story/${side}-grind-${three(k)}.webp`,
  );
  add(
    "near",
    `${side}-near`,
    tall ? [900, 1200] : [1500, 938],
    8,
    (k) => `/bar/${side}-near-${three(k)}.webp`,
  );
  add(
    "served",
    `${side}-served`,
    tall ? [1000, 1500] : [1800, 900],
    8,
    (k) => `/story/${side}-served-${three(k)}.webp`,
  );
  add(
    "branches",
    "branches",
    big === "l" ? [1200, 770] : [720, 462],
    16,
    (k) => `/table/${big}-${three(k)}.webp`,
  );
}
/** Gets the pictures around this moment ready, and lets go of what is far behind. */
function prepare() {
  const near = Object.entries(MOVING)
    .filter(([, m]) => away(m, p) < 0.8)
    .sort(([, a], [, b]) => away(a, p) - away(b, p));
  moving.only(near.flatMap(([name]) => (name === "spin" ? ["spin", "mote"] : [name])));
  moving.settle(loading ? 2 : 1);
  for (const [name, m] of near) {
    const pace = ((m.spot(p + 0.01) - m.spot(p - 0.01)) / 0.02) * speed;
    moving.prepare(name, m.spot(p), pace);
    if (name === "spin") moving.prepare("mote", 0, 0);
  }
  moving.fetchMore();
}

// ---- the few that only fade from one to the next, the ones nearest to where you are first
type Reel = {
  from: number;
  to: number;
  todo: number[];
  /** Still to come. */
  left: number;
  got: ImageBitmap[];
  src: (k: number) => string;
};
let reels: Record<string, Reel> = {};
let jugs: ImageBitmap[] = [];
let round = 0;
/** Unpacked for good: a plain picture may be unpacked again just when it is drawn. */
async function open(src: string) {
  if (again)
    try {
      return await createImageBitmap(await (await fetch(src, { cache: "force-cache" })).blob());
    } catch {
      // The usual way, then.
    }
  const img = await picture(src);
  return img && createImageBitmap(img);
}
function reel(from: number, to: number, ks: number[], src: Reel["src"]): Reel {
  const todo = [8, 4, 2, 1].flatMap((gap) => ks.filter((_, i) => i % gap === 0));
  return { from, to, todo: [...new Set(todo)], left: ks.length, got: [], src };
}
const upTo = (n: number) => [...Array(n).keys()];
function setReels() {
  const side = tall ? "p" : "l";
  const S = SCENES;
  const of = (name: string) => (k: number) => `/bar/${side}-${name}-${three(k)}.webp`;
  reels = {
    haze: reel(...S.bean, upTo(36), (k) => `/story/haze-${three(k)}.webp`),
    still: reel(...S.fill, upTo(12), of("still")),
    flow: reel(...S.fill, upTo(12), of("flow")),
  };
  round++;
  for (let i = 0; i < 2; i++) fetchNext(round);
  setMoving();
}
let resting = 0;
async function fetchNext(mine: number) {
  let [best, cost] = [undefined as Reel | undefined, Number.POSITIVE_INFINITY];
  for (const r of Object.values(reels)) {
    if (!r.todo.length) continue;
    const c = away(r, wanted);
    if (c < cost) [best, cost] = [r, c];
  }
  if (!best) {
    resting++;
    return;
  }
  const k = best.todo.shift()!;
  const img = await open(best.src(k));
  if (mine !== round) return;
  best.left--;
  if (img) best.got[k] = img;
  wake();
  fetchNext(mine);
}

// ---- the milk: poured once out of sight, then played forwards and backwards by the page
const flat: Point[] = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];
const corners = place.surface as unknown as Point[];
const back = surfaceFrom(flat, corners);
const glass = document.createElement("canvas");
type Moment = { lip: Point; lean: number; stream: number };
const moments: Moment[] = [];
let milk: Surface | undefined;
let finished: HTMLImageElement | undefined;
let cup: HTMLImageElement | undefined;
let [asked, poured] = [false, false];
async function setMilk() {
  if (asked) return;
  asked = true;
  cup = await picture("/cup/l-000.webp");
  const white = await picture("/pour/cup-milk.webp");
  jugs = (await Promise.all(upTo(6).map((i) => open(`/pour/jug-${i}.webp`)))).filter((x) => !!x);
  try {
    if (!cup || !white || jugs.length < 6) throw new Error("no cup");
    glass.width = glass.height = cup.naturalWidth;
    const s = new Surface(glass, [cup, white], surfaceFrom(corners, flat));
    const jug = new Jug([2.6, 2.4]);
    jug.strokes = tulipStrokes();
    // A few steps at a time, so the page keeps moving meanwhile.
    for (let n = 0; !jug.idle; n++) {
      const drop = jug.step();
      if (drop) s.add(drop);
      if (n % 9 === 0) {
        s.keep();
        moments.push({ lip: jug.lip, lean: jug.lean, stream: jug.stream });
      }
      if (n % 9 === 8) await new Promise(requestAnimationFrame);
    }
    milk = s;
  } catch {
    finished = await picture("/cup/done.webp");
  }
  poured = true;
  wake();
}

// ---- drawing
type Colour = readonly [number, number, number];
const WARM: Colour = [122, 74, 40];
const DAYS: Colour[] = [
  [168, 103, 47],
  [28, 48, 104],
  [154, 90, 92],
];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const focus = (): Point => (tall ? [w * 0.5, h * 0.46] : [w * 0.6, h * 0.52]);
/** The side of the square that the bean, the handle and the cup are pictured in. */
const beanSize = () => (tall ? w * 1.5 : h * 1.02);
const cupSize = () => (tall ? Math.min(w * 1.5, h * 0.8) : Math.min(h * 1.02, w * 0.7));

function glow([r, g, b]: Colour, light: number) {
  const [x, y] = focus();
  const g2 = ctx.createRadialGradient(x, y, 0, x, y, tall ? w * 0.95 : w * 0.5);
  g2.addColorStop(0, `rgb(${r} ${g} ${b} / ${0.9 * light})`);
  g2.addColorStop(0.5, `rgb(${r} ${g} ${b} / ${0.38 * light})`);
  g2.addColorStop(1, `rgb(${r} ${g} ${b} / 0)`);
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, h);
}
/** One light in the room. It is always on, only its strength and colour follow the story. */
function room() {
  const t = front(p);
  const i = Math.min(1, Math.max(0, Math.floor(t)));
  const day = [0, 1, 2].map((c) => mix(DAYS[i][c], DAYS[i + 1][c], between(t - i)));
  const late = through(p, "swap");
  const now = day.map((c, k) => Math.round(mix(WARM[k], c, late))) as unknown as Colour;
  const steel = through(p, "near") * (1 - through(p, "cut"));
  const opening = 0.45 + 0.35 * through(p, "grind");
  glow(now, (p < SCENES.cut[0] ? opening : 0.95) * (1 - steel) * (1 - through(p, "quiet") * 0.6));
}
const frame = (name: string, want: number, count: number, round = false) => {
  const k = nearest(reels[name].got, Math.round(want), count, round);
  return k === undefined ? undefined : reels[name].got[k];
};
type Part = NonNullable<ReturnType<Between["picture"]>>;
const put = (c: Part, x: number, y: number, wide: number, high: number) =>
  ctx.drawImage(c.img, c.x, c.y, c.w, c.h, x, y, wide, high);

/** The other beans: where across, how near, how they lie, and how fast they pass. */
const OTHERS = [
  [-0.62, 0.42, 5, 0.1],
  [0.5, 0.5, 14, 0.42],
  [0.78, 0.3, 27, 0.78],
  [-0.3, 0.26, 20, 0.66],
  [-0.92, 0.6, 31, 0.86],
  [0.24, 0.22, 9, 0.02],
  [1.02, 0.7, 2, 0.2],
  [-0.46, 1.5, 17, 0.52],
  [0.66, 1.9, 24, 0.98],
  [-0.12, 0.3, 11, 0.9],
  [0.4, 0.34, 33, 0.7],
  [-0.76, 0.28, 22, 0.36],
] as const;
/** The bean alone was pictured in the middle of the square. */
const CLOSE = 0.4;
/** Every bean of this moment, taken off the graphics chip in one go. */
const tray = document.createElement("canvas");
const trayCtx = tray.getContext("2d")!;
const lifted = (c: Part | undefined) =>
  c && (c.img instanceof ImageBitmap ? c : { ...c, img: tray as CanvasImageSource });
function beans() {
  const t = through(p, "bean");
  const after = between((p - SCENES.grind[0]) / 0.5);
  if (after === 1) return;
  const [fx, fy] = focus();
  const drop = 1 - (1 - opened) ** 3;
  const g = beanSize() * CLOSE;
  const [tw, th] = tall ? [1000, 1500] : [1800, 1000];
  if (tray.width !== tw || tray.height !== th) [tray.width, tray.height] = [tw, th];
  const main =
    p < SCENES.grind[0] ? lifted(moving.picture("spin", soft(t) * SPIN + swing * 10)) : undefined;
  // The rest go beside and below it.
  const free = upTo(Math.floor(tw / MOTE) * Math.floor(th / MOTE))
    .map((i) => [(i % Math.floor(tw / MOTE)) * MOTE, Math.floor(i / Math.floor(tw / MOTE)) * MOTE])
    .filter(([x, y]) => x >= 720 || y >= 720);
  const turned = OTHERS.map(([, near, k]) => (k + p * 26 * (1.4 - near * 0.4)) * 2);
  const small = OTHERS.map(([, near], i) => {
    if (near > 1) return undefined;
    const [cx, cy] = free.shift()!;
    return lifted(moving.picture("mote", turned[i], cx, cy));
  });
  const chip = moving.surface;
  if (chip) {
    trayCtx.globalCompositeOperation = "copy";
    trayCtx.drawImage(chip, 0, 0);
  }
  for (const [i, [x, near, , y]] of OTHERS.entries()) {
    // They pass upwards as you fall, the near ones faster.
    const high = 1.5 + near * 0.6;
    const at = y * high - p * (0.5 + near * 0.55) - swing * near * 0.35;
    const wrapped = ((at % high) + high) % high;
    const size = g * near * 0.9;
    const cx = fx + x * (tall ? w * 0.62 : h * 0.72);
    const cy = (wrapped - near * 0.3) * h - (1 - drop) * h * (0.6 + near);
    ctx.globalAlpha = (1 - after) * (near > 1 ? 0.7 : Math.min(1, 0.35 + near));
    const bean = small[i];
    if (bean) put(bean, cx - size / 2, cy - size / 2, size, size);
    if (near <= 1) continue;
    // Very near things are out of focus, so these two may simply fade over.
    const at2 = turned[i] / 2;
    const full = ctx.globalAlpha;
    for (const [k, a] of [
      [Math.floor(at2), 1],
      [Math.floor(at2) + 1, at2 % 1],
    ]) {
      const img = frame("haze", k % 36, 36, true);
      ctx.globalAlpha = full * a;
      if (img) ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
    }
  }
  ctx.globalAlpha = 1;
  if (!main) return;
  const size = g * mix(tall ? 1.75 : 1.9, 1, soft(t));
  put(main, fx - size / 2, fy - size / 2 - (1 - drop) * h * 0.9, size, size);
}

/** Where the right handle sits in the picture of the whole machine, and how wide 8 cm is there. */
const LAND = { l: [0.77583, 0.46333, 0.05759], p: [0.64343, 0.47669, 0.07805] } as const;
/** The same 8 cm in the last picture of the loose handle, as a share of its square. */
const LOOSE = 0.2485;
function handle() {
  if (p < SCENES.grind[0] || p >= SCENES.land[1]) return;
  const img = moving.picture("grind", MOVING.grind.spot(p));
  if (!img) return;
  let [x, y] = focus();
  let size = beanSize();
  const t = soft(through(p, "land"));
  if (t > 0) {
    const [ix, iy, s, iw, ih] = whole(0);
    const [lx, ly, wide] = LAND[tall ? "p" : "l"];
    const to = (wide * iw * s) / LOOSE;
    size = size ** (1 - t) * to ** t;
    [x, y] = [mix(x, ix + lx * iw * s, t), mix(y, iy + ly * ih * s, t)];
  }
  // The picture's middle square is what counts; the rest is only more room around it.
  const across = tall ? size : (size * img.w) / img.h;
  const high = (across * img.h) / img.w;
  ctx.globalAlpha = 1 - soft(between((through(p, "land") - 0.8) / 0.2));
  put(img, x - across / 2, y - high / 2, across, high);
  ctx.globalAlpha = 1;
}
/** Where the machine's picture goes: all of it from afar, then it fills the screen. */
function whole(near: number) {
  const [iw, ih] = tall ? [900, 1200] : [1500, 938];
  const cover = Math.max(w / iw, h / ih);
  const s = mix(tall ? (w * 1.22) / iw : cover, cover, soft(between(near * 1.6)));
  return [(w - iw * s) / 2, (h - ih * s) / 2 + (tall ? h * 0.04 * (1 - near) : 0), s, iw, ih];
}

/** How much of the way down has coffee in it. It only runs while the page moves. */
let [head, tail] = [0, 0];
function machine() {
  const cut = through(p, "cut");
  if (cut === 1 || p <= SCENES.land[0]) return;
  const near = through(p, "near");
  const side = tall ? "p" : "l";
  const img = moving.picture("near", near * 35);
  if (!img) return;
  let [x, y, s, iw, ih] = whole(near);
  if (cut > 0) {
    const [rx, ry, wide] = tall ? [0.49, 0.5, 0.33] : [0.637, 0.605, 0.234];
    const [fx, fy] = focus();
    const size = cupSize();
    const s2 = (0.494 * size) / (wide * iw);
    const t = soft(cut);
    const [x2, y2] = [fx - rx * iw * s2, fy - 0.02 * size - ry * ih * s2];
    [s, x, y] = [mix(s, s2, t), mix(x, x2, t), mix(y, y2, t)];
  }
  ctx.save();
  ctx.globalAlpha =
    soft(between(through(p, "land") * 1.3)) * (1 - soft(between((cut - 0.45) / 0.5)));
  ctx.translate(x, y);
  ctx.scale(s, s);
  put(img, 0, 0, iw, ih);
  const fill = through(p, "fill");
  if (near === 1 && fill > 0) {
    const { crop, spout, cup, steps } = bar[side];
    const [cx, cy] = [crop[0] * iw, crop[1] * ih];
    const [cw, ch] = [(crop[2] - crop[0]) * iw, (crop[3] - crop[1]) * ih];
    const whole = ctx.globalAlpha;
    const two = (name: string) => {
      const want = fill * (steps - 1);
      const k = Math.min(steps - 2, Math.floor(want));
      for (const [n, a] of [
        [k, 1],
        [k + 1, want - k],
      ]) {
        const pic = frame(name, n, steps);
        if (!pic || a <= 0) continue;
        ctx.globalAlpha = whole * a;
        ctx.drawImage(pic, cx, cy, cw, ch);
      }
      ctx.globalAlpha = whole;
    };
    two("still");
    if (head > tail) {
      const down = (t: number) => mix(spout, cup, t) * ih;
      const top = tail > 0 ? down(tail) : cy;
      ctx.beginPath();
      ctx.rect(cx, top, cw, (head < 1 ? down(head) : cy + ch) - top);
      ctx.clip();
      two("flow");
    }
  }
  ctx.restore();
  // The words need some dark behind them when steel fills the screen.
  const dark = between(near * 1.5 - 0.5) * (1 - cut);
  if (!dark) return;
  const shade = tall
    ? ctx.createLinearGradient(0, h, 0, h * 0.56)
    : ctx.createLinearGradient(0, 0, w * 0.62, 0);
  shade.addColorStop(0, `rgb(16 12 9 / ${0.92 * dark})`);
  shade.addColorStop(0.55, `rgb(16 12 9 / ${0.62 * dark})`);
  shade.addColorStop(1, "rgb(16 12 9 / 0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  const top = ctx.createLinearGradient(0, 0, 0, 130);
  top.addColorStop(0, `rgb(16 12 9 / ${0.85 * dark})`);
  top.addColorStop(1, "rgb(16 12 9 / 0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, w, 130);
}

/** The cup's shadow runs off its picture, so the picture's edges are let go softly. */
const cupCanvas = document.createElement("canvas");
const cupCtx = cupCanvas.getContext("2d")!;
function feather(img: CanvasImageSource) {
  const n = 1000;
  if (cupCanvas.width !== n) cupCanvas.width = cupCanvas.height = n;
  cupCtx.globalCompositeOperation = "source-over";
  cupCtx.clearRect(0, 0, n, n);
  cupCtx.drawImage(img, 0, 0, n, n);
  cupCtx.globalCompositeOperation = "destination-out";
  for (const [x0, y0, x1, y1] of [
    [n, 0, n * 0.84, 0],
    [0, n, 0, n * 0.77],
  ]) {
    const edge = cupCtx.createLinearGradient(x0, y0, x1, y1);
    edge.addColorStop(0, "#000");
    edge.addColorStop(1, "transparent");
    cupCtx.fillStyle = edge;
    cupCtx.fillRect(0, 0, n, n);
  }
  return cupCanvas;
}

function latte() {
  const cut = through(p, "cut");
  const gone = between(through(p, "served") / 0.22);
  if (cut < 0.4 || gone === 1) return;
  const size = cupSize();
  const [fx, fy] = focus();
  const [x, y] = [fx - size / 2, fy - size / 2];
  const lit = soft(between((cut - 0.4) / 0.4));
  ctx.globalAlpha = lit;
  const t = through(p, "pour");
  if (!milk) {
    const pic = t > 0.5 && finished ? finished : cup;
    if (pic) ctx.drawImage(feather(pic), x, y, size, size);
    ctx.globalAlpha = 1;
    return;
  }
  const n = t * (moments.length - 1);
  const [one, two] = [moments[Math.floor(n)], moments[Math.ceil(n)]];
  const on = n % 1;
  const jug: Moment = {
    lip: [mix(one.lip[0], two.lip[0], on), mix(one.lip[1], two.lip[1], on)],
    lean: mix(one.lean, two.lean, on),
    stream: mix(one.stream, two.stream, on),
  };
  milk.draw(
    [jug.lip[0] + 0.25, jug.lip[1] - 0.1, Math.min(1, jug.lean + 0.2) * (t < 1 ? 1 : 0)],
    0,
    n,
  );
  ctx.drawImage(feather(glass), x, y, size, size);
  if (t > 0 && t < 1) {
    const [lx, ly] = map(back, jug.lip);
    const high = 0.1;
    if (jug.stream > 0.05) {
      const [cx, top] = [x + lx * size, y + (ly - high) * size - size * 0.004];
      const end = mix(top, y + ly * size, jug.stream);
      const u = size / 1000;
      const side = ctx.createLinearGradient(cx - 9 * u, 0, cx + 9 * u, 0);
      for (const [at, c] of [
        [0, "#d9cbb6"],
        [0.35, "#fffaf0"],
        [0.7, "#f6ecdc"],
        [1, "#cdbda6"],
      ] as const)
        side.addColorStop(at, c);
      ctx.fillStyle = side;
      ctx.beginPath();
      ctx.moveTo(cx - 9 * u, top);
      ctx.bezierCurveTo(cx - 6 * u, top + 30 * u, cx - 6 * u, end - 25 * u, cx - 9 * u, end);
      ctx.quadraticCurveTo(cx, end + 7 * u, cx + 9 * u, end);
      ctx.bezierCurveTo(cx + 6 * u, end - 25 * u, cx + 6 * u, top + 30 * u, cx + 9 * u, top);
      ctx.fill();
    }
    const [jx, jy] = [x + (lx - place.lip[0]) * size, y + (ly - high - place.lip[1]) * size];
    const at = between(jug.lean) * 5;
    const low = Math.floor(at);
    ctx.drawImage(jugs[low], jx, jy, size, size);
    if (at > low) {
      ctx.globalAlpha = lit * (at - low);
      ctx.drawImage(jugs[low + 1], jx, jy, size, size);
    }
  }
  ctx.globalAlpha = 1;
}

/** Width of the last serving picture's board and of the branches' board, and where their middles are. */
const TABLE = { wide: 0.7656, x: 0.4994, y: 0.5633 };
const PLATE = { wide: 1032 / 1200, y: 482 / 770, high: 770 / 1200 };
const boardSize = () => (tall ? w * 1.1 : Math.min(w * 0.57, h * 1.05));
function served() {
  const t = through(p, "served");
  const swap = through(p, "swap");
  if (t === 0 || swap === 1) return;
  const img = moving.picture("served", t * 39);
  if (!img) return;
  const end = boardSize() / TABLE.wide;
  const s = soft(t);
  const size = cupSize() ** (1 - s) * end ** s;
  const [fx, fy] = focus();
  const across = tall ? size : (size * img.w) / img.h;
  const high = (across * img.h) / img.w;
  ctx.globalAlpha = soft(between(t / 0.2)) * (1 - soft(between((swap - 0.35) / 0.65)));
  put(
    img,
    fx - across / 2 - (TABLE.x - 0.5) * size * s,
    fy - high / 2 + (h * 0.07 - (TABLE.y - 0.5) * size) * s,
    across,
    high,
  );
  ctx.globalAlpha = 1;
  if (!tall) return;
  // Up close the table runs under the words and past its own picture.
  const low = ctx.createLinearGradient(0, h * 0.94, 0, h * 0.68);
  const dark = soft(between(t / 0.2)) * (1 - soft(between((t - 0.5) / 0.4)));
  low.addColorStop(0, `rgb(18 13 10 / ${dark})`);
  low.addColorStop(1, "rgb(18 13 10 / 0)");
  ctx.fillStyle = low;
  ctx.fillRect(0, h * 0.68, w, h * 0.32);
}
function branches() {
  const swap = through(p, "swap");
  if (swap === 0) return;
  const img = moving.picture("branches", MOVING.branches.spot(p) + swing * 10);
  if (!img) return;
  const across = boardSize() / PLATE.wide;
  const [fx, fy] = focus();
  ctx.globalAlpha = soft(between(swap / 0.65)) * (1 - soft(between(through(p, "quiet") * 1.6)));
  put(
    img,
    fx - across / 2,
    fy + h * 0.07 - PLATE.y * PLATE.high * across,
    across,
    across * PLATE.high,
  );
  ctx.globalAlpha = 1;
}

function paint() {
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.clearRect(0, 0, w, h);
  room();
  beans();
  machine();
  handle();
  latte();
  served();
  branches();
  let href = "/menu";
  for (const [i, l] of LINES.entries()) {
    const on = p >= l.from && p <= l.to;
    words[i].dataset.on = String(on);
    if (on && l.href) href = l.href;
  }
  last.dataset.on = String(p > SCENES.quiet[0] + 0.25);
  if (order.getAttribute("href") !== href) order.setAttribute("href", href);
}

// ---- the cup that fills while the pictures come in
const cover = box.querySelector<HTMLElement>(".load")!;
const coffee = cover.querySelector<SVGElement>(".coffee")!;
const share = cover.querySelector("p")!;
let loading = true;
let filled = 0;
/** The first time something is drawn the graphics chip has to get ready for it, which holds up a
 * frame. So every kind of moment is drawn once under cover, with the scene it needs. */
const REHEARSAL: [at: number, scene?: string][] = [
  [0.3, "spin"],
  [1.3, "grind"],
  [2.6, "grind"],
  [4.1, "near"],
  [4.9, "near"],
  [5.9, "near"],
  [6.6, "near"],
  [6.85],
  [7],
  [7.2],
  [7.7],
  [8.5, "served"],
  [9.2, "served"],
  [9.9, "branches"],
  [11, "branches"],
];
let [turn, since] = [0, 0];
/** One moment a frame. True once all have been drawn. */
function rehearse(dt: number) {
  if (turn === REHEARSAL.length) return true;
  const [at, scene] = REHEARSAL[turn];
  // The coffee only runs while the page moves.
  [p, speed, opened] = [at, 0.1, 1];
  // Not for ever: one that failed to arrive must not keep the page shut.
  since += dt;
  if (scene && !moving.ready(scene, [SHEET, 0]) && since < 1) return false;
  since = 0;
  turn++;
  return false;
}
const start = performance.now();
function load(dt: number) {
  const scenes = Object.entries(MOVING);
  const some = Object.values(reels);
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
  const have = (down: number) =>
    sum(scenes.map(([name, m]) => moving.arrived(name, inOrder(m.count, down))));
  const all = (down: number) => sum(scenes.map(([, m]) => inOrder(m.count, down).length));
  const extra = sum(some.map((r) => r.todo.length + r.left));
  // Pouring the milk out of sight is work, so it is done under cover too.
  if (moving.arrived("spin", [SHEET, 0]) === 2) setMilk();
  const got = have(1) / all(1);
  const done = got === 1 && !extra && poured;
  const waited = performance.now() - start;
  // On a slow line every scene can move by then; the rest comes in ahead of you.
  const enough = have(8) === all(8) && poured;
  const over = done || (enough && waited > 15000);
  const known = over && rehearse(dt);
  filled += ((done ? 1 : got * 0.98) - filled) * (1 - Math.exp(-dt / 0.12));
  const shown = Math.round(filled * 100);
  coffee.style.setProperty("--full", filled.toFixed(3));
  if (share.textContent !== `${shown}%`) {
    share.textContent = `${shown}%`;
    cover.setAttribute("aria-valuenow", String(shown));
  }
  if ((known && (again || shown === 100 || !done)) || waited > 30000) {
    loading = false;
    // Coming back, the bean is already there: carry on from it.
    const still = box.dataset.back === "top";
    [p, speed, swing, head, tail] = [still ? 0 : wanted, 0, 0, 0, 0];
    opened = still || wanted > 0.2 ? 1 : 0;
    try {
      if (done) sessionStorage.setItem(SEEN, "1");
    } catch {
      // Then the cup fills again next time.
    }
    box.dataset.live = "ready";
  }
}

function tick(now: number) {
  raf = 0;
  const dt = then ? Math.min(0.05, (now - then) / 1000) : 0.008;
  then = now;
  coast(dt);
  wanted = scrolled();
  if (calm.matches) [p, speed] = [pose(wanted), 0];
  else {
    // A spring that never swings back, worked out exactly so the frame rate does not matter.
    const pull = 11;
    const off = p - wanted;
    const b = speed + pull * off;
    const fade = Math.exp(-pull * dt);
    p = wanted + (off + b * dt) * fade;
    speed = (speed - pull * b * dt) * fade;
    if (Math.abs(p - wanted) < 0.0004 && Math.abs(speed) < 0.002) [p, speed] = [wanted, 0];
  }
  if (loading) load(dt);
  if (!loading && moving.has("spin")) opened = calm.matches ? 1 : Math.min(1, opened + dt / 1.5);
  swing += (Math.max(-0.5, Math.min(0.5, speed * 0.16)) - swing) * (1 - Math.exp(-dt / 0.12));
  if (Math.abs(swing) < 0.002 && !speed) swing = 0;
  const fill = through(p, "fill");
  const runs = Math.abs(speed) > 0.03 && fill > 0 && fill < 1;
  if (runs) {
    if (tail > 0) head = tail = 0;
    head = Math.min(1, head + dt / 0.14);
  } else if (head > 0) {
    tail = Math.min(1, tail + dt / 0.16);
    if (tail === 1) head = tail = 0;
  }
  prepare();
  paint();
  const free = resting;
  resting = 0;
  for (let i = 0; i < free; i++) fetchNext(round);
  if (loading || (opened < 1 && moving.has("spin"))) wake();
  if (speed || swing || head || held || throwing) wake();
  else then = 0;
}
function wake() {
  raf ||= requestAnimationFrame(tick);
}

// ---- sideways is the same movement as down
let [held, throwing, x, at] = [false, 0, 0, 0];
const push = (by: number) => scrollBy({ top: by, behavior: "instant" });
const gain = () => (tall ? 1.5 : 1);
stage.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" && e.button) return;
  [held, throwing, x, at] = [true, 0, e.clientX, e.timeStamp];
  if (e.pointerType === "mouse") stage.setPointerCapture(e.pointerId);
});
stage.addEventListener("pointermove", (e) => {
  if (!held) return;
  const by = (x - e.clientX) * gain();
  throwing += (by / Math.max(4, e.timeStamp - at) - throwing) * 0.4;
  [x, at] = [e.clientX, e.timeStamp];
  push(by);
});
for (const kind of ["pointerup", "pointercancel"] as const)
  stage.addEventListener(kind, (e) => {
    if (!held) return;
    held = false;
    if (kind === "pointercancel" || e.timeStamp - at > 80) throwing = 0;
    wake();
  });
/** A sideways throw runs on like a scroll does. */
function coast(dt: number) {
  if (held || !throwing) return;
  push(throwing * dt * 1000);
  throwing *= Math.exp(-dt / 0.3);
  if (Math.abs(throwing) < 0.03) throwing = 0;
}
stage.addEventListener(
  "wheel",
  (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) push(e.deltaX);
  },
  { passive: true },
);
addEventListener("keydown", (e) => {
  const way = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!way || e.altKey || e.ctrlKey || e.metaKey || wanted >= LENGTH) return;
  scrollBy({ top: way * h * 0.6, behavior: calm.matches ? "instant" : "smooth" });
});
addEventListener("scroll", wake, { passive: true });

function size() {
  const was = tall;
  // A phone's bar sliding away is not a new size.
  const [nw, nh] = [stage.clientWidth, stage.clientHeight];
  if (nw === w && nh === h) return;
  [w, h] = [nw, nh];
  tall = h > w;
  const sharp = Math.min(devicePixelRatio, tall ? 2 : 1.5);
  [canvas.width, canvas.height] = [Math.round(w * sharp), Math.round(h * sharp)];
  if (!Object.keys(reels).length || was !== tall) setReels();
  wake();
}
size();
addEventListener("resize", size);
p = wanted = scrolled();
opened = wanted > 0.2 ? 1 : 0;
if (again) box.dataset.back = wanted > 0.2 ? "low" : "top";
box.dataset.live = "loading";
// The name at the top leads here: go back to the start, not through the door again.
document.querySelector(".brand")!.addEventListener("click", (e) => {
  const { ctrlKey, metaKey, shiftKey } = e as MouseEvent;
  if (ctrlKey || metaKey || shiftKey) return;
  e.preventDefault();
  throwing = 0;
  scrollTo({ top: 0, behavior: "instant" });
});
