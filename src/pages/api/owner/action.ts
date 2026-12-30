import type { APIRoute } from "astro";
import { getDb } from "../../../server/db.ts";
import { api, readJson } from "../../../server/http.ts";
import { act, COOKIE, requireOwner } from "../../../server/owner.ts";

export const POST: APIRoute = ({ request, cookies }) =>
  api(async () => {
    requireOwner(getDb(), cookies.get(COOKIE)?.value);
    return act(getDb(), await readJson(request));
  });
