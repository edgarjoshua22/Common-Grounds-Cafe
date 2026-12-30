import type { DatabaseSync } from "node:sqlite";
import { branches } from "./branches.ts";
import { releaseUnpaid } from "./orders.ts";
import { queueMessage } from "./outbox.ts";
import { MINUTE, manilaDay, manilaInstant } from "./schedule.ts";

const DAY = 24 * 60 * MINUTE;
export const KEEP_DAYS = 30;

/** Runs every minute. Each step is safe to repeat: the outbox ignores a message it already holds. */
export function runAutomations(db: DatabaseSync, now = Date.now()) {
  releaseUnpaid(db, now);

  // The last day that has closed, so a restart after midnight still writes last night's report.
  const today = manilaDay(now);
  const yesterday = manilaDay(now - DAY);
  const salesFor = db.prepare(
    "SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total FROM orders WHERE branch = ? AND substr(pickup_at, 1, 10) = ? AND status IN ('paid', 'preparing', 'ready', 'collected')",
  );
  const reported = db.prepare("SELECT 1 FROM outbox WHERE kind = 'closing-report' AND ref = ?");
  for (const branch of branches) {
    const day = now >= manilaInstant(today, branch.hours.close) ? today : yesterday;
    const ref = `${branch.id}:${day}`;
    if (reported.get(ref)) continue;
    const sales = salesFor.get(branch.id, day) as { n: number; total: number };
    if (day !== today && !sales.n) continue;
    queueMessage(
      db,
      {
        kind: "closing-report",
        branch: branch.id,
        ref,
        recipient: "Owner",
        body: `Closing report for ${branch.name}, ${day}. Paid orders: ${sales.n}, ₱${(sales.total / 100).toLocaleString("en-PH")}.`,
      },
      now,
    );
  }

  const old = manilaDay(now - KEEP_DAYS * DAY);
  db.prepare("DELETE FROM orders WHERE substr(pickup_at, 1, 10) < ?").run(old);
  db.prepare("DELETE FROM outbox WHERE created_at < ?").run(now - KEEP_DAYS * DAY);
}
