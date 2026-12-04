import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingColumnError, isMissingRelationError, isPostgrestError } from "@/lib/supabase-errors";
import {
  categoryFromCalendarStage,
  categoryFromEmailEventType,
  classifyAudience,
  formatRecipientRole,
  templateVersionForCategory,
} from "./classify";
import { mergeHistoryRows } from "./filters";
import { reconstructPreview } from "./reconstruct";
import { sanitizeHtmlForPreview } from "./sanitize";
import {
  deliveryStatusFromCampaign,
  deliveryStatusFromEmailEvent,
  deliveryStatusFromLegacyReminder,
} from "./status";
import { purgeExpiredOutgoingEmailBodies } from "./log";
import {
  bodiesVisibleForRetention,
  OUTGOING_EMAILS_TABLE,
  type HistoryPreview,
  type HistoryRow,
  type OutgoingArchiveStatus,
  type OutgoingBodyKind,
  type OutgoingDeliveryStatus,
  type OutgoingEmailCategory,
  type OutgoingSourceTable,
} from "./types";

type ProfileLite = {
  id: string;
  display_name: string | null;
  role: string | null;
  role_chosen_at: string | null;
};

async function selectRows(
  table: string,
  columns: string[],
): Promise<Record<string, unknown>[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  for (const cols of columns) {
    const { data, error } = await admin.from(table).select(cols);
    if (!error) return ((data ?? []) as unknown) as Record<string, unknown>[];
    if (isPostgrestError(error) && isMissingRelationError(error)) return [];
    if (isPostgrestError(error) && isMissingColumnError(error)) continue;
    console.error(`[email-history] ${table} select failed`, error.message);
    return [];
  }
  return [];
}

async function loadProfiles(ids: string[]): Promise<Map<string, ProfileLite>> {
  const map = new Map<string, ProfileLite>();
  const admin = createAdminClient();
  if (!admin || ids.length === 0) return map;
  const unique = [...new Set(ids.filter(Boolean))];
  const { data } = await admin.from("profiles").select("id, display_name, role, role_chosen_at").in("id", unique);
  for (const row of data ?? []) {
    map.set(String(row.id), {
      id: String(row.id),
      display_name: typeof row.display_name === "string" ? row.display_name : null,
      role: typeof row.role === "string" ? row.role : null,
      role_chosen_at: typeof row.role_chosen_at === "string" ? row.role_chosen_at : null,
    });
  }
  return map;
}

async function loadAuthEmails(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const admin = createAdminClient();
  if (!admin) return map;
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    for (const user of data.users ?? []) {
      if (user.email) map.set(user.id, user.email);
    }
    if ((data.users ?? []).length < 1000) break;
    page += 1;
  }
  return map;
}

function str(row: Record<string, unknown>, key: string): string | null {
  const value = row[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function num(row: Record<string, unknown>, key: string): number | null {
  const value = row[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function reminderRow(input: {
  sourceTable: OutgoingSourceTable;
  category: OutgoingEmailCategory;
  row: Record<string, unknown>;
  profile: ProfileLite | undefined;
  email: string | null;
  forceUnconfirmed?: boolean;
}): HistoryRow | null {
  const email = input.email;
  if (!email) return null;
  const status = str(input.row, "status");
  const role = input.forceUnconfirmed
    ? "Unconfirmed role"
    : formatRecipientRole({
        sourceTable: input.sourceTable,
        storedRole: str(input.row, "email_role") ?? input.profile?.role,
        roleChosen: Boolean(input.profile?.role_chosen_at),
      });
  const smtpId = str(input.row, "smtp_message_id");
  const delivery = deliveryStatusFromLegacyReminder(status);
  return {
    id: String(input.row.id),
    sourceTable: input.sourceTable,
    sourceEventId: String(input.row.id),
    uniqueKey: str(input.row, "unique_key") ?? `${input.sourceTable}:${input.row.id}`,
    category: input.category,
    templateVersion: templateVersionForCategory(input.category, str(input.row, "locale")),
    userId: str(input.row, "user_id"),
    recipientName: input.profile?.display_name ?? null,
    recipientEmail: email,
    recipientRole: role,
    locale: str(input.row, "locale"),
    subject: null,
    sentAt: str(input.row, "sent_at") ?? str(input.row, "scheduled_for") ?? str(input.row, "created_at"),
    audience: classifyAudience(email),
    smtpMessageId: smtpId,
    smtpResponse: str(input.row, "smtp_response") ?? str(input.row, "last_error"),
    smtpAcceptedCount: num(input.row, "smtp_accepted_count"),
    smtpRejectedCount: num(input.row, "smtp_rejected_count"),
    deliveryStatus: delivery,
    failureReason: str(input.row, "last_error") ?? str(input.row, "skip_reason"),
    archiveStatus: "ineligible",
    archiveMailbox: null,
    archiveError: null,
    archivedAt: null,
    bodyKind: "reconstructed",
    hasStoredBody: false,
    previewIsReconstructed: true,
    fromHeader: "Stay With My Pet <info@staywithmypet.ee>",
    campaignId: str(input.row, "campaign_id"),
    campaignName: str(input.row, "campaign_id"),
    originSourceKey: `${input.sourceTable}:${input.row.id}`,
  };
}

function outgoingRow(row: Record<string, unknown>): HistoryRow {
  const sentAt = str(row, "sent_at");
  const html = bodiesVisibleForRetention({
    bodyRetainUntil: str(row, "body_retain_until"),
    bodyPurgedAt: str(row, "body_purged_at"),
  })
    ? str(row, "html_body")
    : null;
  return {
    id: String(row.id),
    sourceTable: "outgoing_emails",
    sourceEventId: str(row, "source_event_id"),
    uniqueKey: str(row, "unique_key") ?? String(row.id),
    category: (str(row, "category") as OutgoingEmailCategory) ?? "other_transactional",
    templateVersion: str(row, "template_version"),
    userId: str(row, "user_id"),
    recipientName: str(row, "recipient_name"),
    recipientEmail: str(row, "recipient_email") ?? "",
    recipientRole: str(row, "recipient_role") ?? "Unconfirmed role",
    locale: str(row, "locale"),
    subject: str(row, "subject"),
    sentAt,
    audience: str(row, "audience") === "internal" ? "internal" : "customer",
    smtpMessageId: str(row, "smtp_message_id"),
    smtpResponse: str(row, "smtp_response"),
    smtpAcceptedCount: num(row, "smtp_accepted_count"),
    smtpRejectedCount: num(row, "smtp_rejected_count"),
    deliveryStatus: (str(row, "delivery_status") as OutgoingDeliveryStatus) ?? "outcome_unknown",
    failureReason: str(row, "failure_reason"),
    archiveStatus: (str(row, "archive_status") as OutgoingArchiveStatus) ?? "not_attempted",
    archiveMailbox: str(row, "archive_mailbox"),
    archiveError: str(row, "archive_error"),
    archivedAt: str(row, "archived_at"),
    bodyKind: (str(row, "body_kind") as OutgoingBodyKind) ?? "none",
    hasStoredBody: Boolean(html),
    previewIsReconstructed: str(row, "body_kind") === "reconstructed" || !html,
    fromHeader: str(row, "from_header"),
    campaignId: str(row, "source_event_id"),
    campaignName: str(row, "template_version"),
    originSourceKey:
      str(row, "source_table") && str(row, "source_event_id")
        ? `${str(row, "source_table")}:${str(row, "source_event_id")}`
        : null,
  };
}

export async function outgoingLogTableReady(): Promise<boolean> {
  const admin = createAdminClient();
  if (!admin) return false;
  const { error } = await admin.from(OUTGOING_EMAILS_TABLE).select("id").limit(1);
  if (error && isPostgrestError(error) && isMissingRelationError(error)) return false;
  return !error;
}

export async function loadAllHistoryRows(): Promise<{ rows: HistoryRow[]; logTableReady: boolean }> {
  await purgeExpiredOutgoingEmailBodies().catch(() => undefined);
  const [
    outgoing,
    calendar,
    role,
    profile,
    listing,
    events,
    campaignRecipients,
    campaigns,
  ] = await Promise.all([
    selectRows(OUTGOING_EMAILS_TABLE, ["*"]),
    selectRows("calendar_reminder_events", [
      "id, user_id, campaign_id, email_role, stage, unique_key, status, skip_reason, locale, scheduled_for, sent_at, last_error, smtp_message_id, smtp_response, smtp_accepted_count, smtp_rejected_count, created_at",
    ]),
    selectRows("role_selection_reminder_events", [
      "id, user_id, campaign_id, stage, unique_key, status, skip_reason, locale, scheduled_for, sent_at, last_error, smtp_message_id, smtp_response, smtp_accepted_count, smtp_rejected_count, created_at",
    ]),
    selectRows("profile_completion_reminder_events", [
      "id, user_id, stage, unique_key, status, skip_reason, locale, email_role, scheduled_for, sent_at, last_error, created_at",
    ]),
    selectRows("listing_profile_completion_events", [
      "id, user_id, campaign_id, unique_key, status, skip_reason, locale, email_role, scheduled_for, sent_at, last_error, smtp_message_id, smtp_response, smtp_accepted_count, smtp_rejected_count, created_at",
    ]),
    selectRows("email_events", [
      "id, user_id, event_type, unique_key, sent_at, scheduled_for, created_at",
    ]),
    selectRows("email_campaign_recipients", [
      "id, campaign_id, user_id, display_name, email, language, status, sent_at, failure_reason, first_opened_at, created_at",
    ]),
    selectRows("email_campaigns", ["id, name, subject_en, subject_et, template_key"]),
  ]);

  const campaignName = new Map(
    campaigns.map((row) => [String(row.id), { name: str(row, "name"), subjectEn: str(row, "subject_en"), subjectEt: str(row, "subject_et") }]),
  );

  const userIds = [
    ...calendar,
    ...role,
    ...profile,
    ...listing,
    ...events,
    ...campaignRecipients,
  ]
    .map((row) => str(row, "user_id"))
    .filter((id): id is string => Boolean(id));

  const [profiles, emails] = await Promise.all([loadProfiles(userIds), loadAuthEmails()]);

  const legacy: HistoryRow[] = [];
  for (const row of calendar) {
    const userId = str(row, "user_id");
    const mapped = reminderRow({
      sourceTable: "calendar_reminder_events",
      category: categoryFromCalendarStage(str(row, "stage")),
      row,
      profile: userId ? profiles.get(userId) : undefined,
      email: userId ? emails.get(userId) ?? null : null,
    });
    if (mapped) legacy.push(mapped);
  }
  for (const row of role) {
    const userId = str(row, "user_id");
    const stage = Number(row.stage);
    const mapped = reminderRow({
      sourceTable: "role_selection_reminder_events",
      category: stage === 2 ? "role_selection_reminder_2" : "role_selection_reminder_1",
      row,
      profile: userId ? profiles.get(userId) : undefined,
      email: userId ? emails.get(userId) ?? null : null,
      forceUnconfirmed: true,
    });
    if (mapped) legacy.push(mapped);
  }
  for (const row of profile) {
    const userId = str(row, "user_id");
    const mapped = reminderRow({
      sourceTable: "profile_completion_reminder_events",
      category: str(row, "stage") === "second" ? "profile_completion_day10" : "profile_completion_day5",
      row,
      profile: userId ? profiles.get(userId) : undefined,
      email: userId ? emails.get(userId) ?? null : null,
    });
    if (mapped) legacy.push(mapped);
  }
  for (const row of listing) {
    const userId = str(row, "user_id");
    const mapped = reminderRow({
      sourceTable: "listing_profile_completion_events",
      category: "listing_profile_completion",
      row,
      profile: userId ? profiles.get(userId) : undefined,
      email: userId ? emails.get(userId) ?? null : null,
    });
    if (mapped) legacy.push(mapped);
  }
  for (const row of events) {
    const userId = str(row, "user_id");
    const email = userId ? emails.get(userId) ?? null : null;
    if (!email) continue;
    const eventType = str(row, "event_type") ?? "";
    const category = categoryFromEmailEventType(eventType);
    const profile = userId ? profiles.get(userId) : undefined;
    legacy.push({
      id: String(row.id),
      sourceTable: "email_events",
      sourceEventId: String(row.id),
      uniqueKey: str(row, "unique_key") ?? `email_events:${row.id}`,
      category,
      templateVersion: templateVersionForCategory(category, eventType),
      userId,
      recipientName: profile?.display_name ?? null,
      recipientEmail: email,
      recipientRole: formatRecipientRole({
        sourceTable: "email_events",
        storedRole: profile?.role,
        roleChosen: Boolean(profile?.role_chosen_at),
      }),
      locale: null,
      subject: null,
      sentAt: str(row, "sent_at") ?? str(row, "scheduled_for") ?? str(row, "created_at"),
      audience: classifyAudience(email),
      smtpMessageId: null,
      smtpResponse: null,
      smtpAcceptedCount: null,
      smtpRejectedCount: null,
      deliveryStatus: deliveryStatusFromEmailEvent(str(row, "sent_at")),
      failureReason: null,
      archiveStatus: "ineligible",
      archiveMailbox: null,
      archiveError: null,
      archivedAt: null,
      bodyKind: "reconstructed",
      hasStoredBody: false,
      previewIsReconstructed: true,
      fromHeader: "StayWithMyPet <info@staywithmypet.ee>",
      campaignId: eventType || null,
      campaignName: eventType || null,
      originSourceKey: `email_events:${row.id}`,
    });
  }
  for (const row of campaignRecipients) {
    const email = str(row, "email");
    if (!email) continue;
    const campaign = campaignName.get(String(row.campaign_id));
    const language = str(row, "language");
    const userId = str(row, "user_id");
    const profile = userId ? profiles.get(userId) : undefined;
    legacy.push({
      id: String(row.id),
      sourceTable: "email_campaign_recipients",
      sourceEventId: String(row.id),
      uniqueKey: `email_campaign_recipient:${row.id}`,
      category: "marketing",
      templateVersion: templateVersionForCategory("marketing", campaign?.name),
      userId,
      recipientName: str(row, "display_name") ?? profile?.display_name ?? null,
      recipientEmail: email,
      recipientRole: formatRecipientRole({
        sourceTable: "email_campaign_recipients",
        storedRole: profile?.role,
        roleChosen: Boolean(profile?.role_chosen_at),
      }),
      locale: language,
      subject: (language === "et" ? campaign?.subjectEt ?? campaign?.subjectEn : campaign?.subjectEn ?? campaign?.subjectEt) ?? null,
      sentAt: str(row, "sent_at") ?? str(row, "created_at"),
      audience: classifyAudience(email),
      smtpMessageId: null,
      smtpResponse: null,
      smtpAcceptedCount: null,
      smtpRejectedCount: null,
      deliveryStatus: deliveryStatusFromCampaign(str(row, "status")),
      failureReason: str(row, "failure_reason"),
      archiveStatus: "ineligible",
      archiveMailbox: null,
      archiveError: null,
      archivedAt: null,
      bodyKind: "reconstructed",
      hasStoredBody: false,
      previewIsReconstructed: true,
      fromHeader: "Stay With My Pet <info@staywithmypet.ee>",
      campaignId: str(row, "campaign_id"),
      campaignName: campaign?.name ?? str(row, "campaign_id"),
      originSourceKey: `email_campaign_recipients:${row.id}`,
    });
  }

  return {
    rows: mergeHistoryRows(outgoing.map(outgoingRow), legacy),
    logTableReady: await outgoingLogTableReady(),
  };
}

export function fillMissingSubjects(rows: HistoryRow[]): HistoryRow[] {
  return rows.map((row) => {
    if (row.subject) return row;
    try {
      const preview = reconstructPreview(row);
      return { ...row, subject: preview.row.subject };
    } catch {
      return row;
    }
  });
}

export async function loadHistoryPreview(source: string, id: string): Promise<HistoryPreview | null> {
  const { rows, logTableReady } = await loadAllHistoryRows();
  void logTableReady;
  const row = rows.find((item) => item.sourceTable === source && item.id === id);
  if (!row) return null;

  if (row.sourceTable === "outgoing_emails" && row.hasStoredBody) {
    const stored = await selectRows(OUTGOING_EMAILS_TABLE, ["id, html_body, text_body, body_kind, body_retain_until, body_purged_at"]);
    const match = stored.find((item) => String(item.id) === id);
    if (
      match &&
      typeof match.html_body === "string" &&
      bodiesVisibleForRetention({
        bodyRetainUntil: typeof match.body_retain_until === "string" ? match.body_retain_until : null,
        bodyPurgedAt: typeof match.body_purged_at === "string" ? match.body_purged_at : null,
      })
    ) {
      return {
        row,
        html: sanitizeHtmlForPreview(match.html_body),
        text: typeof match.text_body === "string" ? match.text_body : null,
        reconstructed: match.body_kind === "reconstructed",
        reconstructionNote:
          match.body_kind === "snapshot"
            ? "Stored snapshot captured at send time."
            : "Reconstructed snapshot stored after send.",
      };
    }
  }

  if (row.sourceTable === "email_campaign_recipients") {
    const campaigns = await selectRows("email_campaigns", ["id, html_en, html_et, subject_en, subject_et"]);
    const recipients = await selectRows("email_campaign_recipients", ["id, campaign_id, language, display_name"]);
    const recipient = recipients.find((item) => String(item.id) === id);
    const campaign = campaigns.find((item) => String(item.id) === String(recipient?.campaign_id));
    if (campaign) {
      const html =
        recipient?.language === "et" && typeof campaign.html_et === "string"
          ? campaign.html_et
          : typeof campaign.html_en === "string"
            ? campaign.html_en
            : null;
      return {
        row,
        html: html ? sanitizeHtmlForPreview(html) : null,
        text: null,
        reconstructed: true,
        reconstructionNote:
          "Reconstructed from the campaign template currently stored in email_campaigns. Tracking tokens and personalization may differ from the original send.",
      };
    }
  }

  return reconstructPreview(row);
}
