import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import { GET, POST } from "../src/pages/api/webhooks/messenger.ts";
import { openDb } from "../src/server/db.ts";
import { handleMessenger } from "../src/server/messenger.ts";

const verifyToken = "fixture-verification";
const secret = randomBytes(32).toString("hex");
const now = Date.parse("2026-12-28T00:00:00Z");
const url = "https://cafe.example.test/api/webhooks/messenger";

function configure(t) {
  const env = { ...process.env };
  t.after(() => {
    for (const key of ["MESSENGER_VERIFY_TOKEN", "MESSENGER_APP_SECRET", "DATABASE_PATH"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });
  process.env.MESSENGER_VERIFY_TOKEN = verifyToken;
  process.env.MESSENGER_APP_SECRET = secret;
  process.env.DATABASE_PATH = ":memory:";
}

function message(mid, text, sender = "guest-1") {
  return { sender: { id: sender }, message: { mid, text } };
}

function post(events, signature) {
  const body =
    typeof events === "string"
      ? events
      : JSON.stringify(
          {
            object: "page",
            entry: [{ messaging: events }],
          },
          null,
          2,
        );
  const signed = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  return new Request(url, {
    method: "POST",
    headers: signature === null ? {} : { "X-Hub-Signature-256": signature ?? signed },
    body,
  });
}

function verification(token = verifyToken) {
  return new Request(`${url}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`);
}

function database(t) {
  const db = openDb(":memory:");
  t.after(() => db.close());
  return db;
}

test("webhook verifies the GET challenge and requires both environment variables", async (t) => {
  configure(t);
  const response = await GET({ request: verification() });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "12345");
  assert.equal((await GET({ request: verification("incorrect") })).status, 403);
  delete process.env.MESSENGER_APP_SECRET;
  assert.equal((await GET({ request: verification() })).status, 503);
  process.env.MESSENGER_APP_SECRET = secret;
  delete process.env.MESSENGER_VERIFY_TOKEN;
  assert.equal((await POST({ request: post([message("m1", "hours")]) })).status, 503);
});

test("bad, malformed and missing signatures are rejected before handling the body", async (t) => {
  configure(t);
  for (const signature of [null, "sha256=xyz", `sha256=${"0".repeat(64)}`]) {
    assert.equal((await POST({ request: post("not JSON", signature) })).status, 403);
  }
  assert.equal((await POST({ request: post("not JSON") })).status, 400);
  assert.equal((await POST({ request: post([message("good", "hours")]) })).status, 200);
});

test("a repeated Messenger ID gets one reply, also after a failed write", async (t) => {
  configure(t);
  const db = database(t);
  const send = (events) => handleMessenger(post(events), () => db, now);
  const ask = message("ask", "Is BGC open?");
  db.exec(`CREATE TRIGGER reject_reply BEFORE INSERT ON outbox
    BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
  assert.equal((await send([ask])).status, 500);
  db.exec("DROP TRIGGER reject_reply");
  assert.equal((await send([ask, ask])).status, 200);
  assert.equal((await send([ask])).status, 200);
  const rows = db.prepare("SELECT branch, recipient, body FROM outbox").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].branch, "bgc");
  assert.equal(rows[0].recipient, "guest-1");
  assert.match(rows[0].body, /BGC.*11:00 PM/);
});
