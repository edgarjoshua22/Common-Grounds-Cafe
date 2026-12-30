import { randomBytes } from "node:crypto";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly suggestions?: string[];

  constructor(status: number, code: string, message: string, suggestions?: string[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.suggestions = suggestions;
  }
}

export function invalid(message: string): never {
  throw new ApiError(400, "invalid_input", message);
}

export function fields(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Expected an object.");
  if (Object.keys(value).some((key) => !keys.includes(key))) invalid("Unknown field.");
  return value as Record<string, unknown>;
}

export function text(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || value.length > max || !value.trim()) {
    invalid(`Enter a valid ${label}.`);
  }
  return value.trim();
}

export function optionalText(value: unknown, label: string, max: number): string | null {
  if (value === undefined || value === "") return null;
  return text(value, label, max);
}

export function positiveInt(value: unknown, label: string, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    invalid(`Enter a valid ${label}.`);
  }
  return value;
}

export function createCode() {
  return randomBytes(12).toString("hex");
}

export function notFound(): never {
  throw new ApiError(404, "not_found", "No record found for that code.");
}
