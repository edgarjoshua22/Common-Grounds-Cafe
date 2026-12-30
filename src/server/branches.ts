import branches from "../data/branches.json" with { type: "json" };
import { invalid } from "./input.ts";

export type Branch = (typeof branches)[number];
export { branches };

export function getBranch(id: unknown): Branch {
  const branch = branches.find((entry) => entry.id === id);
  if (!branch) invalid("Choose a listed branch.");
  return branch;
}
