import "server-only";

import type { ReminderSmtpOutcome } from "@/lib/profile-completion-reminders/smtp-outcome";
import { CALENDAR_REMINDER_FROM } from "./config";
import { categoryFromUniqueKey } from "@/lib/outgoing-email/classify";
import { sendTrackedSmtp } from "@/lib/outgoing-email/transport";

export async function sendCalendarReminderSmtp(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  uniqueKey: string;
}): Promise<ReminderSmtpOutcome> {
  return sendTrackedSmtp({
    from: CALENDAR_REMINDER_FROM,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    uniqueKey: input.uniqueKey,
    headers: { "X-SWMP-Calendar-Reminder-Key": input.uniqueKey },
    category: categoryFromUniqueKey(input.uniqueKey) ?? "calendar_reminder_1",
    sourceTable: input.uniqueKey.startsWith("internal_test") ? "outgoing_emails" : "calendar_reminder_events",
    templateVersion: "calendar_reminder_v1",
  });
}
