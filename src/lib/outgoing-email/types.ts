export const OUTGOING_EMAILS_TABLE = "outgoing_emails";

export const EMAIL_HISTORY_TIME_ZONE = "Europe/Tallinn";

export const EMAIL_BODY_RETENTION_MONTHS = 24;

/** Approximate duration for tests and comments. Canonical retention is 24 calendar months. */
export const EMAIL_BODY_RETENTION_MS = 24 * 30 * 24 * 60 * 60 * 1000;

export function bodyRetainUntilIso(from = new Date()): string {
  const retain = new Date(from.getTime());
  retain.setUTCMonth(retain.getUTCMonth() + EMAIL_BODY_RETENTION_MONTHS);
  return retain.toISOString();
}

export function bodiesVisibleForRetention(input: {
  bodyRetainUntil?: string | null;
  bodyPurgedAt?: string | null;
  now?: number;
}): boolean {
  if (input.bodyPurgedAt) return false;
  if (!input.bodyRetainUntil) return true;
  return Date.parse(input.bodyRetainUntil) > (input.now ?? Date.now());
}

export type OutgoingAudience = "customer" | "internal";

export type OutgoingBodyKind = "snapshot" | "reconstructed" | "none";

export type OutgoingDeliveryStatus =
  | "scheduled"
  | "attempted"
  | "smtp_accepted"
  | "failed"
  | "outcome_unknown"
  | "bounced"
  | "confirmed_delivered";

export type OutgoingArchiveStatus =
  | "not_attempted"
  | "provider_auto_filed"
  | "appended"
  | "duplicate_skipped"
  | "failed"
  | "disabled"
  | "ineligible";

export type OutgoingEmailCategory =
  | "welcome_registration"
  | "email_verification"
  | "role_selection_reminder_1"
  | "role_selection_reminder_2"
  | "profile_completion_day5"
  | "profile_completion_day10"
  | "listing_profile_completion"
  | "calendar_reminder_1"
  | "calendar_reminder_2"
  | "calendar_reminder_3"
  | "calendar_reminder_recurring"
  | "calendar_reminder_expired"
  | "marketing"
  | "membership_payment"
  | "care_request"
  | "chat_message"
  | "password_reset"
  | "other_transactional"
  | "contact_form"
  | "internal_test";

export type OutgoingSourceTable =
  | "outgoing_emails"
  | "calendar_reminder_events"
  | "role_selection_reminder_events"
  | "profile_completion_reminder_events"
  | "listing_profile_completion_events"
  | "email_events"
  | "email_campaign_recipients"
  | "contact_form";

export type HistoryRow = {
  id: string;
  sourceTable: OutgoingSourceTable;
  sourceEventId: string | null;
  uniqueKey: string;
  category: OutgoingEmailCategory;
  templateVersion: string | null;
  userId: string | null;
  recipientName: string | null;
  recipientEmail: string;
  recipientRole: string;
  locale: string | null;
  subject: string | null;
  sentAt: string | null;
  audience: OutgoingAudience;
  smtpMessageId: string | null;
  smtpResponse: string | null;
  smtpAcceptedCount: number | null;
  smtpRejectedCount: number | null;
  deliveryStatus: OutgoingDeliveryStatus;
  failureReason: string | null;
  archiveStatus: OutgoingArchiveStatus;
  archiveMailbox: string | null;
  archiveError: string | null;
  archivedAt: string | null;
  bodyKind: OutgoingBodyKind;
  hasStoredBody: boolean;
  previewIsReconstructed: boolean;
  fromHeader: string | null;
  campaignId: string | null;
  campaignName: string | null;
  originSourceKey: string | null;
};

export type HistoryPreview = {
  row: HistoryRow;
  html: string | null;
  text: string | null;
  reconstructed: boolean;
  reconstructionNote: string | null;
};

export type HistoryFilters = {
  q?: string;
  category?: OutgoingEmailCategory | "all";
  audience?: OutgoingAudience | "all";
  status?: OutgoingDeliveryStatus | "all";
  email?: string;
  campaign?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export type DailyStat = {
  day: string;
  total: number;
  smtpAccepted: number;
  failed: number;
  unknown: number;
  internal: number;
};

export const CATEGORY_LABELS: Record<OutgoingEmailCategory, string> = {
  welcome_registration: "Welcome / registration",
  email_verification: "Email verification",
  role_selection_reminder_1: "Role-selection Reminder 1",
  role_selection_reminder_2: "Role-selection Reminder 2",
  profile_completion_day5: "Day 5 profile-completion",
  profile_completion_day10: "Day 10 profile-completion",
  listing_profile_completion: "Listing-profile completion",
  calendar_reminder_1: "Calendar Reminder 1",
  calendar_reminder_2: "Calendar Reminder 2",
  calendar_reminder_3: "Calendar Reminder 3",
  calendar_reminder_recurring: "Recurring calendar reminder",
  calendar_reminder_expired: "Expired-calendar reminder",
  marketing: "Marketing",
  membership_payment: "Membership / payment",
  care_request: "Care-request notification",
  chat_message: "Chat / message notification",
  password_reset: "Password reset",
  other_transactional: "Other transactional",
  contact_form: "Contact form",
  internal_test: "Internal test",
};

export const DELIVERY_STATUS_LABELS: Record<OutgoingDeliveryStatus, string> = {
  scheduled: "Scheduled",
  attempted: "Attempted",
  smtp_accepted: "SMTP accepted (not inbox-confirmed)",
  failed: "Failed",
  outcome_unknown: "Outcome unknown",
  bounced: "Bounced",
  confirmed_delivered: "Confirmed delivered",
};

export const ARCHIVE_STATUS_LABELS: Record<OutgoingArchiveStatus, string> = {
  not_attempted: "Not attempted",
  provider_auto_filed: "Found in Sent (provider)",
  appended: "IMAP APPEND",
  duplicate_skipped: "Already in Sent",
  failed: "Archive failed",
  disabled: "Archiving off",
  ineligible: "Ineligible (no original snapshot)",
};
