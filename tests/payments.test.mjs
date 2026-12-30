import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { runAutomations } from "../src/server/automations.ts";
import { openDb } from "../src/server/db.ts";
import { createOrder, getOrder } from "../src/server/orders.ts";
import { act, createLogin, dashboard, hashPassword, isOwner, logout } from "../src/server/owner.ts";
import {
  checkPayment,
  handlePaymongoEvent,
  payLocalTest,
  startCheckout,
} from "../src/server/payments.ts";

const now = Date.parse("2027-01-05T10:00:00+08:00");
const MIN = 60_000;
const secret = "example-webhook-value";
const env = { PAYMONGO_WEBHOOK_SECRET: secret };
const status = (code) => (error) => error.status === code;
const order = (db) =>
  createOrder(
    db,
    {
      branch: "los-banos",
      items: [{ id: "common-latte", size: "hot", qty: 2 }],
      pickupAt: "2027-01-05T12:00",
      name: "Ana",
      contact: "ana@example.test",
    },
    now,
  );

function signed(body, { at = now, key = secret, slot = "te" } = {}) {
  const raw = JSON.stringify(body);
  const t = Math.floor(at / 1000);
  const mac = createHmac("sha256", key).update(`${t}.${raw}`).digest("hex");
  return [raw, slot === "te" ? `t=${t},te=${mac},li=` : `t=${t},te=,li=${mac}`];
}
const paidEvent = (amount, extra = {}) => ({
  event_type: "send.webhook",
  data: {
    type: "checkout_session.payment.paid",
    livemode: false,
    data: { id: "cs_1", attributes: { payments: [{ attributes: { status: "paid", amount } }] } },
    ...extra,
  },
});

test("a signed webhook marks the order paid once, and only for the exact amount", () => {
  const db = openDb(":memory:");
  const { code, total } = order(db);
  db.prepare("UPDATE orders SET checkout_id = 'cs_1' WHERE code = ?").run(code);
  const send = (body, options) => handlePaymongoEvent(db, ...signed(body, options), env, now);
  assert.equal(send(paidEvent(total - 1)).handled, false);
  assert.equal(send(paidEvent(total, { livemode: true })).handled, false);
  assert.equal(getOrder(db, code, now).status, "awaiting_payment");
  assert.equal(send(paidEvent(total)).handled, true);
  assert.equal(send(paidEvent(total)).handled, true);
  assert.equal(getOrder(db, code, now).status, "paid");
  assert.equal(dashboard(db, now, "los-banos").messages.length, 1);
});

test("forged, old, live-slot and unsigned webhooks are refused", () => {
  const db = openDb(":memory:");
  const body = paidEvent(25800);
  for (const options of [{ key: "wrong" }, { at: now - 6 * MIN }, { slot: "li" }]) {
    assert.throws(() => handlePaymongoEvent(db, ...signed(body, options), env, now), status(401));
  }
  assert.throws(() => handlePaymongoEvent(db, JSON.stringify(body), null, env, now), status(401));
  const [raw, header] = signed(body);
  assert.throws(() => handlePaymongoEvent(db, `${raw} `, header, env, now), status(401));
  assert.throws(() => handlePaymongoEvent(db, raw, header, {}, now), status(503));
});

test("money that arrives after the hold ends is flagged for a refund", () => {
  const db = openDb(":memory:");
  const { code, total } = order(db);
  db.prepare("UPDATE orders SET checkout_id = 'cs_1' WHERE code = ?").run(code);
  const later = now + 16 * MIN;
  assert.equal(getOrder(db, code, later).status, "cancelled");
  handlePaymongoEvent(db, ...signed(paidEvent(total), { at: later }), env, later);
  assert.equal(getOrder(db, code, later).status, "refund_due");
});

test("live keys are refused, and the local test page only works without a key", async () => {
  const db = openDb(":memory:");
  const { code } = order(db);
  const live = { PAYMONGO_SECRET_KEY: ["sk", "live", "x"].join("_") };
  await assert.rejects(startCheckout(db, code, "https://cafe.example", live, now), status(503));
  assert.throws(
    () => payLocalTest(db, code, { PAYMONGO_SECRET_KEY: "sk_test_example" }, now),
    status(404),
  );
  assert.equal(
    (await startCheckout(db, code, "https://cafe.example", {}, now)).url,
    `/pay/${code}`,
  );
  payLocalTest(db, code, {}, now);
  assert.equal(getOrder(db, code, now).status, "paid");
  assert.throws(() => payLocalTest(db, code, {}, now), status(409));
});

test("PayMongo checkout is created once, with server prices, and can be read back", async (t) => {
  const db = openDb(":memory:");
  const { code, total } = order(db);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push([url, init]);
    const attributes =
      init.method === "POST"
        ? { checkout_url: "https://checkout.paymongo.test/cs_9" }
        : { payments: [{ attributes: { status: "paid", amount: total } }] };
    return Response.json({ data: { id: "cs_9", attributes } });
  });
  const key = { PAYMONGO_SECRET_KEY: "sk_test_example" };
  const [first, second] = await Promise.all([
    startCheckout(db, code, "https://cafe.example", key, now),
    startCheckout(db, code, "https://cafe.example", key, now),
  ]);
  assert.deepEqual(second, first);
  assert.deepEqual(await startCheckout(db, code, "https://cafe.example", key, now), first);
  assert.equal(calls.length, 1);
  const sent = JSON.parse(calls[0][1].body).data.attributes;
  assert.equal(
    sent.line_items.reduce((s, i) => s + i.amount * i.quantity, 0),
    total,
  );
  assert.doesNotMatch(calls[0][1].body, /ana@example/);
  await checkPayment(db, code, key, now);
  assert.equal(getOrder(db, code, now).status, "paid");
});

test("owner login locks after five misses, and sessions end", () => {
  const db = openDb(":memory:");
  const login = createLogin();
  const stored = hashPassword("right one");
  const attempt = (password, at = now) => login(db, { password }, "client", stored, at);
  const token = attempt("right one");
  assert.equal(isOwner(db, token, now), true);
  assert.equal(isOwner(db, `${token}x`, now), false);
  assert.equal(isOwner(db, undefined, now), false);
  assert.equal(isOwner(db, token, now + 3 * 60 * MIN), false);
  const other = attempt("right one");
  logout(db, other);
  assert.equal(isOwner(db, other, now), false);
  for (let i = 0; i < 5; i++) assert.throws(() => attempt("wrong"), status(401));
  assert.throws(() => attempt("right one"), status(429));
  assert.ok(attempt("right one", now + 16 * MIN));
  assert.throws(() => login(db, { password: "x" }, "client", undefined, now), status(503));
});

test("orders move forward one step at a time and unpaid ones do not move", () => {
  const db = openDb(":memory:");
  const { code } = order(db);
  const advance = () => act(db, { type: "advance-order", id: code }, now);
  assert.throws(advance, status(409));
  payLocalTest(db, code, {}, now);
  for (const next of ["preparing", "ready", "collected"]) {
    advance();
    assert.equal(getOrder(db, code, now).status, next);
  }
  assert.throws(advance, status(409));
  assert.throws(() => act(db, { type: "drop-everything", id: "x" }, now), status(400));
});

test("automations report the closed day once and delete old personal data", () => {
  const db = openDb(":memory:");
  const { code } = order(db);
  payLocalTest(db, code, {}, now);
  const messages = (at) => dashboard(db, at, "los-banos").messages;
  for (let i = 0; i < 2; i++) runAutomations(db, now + 5 * MIN);
  assert.equal(
    messages(now).some((m) => m.kind === "closing-report" && m.body.includes("2027-01-05")),
    false,
  );
  const night = Date.parse("2027-01-05T23:01:00+08:00");
  for (const at of [night, night + 60 * MIN, night + 120 * MIN]) runAutomations(db, at);
  const reports = messages(night).filter(
    (m) => m.kind === "closing-report" && m.body.includes("2027-01-05"),
  );
  assert.equal(reports.length, 1);
  assert.match(reports[0].body, /Paid orders: 1, ₱258\.$/);
  runAutomations(db, now + 32 * 24 * 60 * MIN);
  assert.equal(
    db
      .prepare(
        "SELECT (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM outbox WHERE created_at <= ?) AS n",
      )
      .get(night).n,
    0,
  );
});
