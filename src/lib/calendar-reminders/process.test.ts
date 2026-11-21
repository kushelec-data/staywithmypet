import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CALENDAR_REMINDER_CAMPAIGN_ID, readCalendarReminderConfig } from "./config";
import { processCalendarReminders, type CalendarReminderProcessorDeps } from "./process";
import type { CalendarReminderConfig, CalendarReminderEventState, CalendarReminderUser } from "./types";
import type { CalendarWriteResult } from "./store";

const NOW = new Date("2026-11-21T12:00:00.000Z");

function daysAgo(days: number): Date {
  const date = new Date(NOW);
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

function enabledConfig(overrides: Partial<CalendarReminderConfig> = {}): CalendarReminderConfig {
  return {
    campaignId: CALENDAR_REMINDER_CAMPAIGN_ID,
    enabled: true,
    dryRun: false,
    historicalRolloutApproved: true,
    stage2Approved: false,
    stage3Approved: false,
    recurringApproved: false,
    expiredApproved: false,
    organicAfter: new Date("2026-11-21T00:00:00.000Z"),
    dailyCap: 50,
    excludedEmails: ["info@staywithmypet.ee"],
    ...overrides,
  };
}

function friend(overrides: Partial<CalendarReminderUser> = {}): CalendarReminderUser {
  return {
    userId: "friend-1",
    email: "friend@example.com",
    registeredAt: daysAgo(40),
    firstPublicAt: null,
    role: "pet_friend",
    activeMode: "pet_friend",
    displayName: "Alex",
    givenName: "Alex",
    fullName: "Alex Example",
    metadataName: null,
    locale: "en",
    banned: false,
    hasAccount: true,
    hasProfile: true,
    isPublic: true,
    rolePending: false,
    unsubscribed: false,
    lastEngagementAt: null,
    lastMeaningfulActivityAt: daysAgo(2),
    publishedPetCount: 0,
    parentCalendarClass: "no_published_pet",
    friendCalendarClass: "empty",
    parentCalendarMaxDate: null,
    friendCalendarMaxDate: null,
    needsParentReminder: false,
    needsFriendReminder: true,
    ...overrides,
  };
}

function makeDeps(input: {
  users: CalendarReminderUser[];
  events?: Map<string, CalendarReminderEventState[]>;
  sentToday?: number;
  recheck?: CalendarReminderProcessorDeps["recheck"];
  send?: CalendarReminderProcessorDeps["send"];
}): CalendarReminderProcessorDeps & { claims: string[]; sentKeys: string[]; subjects: string[] } {
  const claims: string[] = [];
  const sentKeys: string[] = [];
  const subjects: string[] = [];
  return {
    claims,
    sentKeys,
    subjects,
    loadAudience: async () => input.users,
    loadEvents: async () => ({ ok: true, byUser: input.events ?? new Map() }),
    sentToday: async () => input.sentToday ?? 0,
    claim: async ({ userId }) => {
      claims.push(userId);
      return "claimed";
    },
    markSent: async (userId) => {
      sentKeys.push(userId);
      return { ok: true } satisfies CalendarWriteResult;
    },
    markFailedBeforeAcceptance: async () => ({ ok: true }),
    markOutcomeUnknown: async () => ({ ok: true }),
    markSkipped: async () => ({ ok: true }),
    recheck: input.recheck ?? (async () => "eligible"),
    send:
      input.send ??
      (async ({ subject, uniqueKey }) => {
        subjects.push(subject);
        sentKeys.push(uniqueKey);
        return {
          outcome: "accepted" as const,
          messageId: "<id@staywithmypet.ee>",
          response: "250 queued",
          acceptedCount: 1,
          rejectedCount: 0,
        };
      }),
  };
}

describe("calendar reminder processor", () => {
  it("stays disabled until the enabled flag is explicit", async () => {
    const result = await processCalendarReminders({
      now: NOW,
      config: enabledConfig({ enabled: false }),
      deps: makeDeps({ users: [friend()] }),
    });
    expect(result.disabled).toBe(true);
    expect(result.sent).toBe(0);
  });

  it("does not send when dry-run is on", async () => {
    const deps = makeDeps({ users: [friend()] });
    const result = await processCalendarReminders({
      now: NOW,
      config: enabledConfig({ dryRun: true }),
      deps,
    });
    expect(result.sent).toBe(0);
    expect(deps.claims).toEqual([]);
    expect(result.preview).toHaveLength(1);
  });

  it("sends Reminder 1 after claim and recheck", async () => {
    const deps = makeDeps({ users: [friend()] });
    const result = await processCalendarReminders({
      now: NOW,
      config: enabledConfig(),
      deps,
    });
    expect(result.sent).toBe(1);
    expect(deps.claims).toEqual(["friend-1"]);
    expect(deps.subjects[0]).toContain("furry friend");
  });

  it("skips SMTP when the calendar is populated on recheck", async () => {
    const deps = makeDeps({
      users: [friend()],
      recheck: async () => "populated",
    });
    const result = await processCalendarReminders({
      now: NOW,
      config: enabledConfig(),
      deps,
    });
    expect(result.sent).toBe(0);
    expect(result.stoppedComplete).toBe(1);
    expect(deps.subjects).toEqual([]);
  });

  it("does not send Reminder 2 even if eligibility would allow it", async () => {
    const deps = makeDeps({
      users: [friend()],
      events: new Map([
        [
          "friend-1",
          [
            {
              userId: "friend-1",
              uniqueKey: `${CALENDAR_REMINDER_CAMPAIGN_ID}_first_pet_friend_friend-1`,
              emailRole: "pet_friend",
              stage: "first",
              status: "sent",
              skipReason: null,
              claimedAt: daysAgo(6).toISOString(),
              sentAt: daysAgo(6).toISOString(),
              attemptCount: 1,
            },
          ],
        ],
      ]),
    });
    const result = await processCalendarReminders({
      now: NOW,
      config: enabledConfig({ stage2Approved: true }),
      deps,
    });
    expect(result.sent).toBe(0);
    expect(deps.subjects).toEqual([]);
  });

  it("reports migrationRequired when the tracking table is missing", async () => {
    const deps = makeDeps({ users: [friend()] });
    deps.loadEvents = async () => ({ ok: false, reason: "missing_table" });
    const result = await processCalendarReminders({
      now: NOW,
      config: enabledConfig(),
      deps,
    });
    expect(result.migrationRequired).toBe(true);
    expect(result.sent).toBe(0);
  });

  it("keeps calendar flags fail-closed and isolated from other campaigns", () => {
    const parsed = readCalendarReminderConfig({});
    expect(parsed.enabled).toBe(false);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.historicalRolloutApproved).toBe(false);
    expect(parsed.stage2Approved).toBe(false);
    const vercel = readFileSync(join(process.cwd(), "vercel.json"), "utf8");
    expect(vercel).toContain("/api/cron/calendar-reminders");
    const route = readFileSync(join(process.cwd(), "src/app/api/cron/calendar-reminders/route.ts"), "utf8");
    expect(route).toContain("processCalendarReminders");
    expect(route).not.toContain("processProfileCompletionReminders");
    expect(route).not.toContain("processListingProfileCompletion");
    expect(route).not.toContain("processRoleSelectionReminders");
  });
});
