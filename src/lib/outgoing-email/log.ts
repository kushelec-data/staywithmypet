import "server-only";

import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingRelationError, isPostgrestError } from "@/lib/supabase-errors";
import { classifyAudience } from "./classify";
import { isOutgoingEmailLogEnabled } from "./config";
import { looksLikePasswordResetOrAuthEmail, stripSensitiveEmailContent } from "./sanitize";
import { neverMarkDeliveredFromSmtp } from "./status";
import {
  bodyRetainUntilIso,
  OUTGOING_EMAILS_TABLE,
  type OutgoingArchiveStatus,
  type OutgoingAudience,
  type OutgoingBodyKind,
  type OutgoingDeliveryStatus,
  type OutgoingEmailCategory,
  type OutgoingSourceTable,
} from "./types";

export type OutgoingEmailWrite = {
  uniqueKey: string;
  sourceTable: OutgoingSourceTable;
  sourceEventId?: string | null;
  category: OutgoingEmailCategory;
  templateVersion?: string | null;
  userId?: string | null;
  recipientEmail: string;
  recipientName?: string | null;
  recipientRole?: string | null;
  locale?: string | null;
  audience?: OutgoingAudience;
  subject?: string | null;
  html?: string | null;
  text?: string | null;
  bodyKind?: OutgoingBodyKind;
  fromHeader?: string | null;
  smtpMessageId?: string | null;
  smtpResponse?: string | null;
  smtpAcceptedCount?: number | null;
  smtpRejectedCount?: number | null;
  deliveryStatus: OutgoingDeliveryStatus;
  failureReason?: string | null;
  sentAt?: string | null;
  archiveStatus?: OutgoingArchiveStatus;
  archiveMailbox?: string | null;
  archiveError?: string | null;
  archivedAt?: string | null;
  rfc822?: Buffer | null;
};

function sha256(buffer: Buffer | null | undefined): string | null {
  if (!buffer?.length) return null;
  return createHash("sha256").update(buffer).digest("hex");
}

export async function recordOutgoingEmail(input: OutgoingEmailWrite): Promise<{ id: string | null; skipped: boolean }> {
  if (!isOutgoingEmailLogEnabled()) return { id: null, skipped: true };
  const admin = createAdminClient();
  if (!admin) return { id: null, skipped: true };

  const sensitive = looksLikePasswordResetOrAuthEmail(input.subject, input.html);
  const html = sensitive ? null : stripSensitiveEmailContent(input.html);
  const text = sensitive ? null : stripSensitiveEmailContent(input.text);
  const now = new Date();
  const row = {
    unique_key: input.uniqueKey.slice(0, 500),
    source_table: input.sourceTable,
    source_event_id: input.sourceEventId ?? null,
    category: input.category,
    template_version: input.templateVersion ?? null,
    user_id: input.userId ?? null,
    recipient_email: input.recipientEmail.trim().toLowerCase(),
    recipient_name: input.recipientName ?? null,
    recipient_role: input.recipientRole ?? null,
    locale: input.locale ?? null,
    audience: classifyAudience(input.recipientEmail, input.audience),
    subject: input.subject ? stripSensitiveEmailContent(input.subject).slice(0, 500) : null,
    html_body: html || null,
    text_body: text || null,
    body_kind: sensitive ? "none" : (input.bodyKind ?? (html ? "snapshot" : "none")),
    body_retain_until: bodyRetainUntilIso(now),
    from_header: input.fromHeader ?? null,
    smtp_message_id: input.smtpMessageId ?? null,
    smtp_response: input.smtpResponse ?? null,
    smtp_accepted_count: input.smtpAcceptedCount ?? null,
    smtp_rejected_count: input.smtpRejectedCount ?? null,
    delivery_status: neverMarkDeliveredFromSmtp(input.deliveryStatus),
    failure_reason: input.failureReason ?? null,
    sent_at: input.sentAt ?? (input.deliveryStatus === "scheduled" ? null : now.toISOString()),
    archive_status: input.archiveStatus ?? "not_attempted",
    archive_mailbox: input.archiveMailbox ?? null,
    archive_error: input.archiveError ?? null,
    archived_at: input.archivedAt ?? null,
    rfc822_sha256: sha256(input.rfc822),
    updated_at: now.toISOString(),
  };

  const { data, error } = await admin
    .from(OUTGOING_EMAILS_TABLE)
    .upsert(row, { onConflict: "unique_key" })
    .select("id")
    .maybeSingle();

  if (error) {
    if (isPostgrestError(error) && isMissingRelationError(error)) {
      console.warn("[outgoing-email] table missing; skip log");
      return { id: null, skipped: true };
    }
    console.error("[outgoing-email] log failed", error.message);
    return { id: null, skipped: true };
  }
  void purgeExpiredOutgoingEmailBodies().catch(() => undefined);
  return { id: data?.id ? String(data.id) : null, skipped: false };
}

export async function purgeExpiredOutgoingEmailBodies(): Promise<{ purged: number }> {
  if (!isOutgoingEmailLogEnabled()) return { purged: 0 };
  const admin = createAdminClient();
  if (!admin) return { purged: 0 };
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from(OUTGOING_EMAILS_TABLE)
    .update({
      html_body: null,
      text_body: null,
      body_purged_at: now,
      updated_at: now,
    })
    .lte("body_retain_until", now)
    .is("body_purged_at", null)
    .or("html_body.not.is.null,text_body.not.is.null")
    .select("id");
  if (error) {
    if (isPostgrestError(error) && isMissingRelationError(error)) return { purged: 0 };
    console.error("[outgoing-email] body purge failed", error.message);
    return { purged: 0 };
  }
  return { purged: data?.length ?? 0 };
}

export async function updateOutgoingArchive(input: {
  uniqueKey: string;
  archiveStatus: OutgoingArchiveStatus;
  archiveMailbox?: string | null;
  archiveError?: string | null;
}): Promise<void> {
  const admin = createAdminClient();
  if (!admin) return;
  const { error } = await admin
    .from(OUTGOING_EMAILS_TABLE)
    .update({
      archive_status: input.archiveStatus,
      archive_mailbox: input.archiveMailbox ?? null,
      archive_error: input.archiveError ? input.archiveError.slice(0, 400) : null,
      archived_at: input.archiveStatus === "failed" || input.archiveStatus === "disabled" ? null : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("unique_key", input.uniqueKey);
  if (error && !(isPostgrestError(error) && isMissingRelationError(error))) {
    console.error("[outgoing-email] archive status update failed", error.message);
  }
}

export async function loadOutgoingEmailByUniqueKey(uniqueKey: string) {
  const admin = createAdminClient();
  if (!admin) return null;
  const { data, error } = await admin
    .from(OUTGOING_EMAILS_TABLE)
    .select("*")
    .eq("unique_key", uniqueKey)
    .maybeSingle();
  if (error) return null;
  return data;
}
