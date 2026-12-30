import type { APIRoute } from "astro";
import { getDb } from "../../server/db.ts";
import { answer } from "../../server/desk.ts";
import { api, readJson } from "../../server/http.ts";
import { fields } from "../../server/input.ts";

export const POST: APIRoute = ({ request }) =>
  api(async () => {
    const { text } = fields(await readJson(request), ["text"]);
    return answer(getDb(), text);
  });
