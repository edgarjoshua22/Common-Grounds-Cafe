import type { APIRoute } from "astro";
import { getDb } from "../../../../server/db.ts";
import { api, readJson } from "../../../../server/http.ts";
import { fields } from "../../../../server/input.ts";
import { startCheckout } from "../../../../server/payments.ts";

export const POST: APIRoute = ({ request, params, url }) =>
  api(async () => {
    fields(await readJson(request, true), []);
    return startCheckout(getDb(), params.code ?? "", process.env.PUBLIC_ORIGIN || url.origin);
  });
