import { createHmac, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import menu from "../data/menu.json" with { type: "json" };
import { clock, dayName } from "../scripts/client.ts";
import { getBranch } from "./branches.ts";
import { writeTransaction } from "./db.ts";
import { ApiError, notFound } from "./input.ts";
import { getOrder } from "./orders.ts";
import { queueMessage } from "./outbox.ts";

const API = "https://api.paymongo.com";
const names = new Map(menu.sections.flatMap((s) => s.items.map((i) => [i.id, i.name] as const)));
type Env = Record<string, string | undefined>;

/** Test keys only. A live key stops payments instead of charging someone. */
function testKey(env: Env) {
  const key = env.PAYMONGO_SECRET_KEY;
  if (key && !key.startsWith("sk_test_")) {
    throw new ApiError(
      503,
      "payments_off",
      "Payments are off. This site only takes test payments.",
    );
  }
  return key;
}

export const usesLocalTest = (env: Env = process.env) => !testKey(env);

async function paymongo(key: string, path: string, body?: unknown) {
  const res = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
  if (!res?.ok) {
    throw new ApiError(
      502,
      "payment_down",
      "The payment page did not open. Try again in a minute.",
    );
  }
  return (await res.json()) as { data: { id: string; attributes: Record<string, unknown> } };
}

const opening = new Map<string, Promise<{ url: string }>>();

/** Two tabs asking at once share one PayMongo checkout, so an order cannot be paid twice. */
export function startCheckout(...args: Parameters<typeof openCheckout>) {
  const code = args[1];
  const running = opening.get(code) ?? openCheckout(...args).finally(() => opening.delete(code));
  opening.set(code, running);
  return running;
}

async function openCheckout(
  db: DatabaseSync,
  code: string,
  origin: string,
  env: Env = process.env,
  now = Date.now(),
) {
  const order = getOrder(db, code, now);
  if (order.status !== "awaiting_payment") {
    throw new ApiError(409, "not_payable", "This order is no longer waiting for payment.");
  }
  const key = testKey(env);
  if (!key) return { url: `/pay/${code}` };
  const known = db.prepare("SELECT checkout_url FROM orders WHERE code = ?").get(code);
  if (known?.checkout_url) return { url: known.checkout_url as string };
  const { data } = await paymongo(key, "/v2/checkout_sessions", {
    data: {
      attributes: {
        line_items: order.items.map((i) => ({
          name: names.get(i.id) ?? i.id,
          amount: i.unitPrice,
          currency: "PHP",
          quantity: i.qty,
        })),
        payment_method_types: ["gcash", "card"],
        success_url: `${origin}/order/${code}`,
        cancel_url: `${origin}/order/${code}`,
        reference_number: code,
      },
    },
  });
  const url = String(data.attributes.checkout_url);
  if (!url.startsWith("https://"))
    throw new ApiError(502, "payment_down", "The payment page did not open.");
  db.prepare("UPDATE orders SET checkout_id = ?, checkout_url = ? WHERE code = ?").run(
    data.id,
    url,
    code,
  );
  return { url };
}

/** Records a payment once. Money for an order that was already released is flagged for a refund. */
function recordPaid(
  db: DatabaseSync,
  column: "code" | "checkout_id",
  value: string,
  amount: number,
  now: number,
) {
  return writeTransaction(db, () => {
    const row = db
      .prepare(
        `SELECT code, branch, total, status, name, contact, pickup_at FROM orders WHERE ${column} = ?`,
      )
      .get(value);
    if (!row || row.total !== amount) return false;
    const next =
      row.status === "awaiting_payment" ? "paid" : row.status === "cancelled" ? "refund_due" : null;
    if (!next) return true;
    const branch = getBranch(row.branch);
    db.prepare("UPDATE orders SET status = ?, paid_at = ? WHERE code = ?").run(next, now, row.code);
    queueMessage(
      db,
      {
        kind: next === "paid" ? "order-paid" : "order-refund",
        branch: branch.id,
        ref: row.code as string,
        recipient: row.contact as string,
        body:
          next === "paid"
            ? `Hi ${row.name}, your order is paid. Pickup ${dayName(String(row.pickup_at).slice(0, 10))}, ${clock(String(row.pickup_at).slice(11))} at Common-Grounds ${branch.name}.`
            : `Hi ${row.name}, your payment for Common-Grounds ${branch.name} came in after the order was released. We will refund it.`,
      },
      now,
    );
    return true;
  });
}

export function payLocalTest(
  db: DatabaseSync,
  code: string,
  env: Env = process.env,
  now = Date.now(),
) {
  if (!usesLocalTest(env)) notFound();
  const order = getOrder(db, code, now);
  if (order.status !== "awaiting_payment") {
    throw new ApiError(409, "not_payable", "This order is no longer waiting for payment.");
  }
  recordPaid(db, "code", code, order.total, now);
}

type Payment = { attributes?: { status?: string; amount?: number } };
const paidAmount = (payments: unknown) =>
  Array.isArray(payments)
    ? (payments as Payment[]).find((p) => p?.attributes?.status === "paid")?.attributes?.amount
    : undefined;

/** The status page asks PayMongo directly, in case the webhook is late. */
export async function checkPayment(
  db: DatabaseSync,
  code: string,
  env: Env = process.env,
  now = Date.now(),
) {
  const key = testKey(env);
  const row = db
    .prepare("SELECT checkout_id FROM orders WHERE code = ? AND status = 'awaiting_payment'")
    .get(code);
  if (!key || !row?.checkout_id) return;
  const { data } = await paymongo(
    key,
    `/v1/checkout_sessions/${encodeURIComponent(row.checkout_id as string)}`,
  );
  const amount = paidAmount(data.attributes.payments);
  if (amount !== undefined) recordPaid(db, "code", code, amount, now);
}

export function handlePaymongoEvent(
  db: DatabaseSync,
  raw: string,
  header: string | null,
  env: Env = process.env,
  now = Date.now(),
) {
  const secret = env.PAYMONGO_WEBHOOK_SECRET;
  if (!secret) throw new ApiError(503, "webhook_off", "Webhook is not set up.");
  const parts = new Map(
    (header ?? "")
      .split(",")
      .map((p) => [p.slice(0, p.indexOf("=")).trim(), p.slice(p.indexOf("=") + 1).trim()]),
  );
  const t = parts.get("t") ?? "";
  const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest();
  const given = Buffer.from(parts.get("te") ?? "", "hex");
  if (
    !/^\d+$/.test(t) ||
    Math.abs(now / 1000 - Number(t)) > 300 ||
    given.length !== expected.length ||
    !timingSafeEqual(given, expected)
  ) {
    throw new ApiError(401, "signature", "Signature does not match.");
  }
  let event: {
    data?: {
      type?: string;
      livemode?: boolean;
      data?: { id?: string; attributes?: { payments?: unknown } };
    };
  };
  try {
    event = JSON.parse(raw);
  } catch {
    throw new ApiError(400, "invalid_input", "Send valid JSON.");
  }
  const session = event?.data?.data;
  const amount = paidAmount(session?.attributes?.payments);
  if (
    event?.data?.type !== "checkout_session.payment.paid" ||
    event.data.livemode !== false ||
    !session?.id ||
    amount === undefined
  ) {
    return { handled: false };
  }
  return { handled: recordPaid(db, "checkout_id", session.id, amount, now) };
}
