import type { APIRoute } from "astro";
import { getDb } from "../../../server/db.ts";
import { api } from "../../../server/http.ts";
import { COOKIE, logout } from "../../../server/owner.ts";

export const POST: APIRoute = ({ cookies }) =>
  api(() => {
    logout(getDb(), cookies.get(COOKIE)?.value);
    cookies.delete(COOKIE, { path: "/" });
    return { ok: true };
  });
