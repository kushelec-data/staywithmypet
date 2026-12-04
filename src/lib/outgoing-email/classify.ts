import { isExcludedReminderEmail } from "@/lib/profile-completion-reminders/config";
import type { OutgoingAudience, OutgoingEmailCategory, OutgoingSourceTable } from "./types";

export function classifyAudience(email: string | null | undefined, explicit?: OutgoingAudience): OutgoingAudience {
  if (explicit) return explicit;
  return isExcludedReminderEmail(email) ? "internal" : "customer";
}

export function formatRecipientRole(input: {
  sourceTable: OutgoingSourceTable;
  storedRole?: string | null;
  roleChosen?: boolean | null;
}): string {
  if (input.sourceTable === "role_selection_reminder_events") return "Unconfirmed role";
  const role = (input.storedRole ?? "").trim().toLowerCase();
  if (input.roleChosen === false && (role === "" || role === "not_chosen")) return "Unconfirmed role";
  if (role === "pet_parent") return "Pet Parent";
  if (role === "pet_friend") return "Pet Friend";
  if (role === "both") return "Both";
  if (!role || role === "not_chosen") return "Unconfirmed role";
  return input.storedRole ?? "Unconfirmed role";
}

export function categoryFromCalendarStage(stage: string | null | undefined): OutgoingEmailCategory {
  if (stage === "second") return "calendar_reminder_2";
  if (stage === "third") return "calendar_reminder_3";
  if (stage === "recurring") return "calendar_reminder_recurring";
  if (stage === "expired_calendar") return "calendar_reminder_expired";
  return "calendar_reminder_1";
}

export function categoryFromEmailEventType(eventType: string | null | undefined): OutgoingEmailCategory {
  const type = eventType ?? "";
  if (type.startsWith("welcome_")) return "welcome_registration";
  if (type === "email_verified") return "email_verification";
  if (type === "new_message") return "chat_message";
  if (type.startsWith("membership_")) return "membership_payment";
  if (
    type.startsWith("request_") ||
    type.startsWith("booking_") ||
    type.startsWith("review_reminder")
  ) {
    return "care_request";
  }
  if (type === "profile_completed" || type === "profile_verified" || type === "phone_verified" || type === "match_digest") {
    return "other_transactional";
  }
  return "other_transactional";
}

export function categoryFromUniqueKey(uniqueKey: string | null | undefined): OutgoingEmailCategory | null {
  const key = uniqueKey ?? "";
  if (key.startsWith("internal_test") || key.includes("imap_probe") || key.includes("INTERNAL TEST")) {
    return "internal_test";
  }
  if (key.startsWith("calendar_reminder")) {
    if (key.includes("_second_") || key.includes(":second:")) return "calendar_reminder_2";
    if (key.includes("_third_")) return "calendar_reminder_3";
    if (key.includes("recurring")) return "calendar_reminder_recurring";
    if (key.includes("expired")) return "calendar_reminder_expired";
    return "calendar_reminder_1";
  }
  if (key.startsWith("role_selection_reminder")) {
    return key.includes("_2_") || key.endsWith("_2") ? "role_selection_reminder_2" : "role_selection_reminder_1";
  }
  if (key.startsWith("listing_profile_completion")) return "listing_profile_completion";
  if (key.includes("profile_completion") && key.includes("second")) return "profile_completion_day10";
  if (key.includes("profile_completion")) return "profile_completion_day5";
  if (key.startsWith("email_campaign")) return "marketing";
  if (key.startsWith("contact_form")) return "contact_form";
  if (key.startsWith("welcome_")) return "welcome_registration";
  if (key.startsWith("new_message_")) return "chat_message";
  if (key.startsWith("match_digest_")) return "other_transactional";
  if (key.startsWith("membership_")) return "membership_payment";
  return null;
}

export function templateVersionForCategory(category: OutgoingEmailCategory, extra?: string | null): string {
  const base: Record<OutgoingEmailCategory, string> = {
    welcome_registration: "email_events / welcome",
    email_verification: "email_events / email_verified",
    role_selection_reminder_1: "role_selection_reminder_v1 / stage 1",
    role_selection_reminder_2: "role_selection_reminder_v1 / stage 2",
    profile_completion_day5: "profile_completion_reminder / first",
    profile_completion_day10: "profile_completion_reminder / second",
    listing_profile_completion: "listing_profile_completion_v1",
    calendar_reminder_1: "calendar_reminder_v1 / first",
    calendar_reminder_2: "calendar_reminder_v1 / second",
    calendar_reminder_3: "calendar_reminder_v1 / third",
    calendar_reminder_recurring: "calendar_reminder_v1 / recurring",
    calendar_reminder_expired: "calendar_reminder_v1 / expired_calendar",
    marketing: "email_campaigns",
    membership_payment: "email_events / membership",
    care_request: "email_events / booking",
    chat_message: "email_events / new_message",
    password_reset: "supabase_auth / not_logged",
    other_transactional: "email_events",
    contact_form: "contact_form",
    internal_test: "internal_test",
  };
  return extra ? `${base[category]} / ${extra}` : base[category];
}
