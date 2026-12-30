import type { APIRoute } from "astro";
import { handleMessenger } from "../../../server/messenger.ts";

export const GET: APIRoute = ({ request }) => handleMessenger(request);
export const POST = GET;
