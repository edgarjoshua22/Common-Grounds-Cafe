import { ApiError, invalid } from "./input.ts";

export function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return Response.json(
      {
        error: error.code,
        message: error.message,
        ...(error.suggestions && { suggestions: error.suggestions }),
      },
      { status: error.status },
    );
  }
  return Response.json(
    { error: "internal", message: "Could not complete the request." },
    { status: 500 },
  );
}

export async function api(work: () => unknown, status = 200) {
  try {
    return Response.json(await work(), { status });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function readJson(request: Request, allowEmpty = false): Promise<unknown> {
  const body = await request.text();
  if (allowEmpty && !body.length) return {};
  if (
    request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  ) {
    invalid("Send an application/json body.");
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    invalid("Send valid JSON.");
  }
}
