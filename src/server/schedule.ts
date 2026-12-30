import cafe from "../data/cafe.json" with { type: "json" };
import type { Branch } from "./branches.ts";
import { invalid } from "./input.ts";

export const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const manilaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: cafe.timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const manilaDay = (now: number) => manilaDate.format(now);

export function checkDate(
  date: unknown,
  now: number,
  maxDaysAhead: number,
): asserts date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) invalid("Enter a valid date.");
  const day = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) {
    invalid("Enter a valid date.");
  }
  const today = Date.parse(`${manilaDate.format(now)}T00:00:00Z`);
  if (day < today || day > today + maxDaysAhead * DAY)
    invalid("Date is outside the days you can order for.");
}

export function isOpenDay(date: string, branch: Branch) {
  return branch.hours.days.includes(new Date(`${date}T00:00:00Z`).getUTCDay());
}

export function timeMinutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

export function slotMinutes(time: unknown, step: number, branch: Branch) {
  if (typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    invalid("Enter a valid time.");
  }
  const minutes = timeMinutes(time);
  const opening = timeMinutes(branch.hours.open);
  if (minutes < opening || (minutes - opening) % step !== 0) invalid("Choose a listed time.");
  return minutes;
}

export function formatTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function manilaInstant(date: string, time: string) {
  return Date.parse(`${date}T${time}:00+08:00`);
}
