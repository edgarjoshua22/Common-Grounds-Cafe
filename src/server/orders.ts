import type { DatabaseSync } from "node:sqlite";
import cafe from "../data/cafe.json" with { type: "json" };
import menu from "../data/menu.json" with { type: "json" };
import { getBranch } from "./branches.ts";
import { writeTransaction } from "./db.ts";
import {
  ApiError,
  createCode,
  fields,
  invalid,
  notFound,
  optionalText,
  positiveInt,
  text,
} from "./input.ts";
import {
  checkDate,
  formatTime,
  isOpenDay,
  MINUTE,
  manilaInstant,
  slotMinutes,
  timeMinutes,
} from "./schedule.ts";

const rules = cafe.pickup;
const catalog = new Map(
  menu.sections.flatMap((section) =>
    section.items.map((item) => [item.id, { ...item, section: section.id }] as const),
  ),
);
const extras = new Map(menu.addOns.map(({ id, price }) => [id, price]));
type PricedItem = { id: string; size: string; addOns: string[]; qty: number; unitPrice: number };
export type OrderStatus =
  "awaiting_payment" | "paid" | "preparing" | "ready" | "collected" | "cancelled" | "refund_due";

function priceItem(value: unknown): PricedItem {
  const input = fields(value, ["id", "size", "addOns", "qty"]);
  const id = text(input.id, "item", 80);
  const size = text(input.size, "size", 80);
  const qty = positiveInt(input.qty, "quantity", 99);
  const item = catalog.get(id);
  const variant = item?.sizes.find((entry) => entry.id === size);
  if (!item || !variant) invalid("Choose a listed item and size.");
  const requested = input.addOns === undefined ? [] : input.addOns;
  if (!Array.isArray(requested) || requested.length > menu.addOns.length)
    invalid("Choose listed add-ons.");
  if (requested.length && !menu.addOnSections.includes(item.section))
    invalid("This item has no add-ons.");
  const addOns = requested.map((entry) => text(entry, "add-on", 80));
  if (new Set(addOns).size !== addOns.length) invalid("Choose each add-on once.");
  const addOnPrice = addOns.reduce((sum, id) => {
    const price = extras.get(id);
    if (price === undefined) invalid("Choose listed add-ons.");
    return sum + Math.round(price * 100);
  }, 0);
  return { id, size, addOns, qty, unitPrice: Math.round(variant.price * 100) + addOnPrice };
}

export function soldOutIds(db: DatabaseSync, branchId: string) {
  return new Set(
    db
      .prepare("SELECT id FROM sold_out_items WHERE branch = ?")
      .all(getBranch(branchId).id)
      .map((row) => row.id as string),
  );
}

export function setSoldOut(db: DatabaseSync, branchId: unknown, id: string, soldOut: boolean) {
  const branch = getBranch(branchId);
  if (!catalog.has(id)) invalid("Choose a listed item.");
  if (soldOut)
    db.prepare("INSERT INTO sold_out_items (branch, id) VALUES (?, ?) ON CONFLICT DO NOTHING").run(
      branch.id,
      id,
    );
  else db.prepare("DELETE FROM sold_out_items WHERE branch = ? AND id = ?").run(branch.id, id);
}

export function createOrder(db: DatabaseSync, input: unknown, now = Date.now()) {
  const {
    branch: branchId,
    items,
    pickupAt,
    name,
    contact,
    cupName,
  } = fields(input, ["branch", "items", "pickupAt", "name", "contact", "cupName"]);
  const branch = getBranch(branchId);
  if (!Array.isArray(items) || items.length < 1 || items.length > 50)
    invalid("Choose 1 to 50 order lines.");
  const priced = items.map(priceItem);
  if (typeof pickupAt !== "string" || pickupAt.length !== 16 || pickupAt[10] !== "T") {
    invalid("Enter a Manila pickup date and time.");
  }
  const date = pickupAt.slice(0, 10);
  checkDate(date, now, rules.maxDaysAhead);
  const minutes = slotMinutes(pickupAt.slice(11), rules.slotMinutes, branch);
  const pickup = manilaInstant(date, formatTime(minutes));
  if (
    !isOpenDay(date, branch) ||
    minutes >= timeMinutes(branch.hours.close) ||
    pickup < now + rules.leadMinutes * MINUTE
  ) {
    invalid("Choose a pickup time with enough lead time.");
  }
  const guest = text(name, "name", 100);
  const guestContact = text(contact, "contact", 160);
  const cup = optionalText(cupName, "cup name", 50);
  const total = priced.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);

  return writeTransaction(db, () => {
    releaseUnpaid(db, now);
    const soldOut = soldOutIds(db, branch.id);
    if (priced.some((item) => soldOut.has(item.id))) {
      throw new ApiError(409, "sold_out", "An item in this order is sold out.");
    }
    const code = createCode();
    db.prepare(`
      INSERT INTO orders (code, branch, items, total, pickup_at, name, contact, cup_name, hold_until, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment')
    `).run(
      code,
      branch.id,
      JSON.stringify(priced),
      total,
      pickupAt,
      guest,
      guestContact,
      cup,
      now + rules.holdMinutes * MINUTE,
    );
    return { code, branch: branch.id, total, status: "awaiting_payment" as const };
  });
}

export function releaseUnpaid(db: DatabaseSync, now = Date.now()) {
  return Number(
    db
      .prepare(`
    UPDATE orders SET status = 'cancelled' WHERE status = 'awaiting_payment' AND hold_until <= ?
  `)
      .run(now).changes,
  );
}

export function getOrder(db: DatabaseSync, code: string, now = Date.now()) {
  releaseUnpaid(db, now);
  const row = db
    .prepare("SELECT branch, items, total, pickup_at, cup_name, status FROM orders WHERE code = ?")
    .get(code);
  if (!row) notFound();
  return {
    branch: row.branch as string,
    items: JSON.parse(row.items as string) as PricedItem[],
    total: row.total as number,
    pickupAt: row.pickup_at as string,
    cupName: row.cup_name as string | null,
    status: row.status as OrderStatus,
  };
}
