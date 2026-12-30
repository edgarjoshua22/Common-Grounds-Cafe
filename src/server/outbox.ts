import type { DatabaseSync } from "node:sqlite";

type Message = {
  kind: string;
  branch: string | null;
  ref: string;
  recipient: string;
  body: string;
};

/** Messages wait here for the owner. Nothing in this project sends them. A repeat of the same kind and ref is ignored. */
export function queueMessage(db: DatabaseSync, message: Message, now = Date.now()) {
  db.prepare(
    "INSERT INTO outbox (kind, branch, ref, recipient, body, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
  ).run(message.kind, message.branch, message.ref, message.recipient, message.body, now);
}
