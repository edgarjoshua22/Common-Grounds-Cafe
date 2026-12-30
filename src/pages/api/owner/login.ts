import type { APIRoute } from "astro";
import { getDb } from "../../../server/db.ts";
import { api, readJson } from "../../../server/http.ts";
import { COOKIE, login, logout } from "../../../server/owner.ts";

export const POST: APIRoute = ({ request, cookies, clientAddress }) =>
  api(async () => {
    const token = login(getDb(), await readJson(request), clientAddress);
    logout(getDb(), cookies.get(COOKIE)?.value);
    cookies.set(COOKIE, token, {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      maxAge: 12 * 3600,
    });
    return { ok: true };
  });
