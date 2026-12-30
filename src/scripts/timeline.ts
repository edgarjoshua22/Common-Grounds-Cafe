/** The home page as one line, measured in screens of scrolling: one latte, from the bean to the table. */
export const SCENES = {
  bean: [0, 1.1],
  grind: [1.1, 3.7],
  land: [3.7, 4.4],
  near: [4.4, 5.4],
  fill: [5.4, 6.4],
  cut: [6.4, 6.8],
  pour: [6.8, 8.3],
  served: [8.3, 9.6],
  swap: [9.6, 10.2],
  branches: [10.2, 12],
  quiet: [12, 12.6],
} as const;
export type Scene = keyof typeof SCENES;
export const LENGTH = SCENES.quiet[1];

export const between = (n: number) => Math.min(1, Math.max(0, n));
export const soft = (n: number) => n * n * (3 - 2 * n);
/** How far through a scene, 0 to 1. */
export const through = (p: number, scene: Scene) => {
  const [a, b] = SCENES[scene];
  return between((p - a) / (b - a));
};

/** Which branch is in front, 0 to 2, with turns in between. It lingers on each, but never stands still under a moving hand. */
export function front(p: number) {
  const [a, b] = SCENES.branches;
  const q = ((p - a) / (b - a)) * 2.4 - 0.2;
  if (q <= 0) return Math.max(q * 0.5, -0.1);
  if (q >= 2) return Math.min(2 + (q - 2) * 0.5, 2.1);
  const whole = Math.floor(q);
  return whole + (soft(q - whole) * 2 + (q - whole)) / 3;
}
/** With the nearest branch square in front, for the still poses. */
function rest(p: number) {
  const [a, b] = SCENES.branches;
  if (p < a || p >= b) return p;
  return a + ((Math.min(2, Math.max(0, Math.round(front(p)))) + 0.2) / 2.4) * (b - a);
}

/** One line for each step, and where Order leads while it is up. */
export const LINES: { from: number; to: number; text: string; href?: string }[] = [
  { from: -1, to: 0.95, text: "Pouring moments" },
  { from: 1.35, to: 2.55, text: "It starts with our own blend." },
  { from: 2.7, to: 3.38, text: "Packed tight, so the water takes its time." },
  { from: 5.35, to: 6.45, text: "Half a minute, and it’s espresso." },
  { from: 6.95, to: 7.85, text: "Milk goes in last, by hand." },
  {
    from: 7.95,
    to: 8.6,
    text: "That’s a Common Latte.",
    href: "/menu?add=common-latte&size=hot",
  },
  {
    from: 8.95,
    to: 9.75,
    text: "Better with a croissant.",
    href: "/menu?add=croissant&size=regular",
  },
  { from: 10.15, to: 10.65, text: "Next, maybe Maginhawa.", href: "/menu?branch=maginhawa" },
  { from: 10.8, to: 11.4, text: "Or BGC, after dark.", href: "/menu?branch=bgc" },
  { from: 11.55, to: 12.05, text: "Or Tagaytay, at sunrise.", href: "/menu?branch=tagaytay" },
];
/** The poses shown one after the other when somebody asked for less movement: the middle of each line. */
export function pose(p: number) {
  if (p >= SCENES.quiet[0]) return LENGTH;
  const near = LINES.reduce((a, b) => (Math.abs(mid(b) - p) < Math.abs(mid(a) - p) ? b : a));
  return near.from < 0 ? 0 : rest(mid(near));
}
const mid = (l: { from: number; to: number }) => (Math.max(0, l.from) + l.to) / 2;
