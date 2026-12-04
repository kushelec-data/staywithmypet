import type { ReminderSmtpOutcome } from "@/lib/profile-completion-reminders/smtp-outcome";
import type { OutgoingDeliveryStatus } from "./types";

/** SMTP 250 is never confirmed delivery. */
export function deliveryStatusFromSmtpOutcome(outcome: ReminderSmtpOutcome): OutgoingDeliveryStatus {
  if (outcome.outcome === "accepted") return "smtp_accepted";
  if (outcome.outcome === "failed_before_acceptance") return "failed";
  return "outcome_unknown";
}

export function deliveryStatusFromLegacyReminder(status: string | null | undefined): OutgoingDeliveryStatus {
  if (status === "sent") return "smtp_accepted";
  if (status === "failed_before_acceptance") return "failed";
  if (status === "outcome_unknown") return "outcome_unknown";
  if (status === "pending" || status === "sending") return "scheduled";
  if (status === "skipped") return "attempted";
  return "outcome_unknown";
}

export function deliveryStatusFromCampaign(status: string | null | undefined): OutgoingDeliveryStatus {
  if (status === "sent") return "outcome_unknown";
  if (status === "failed") return "failed";
  if (status === "pending") return "scheduled";
  return "outcome_unknown";
}

export function deliveryStatusFromEmailEvent(sentAt: string | null | undefined): OutgoingDeliveryStatus {
  return sentAt ? "outcome_unknown" : "scheduled";
}

export function neverMarkDeliveredFromSmtp(status: OutgoingDeliveryStatus): OutgoingDeliveryStatus {
  if (status === "confirmed_delivered") return "smtp_accepted";
  return status;
}
