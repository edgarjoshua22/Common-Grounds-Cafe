import type { APIRoute } from "astro";
import { getDb } from "../../../server/db.ts";
import { api } from "../../../server/http.ts";
import { handlePaymongoEvent } from "../../../server/payments.ts";

export const POST: APIRoute = ({ request }) =>
  api(async () =>
    handlePaymongoEvent(getDb(), await request.text(), request.headers.get("Paymongo-Signature")),
  );
