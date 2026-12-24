import "server-only";

import { createHash, randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { compileRfc822 } from "./mime";
import { readSmtpConfig } from "@/lib/smtp-config";
import {
  classifySmtpFailure,
  interpretSendMailInfo,
  sanitizeSmtpLogValue,
  type ReminderSmtpOutcome,
} from "@/lib/profile-completion-reminders/smtp-outcome";
import { archiveAcceptedMessage } from "./archive";
import { classifyAudience } from "./classify";
import { shouldBlockAutomatedCustomerSend } from "@/lib/internal-accounts";
import { recordOutgoingEmail } from "./log";
import { stripSensitiveEmailContent } from "./sanitize";
import { deliveryStatusFromSmtpOutcome } from "./status";
import type {
  OutgoingAudience,
  OutgoingEmailCategory,
  OutgoingSourceTable,
} from "./types";

export type TrackedSmtpInput = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  uniqueKey: string;
  headers?: Record<string, string>;
  replyTo?: string;
  category: OutgoingEmailCategory;
  sourceTable: OutgoingSourceTable;
  sourceEventId?: string | null;
  templateVersion?: string | null;
  userId?: string | null;
  recipientName?: string | null;
  recipientRole?: string | null;
  locale?: string | null;
  audience?: OutgoingAudience;
};

async function compileRaw(input: TrackedSmtpInput, messageId: string, date: Date): Promise<Buffer> {
  return compileRfc822({
    from: input.from,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    messageId,
    date,
    headers: input.headers,
    replyTo: input.replyTo,
  });
}

export async function sendTrackedSmtp(input: TrackedSmtpInput): Promise<ReminderSmtpOutcome> {
  const smtp = readSmtpConfig();
  const uniqueKey = input.uniqueKey;
  const audience = classifyAudience(input.to, input.audience);
  if (
    shouldBlockAutomatedCustomerSend({
      email: input.to,
      category: input.category,
      uniqueKey: input.uniqueKey,
      audience: input.audience,
    })
  ) {
    return {
      outcome: "failed_before_acceptance",
      reason: "rejected",
      error: "internal_address",
    };
  }
  const subject = stripSensitiveEmailContent(input.subject);
  const html = stripSensitiveEmailContent(input.html);
  const text = stripSensitiveEmailContent(input.text);

  if (!smtp) {
    const outcome: ReminderSmtpOutcome = {
      outcome: "failed_before_acceptance",
      reason: "no_smtp",
      error: "no_smtp",
    };
    await recordOutgoingEmail({
      uniqueKey,
      sourceTable: input.sourceTable,
      sourceEventId: input.sourceEventId,
      category: input.category,
      templateVersion: input.templateVersion,
      userId: input.userId,
      recipientEmail: input.to,
      recipientName: input.recipientName,
      recipientRole: input.recipientRole,
      locale: input.locale,
      audience,
      subject,
      html,
      text,
      fromHeader: input.from,
      deliveryStatus: "failed",
      failureReason: "no_smtp",
    }).catch(() => undefined);
    return outcome;
  }

  const messageId = `<${randomUUID()}@staywithmypet.ee>`;
  const date = new Date();
  let raw: Buffer | null = null;
  try {
    raw = await compileRaw({ ...input, subject, html, text }, messageId, date).catch(() => null);
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      auth: { user: smtp.user, pass: smtp.password },
    });
    const info = await transporter.sendMail({
      from: input.from,
      to: input.to,
      subject,
      html,
      text,
      messageId,
      date,
      replyTo: input.replyTo,
      headers: input.headers,
    });
    const outcome = interpretSendMailInfo({
      to: input.to,
      accepted: info.accepted,
      rejected: info.rejected,
      messageId: info.messageId || messageId,
      response: info.response,
    });
    const deliveryStatus = deliveryStatusFromSmtpOutcome(outcome);
    await recordOutgoingEmail({
      uniqueKey,
      sourceTable: input.sourceTable,
      sourceEventId: input.sourceEventId,
      category: input.category,
      templateVersion: input.templateVersion,
      userId: input.userId,
      recipientEmail: input.to,
      recipientName: input.recipientName,
      recipientRole: input.recipientRole,
      locale: input.locale,
      audience,
      subject,
      html,
      text,
      fromHeader: input.from,
      smtpMessageId: outcome.outcome === "accepted" ? outcome.messageId : messageId,
      smtpResponse: outcome.outcome === "accepted" ? outcome.response : sanitizeSmtpLogValue(info.response),
      smtpAcceptedCount: outcome.outcome === "accepted" ? outcome.acceptedCount : null,
      smtpRejectedCount: outcome.outcome === "accepted" ? outcome.rejectedCount : null,
      deliveryStatus,
      failureReason: outcome.outcome === "accepted" ? null : "smtp_not_accepted",
      rfc822: raw,
    }).catch(() => undefined);

    if (outcome.outcome === "accepted") {
      await archiveAcceptedMessage({
        uniqueKey,
        messageId: outcome.messageId ?? messageId,
        raw,
        record: true,
      }).catch(() => undefined);
    }
    return outcome;
  } catch (err) {
    const classified = classifySmtpFailure(err);
    const error = sanitizeSmtpLogValue(err instanceof Error ? err.message : String(err));
    const outcome: ReminderSmtpOutcome =
      classified === "failed_before_acceptance"
        ? { outcome: "failed_before_acceptance", reason: "connection", error }
        : { outcome: "outcome_unknown", error };
    await recordOutgoingEmail({
      uniqueKey,
      sourceTable: input.sourceTable,
      sourceEventId: input.sourceEventId,
      category: input.category,
      templateVersion: input.templateVersion,
      userId: input.userId,
      recipientEmail: input.to,
      recipientName: input.recipientName,
      recipientRole: input.recipientRole,
      locale: input.locale,
      audience,
      subject,
      html,
      text,
      fromHeader: input.from,
      smtpMessageId: messageId,
      deliveryStatus: classified === "failed_before_acceptance" ? "failed" : "outcome_unknown",
      failureReason: error,
      rfc822: raw,
    }).catch(() => undefined);
    return outcome;
  }
}

export function rfc822Sha256(raw: Buffer): string {
  return createHash("sha256").update(raw).digest("hex");
}
