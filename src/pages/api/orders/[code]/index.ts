import type { APIRoute } from "astro";
import { getDb } from "../../../../server/db.ts";
import { api } from "../../../../server/http.ts";
import { getOrder } from "../../../../server/orders.ts";

export const GET: APIRoute = ({ params }) => api(() => getOrder(getDb(), params.code ?? ""));
