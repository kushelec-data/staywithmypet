import { utcCalendarDaysSince } from "@/lib/profile-completion-reminders/eligibility";
import type { ReminderEmailRole } from "@/lib/profile-completion-reminders/types";
import {
  CALENDAR_ENGAGEMENT_COOLDOWN_DAYS,
  CALENDAR_EXPIRED_MIN_SINCE_REMINDER_DAYS,
  CALENDAR_EXPIRED_WAIT_DAYS,
  CALENDAR_INACTIVE_ACTIVITY_DAYS,
  CALENDAR_ORGANIC_MIN_DAYS,
  CALENDAR_PAUSE_INACTIVITY_DAYS,
  CALENDAR_RECURRING_ACTIVE_GAP_DAYS,
  CALENDAR_RECURRING_MIN_DAYS_AFTER_FIRST,
  CALENDAR_RECURRING_MIN_GAP_DAYS,
  CALENDAR_RECURRING_INACTIVE_GAP_DAYS,
  CALENDAR_STAGE2_DELAY_MS,
  CALENDAR_STAGE3_DELAY_MS,
  isExcludedCalendarEmail,
} from "./config";
import { addIsoDays, isoDaysBetween, todayIsoInTimeZone } from "./dates";
import type {
  CalendarReminderCohort,
  CalendarReminderConfig,
  CalendarReminderDecision,
  CalendarReminderEventState,
  CalendarReminderStage,
  CalendarReminderUser,
} from "./types";

export function calendarReminderCohort(
  firstPublicAt: Date | null,
  organicAfter: Date | null,
): CalendarReminderCohort {
  if (organicAfter && firstPublicAt && firstPublicAt.getTime() >= organicAfter.getTime()) {
    return "organic";
  }
  return "historical";
}

export function preferredCalendarEmailRole(user: CalendarReminderUser): ReminderEmailRole | null {
  if (user.needsParentReminder && user.needsFriendReminder) {
    return user.activeMode === "pet_friend" ? "pet_friend" : "pet_parent";
  }
  if (user.needsParentReminder) return "pet_parent";
  if (user.needsFriendReminder) return "pet_friend";
  return null;
}

function eventsFor(
  events: CalendarReminderEventState[],
  role: ReminderEmailRole,
  stage: CalendarReminderStage,
): CalendarReminderEventState[] {
  return events.filter((event) => event.emailRole === role && event.stage === stage);
}

function latestSent(events: CalendarReminderEventState[]): CalendarReminderEventState | null {
  const sent = events
    .filter((event) => event.status === "sent" && event.sentAt)
    .sort((a, b) => String(a.sentAt).localeCompare(String(b.sentAt)));
  return sent.at(-1) ?? null;
}

function deliveryUnresolved(event: CalendarReminderEventState | null): boolean {
  return event?.status === "sending" || event?.status === "outcome_unknown";
}

export function isEngagementCooldownActive(
  lastEngagementAt: Date | null,
  now: Date,
  cooldownDays = CALENDAR_ENGAGEMENT_COOLDOWN_DAYS,
): boolean {
  if (!lastEngagementAt) return false;
  return utcCalendarDaysSince(lastEngagementAt, now) < cooldownDays;
}

function stageDue(sentAt: string | Date | null | undefined, delayMs: number, now: Date): boolean {
  if (!sentAt) return false;
  const timestamp = typeof sentAt === "string" ? Date.parse(sentAt) : sentAt.getTime();
  if (!Number.isFinite(timestamp)) return false;
  return now.getTime() >= timestamp + delayMs;
}

function lastCalendarReminderSentAt(events: CalendarReminderEventState[]): Date | null {
  const latest = latestSent(events);
  return latest?.sentAt ? new Date(latest.sentAt) : null;
}

function inactivePaused(user: CalendarReminderUser, now: Date): boolean {
  if (!user.lastMeaningfulActivityAt) return false;
  return utcCalendarDaysSince(user.lastMeaningfulActivityAt, now) >= CALENDAR_PAUSE_INACTIVITY_DAYS;
}

function recurringGapDays(user: CalendarReminderUser, now: Date): number {
  const activity = user.lastMeaningfulActivityAt;
  if (!activity) return CALENDAR_RECURRING_INACTIVE_GAP_DAYS;
  return utcCalendarDaysSince(activity, now) >= CALENDAR_INACTIVE_ACTIVITY_DAYS
    ? CALENDAR_RECURRING_INACTIVE_GAP_DAYS
    : CALENDAR_RECURRING_ACTIVE_GAP_DAYS;
}

export function decideCalendarReminderAction(input: {
  now: Date;
  config: CalendarReminderConfig;
  user: CalendarReminderUser;
  events: CalendarReminderEventState[];
  sentUserIdsToday?: Set<string>;
}): CalendarReminderDecision {
  const { now, config, user, events } = input;
  if (user.banned) return { action: "skip", reason: "banned" };
  if (!user.hasAccount) return { action: "skip", reason: "no_account" };
  if (!user.email) return { action: "skip", reason: "no_email" };
  if (isExcludedCalendarEmail(user.email, config.excludedEmails)) {
    return { action: "skip", reason: "internal_address" };
  }
  if (user.unsubscribed) return { action: "skip", reason: "unsubscribed" };
  if (!user.isPublic) return { action: "stop", reason: "private_profile" };
  if (user.rolePending || !user.role) return { action: "stop", reason: "role_unconfirmed" };

  const parentUpcoming = user.parentCalendarClass === "upcoming";
  const friendUpcoming = user.friendCalendarClass === "upcoming";
  if (
    (user.role === "pet_parent" && parentUpcoming) ||
    (user.role === "pet_friend" && friendUpcoming) ||
    (user.role === "both" && parentUpcoming && friendUpcoming)
  ) {
    return { action: "stop", reason: "calendar_populated" };
  }

  const emailRole = preferredCalendarEmailRole(user);
  if (!emailRole) {
    const parentOnlyNoPet =
      (user.role === "pet_parent" || user.role === "both") &&
      user.parentCalendarClass === "no_published_pet" &&
      !user.needsFriendReminder;
    if (parentOnlyNoPet) {
      return { action: "skip", reason: "no_published_pet" };
    }
    if (user.parentCalendarClass === "expired" || user.friendCalendarClass === "expired") {
      return decideExpired({ now, config, user, events });
    }
    return { action: "skip", reason: "calendar_populated" };
  }

  if (input.sentUserIdsToday?.has(user.userId)) {
    return { action: "skip", reason: "same_day_duplicate" };
  }
  if (isEngagementCooldownActive(user.lastEngagementAt, now)) {
    return { action: "skip", reason: "engagement_cooldown" };
  }

  const roleEvents = events.filter((event) => event.emailRole === emailRole);
  const first = eventsFor(roleEvents, emailRole, "first").at(-1) ?? null;
  const second = eventsFor(roleEvents, emailRole, "second").at(-1) ?? null;
  const third = eventsFor(roleEvents, emailRole, "third").at(-1) ?? null;
  const unresolved = [first, second, third, ...eventsFor(roleEvents, emailRole, "recurring")].find(deliveryUnresolved);
  if (unresolved) return { action: "skip", reason: "unresolved_delivery" };

  const stillEmpty =
    emailRole === "pet_parent" ? user.needsParentReminder : user.needsFriendReminder;
  if (!stillEmpty) {
    return decideExpired({ now, config, user, events, emailRole });
  }

  const cohort = calendarReminderCohort(user.firstPublicAt, config.organicAfter);

  if (first?.status === "sent") {
    if (second?.status !== "sent" && !config.stage2Approved) {
      if (!config.stage3Approved && !config.recurringApproved) {
        return { action: "skip", reason: "stage_not_approved" };
      }
    }
    if (second?.status !== "sent") {
      if (!config.stage2Approved) {
        return maybeLaterStages({ now, config, user, events, emailRole, first, second, third, cohort });
      }
      if (!first.sentAt || !stageDue(first.sentAt, CALENDAR_STAGE2_DELAY_MS, now)) {
        return { action: "skip", reason: "too_early" };
      }
      return {
        action: "send",
        emailRole,
        stage: "second",
        cohort,
        dueAt: new Date(Date.parse(first.sentAt) + CALENDAR_STAGE2_DELAY_MS),
      };
    }
    return maybeLaterStages({ now, config, user, events, emailRole, first, second, third, cohort });
  }

  if (first?.status === "skipped") return { action: "skip", reason: "already_sent" };

  if (cohort === "organic") {
    const publishedAt = user.firstPublicAt;
    if (!publishedAt) return { action: "skip", reason: "too_early" };
    if (utcCalendarDaysSince(publishedAt, now) < CALENDAR_ORGANIC_MIN_DAYS) {
      return { action: "skip", reason: "too_early" };
    }
  } else if (!config.historicalRolloutApproved) {
    return { action: "skip", reason: "historical_rollout_blocked" };
  }

  return { action: "send", emailRole, stage: "first", cohort };
}

function maybeLaterStages(input: {
  now: Date;
  config: CalendarReminderConfig;
  user: CalendarReminderUser;
  events: CalendarReminderEventState[];
  emailRole: ReminderEmailRole;
  first: CalendarReminderEventState | null;
  second: CalendarReminderEventState | null;
  third: CalendarReminderEventState | null;
  cohort: CalendarReminderCohort;
}): CalendarReminderDecision {
  const { now, config, user, events, emailRole, first, second, third, cohort } = input;
  if (second?.status === "sent" && third?.status !== "sent") {
    if (!config.stage3Approved) {
      return config.recurringApproved
        ? decideRecurring({ now, config, user, events, emailRole, first, cohort })
        : { action: "skip", reason: "stage_not_approved" };
    }
    if (!first?.sentAt || !stageDue(first.sentAt, CALENDAR_STAGE3_DELAY_MS, now)) {
      return { action: "skip", reason: "too_early" };
    }
    return {
      action: "send",
      emailRole,
      stage: "third",
      cohort,
      dueAt: new Date(Date.parse(first.sentAt) + CALENDAR_STAGE3_DELAY_MS),
    };
  }
  if (config.recurringApproved) {
    return decideRecurring({ now, config, user, events, emailRole, first, cohort });
  }
  return { action: "skip", reason: "stage_not_approved" };
}

function decideRecurring(input: {
  now: Date;
  config: CalendarReminderConfig;
  user: CalendarReminderUser;
  events: CalendarReminderEventState[];
  emailRole: ReminderEmailRole;
  first: CalendarReminderEventState | null;
  cohort: CalendarReminderCohort;
}): CalendarReminderDecision {
  const { now, user, events, emailRole, first, cohort } = input;
  if (inactivePaused(user, now)) return { action: "skip", reason: "inactive_paused" };
  if (!first?.sentAt) return { action: "skip", reason: "too_early" };
  if (utcCalendarDaysSince(new Date(first.sentAt), now) < CALENDAR_RECURRING_MIN_DAYS_AFTER_FIRST) {
    return { action: "skip", reason: "too_early" };
  }
  const last = lastCalendarReminderSentAt(events.filter((event) => event.emailRole === emailRole));
  if (last && utcCalendarDaysSince(last, now) < CALENDAR_RECURRING_MIN_GAP_DAYS) {
    return { action: "skip", reason: "too_early" };
  }
  const gap = recurringGapDays(user, now);
  if (last && utcCalendarDaysSince(last, now) < gap) {
    return { action: "skip", reason: "too_early" };
  }
  return { action: "send", emailRole, stage: "recurring", cohort };
}

function decideExpired(input: {
  now: Date;
  config: CalendarReminderConfig;
  user: CalendarReminderUser;
  events: CalendarReminderEventState[];
  emailRole?: ReminderEmailRole | null;
}): CalendarReminderDecision {
  const { now, config, user, events } = input;
  if (!config.expiredApproved) return { action: "skip", reason: "stage_not_approved" };
  const role =
    input.emailRole ??
    (user.parentCalendarClass === "expired"
      ? "pet_parent"
      : user.friendCalendarClass === "expired"
        ? "pet_friend"
        : null);
  if (!role) return { action: "skip", reason: "calendar_expired" };
  const maxDate =
    role === "pet_parent" ? user.parentCalendarMaxDate : user.friendCalendarMaxDate;
  if (!maxDate) return { action: "skip", reason: "calendar_expired" };
  const today = todayIsoInTimeZone(now);
  if (isoDaysBetween(maxDate, today) < CALENDAR_EXPIRED_WAIT_DAYS) {
    return { action: "skip", reason: "too_early" };
  }
  const last = lastCalendarReminderSentAt(events.filter((event) => event.emailRole === role));
  if (last && utcCalendarDaysSince(last, now) < CALENDAR_EXPIRED_MIN_SINCE_REMINDER_DAYS) {
    return { action: "skip", reason: "too_early" };
  }
  if (addIsoDays(maxDate, CALENDAR_EXPIRED_WAIT_DAYS) > today) {
    return { action: "skip", reason: "too_early" };
  }
  return {
    action: "send",
    emailRole: role,
    stage: "expired_calendar",
    cohort: calendarReminderCohort(user.firstPublicAt, config.organicAfter),
  };
}
