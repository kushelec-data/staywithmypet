import { isExcludedReminderEmail } from "@/lib/profile-completion-reminders/config";
import type { ReminderEmailRole } from "@/lib/profile-completion-reminders/types";
import type { CalendarReminderConfig, CalendarReminderStage } from "./types";

function envFlag(env: NodeJS.ProcessEnv, name: string, defaultValue: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === "true" || raw === "1" || raw === "yes") return true;
  if (raw === "false" || raw === "0" || raw === "no") return false;
  return defaultValue;
}

function envDate(env: NodeJS.ProcessEnv, name: string): Date | null {
  const raw = env[name]?.trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function envInt(env: NodeJS.ProcessEnv, name: string, defaultValue: number): number {
  const raw = env[name]?.trim();
  if (!raw) return defaultValue;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return defaultValue;
  return Math.min(1000, Math.max(1, parsed));
}

export const CALENDAR_REMINDER_CAMPAIGN_ID = "calendar_reminder_v1";
export const CALENDAR_REMINDER_FROM = "Stay With My Pet <info@staywithmypet.ee>";
export const CALENDAR_REMINDER_INTERNAL_TEST_SUBJECT_PREFIX =
  "[SWMP INTERNAL TEST — CALENDAR REMINDER 1]";
export const CALENDAR_PARENT_CTA_PATH = "/dashboard/calendar?calendar=pet";
export const CALENDAR_FRIEND_CTA_PATH = "/dashboard/calendar?calendar=friend";
export const CALENDAR_TIME_ZONE = "Europe/Tallinn";

export const CALENDAR_ORGANIC_MIN_DAYS = 5;
export const CALENDAR_ENGAGEMENT_COOLDOWN_DAYS = 7;
export const CALENDAR_STAGE2_DELAY_MS = 5 * 24 * 60 * 60 * 1000;
export const CALENDAR_STAGE3_DELAY_MS = 15 * 24 * 60 * 60 * 1000;
export const CALENDAR_RECURRING_MIN_DAYS_AFTER_FIRST = 45;
export const CALENDAR_RECURRING_ACTIVE_GAP_DAYS = 30;
export const CALENDAR_RECURRING_INACTIVE_GAP_DAYS = 60;
export const CALENDAR_RECURRING_MIN_GAP_DAYS = 30;
export const CALENDAR_INACTIVE_ACTIVITY_DAYS = 60;
export const CALENDAR_PAUSE_INACTIVITY_DAYS = 180;
export const CALENDAR_EXPIRED_WAIT_DAYS = 7;
export const CALENDAR_EXPIRED_MIN_SINCE_REMINDER_DAYS = 30;

export const DEFAULT_CALENDAR_REMINDER_EXCLUSIONS = [
  "info@staywithmypet.ee",
  "kusheducation@gmail.com",
  "gerly.kullamaa@gmail.com",
  "gerlykullamaa@gmail.com",
  "drbridgeforce@gmail.com",
  "kushfrance2016@gmail.com",
  "gerly_4@hotmail.com",
];

export function calendarReminderCtaPath(role: ReminderEmailRole): string {
  return role === "pet_parent" ? CALENDAR_PARENT_CTA_PATH : CALENDAR_FRIEND_CTA_PATH;
}

export function calendarReminderUniqueKey(
  userId: string,
  stage: CalendarReminderStage,
  role: ReminderEmailRole,
  extra?: string | null,
  campaignId: string = CALENDAR_REMINDER_CAMPAIGN_ID,
): string {
  const suffix = extra?.trim() ? `_${extra.trim()}` : "";
  return `${campaignId}_${stage}_${role}_${userId}${suffix}`;
}

export function parseCalendarExcludedEmails(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.CALENDAR_REMINDER_EXCLUDE_EMAILS?.trim() ?? "";
  const extra = raw
    ? raw
        .split(/[,;\n]+/)
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean)
    : [];
  return [...new Set([...DEFAULT_CALENDAR_REMINDER_EXCLUSIONS, ...extra])];
}

export function isExcludedCalendarEmail(
  email: string | null | undefined,
  excludedEmails: string[] = DEFAULT_CALENDAR_REMINDER_EXCLUSIONS,
): boolean {
  return isExcludedReminderEmail(email, excludedEmails);
}

/** Fail closed until Reminder 1 flags are explicit. Later stages stay off until approved. */
export function readCalendarReminderConfig(
  env: NodeJS.ProcessEnv = process.env,
): CalendarReminderConfig {
  return {
    campaignId: CALENDAR_REMINDER_CAMPAIGN_ID,
    enabled: envFlag(env, "CALENDAR_REMINDER_ENABLED", false),
    dryRun: envFlag(env, "CALENDAR_REMINDER_DRY_RUN", true),
    historicalRolloutApproved: envFlag(env, "CALENDAR_REMINDER_HISTORICAL_ROLLOUT", false),
    stage2Approved: envFlag(env, "CALENDAR_REMINDER_STAGE2_APPROVED", false),
    stage3Approved: envFlag(env, "CALENDAR_REMINDER_STAGE3_APPROVED", false),
    recurringApproved: envFlag(env, "CALENDAR_REMINDER_RECURRING_APPROVED", false),
    expiredApproved: envFlag(env, "CALENDAR_REMINDER_EXPIRED_APPROVED", false),
    organicAfter: envDate(env, "CALENDAR_REMINDER_ORGANIC_AFTER"),
    dailyCap: envInt(env, "CALENDAR_REMINDER_DAILY_CAP", 50),
    excludedEmails: parseCalendarExcludedEmails(env),
  };
}
