/** The things on the order page that can be turned round, in order, each with the colour of its light. */
export const STAGE: Record<string, string> = {
  "common-latte": "#7a4a28",
  americano: "#5c3a26",
  "spanish-latte": "#865a34",
  "caramel-macchiato": "#8a5520",
  "orange-espresso": "#96500f",
  "matcha-latte": "#4c5a24",
  "ichigo-latte": "#86323f",
  croissant: "#8a5524",
  "carrot-cake": "#74502f",
  "strawberry-chocolate-cake": "#7a2f2b",
};
export const FRAMES = 96;
const BAKED = ["croissant", "carrot-cake", "strawberry-chocolate-cake"];
/** Which cup it comes in, or none on a plate. */
export const cupOf = (id: string, size: string): "hot" | "iced" | undefined =>
  BAKED.includes(id) ? undefined : size === "hot" ? "hot" : "iced";
export const look = (id: string, size: string) =>
  [id, cupOf(id, size)].filter(Boolean).join("-");
export const frameOf = (name: string, k: number) =>
  `/solo/${name}-${String(k).padStart(3, "0")}.webp`;
/** How far away every spot is, for all the pictures on one sheet, 12 across. */
export const depthOf = (name: string) => `/solo/${name}-depth.webp`;
