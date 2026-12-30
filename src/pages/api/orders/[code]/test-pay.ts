import type { APIRoute } from "astro";
import { getDb } from "../../../../server/db.ts";
import { api, readJson } from "../../../../server/http.ts";
import { fields } from "../../../../server/input.ts";
import { payLocalTest } from "../../../../server/payments.ts";

export const POST: APIRoute = ({ request, params }) =>
  api(async () => {
    fields(await readJson(request, true), []);
    payLocalTest(getDb(), params.code ?? "");
    return { ok: true };
  });
