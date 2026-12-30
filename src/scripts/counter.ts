import cups from "../data/cups.json";
import { cupOf, depthOf, FRAMES, frameOf, look, STAGE } from "../data/stage.ts";
import { Between, inOrder } from "./between.ts";
import { byHand } from "./hand.ts";
import { Spinner } from "./spinner.ts";

type Item = {
  id: string;
  name: string;
  note?: string;
  contains: string[];
  sizes: { id: string; label: string; price: number }[];
  out: boolean;
};
type Cup = "hot" | "iced";

const box = document.querySelector<HTMLElement>(".counter")!;
const grip = box.querySelector<HTMLElement>(".grip")!;
const canvas = box.querySelector("canvas")!;
const ctx = canvas.getContext("2d")!;
const part = <T extends HTMLElement>(name: string) => box.querySelector<T>(`[data-${name}]`)!;
const main = part<HTMLButtonElement>("main");
const cupLabel = part("cup");
const input = cupLabel.querySelector("input")!;
const names = [...box.querySelectorAll<HTMLButtonElement>("[data-pick]")];
const catalogue: Item[] = JSON.parse(
  document.querySelector<HTMLElement>("#order-form")!.dataset.catalogue!,
);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const [W, H] = [canvas.width, canvas.height];

const spin = new Spinner(FRAMES);
/** Every fourth picture is enough to turn it; the rest make it sharper. */
const FIRST = inOrder(FRAMES, 4);
/** With every second one a thin handle turns without a ghost beside it. */
const CLEAN = inOrder(FRAMES, 2);
/** What was asked for last, then what may be asked for next. */
let wanted: string[] = [];
/** Everything that can be asked for. */
const LOOKS = [
  ...new Set(
    names.flatMap((n) => {
      const id = n.dataset.pick!;
      return catalogue.find((i) => i.id === id)!.sizes.map((z) => look(id, z.id));
    }),
  ),
];
/** The side it is first seen from: the front, or on a tub the side with the name. */
const HALF = FRAMES / 2;
const faceOf = (cup?: Cup) => (cup === "hot" && input.value.trim() ? HALF : 0);
/** Enough to turn the one in front, one picture of everything, enough to turn the next ones, and
 * only then the pictures that make it sharper. */
function* plan(): Iterable<[string, number[]]> {
  const [front, ...beside] = wanted;
  yield [front, [faceOf(cupIn(front)), ...FIRST]];
  for (const name of LOOKS) yield [name, [faceOf(cupIn(name))]];
  yield [front, CLEAN];
  for (const name of beside) yield [name, FIRST];
  yield [front, inOrder(FRAMES)];
  for (const name of LOOKS) yield [name, FIRST];
}
const cupIn = (name: string) => (["hot", "iced"] as const).find((c) => name.endsWith(`-${c}`));
const turning = new Between(W, H, plan, () => wake());
const spot = () => (spin.angle / (2 * Math.PI)) * FRAMES;
let item: Item;
let size: string;
let [then, raf] = [0, 0];

// ---- the one in front, the one it takes the place of, and the one that is still on its way
/** still: the picture it stands on until enough of them are there to turn it. */
type Shown = { name: string; cup?: Cup; big: number; still?: number };
let now: Shown | undefined;
let old: Shown | undefined;
let next: Shown | undefined;
/** What to do once the next one is in front and can turn. */
let arrived: (() => void) | undefined;
/** How far the new one has taken the place of the old, 0 to 1. */
let come = 1;
function bring() {
  if (!next) return;
  const still = faceOf(next.cup);
  turning.prepare(next.name, still, 0);
  if (!turning.ready(next.name, [still])) return;
  next.still = still;
  old = now;
  come = now ? 0 : 1;
  [now, next] = [next, undefined];
  turning.only([now.name, old?.name ?? now.name]);
  write();
}
/** It stood still while its pictures came in; from here on it can be turned. */
function loosen() {
  if (now?.still === undefined || old || !turning.ready(now.name, FIRST)) return;
  // A hand need not wait for it to look its best.
  if (!spin.held && turning.arrived(now.name, CLEAN) < CLEAN.length) return;
  spin.angle = (now.still / FRAMES) * 2 * Math.PI;
  now.still = undefined;
  arrived?.();
  arrived = undefined;
  // The name was being typed meanwhile.
  if (document.activeElement === input) toName();
}

// ---- the name, written on the cup
const ink = document.createElement("canvas");
[ink.width, ink.height] = [1200, 200];
const pen = ink.getContext("2d")!;
/** How far round the cup the writing goes, and its height there. */
const WIDE = { hot: 1.55, iced: 1.75 };
const COLOUR = { hot: "#1f5a34", iced: "#0d0d0d" };
/** The side with the name on it: under the logo on a tub, behind it on a cup. */
const SIDE = { hot: Math.PI, iced: 0 };
function write() {
  pen.clearRect(0, 0, ink.width, ink.height);
  const text = input.value.trim();
  const cup = now?.cup;
  if (!text || !cup) return;
  pen.font = "640 124px Archivo, sans-serif";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillStyle = item.id === "americano" && cup === "iced" ? "#efe6d2" : COLOUR[cup];
  const wide = pen.measureText(text).width;
  const s = Math.min(1, (ink.width - 20) / wide);
  pen.setTransform(s, 0, 0, s, ink.width / 2, ink.height / 2);
  pen.fillText(text, 0, 0);
  pen.resetTransform();
}
/** The writing follows the wall of the cup, one narrow strip after the other. */
function drawName(cup: Cup, angle: number) {
  const edge = cups[cup] as number[][][];
  const middle = angle + SIDE[cup];
  const from = Math.atan2(Math.sin(middle), Math.cos(middle));
  const at = (a: number) => {
    // The wall was measured every 5 degrees, from its left side to its right.
    const i = Math.min(edge.length - 1.001, Math.max(0, (a / Math.PI + 0.5) * (edge.length - 1)));
    const [l, t] = [Math.floor(i), i % 1];
    return [0, 1].map((e) => [0, 1].map((c) => edge[l][e][c] * (1 - t) + edge[l + 1][e][c] * t));
  };
  const strips = 48;
  // Dark ink takes on the shade of the cup; light ink lies on top.
  ctx.globalCompositeOperation =
    item.id === "americano" && cup === "iced" ? "source-atop" : "multiply";
  for (let i = 0; i < strips; i++) {
    const a = from + (i / strips - 0.5) * WIDE[cup];
    const b = a + WIDE[cup] / strips;
    if (a < -1.45 || b > 1.45) continue;
    const [[x0, y0], [, y1]] = at(a);
    const [[x2, y2]] = at(b);
    const sw = ink.width / strips;
    ctx.save();
    ctx.transform(
      ((x2 - x0) * W) / sw,
      ((y2 - y0) * H) / sw,
      0,
      ((y1 - y0) * H) / ink.height,
      x0 * W,
      y0 * H,
    );
    // A hair wider than the strip, so no light shows between two.
    ctx.drawImage(ink, i * sw, 0, sw, ink.height, 0, 0, sw * 1.04, ink.height);
    ctx.restore();
  }
  ctx.globalCompositeOperation = "source-over";
}

// ---- drawing
function draw(s: Shown, alpha: number) {
  const at = s.still ?? spot();
  const img = turning.picture(s.name, at);
  if (!img) return false;
  ctx.save();
  ctx.globalAlpha = alpha;
  // Bigger or smaller, it stands on the same spot.
  ctx.translate(W / 2, cups.floor * H);
  ctx.scale(s.big, s.big);
  ctx.translate(-W / 2, -cups.floor * H);
  ctx.drawImage(img.img, 0, 0, W, H);
  if (s.cup && s === now) drawName(s.cup, (at / FRAMES) * 2 * Math.PI);
  ctx.restore();
  return true;
}
function tick(time: number) {
  raf = 0;
  const dt = then ? Math.min(0.05, (time - then) / 1000) : 0.008;
  then = time;
  spin.step(dt);
  turning.settle();
  bring();
  if (now) {
    const speed = now.still === undefined ? (spin.speed / (2 * Math.PI)) * FRAMES : 0;
    turning.prepare(now.name, now.still ?? spot(), speed);
    come = calm.matches ? 1 : Math.min(1, come + Math.min(dt, 0.02) / 0.35);
    ctx.clearRect(0, 0, W, H);
    const shown = come * come * (3 - 2 * come);
    if (old && come < 1) draw(old, 1 - shown);
    if (draw(now, shown)) grip.dataset.live = "";
  }
  if (come === 1 && old) {
    old = undefined;
    turning.only([now!.name, next?.name ?? now!.name]);
  }
  loosen();
  if (!spin.still || come < 1) wake();
  else then = 0;
}
function wake() {
  raf ||= requestAnimationFrame(tick);
}

// ---- choosing
for (const it of LOOKS)
  turning.add(it, {
    count: FRAMES,
    round: true,
    size: [W, H],
    hold: 4,
    src: (k) => frameOf(it, k),
    motion: { kind: "depth", src: depthOf(it), across: 12, down: 8, tile: [180, 210] },
  });
/** Grande and venti are the same cup in two sizes. */
const GRANDE = 0.9;
function show() {
  const name = look(item.id, size);
  const cup = cupOf(item.id, size);
  const big = cup === "iced" && size !== "iced-venti" ? GRANDE : 1;
  const front = next ?? now;
  if (front?.name !== name || front.big !== big) {
    arrived = undefined;
    next = { name, cup, big };
    // After this one: its other cup, then what stands beside it in the list.
    const at = names.findIndex((n) => n.dataset.pick === item.id);
    const near = [at + 1, at - 1].flatMap((i) => names[i]?.dataset.pick ?? []);
    const other = item.sizes.map((z) => look(item.id, z.id));
    const beside = near.map((id) => {
      const sizes = catalogue.find((i) => i.id === id)!.sizes;
      return look(id, (sizes.find((z) => z.id === size) ?? sizes[0]).id);
    });
    wanted = [...new Set([name, ...other, ...beside])];
    turning.fetchMore();
  }
  const chosen = item.sizes.find((z) => z.id === size)!;
  box.style.setProperty("--tint", STAGE[item.id]);
  part("name").textContent = item.name;
  part("note").textContent = item.note ?? "";
  part("contains").textContent = item.contains.length ? `Contains ${item.contains.join(", ")}` : "";
  part("sizes").replaceChildren(
    ...(item.sizes.length > 1 ? item.sizes : []).map((z) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = z.label;
      b.dataset.way = z.id;
      b.setAttribute("aria-pressed", String(z.id === size));
      return b;
    }),
  );
  cupLabel.hidden = !cup;
  main.dataset.add = item.id;
  main.dataset.size = size;
  main.disabled = item.out;
  main.querySelector("span")!.textContent = item.out ? "Sold out today" : "Add";
  main.querySelector("b")!.textContent = item.out ? "" : `₱${chosen.price}`;
  for (const n of names) n.setAttribute("aria-pressed", String(n.dataset.pick === item.id));
  wake();
}
function pick(id: string, wanted?: string | null) {
  item = catalogue.find((i) => i.id === id)!;
  // Somebody after an iced one most likely wants the next one iced too.
  const same = (z: string) => item.sizes.some((s) => s.id === z);
  size = wanted && same(wanted) ? wanted : size && same(size) ? size : item.sizes[0].id;
  show();
}
part("sizes").addEventListener("click", (e) => {
  const way = (e.target as HTMLElement).dataset.way;
  if (!way) return;
  const was = (next ?? now)?.cup;
  size = way;
  show();
  // The other cup has the name on another side.
  if (input.value.trim() && cupOf(item.id, size) !== was) whenHere(toName);
  box.querySelector<HTMLElement>(`[data-way="${way}"]`)?.focus();
});
for (const n of names)
  n.addEventListener("click", () => {
    if (n.dataset.pick === item.id) return;
    pick(n.dataset.pick!);
    n.scrollIntoView({
      inline: "center",
      block: "nearest",
      behavior: calm.matches ? "instant" : "smooth",
    });
    // It comes in turning, and slows down.
    if (!calm.matches) whenHere(() => spin.held || spin.around());
  });

function whenHere(go: () => void) {
  if (next || now?.still !== undefined) arrived = go;
  else go();
}
byHand(grip, spin, () => grip.clientWidth * 0.27, wake);

const toName = () => {
  if (!now?.cup) return;
  spin.face(-SIDE[now.cup]);
  if (calm.matches) spin.step(9);
  wake();
};
input.value = sessionStorage.getItem("cupName") ?? "";
input.addEventListener("focus", toName);
input.addEventListener("input", () => {
  sessionStorage.setItem("cupName", input.value);
  write();
  toName();
});
input.addEventListener("keydown", (e) => {
  // The form is further down; Enter here only closes the keyboard.
  if (e.key !== "Enter") return;
  e.preventDefault();
  input.blur();
});

const asked = new URL(location.href).searchParams;
const start = names.some((n) => n.dataset.pick === asked.get("add"));
pick(start ? asked.get("add")! : names[0].dataset.pick!, asked.get("size"));
if (!calm.matches) whenHere(() => spin.held || spin.around());
document.documentElement.dataset.counter = "";
document.fonts.load("640 124px Archivo").then(() => {
  write();
  wake();
});
