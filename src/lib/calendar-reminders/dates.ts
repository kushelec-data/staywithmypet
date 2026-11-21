import { normalizeAvailabilityDates } from "@/lib/pet-availability";
import { parseProfileDetails, profileCalendarSelectedDates } from "@/lib/profile-details";
import { CALENDAR_TIME_ZONE } from "./config";
import type { CalendarDateClass } from "./types";

export function todayIsoInTimeZone(now: Date = new Date(), timeZone = CALENDAR_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function classifyCalendarDates(
  dates: string[],
  todayIso: string,
): CalendarDateClass {
  const normalized = normalizeAvailabilityDates(dates);
  if (normalized.length === 0) return "empty";
  if (normalized.some((date) => date >= todayIso)) return "upcoming";
  return "expired";
}

export function maxCalendarDate(dates: string[]): string | null {
  const normalized = normalizeAvailabilityDates(dates);
  return normalized.at(-1) ?? null;
}

export function addIsoDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, (month ?? 1) - 1, (day ?? 1) + days));
  return date.toISOString().slice(0, 10);
}

export function isoDaysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00.000Z`);
  const to = Date.parse(`${toIso}T00:00:00.000Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.floor((to - from) / 86_400_000);
}

export function petCalendarDates(row: Record<string, unknown>): string[] {
  const details =
    row.details && typeof row.details === "object" && !Array.isArray(row.details)
      ? (row.details as Record<string, unknown>)
      : {};
  return normalizeAvailabilityDates(row.availability_dates ?? details.availability_dates);
}

export function isPublishedPet(row: Record<string, unknown>): boolean {
  return row.is_active !== false && row.is_public !== false;
}

export function friendCalendarDates(details: unknown): string[] {
  return profileCalendarSelectedDates(parseProfileDetails(details));
}
