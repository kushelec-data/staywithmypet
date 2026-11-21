import "server-only";

import type { ReminderSmtpOutcome } from "@/lib/profile-completion-reminders/smtp-outcome";
import { CALENDAR_REMINDER_FROM } from "./config";
import { readSmtpConfig } from "@/lib/smtp-config";
import nodemailer from "nodemailer";
import {
  classifySmtpFailure,
  interpretSendMailInfo,
  sanitizeSmtpLogValue,
} from "@/lib/profile-completion-reminders/smtp-outcome";

export async function sendCalendarReminderSmtp(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  uniqueKey: string;
}): Promise<ReminderSmtpOutcome> {
  const smtp = readSmtpConfig();
  if (!smtp) {
    return { outcome: "failed_before_acceptance", reason: "no_smtp", error: "no_smtp" };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      auth: { user: smtp.user, pass: smtp.password },
    });
    const info = await transporter.sendMail({
      from: CALENDAR_REMINDER_FROM,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      headers: { "X-SWMP-Calendar-Reminder-Key": input.uniqueKey },
    });
    return interpretSendMailInfo({
      to: input.to,
      accepted: info.accepted,
      rejected: info.rejected,
      messageId: info.messageId,
      response: info.response,
    });
  } catch (err) {
    const classified = classifySmtpFailure(err);
    const error = sanitizeSmtpLogValue(err instanceof Error ? err.message : String(err));
    return classified === "failed_before_acceptance"
      ? { outcome: "failed_before_acceptance", reason: "connection", error }
      : { outcome: "outcome_unknown", error };
  }
}
