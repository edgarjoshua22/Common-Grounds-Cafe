import assert from "node:assert/strict";
import test from "node:test";
import { createRequestGuard } from "../src/middleware.ts";

const url = "https://cafe.example.test/api/orders";
const origin = new URL(url).origin;

const request = (options) => new Request(url, options);
const run = (guard, req, clientAddress = "127.0.0.1") =>
  guard({ request: req, clientAddress }, async () => new Response("ok"));

test("writes require an exact same-origin Origin header", async () => {
  const guard = createRequestGuard();
  for (const headers of [{ Origin: "https://foreign.example.test" }, {}]) {
    const response = await run(guard, request({ method: "POST", headers }));
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
    assert.equal((await response.json()).error, "origin");
  }
  assert.equal(
    (await run(guard, request({ method: "POST", headers: { Origin: origin } }))).status,
    200,
  );
});

test("body limit works with and without a Content-Length header", async () => {
  const guard = createRequestGuard();
  const body = "é".repeat(8193);
  for (const headers of [{ Origin: origin }, { Origin: origin, "Content-Length": "16386" }]) {
    const response = await run(guard, request({ method: "POST", headers, body }));
    assert.equal(response.status, 413);
  }
  const req = request({ method: "POST", headers: { Origin: origin }, body: "x".repeat(16384) });
  const response = await guard(
    { request: req, clientAddress: "127.0.0.1" },
    async () => new Response(String((await req.text()).length)),
  );
  assert.equal(await response.text(), "16384");
});

test("API rate limit is per client and resets after the window", async () => {
  let now = 0;
  const guard = createRequestGuard({ clock: () => now, limit: 2 });
  assert.equal((await run(guard, request())).status, 200);
  assert.equal((await run(guard, request())).status, 200);
  const rejected = await run(guard, request());
  assert.equal(rejected.status, 429);
  assert.equal(rejected.headers.get("Retry-After"), "60");
  assert.equal((await run(guard, request(), "127.0.0.2")).status, 200);
  now = 60_000;
  assert.equal((await run(guard, request())).status, 200);
});

test("security headers and generic errors also apply when a handler throws", async () => {
  const response = await createRequestGuard()(
    { request: request(), clientAddress: "127.0.0.1" },
    async () => {
      throw new Error("private path");
    },
  );
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.ok(response.headers.has("Strict-Transport-Security"));
  const policy = response.headers.get("Content-Security-Policy");
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /script-src 'self'(?:;|$)/);
  assert.doesNotMatch(await response.text(), /private path/);
});

test("a public HTTPS origin set by the owner is accepted, others are not", async () => {
  const guard = createRequestGuard({ publicOrigin: "https://cafe.example" });
  const post = (origin, path = "/api/orders") =>
    guard(
      {
        request: new Request(`http://127.0.0.1:4321${path}`, {
          method: "POST",
          headers: origin ? { Origin: origin } : {},
          body: "{}",
        }),
        clientAddress: "test",
      },
      async () => new Response("ok"),
    );
  assert.equal((await post("https://cafe.example")).status, 200);
  assert.equal((await post("https://cafe.example.evil.test")).status, 403);
  assert.equal((await post(null)).status, 403);
  assert.equal((await post(null, "/api/webhooks/paymongo")).status, 200);
  assert.equal((await post(null, "/api/webhooks/paymongo/x")).status, 403);
});
