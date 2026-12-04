import "server-only";

import { CAMPAIGN_FROM_HEADER } from "@/lib/email-campaigns/from";
import { sendTrackedSmtp } from "@/lib/outgoing-email/transport";
import { readSmtpConfig } from "@/lib/smtp-config";

export type CampaignSendResult =
  | { ok: true; messageId?: string | null; response?: string | null }
  | { ok: false; reason: "smtp_not_configured" | "send_failed"; detail?: string };

/**
 * SpaceMail mailbox hourly limits are a provider constraint, not a campaign business rule.
 * Tune EMAIL_CAMPAIGN_BATCH_SIZE and EMAIL_CAMPAIGN_BATCH_DELAY_MS instead of hard-coding a cap.
 */
export const CAMPAIGN_BATCH_SIZE = 10;
export const CAMPAIGN_BATCH_PAUSE_MS = 80_000;

export async function sendCampaignSmtpEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  uniqueKey?: string;
  sourceEventId?: string | null;
  recipientName?: string | null;
  locale?: string | null;
  userId?: string | null;
  audience?: "customer" | "internal";
}): Promise<CampaignSendResult> {
  if (!readSmtpConfig()) {
    return { ok: false, reason: "smtp_not_configured" };
  }

  const uniqueKey = input.uniqueKey?.trim() || `email_campaign_smtp:${input.to}:${Date.now()}`;
  const outcome = await sendTrackedSmtp({
    from: CAMPAIGN_FROM_HEADER,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    uniqueKey,
    category: uniqueKey.includes("test") ? "internal_test" : "marketing",
    sourceTable: "email_campaign_recipients",
    sourceEventId: input.sourceEventId,
    templateVersion: "email_campaigns",
    userId: input.userId,
    recipientName: input.recipientName,
    locale: input.locale,
    audience: input.audience,
  });
  if (outcome.outcome === "failed_before_acceptance" && outcome.reason === "no_smtp") {
    return { ok: false, reason: "smtp_not_configured" };
  }
  if (outcome.outcome === "failed_before_acceptance") {
    return { ok: false, reason: "send_failed", detail: outcome.error };
  }
  return {
    ok: true,
    messageId: outcome.outcome === "accepted" ? outcome.messageId : null,
    response: outcome.outcome === "accepted" ? outcome.response : null,
  };
}
