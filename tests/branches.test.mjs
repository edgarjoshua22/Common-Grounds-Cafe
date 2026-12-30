import assert from "node:assert/strict";
import test from "node:test";
import { POST as order } from "../src/pages/api/orders/index.ts";
import { runAutomations } from "../src/server/automations.ts";
import { openDb } from "../src/server/db.ts";
import { answer } from "../src/server/desk.ts";
import { createOrder } from "../src/server/orders.ts";
import { act, dashboard } from "../src/server/owner.ts";
import { payLocalTest } from "../src/server/payments.ts";

const date = "2027-01-05";
const now = Date.parse("2027-01-05T10:00:00+08:00");
const guest = { name: "Test Guest", contact: "guest@example.test" };
const pickup = {
  ...guest,
  items: [{ id: "common-latte", size: "hot", qty: 1 }],
  pickupAt: "2027-01-05T12:00",
};
const invalid = { status: 400, code: "invalid_input" };

function database(t) {
  const db = openDb(":memory:");
  t.after(() => db.close());
  return db;
}

test("pickup requires a known branch over HTTP", async (t) => {
  t.mock.method(Date, "now", () => now);
  process.env.DATABASE_PATH = ":memory:";
  const post = (route, input) =>
    route({
      request: new Request("https://cafe.example.test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    });
  for (const branch of [undefined, "unknown", "bgc"]) {
    const response = await post(order, { ...pickup, branch });
    assert.equal(response.status, branch === "bgc" ? 201 : 400);
    if (branch !== "bgc") assert.equal((await response.json()).error, "invalid_input");
  }
});

test("Tagaytay has its own opening and pickup cutoff", (t) => {
  const db = database(t);
  const early = Date.parse("2027-01-05T05:00:00+08:00");
  const first = { ...pickup, pickupAt: "2027-01-05T06:00" };
  assert.throws(() => createOrder(db, { ...first, branch: "los-banos" }, early), invalid);
  assert.equal(createOrder(db, { ...first, branch: "tagaytay" }, early).total, 12900);
  const late = { ...pickup, pickupAt: "2027-01-05T21:00" };
  assert.throws(() => createOrder(db, { ...late, branch: "tagaytay" }, now), invalid);
  assert.equal(createOrder(db, { ...late, branch: "los-banos" }, now).total, 12900);
});

test("sold-out owner actions affect only the selected branch", (t) => {
  const db = database(t);
  const toggle = { type: "sold-out", id: "common-latte", on: true };
  assert.throws(() => act(db, toggle, now), invalid);
  assert.throws(() => act(db, { ...toggle, branch: "unknown" }, now), invalid);
  act(db, { ...toggle, branch: "tagaytay" }, now);
  assert.throws(() => createOrder(db, { ...pickup, branch: "tagaytay" }, now), {
    code: "sold_out",
  });
  const { code } = createOrder(db, { ...pickup, branch: "bgc" }, now);
  assert.throws(() => act(db, { type: "advance-order", id: code, branch: "bgc" }, now), invalid);
  assert.throws(() => act(db, { type: "cancel-booking", id: code }, now), invalid);
  act(db, { ...toggle, branch: "tagaytay", on: false }, now);
  assert.equal(createOrder(db, { ...pickup, branch: "tagaytay" }, now).total, 12900);
});

test("dashboard filters rows and retains all four daily branch totals", (t) => {
  const db = database(t);
  for (const branch of ["los-banos", "bgc"]) {
    const { code } = createOrder(db, { ...pickup, branch }, now);
    payLocalTest(db, code, {}, now);
    act(db, { type: "sold-out", id: "americano", branch, on: true }, now);
    if (branch === "bgc") {
      for (let step = 0; step < 3; step++) act(db, { type: "advance-order", id: code }, now);
    }
  }
  createOrder(db, { ...pickup, branch: "bgc" }, now);
  const refund = createOrder(db, { ...pickup, branch: "los-banos" }, now);
  db.prepare("UPDATE orders SET status = 'refund_due' WHERE code = ?").run(refund.code);
  const all = dashboard(db, now);
  const filtered = dashboard(db, now, "bgc");
  assert.deepEqual(
    filtered.orders.map(({ branch }) => branch),
    ["bgc"],
  );
  assert.deepEqual(filtered.soldOut, [{ branch: "bgc", id: "americano" }]);
  assert.equal(filtered.messages.length, 2);
  assert.ok(
    filtered.messages.every(({ branch, body }) => branch === "bgc" && body.includes("BGC")),
  );
  assert.deepEqual(filtered.takings, { total: 12900, n: 1 });
  assert.deepEqual(all.takings, { total: 25800, n: 2 });
  assert.deepEqual(filtered.byBranch, all.byBranch);
  assert.deepEqual(all.byBranch, [
    { branch: "los-banos", total: 12900, orders: 1, openOrders: 2 },
    { branch: "maginhawa", total: 0, orders: 0, openOrders: 0 },
    { branch: "bgc", total: 12900, orders: 1, openOrders: 0 },
    { branch: "tagaytay", total: 0, orders: 0, openOrders: 0 },
  ]);
  assert.throws(() => dashboard(db, now, "unknown"), invalid);
});

test("each branch reports once at its own closing time", (t) => {
  const db = database(t);
  const sold = createOrder(db, { ...pickup, branch: "tagaytay" }, now);
  payLocalTest(db, sold.code, {}, now);
  const reports = () =>
    db
      .prepare(
        "SELECT ref, branch, body FROM outbox WHERE kind = 'closing-report' AND ref LIKE ? ORDER BY branch",
      )
      .all("%:2027-01-05");
  const tick = (time) => runAutomations(db, Date.parse(`${date}T${time}+08:00`));
  tick("20:59");
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE kind = 'closing-report'").get().n,
    0,
  );
  assert.equal(reports().length, 0);
  tick("21:00");
  assert.deepEqual(
    reports().map(({ ref }) => ref),
    ["tagaytay:2027-01-05"],
  );
  assert.match(reports()[0].body, /Tagaytay.*Paid orders: 1, ₱129\.$/);
  tick("22:59");
  assert.equal(reports().length, 1);
  tick("23:00");
  tick("23:01");
  assert.deepEqual(
    reports().map(({ branch }) => branch),
    ["bgc", "los-banos", "maginhawa", "tagaytay"],
  );
});

test("front desk recognizes branch phrasings in English and Taglish", (t) => {
  const db = database(t);
  for (const [message, expected] of [
    ["Hours in Los Baños?", /Los Baños.*7:00 AM.*11:00 PM/],
    ["Open ba sa Elbi?", /Los Baños/],
    ["Saan banda sa UPLB?", /Centtro Mall/],
    ["Where is the Quezon City branch?", /Maginhawa.*Quezon City/],
    ["Anong oras kayo nagsasara sa Diliman?", /Maginhawa.*concept/i],
    ["Opening hours in BGC?", /BGC.*concept/i],
    ["Saan sa Taguig?", /Bonifacio Global City/],
    ["What time do you close at The Fort?", /BGC.*11:00 PM/],
    ["Open ba kayo sa Tagaytay?", /Tagaytay.*6:00 AM.*9:00 PM/],
    ["Nasaan yung branch sa Cavite?", /Tagaytay Ridge/],
    ["Open ba sa Taal?", /Tagaytay.*concept/i],
    ["Is BGC open?", /BGC.*7:00 AM.*11:00 PM/],
    ["Open pa ba sa Tagaytay?", /Tagaytay.*9:00 PM/],
    ["Where are your branches?", /Los Baños.*Maginhawa.*BGC.*Tagaytay/s],
  ]) {
    assert.match(answer(db, message).reply, expected, message);
  }
});

test("chat asks for a branch only when menu availability differs", (t) => {
  const db = database(t);
  act(db, { type: "sold-out", branch: "tagaytay", id: "common-latte", on: true }, now);
  assert.match(answer(db, "Magkano Common Latte?").reply, /129/);
  assert.match(answer(db, "May Common Latte pa ba?").reply, /which branch/i);
  assert.match(answer(db, "May Common Latte pa ba sa BGC?").reply, /129/);
  assert.match(answer(db, "May Common Latte pa ba sa Tagaytay?").reply, /sold out/i);
});
