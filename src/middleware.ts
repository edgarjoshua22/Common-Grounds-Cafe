import type { MiddlewareHandler } from "astro";
import { errorResponse } from "./server/http.ts";
import { ApiError } from "./server/input.ts";

const bodyLimit = 16 * 1024;
const windowMs = 60_000;
const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
// These callers have no browser Origin. Each route verifies the sender's signature on the raw body instead.
const signedRoutes = new Set(["/api/webhooks/paymongo", "/api/webhooks/messenger"]);
const securityHeaders = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};

async function checkBody(request: Request) {
  if (Number(request.headers.get("Content-Length")) > bodyLimit) {
    throw new ApiError(413, "body_too_large", "Request body exceeds 16 KB.");
  }
  const reader = request.clone().body?.getReader();
  if (!reader) return;
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      size += value.byteLength;
      if (size > bodyLimit) {
        // Both tee branches must be cancelled to release the underlying stream.
        void reader.cancel().catch(() => {});
        void request.body?.cancel().catch(() => {});
        throw new ApiError(413, "body_too_large", "Request body exceeds 16 KB.");
      }
    }
  } finally {
    reader.releaseLock();
  }
}

type RequestContext = { request: Request; readonly clientAddress: string };

export function createRequestGuard({
  clock = Date.now,
  limit = 120,
  publicOrigin = process.env.PUBLIC_ORIGIN,
} = {}) {
  const clients = new Map<string, { count: number; until: number }>();
  let pruneAt = 0;

  return async (context: RequestContext, next: () => Promise<Response>) => {
    const { request } = context;
    const url = new URL(request.url);
    const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
    let response: Response;
    let retryAfter: number | undefined;
    try {
      if (isApi) {
        const now = clock();
        if (now >= pruneAt) {
          for (const [ip, bucket] of clients) if (bucket.until <= now) clients.delete(ip);
          pruneAt = now + windowMs;
        }
        const ip = context.clientAddress;
        let bucket = clients.get(ip);
        if (!bucket || bucket.until <= now) {
          if (!bucket && clients.size >= 10_000) {
            retryAfter = Math.ceil((pruneAt - now) / 1000);
            throw new ApiError(429, "rate_limit", "Too many requests. Try again shortly.");
          }
          bucket = { count: 0, until: now + windowMs };
          clients.set(ip, bucket);
        }
        if (++bucket.count > limit) {
          retryAfter = Math.ceil((bucket.until - now) / 1000);
          throw new ApiError(429, "rate_limit", "Too many requests. Try again shortly.");
        }
      }

      if (!safeMethods.has(request.method)) {
        // Behind an HTTPS tunnel this server only sees HTTP, so the public address is set explicitly.
        const origin = request.headers.get("Origin");
        const known = origin !== null && (origin === url.origin || origin === publicOrigin);
        if (!known && !signedRoutes.has(url.pathname)) {
          throw new ApiError(403, "origin", "Send requests from this site.");
        }
        await checkBody(request);
      }
      response = await next();
    } catch (error) {
      response = errorResponse(error);
    }

    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);
    if (isApi) headers.set("Cache-Control", "no-store");
    if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

export const onRequest: MiddlewareHandler = createRequestGuard();
