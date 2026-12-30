import type { APIRoute } from "astro";
import { getDb } from "../../../server/db.ts";
import { api, readJson } from "../../../server/http.ts";
import { createOrder } from "../../../server/orders.ts";

export const POST: APIRoute = ({ request }) =>
  api(async () => {
    const body = await readJson(request);
    return createOrder(getDb(), body);
  }, 201);
