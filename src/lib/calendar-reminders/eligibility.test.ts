import { describe, expect, it } from "vitest";
import { CALENDAR_REMINDER_CAMPAIGN_ID } from "./config";
import { decideCalendarReminderAction, isEngagementCooldownActive } from "./eligibility";
import type {
  CalendarReminderConfig,
  CalendarReminderEventState,
  CalendarReminderUser,
} from "./types";

const NOW = new Date("2026-11-21T12:00:00.000Z");

function daysAgo(days: number): Date {
  const date = new Date(NOW);
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

function config(overrides: Partial<CalendarReminderConfig> = {}): CalendarReminderConfig {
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
    excludedEmails: ["info@staywithmypet.ee", "kusheducation@gmail.com"],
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
    lastMeaningfulActivityAt: daysAgo(3),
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

function parent(overrides: Partial<CalendarReminderUser> = {}): CalendarReminderUser {
  return friend({
    userId: "parent-1",
    email: "parent@example.com",
    role: "pet_parent",
    activeMode: "pet_parent",
    parentCalendarClass: "empty",
    friendCalendarClass: "empty",
    publishedPetCount: 1,
    needsParentReminder: true,
    needsFriendReminder: false,
    ...overrides,
  });
}

function event(
  status: CalendarReminderEventState["status"],
  overrides: Partial<CalendarReminderEventState> = {},
): CalendarReminderEventState {
  const stage = overrides.stage ?? "first";
  const emailRole = overrides.emailRole ?? "pet_friend";
  return {
    userId: "friend-1",
    uniqueKey: `${CALENDAR_REMINDER_CAMPAIGN_ID}_${stage}_${emailRole}_friend-1`,
    emailRole,
    stage,
    status,
    skipReason: null,
    claimedAt: NOW.toISOString(),
    sentAt: status === "sent" ? NOW.toISOString() : null,
    attemptCount: 1,
    ...overrides,
  };
}

describe("calendar reminder eligibility", () => {
  it("sends Reminder 1 to a public Pet Friend with an empty calendar", () => {
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend(),
        events: [],
      }),
    ).toEqual({ action: "send", emailRole: "pet_friend", stage: "first", cohort: "historical" });
  });

  it("sends Reminder 1 to a public Pet Parent with a published pet and no dates", () => {
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: parent(),
        events: [],
      }),
    ).toEqual({ action: "send", emailRole: "pet_parent", stage: "first", cohort: "historical" });
  });

  it("does not treat an expired calendar as Reminder 1 empty", () => {
    const decision = decideCalendarReminderAction({
      now: NOW,
      config: config(),
      user: friend({
        friendCalendarClass: "expired",
        friendCalendarMaxDate: "2026-11-01",
        needsFriendReminder: false,
      }),
      events: [],
    });
    expect(decision).toEqual({ action: "skip", reason: "stage_not_approved" });
  });

  it("stops when upcoming dates exist", () => {
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend({
          friendCalendarClass: "upcoming",
          needsFriendReminder: false,
        }),
        events: [],
      }),
    ).toEqual({ action: "stop", reason: "calendar_populated" });
  });

  it("skips private, unconfirmed, unsubscribed, internal, and cooldown users", () => {
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend({ isPublic: false }),
        events: [],
      }),
    ).toEqual({ action: "stop", reason: "private_profile" });
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend({ rolePending: true, role: null }),
        events: [],
      }),
    ).toEqual({ action: "stop", reason: "role_unconfirmed" });
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend({ unsubscribed: true }),
        events: [],
      }),
    ).toEqual({ action: "skip", reason: "unsubscribed" });
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend({ email: "kusheducation@gmail.com" }),
        events: [],
      }),
    ).toEqual({ action: "skip", reason: "internal_address" });
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend({ lastEngagementAt: new Date("2026-11-15T11:13:31.361Z") }),
        events: [],
      }),
    ).toEqual({ action: "skip", reason: "engagement_cooldown" });
  });

  it("blocks historical send until rollout is approved", () => {
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config({ historicalRolloutApproved: false }),
        user: friend(),
        events: [],
      }),
    ).toEqual({ action: "skip", reason: "historical_rollout_blocked" });
  });

  it("waits five calendar days after first_public_at for organic users", () => {
    const organic = friend({
      firstPublicAt: new Date("2026-11-21T08:00:00.000Z"),
    });
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: organic,
        events: [],
      }),
    ).toEqual({ action: "skip", reason: "too_early" });
    expect(
      decideCalendarReminderAction({
        now: new Date("2026-11-26T12:00:00.000Z"),
        config: config(),
        user: organic,
        events: [],
      }),
    ).toEqual({ action: "send", emailRole: "pet_friend", stage: "first", cohort: "organic" });
  });

  it("does not send Reminder 2 until its template is approved", () => {
    expect(
      decideCalendarReminderAction({
        now: new Date("2026-11-28T12:00:00.000Z"),
        config: config(),
        user: friend(),
        events: [event("sent", { sentAt: "2026-11-21T12:00:00.000Z" })],
      }),
    ).toEqual({ action: "skip", reason: "stage_not_approved" });
  });

  it("prevents two calendar reminder emails to the same user on the same UTC day", () => {
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend({
          role: "both",
          needsParentReminder: true,
          needsFriendReminder: true,
          parentCalendarClass: "empty",
          publishedPetCount: 1,
        }),
        events: [],
        sentUserIdsToday: new Set(["friend-1"]),
      }),
    ).toEqual({ action: "skip", reason: "same_day_duplicate" });
  });

  it("never retries sending or outcome_unknown", () => {
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend(),
        events: [event("sending")],
      }),
    ).toEqual({ action: "skip", reason: "unresolved_delivery" });
    expect(
      decideCalendarReminderAction({
        now: NOW,
        config: config(),
        user: friend(),
        events: [event("outcome_unknown")],
      }),
    ).toEqual({ action: "skip", reason: "unresolved_delivery" });
  });

  it("uses a seven UTC-calendar-day engagement cooldown", () => {
    expect(isEngagementCooldownActive(new Date("2026-11-15T11:13:31.361Z"), NOW)).toBe(true);
    expect(
      isEngagementCooldownActive(new Date("2026-11-15T11:13:31.361Z"), new Date("2026-11-22T09:45:00.000Z")),
    ).toBe(false);
  });
});
