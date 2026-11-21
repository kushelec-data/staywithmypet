import type { ProfileActiveMode } from "@/lib/profile-mode";
import type { ProfileRole } from "@/lib/profile-setup";
import type { ReminderEmailRole, ReminderLocale } from "@/lib/profile-completion-reminders/types";

export type CalendarReminderCohort = "organic" | "historical";

export type CalendarReminderStage = "first" | "second" | "third" | "recurring" | "expired_calendar";

export type CalendarReminderEventStatus =
  | "pending"
  | "sending"
  | "sent"
  | "skipped"
  | "failed_before_acceptance"
  | "outcome_unknown";

export type CalendarDateClass = "empty" | "upcoming" | "expired";

export type CalendarReminderSkipReason =
  | "disabled"
  | "dry_run"
  | "too_early"
  | "unknown_role"
  | "no_email"
  | "historical_rollout_blocked"
  | "already_sent"
  | "banned"
  | "no_account"
  | "internal_address"
  | "private_profile"
  | "unsubscribed"
  | "engagement_cooldown"
  | "same_day_duplicate"
  | "no_published_pet"
  | "calendar_populated"
  | "calendar_expired"
  | "stage_not_approved"
  | "daily_cap"
  | "no_smtp"
  | "missing_table"
  | "outcome_unknown"
  | "unresolved_delivery"
  | "inactive_paused";

export type CalendarReminderConfig = {
  campaignId: string;
  enabled: boolean;
  dryRun: boolean;
  historicalRolloutApproved: boolean;
  stage2Approved: boolean;
  stage3Approved: boolean;
  recurringApproved: boolean;
  expiredApproved: boolean;
  organicAfter: Date | null;
  dailyCap: number;
  excludedEmails: string[];
};

export type CalendarReminderEventState = {
  userId: string;
  uniqueKey: string;
  emailRole: ReminderEmailRole;
  stage: CalendarReminderStage;
  status: CalendarReminderEventStatus;
  skipReason: string | null;
  claimedAt: string | null;
  sentAt: string | null;
  attemptCount: number;
};

export type CalendarReminderUser = {
  userId: string;
  email: string | null;
  registeredAt: Date;
  firstPublicAt: Date | null;
  role: ProfileRole | null;
  activeMode: ProfileActiveMode | null;
  displayName: string | null;
  givenName: string | null;
  fullName: string | null;
  metadataName: string | null;
  locale: ReminderLocale | null;
  banned: boolean;
  hasAccount: boolean;
  hasProfile: boolean;
  isPublic: boolean;
  rolePending: boolean;
  unsubscribed: boolean;
  lastEngagementAt: Date | null;
  lastMeaningfulActivityAt: Date | null;
  publishedPetCount: number;
  parentCalendarClass: CalendarDateClass | "no_published_pet";
  friendCalendarClass: CalendarDateClass;
  parentCalendarMaxDate: string | null;
  friendCalendarMaxDate: string | null;
  needsParentReminder: boolean;
  needsFriendReminder: boolean;
};

export type CalendarReminderDecision =
  | {
      action: "send";
      emailRole: ReminderEmailRole;
      stage: CalendarReminderStage;
      cohort: CalendarReminderCohort;
      dueAt?: Date;
    }
  | { action: "skip"; reason: CalendarReminderSkipReason }
  | { action: "stop"; reason: "calendar_populated" | "private_profile" | "role_unconfirmed" };

export type CalendarReminderPreview = {
  userId: string;
  email: string;
  role: ReminderEmailRole;
  locale: ReminderLocale;
  cohort: CalendarReminderCohort;
  stage: CalendarReminderStage;
  firstName: string | null;
  ctaPath: string;
};
