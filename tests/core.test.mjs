import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { openDb } from "../src/server/db.ts";
import { createOrder, getOrder, releaseUnpaid, setSoldOut } from "../src/server/orders.ts";

const now = Date.parse("2026-12-28T00:00:00Z");
const order = {
  branch: "los-banos",
  items: [{ id: "common-latte", size: "hot", qty: 2, addOns: ["oat"] }],
  pickupAt: "2026-12-28T08:15",
  name: "Test Guest",
  contact: "guest@example.test",
  cupName: "Guest",
};

function database(t) {
  mkdirSync("data", { recursive: true });
  const dir = mkdtempSync(join("data", "core-test-"));
  const path = join(dir, "test.db");
  const db = openDb(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true });
  });
  return { db, path };
}

test("SQLite opens with WAL and foreign keys enabled", (t) => {
  const { db } = database(t);
  assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
});

test("two independent SQLite writers take the same order forward", async (t) => {
  const { db, path } = database(t);
  const { code } = createOrder(db, order, now);
  db.prepare("UPDATE orders SET status = 'paid' WHERE code = ?").run(code);
  const gate = new Int32Array(new SharedArrayBuffer(4));
  const attempts = Array.from({ length: 2 }, () => {
    const worker = new Worker(
      `
      const { parentPort, workerData } = require("node:worker_threads");
      (async () => {
        const { openDb } = await import(workerData.dbModule);
        const { act } = await import(workerData.ownerModule);
        const db = openDb(workerData.path);
        parentPort.postMessage("ready");
        Atomics.wait(workerData.gate, 0, 0, 5000);
        try {
          act(db, { type: "advance-order", id: workerData.code }, workerData.now);
          parentPort.postMessage("done");
        } catch (error) {
          parentPort.postMessage(error.code ?? error.message);
        } finally {
          db.close();
        }
      })().catch((error) => { throw error; });
    `,
      {
        eval: true,
        workerData: {
          dbModule: new URL("../src/server/db.ts", import.meta.url).href,
          ownerModule: new URL("../src/server/owner.ts", import.meta.url).href,
          gate,
          path,
          now,
          code,
        },
      },
    );
    return new Promise((resolve, reject) => {
      let outcome;
      worker.on("message", (value) => {
        if (value === "ready") {
          if (Atomics.add(gate, 0, 1) === 1) Atomics.notify(gate, 0);
        } else {
          outcome = value;
        }
      });
      worker.once("error", reject);
      worker.once("exit", (code) => {
        if (code === 0 && outcome) resolve(outcome);
        else reject(new Error(`Worker exited with ${code}`));
      });
    });
  });
  assert.deepEqual((await Promise.all(attempts)).sort(), ["done", "done"]);
  // One step each: neither writer may lose the other one's.
  assert.equal(getOrder(db, code, now).status, "ready");
});

test("pickup days and past times use the Manila calendar", (t) => {
  const { db } = database(t);
  // Still the 27th in UTC, already the 28th in Manila.
  const early = Date.parse("2026-12-27T23:15:00Z");
  const at = (pickupAt) => () => createOrder(db, { ...order, pickupAt }, early);
  assert.throws(at("2026-12-28T07:15"), { status: 400 });
  assert.equal(at("2026-12-28T07:30")().total, 33600);
  assert.throws(at("2026-12-27T20:00"), { status: 400 });
  assert.throws(at("2026-02-30T10:00"), { status: 400 });
});

test("unknown fields and nested client prices are rejected", (t) => {
  const { db } = database(t);
  assert.throws(() => createOrder(db, { ...order, status: "paid" }, now), { status: 400 });
  assert.throws(
    () => createOrder(db, { ...order, items: [{ ...order.items[0], price: 1 }] }, now),
    { status: 400 },
  );
  assert.throws(
    () =>
      createOrder(
        db,
        { ...order, items: [{ id: "cinnamon-roll", size: "regular", qty: 1, addOns: ["oat"] }] },
        now,
      ),
    { status: 400 },
  );
});

test("pickup lead time is enforced in Manila time", (t) => {
  const { db } = database(t);
  assert.throws(() => createOrder(db, { ...order, pickupAt: "2026-12-28T08:00" }, now), {
    status: 400,
  });
  assert.equal(createOrder(db, order, now).total, 33600);
});

test("the sold-out switch rejects new orders", (t) => {
  const { db } = database(t);
  setSoldOut(db, order.branch, "common-latte", true);
  assert.throws(() => createOrder(db, order, now), { status: 409, code: "sold_out" });
  setSoldOut(db, order.branch, "common-latte", false);
  assert.equal(createOrder(db, order, now).status, "awaiting_payment");
});

test("unpaid holds expire after 15 minutes while paid orders remain paid", (t) => {
  const { db } = database(t);
  const unpaid = createOrder(db, order, now);
  const paid = createOrder(db, order, now);
  db.prepare("UPDATE orders SET status = 'paid' WHERE code = ?").run(paid.code);
  assert.equal(releaseUnpaid(db, now + 899_999), 0);
  assert.equal(releaseUnpaid(db, now + 900_000), 1);
  assert.equal(getOrder(db, unpaid.code, now + 900_000).status, "cancelled");
  assert.equal(getOrder(db, paid.code, now + 900_000).status, "paid");
});

test("public codes carry at least ten bytes and differ across creations", (t) => {
  const { db } = database(t);
  const codes = Array.from({ length: 33 }, () => createOrder(db, order, now).code);
  assert.equal(new Set(codes).size, codes.length);
  for (const code of codes) {
    assert.match(code, /^[a-f0-9]{20,}$/);
    assert.ok(Buffer.from(code, "hex").length >= 10);
  }
});

test("status responses expose only public fields and SQL-looking text is stored literally", (t) => {
  const { db } = database(t);
  const name = "Guest's SELECT * FROM orders";
  const { code } = createOrder(db, { ...order, name }, now);
  assert.equal(db.prepare("SELECT name FROM orders WHERE code = ?").get(code).name, name);
  assert.deepEqual(getOrder(db, code, now), {
    branch: order.branch,
    items: [{ ...order.items[0], unitPrice: 16800 }],
    total: 33600,
    pickupAt: order.pickupAt,
    cupName: order.cupName,
    status: "awaiting_payment",
  });
  assert.throws(() => getOrder(db, "0".repeat(24)), { status: 404 });
});
