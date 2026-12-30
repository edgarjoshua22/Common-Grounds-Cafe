import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import menu from "../data/menu.json" with { type: "json" };
import { branches, getBranch } from "./branches.ts";
import { writeTransaction } from "./db.ts";
import { ApiError, fields, invalid, text } from "./input.ts";
import { setSoldOut } from "./orders.ts";
import { queueMessage } from "./outbox.ts";
import { MINUTE, manilaDay } from "./schedule.ts";

export const COOKIE = "cg_owner";
const IDLE = 2 * 60 * MINUTE;
const ABSOLUTE = 12 * 60 * MINUTE;
const LOCK = 15 * MINUTE;
const TRIES = 5;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

export function hashPassword(password: string, salt = randomBytes(16)) {
  return `scrypt:${salt.toString("hex")}:${scryptSync(password, salt, 64).toString("hex")}`;
}

function matches(password: string, stored: string) {
  const [scheme, salt, hash] = stored.split(":");
  if (scheme !== "scrypt" || !salt || hash?.length !== 128) return false;
  return timingSafeEqual(
    scryptSync(password, Buffer.from(salt, "hex"), 64),
    Buffer.from(hash, "hex"),
  );
}

export function createLogin() {
  const misses = new Map<string, { count: number; until: number }>();
  return (
    db: DatabaseSync,
    input: unknown,
    client: string,
    stored = process.env.OWNER_PASSWORD_HASH,
    now = Date.now(),
  ) => {
    if (!stored) throw new ApiError(503, "login_off", "Owner login is not set up on this copy.");
    const password = text(fields(input, ["password"]).password, "password", 200);
    for (const [key, miss] of misses) if (miss.until <= now) misses.delete(key);
    const miss = misses.get(client);
    if (miss && miss.count >= TRIES)
      throw new ApiError(429, "locked", "Too many tries. Wait 15 minutes.");
    if (!matches(password, stored)) {
      misses.set(client, { count: (miss?.count ?? 0) + 1, until: now + LOCK });
      throw new ApiError(401, "login", "That password did not work.");
    }
    misses.delete(client);
    const token = randomBytes(32).toString("base64url");
    db.prepare("DELETE FROM owner_sessions WHERE created_at <= ? OR seen_at <= ?").run(
      now - ABSOLUTE,
      now - IDLE,
    );
    db.prepare("INSERT INTO owner_sessions (id_hash, created_at, seen_at) VALUES (?, ?, ?)").run(
      sha(token),
      now,
      now,
    );
    return token;
  };
}
export const login = createLogin();

export function isOwner(db: DatabaseSync, token: string | undefined, now = Date.now()) {
  if (!token) return false;
  return (
    db
      .prepare(
        "UPDATE owner_sessions SET seen_at = ? WHERE id_hash = ? AND created_at > ? AND seen_at > ?",
      )
      .run(now, sha(token), now - ABSOLUTE, now - IDLE).changes === 1
  );
}

export function requireOwner(db: DatabaseSync, token: string | undefined, now = Date.now()) {
  if (!isOwner(db, token, now)) throw new ApiError(401, "login", "Log in first.");
}

export function logout(db: DatabaseSync, token: string | undefined) {
  if (token) db.prepare("DELETE FROM owner_sessions WHERE id_hash = ?").run(sha(token));
}

const NEXT: Record<string, string> = { paid: "preparing", preparing: "ready", ready: "collected" };

export function act(db: DatabaseSync, input: unknown, now = Date.now()) {
  const action = fields(input, ["type", "id", "on", "branch"]);
  const { type, id, on, branch } = action;
  if (type !== "sold-out" && "branch" in action) invalid("Unknown field.");
  const key = text(id, "id", 80);
  if (type === "sold-out") {
    if (typeof on !== "boolean") invalid("Say whether it is sold out.");
    setSoldOut(db, branch, key, on);
  } else if (type === "advance-order") {
    writeTransaction(db, () => {
      const row = db
        .prepare("SELECT branch, status, name, contact FROM orders WHERE code = ?")
        .get(key);
      const next = row && NEXT[row.status as string];
      if (!next) throw new ApiError(409, "order_state", "This order cannot move forward.");
      db.prepare("UPDATE orders SET status = ? WHERE code = ?").run(next, key);
      if (next === "ready") {
        const branch = getBranch(row.branch);
        queueMessage(
          db,
          {
            kind: "order-ready",
            branch: branch.id,
            ref: key,
            recipient: row.contact as string,
            body: `Hi ${row.name}, your order is ready at the Common-Grounds ${branch.name} counter.`,
          },
          now,
        );
      }
    });
  } else invalid("Unknown action.");
  return { ok: true };
}

export type Dashboard = ReturnType<typeof dashboard>;
type OrderRow = {
  code: string;
  branch: string;
  items: { id: string; size: string; addOns: string[]; qty: number }[];
  total: number;
  pickupAt: string;
  name: string;
  contact: string;
  cupName: string | null;
  status: string;
};
type MessageRow = {
  branch: string | null;
  kind: string;
  recipient: string;
  body: string;
  created_at: number;
};

export function dashboard(db: DatabaseSync, now = Date.now(), branchId?: string) {
  const today = manilaDay(now);
  const branch = branchId === undefined ? null : getBranch(branchId).id;
  const orders = db
    .prepare(
      "SELECT code, branch, items, total, pickup_at AS pickupAt, name, contact, cup_name AS cupName, status FROM orders WHERE pickup_at >= ? AND (? IS NULL OR branch = ?) AND status NOT IN ('awaiting_payment', 'cancelled') ORDER BY pickup_at",
    )
    .all(today, branch, branch)
    .map((row) => ({ ...row, items: JSON.parse(row.items as string) })) as OrderRow[];
  const sales = db.prepare(`
    SELECT COALESCE(SUM(total) FILTER (WHERE status <> 'refund_due'), 0) AS total,
           COUNT(*) FILTER (WHERE status <> 'refund_due') AS orders,
           COUNT(*) FILTER (WHERE status <> 'collected') AS openOrders
    FROM orders
    WHERE substr(pickup_at, 1, 10) = ? AND branch = ? AND status NOT IN ('awaiting_payment', 'cancelled')
  `);
  const byBranch = branches.map(({ id }) => ({
    branch: id,
    ...(sales.get(today, id) as { total: number; orders: number; openOrders: number }),
  }));
  const takings = byBranch
    .filter((row) => branch === null || row.branch === branch)
    .reduce((sum, row) => ({ total: sum.total + row.total, n: sum.n + row.orders }), {
      total: 0,
      n: 0,
    });
  return {
    today,
    orders,
    takings,
    byBranch,
    soldOut: db
      .prepare(
        "SELECT branch, id FROM sold_out_items WHERE ? IS NULL OR branch = ? ORDER BY branch, id",
      )
      .all(branch, branch)
      .map((row) => ({ branch: row.branch as string, id: row.id as string })),
    messages: db
      .prepare(
        "SELECT branch, kind, recipient, body, created_at FROM outbox WHERE ? IS NULL OR branch = ? ORDER BY id DESC LIMIT 20",
      )
      .all(branch, branch) as MessageRow[],
  };
}
const catalog = new Map(menu.sections.flatMap((s) => s.items.map((i) => [i.id, i] as const)));

/** "Common Latte, hot" or just "Cinnamon Roll" when there is only one size. */
export function describe(id: string, size: string) {
  const item = catalog.get(id);
  if (!item) return id;
  const label = item.sizes.length > 1 && item.sizes.find((s) => s.id === size)?.label;
  return label ? `${item.name}, ${label.toLowerCase()}` : item.name;
}
