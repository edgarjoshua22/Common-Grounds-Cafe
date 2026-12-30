import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { runAutomations } from "./automations.ts";

export function openDb(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS orders (
        code TEXT PRIMARY KEY,
        branch TEXT NOT NULL,
        items TEXT NOT NULL,
        total INTEGER NOT NULL CHECK (total >= 0),
        pickup_at TEXT NOT NULL,
        name TEXT NOT NULL,
        contact TEXT NOT NULL,
        cup_name TEXT,
        hold_until INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('awaiting_payment', 'paid', 'preparing', 'ready', 'collected', 'cancelled', 'refund_due')),
        checkout_id TEXT UNIQUE,
        checkout_url TEXT,
        paid_at INTEGER
      ) STRICT;
      CREATE INDEX IF NOT EXISTS orders_expiry ON orders (status, hold_until);

      CREATE TABLE IF NOT EXISTS sold_out_items (
        branch TEXT NOT NULL,
        id TEXT NOT NULL,
        PRIMARY KEY (branch, id)
      ) STRICT;

      CREATE TABLE IF NOT EXISTS outbox (
        id INTEGER PRIMARY KEY,
        kind TEXT NOT NULL,
        branch TEXT,
        ref TEXT NOT NULL,
        recipient TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (kind, ref)
      ) STRICT;

      CREATE TABLE IF NOT EXISTS owner_sessions (
        id_hash TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        seen_at INTEGER NOT NULL
      ) STRICT;
    `);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

let db: DatabaseSync | undefined;

export function getDb() {
  if (!db) {
    const opened = openDb(process.env.DATABASE_PATH || "data/cafe.db");
    db = opened;
    const tick = () => {
      try {
        runAutomations(opened);
      } catch (error) {
        console.error("automations failed:", (error as Error).name);
      }
    };
    tick();
    setInterval(tick, 60_000).unref();
  }
  return db;
}

export function writeTransaction<T>(db: DatabaseSync, work: () => T): T {
  const nested = db.isTransaction;
  db.exec(nested ? "SAVEPOINT nested_write" : "BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec(nested ? "RELEASE nested_write" : "COMMIT");
    return result;
  } catch (error) {
    db.exec(nested ? "ROLLBACK TO nested_write; RELEASE nested_write" : "ROLLBACK");
    throw error;
  }
}
