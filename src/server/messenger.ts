import { createHmac, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDb, writeTransaction } from "./db.ts";
import { answer, mentionedBranch } from "./desk.ts";
import { errorResponse } from "./http.ts";
import { ApiError, invalid, text } from "./input.ts";
import { queueMessage } from "./outbox.ts";

const kind = "messenger";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid("Invalid Messenger event.");
  return value as Record<string, unknown>;
}

function eventsFrom(raw: Buffer) {
  let payload: unknown;
  try {
    payload = JSON.parse(raw.toString("utf8"));
  } catch {
    invalid("Send valid JSON.");
  }
  const { object, entry } = record(payload);
  if (object !== "page" || !Array.isArray(entry)) invalid("Invalid Messenger event.");
  const events = [];
  for (const value of entry) {
    const { messaging } = record(value);
    if (messaging === undefined) continue;
    if (!Array.isArray(messaging)) invalid("Invalid Messenger event.");
    for (const event of messaging) {
      const { sender, message } = record(event);
      if (message === undefined) continue;
      const { mid, text: body, is_echo } = record(message);
      if (is_echo === true || body === undefined) continue;
      events.push({
        sender: text(record(sender).id, "sender id", 200),
        id: text(mid, "message id", 512),
        body: text(body, "message", 16 * 1024),
      });
    }
  }
  return events;
}

function processEvent(db: DatabaseSync, event: ReturnType<typeof eventsFrom>[number], now: number) {
  writeTransaction(db, () => {
    if (db.prepare("SELECT 1 FROM outbox WHERE kind = ? AND ref = ?").get(kind, event.id)) return;
    const { reply } =
      event.body.length > 300
        ? { reply: "Could you shorten your message to 300 characters?" }
        : answer(db, event.body);
    const branch = event.body.length <= 300 ? mentionedBranch(event.body) : undefined;
    const body = branch && !reply.includes(branch.name) ? `${branch.name}. ${reply}` : reply;
    queueMessage(
      db,
      { kind, branch: branch?.id ?? null, ref: event.id, recipient: event.sender, body },
      now,
    );
  });
}

export async function handleMessenger(request: Request, database = getDb, now = Date.now()) {
  try {
    const token = process.env.MESSENGER_VERIFY_TOKEN;
    const secret = process.env.MESSENGER_APP_SECRET;
    if (!token || !secret) {
      throw new ApiError(503, "unavailable", "Messenger is unavailable.");
    }
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const challenge = params.get("hub.challenge");
      const received = Buffer.from(params.get("hub.verify_token") ?? "");
      const expected = Buffer.from(token);
      if (
        params.get("hub.mode") !== "subscribe" ||
        !challenge ||
        received.length !== expected.length ||
        !timingSafeEqual(received, expected)
      ) {
        throw new ApiError(403, "verification", "Could not verify Messenger.");
      }
      return new Response(challenge, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    const raw = Buffer.from(await request.arrayBuffer());
    const signature = request.headers.get("X-Hub-Signature-256") ?? "";
    const expected = createHmac("sha256", secret).update(raw).digest();
    if (
      !/^sha256=[\da-f]{64}$/i.test(signature) ||
      !timingSafeEqual(Buffer.from(signature.slice(7), "hex"), expected)
    ) {
      throw new ApiError(403, "signature", "Could not verify Messenger.");
    }
    const events = eventsFrom(raw);
    if (events.length) {
      const db = database();
      for (const event of events) processEvent(db, event, now);
    }
    return Response.json({ received: true });
  } catch (error) {
    return errorResponse(error);
  }
}
