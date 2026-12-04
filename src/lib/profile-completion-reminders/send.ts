import "server-only";

import { PROFILE_REMINDER_FROM } from "./config";
import { categoryFromUniqueKey } from "@/lib/outgoing-email/classify";
import { sendTrackedSmtp } from "@/lib/outgoing-email/transport";
import type { OutgoingSourceTable } from "@/lib/outgoing-email/types";
import type { ReminderSmtpOutcome } from "./smtp-outcome";

export type { ReminderSmtpOutcome };

function sourceTableFromUniqueKey(uniqueKey: string): OutgoingSourceTable {
  if (uniqueKey.startsWith("calendar_reminder") || uniqueKey.includes("calendar_reminder_v1")) {
    return uniqueKey.startsWith("internal_test") ? "outgoing_emails" : "calendar_reminder_events";
  }
  if (uniqueKey.startsWith("role_selection")) return "role_selection_reminder_events";
  if (uniqueKey.startsWith("listing_profile_completion")) return "listing_profile_completion_events";
  if (uniqueKey.includes("profile_completion")) return "profile_completion_reminder_events";
  return "outgoing_emails";
}

function logReminderSmtp(uniqueKey: string, outcome: ReminderSmtpOutcome) {
  if (outcome.outcome === "accepted") {
    console.info(
      JSON.stringify({
        event: "profile_reminder_smtp",
        uniqueKey,
        outcome: outcome.outcome,
        messageId: outcome.messageId,
        response: outcome.response,
        acceptedCount: outcome.acceptedCount,
        rejectedCount: outcome.rejectedCount,
      }),
    );
    return;
  }
  console.info(
    JSON.stringify({
      event: "profile_reminder_smtp",
      uniqueKey,
      outcome: outcome.outcome,
      reason: outcome.outcome === "failed_before_acceptance" ? outcome.reason : undefined,
      error: outcome.outcome === "failed_before_acceptance" || outcome.outcome === "outcome_unknown" ? outcome.error : undefined,
    }),
  );
}

export async function sendProfileReminderSmtp(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  uniqueKey: string;
}): Promise<ReminderSmtpOutcome> {
  const category = categoryFromUniqueKey(input.uniqueKey) ?? "other_transactional";
  const outcome = await sendTrackedSmtp({
    from: PROFILE_REMINDER_FROM,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    uniqueKey: input.uniqueKey,
    headers: { "X-SWMP-Reminder-Key": input.uniqueKey },
    category,
    sourceTable: sourceTableFromUniqueKey(input.uniqueKey),
    templateVersion: category,
  });
  logReminderSmtp(input.uniqueKey, outcome);
  return outcome;
}
