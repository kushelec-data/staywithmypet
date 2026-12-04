import { buildCalendarReminder1Email } from "@/lib/calendar-reminders/templates";
import { buildEmailTemplate, type EmailEventType } from "@/lib/emails";
import { buildListingProfileCompletionEmail } from "@/lib/listing-profile-completion/templates";
import { buildProfileCompletionReminderEmail } from "@/lib/profile-completion-reminders/templates";
import {
  buildRoleSelectionReminder1Email,
  buildRoleSelectionReminder2Email,
} from "@/lib/role-selection-reminders/templates";
import type { ReminderEmailRole, ReminderLocale } from "@/lib/profile-completion-reminders/types";
import { sanitizeHtmlForPreview } from "./sanitize";
import type { HistoryPreview, HistoryRow } from "./types";

function asLocale(value: string | null | undefined): ReminderLocale {
  return value === "et" ? "et" : "en";
}

function asRole(value: string | null | undefined): ReminderEmailRole {
  return value?.toLowerCase().includes("friend") ? "pet_friend" : "pet_parent";
}

function firstName(name: string | null): string | null {
  const part = name?.trim().split(/\s+/)[0];
  return part || null;
}

export function reconstructPreview(row: HistoryRow): HistoryPreview {
  const note =
    "Reconstructed from the current template. This is not the original MIME snapshot from send time.";
  try {
    if (row.category === "calendar_reminder_1") {
      const template = buildCalendarReminder1Email({
        role: asRole(row.recipientRole),
        locale: asLocale(row.locale),
        firstName: firstName(row.recipientName),
      });
      return done(row, template.html, template.text, template.subject);
    }
    if (row.category === "role_selection_reminder_1") {
      const template = buildRoleSelectionReminder1Email(asLocale(row.locale));
      return done(row, template.html, template.text, template.subject);
    }
    if (row.category === "role_selection_reminder_2") {
      const template = buildRoleSelectionReminder2Email(asLocale(row.locale));
      return done(row, template.html, template.text, template.subject);
    }
    if (row.category === "profile_completion_day5" || row.category === "profile_completion_day10") {
      const template = buildProfileCompletionReminderEmail({
        stage: row.category === "profile_completion_day10" ? "day_10" : "day_5",
        role: asRole(row.recipientRole),
        locale: asLocale(row.locale),
        firstName: firstName(row.recipientName),
      });
      return done(row, template.html, template.text, template.subject);
    }
    if (row.category === "listing_profile_completion") {
      const template = buildListingProfileCompletionEmail({
        role: asRole(row.recipientRole),
        locale: asLocale(row.locale),
        firstName: firstName(row.recipientName),
        petCount: 1,
      });
      return done(row, template.html, template.text, template.subject);
    }
    if (row.sourceTable === "email_events") {
      const eventType = inferEventType(row.uniqueKey);
      if (eventType) {
        const template = buildEmailTemplate(
          eventType,
          {
            recipientName: row.recipientName ?? undefined,
            recipientRole: asRole(row.recipientRole),
            locale: asLocale(row.locale),
          },
          asLocale(row.locale),
        );
        return done(row, template.html, template.text, template.subject);
      }
    }
  } catch (err) {
    return {
      row,
      html: null,
      text: null,
      reconstructed: true,
      reconstructionNote: `${note} Reconstruction failed: ${err instanceof Error ? err.message : "error"}`,
    };
  }
  return {
    row,
    html: null,
    text: null,
    reconstructed: true,
    reconstructionNote:
      row.category === "marketing"
        ? `${note} Marketing HTML is loaded from the campaign record on the detail page when available.`
        : "No stored body and no matching template reconstructor.",
  };
}

function done(row: HistoryRow, html: string, text: string, subject: string): HistoryPreview {
  return {
    row: { ...row, subject: row.subject ?? subject },
    html: sanitizeHtmlForPreview(html),
    text,
    reconstructed: true,
    reconstructionNote:
      "Reconstructed from the current template. This is not the original MIME snapshot from send time.",
  };
}

function inferEventType(uniqueKey: string): EmailEventType | null {
  const prefix = uniqueKey.split("_").slice(0, 3).join("_");
  const known: EmailEventType[] = [
    "welcome_pet_parent",
    "welcome_pet_friend",
    "email_verified",
    "phone_verified",
    "profile_completed",
    "profile_verified",
    "request_sent",
    "request_received",
    "request_declined_by_you",
    "request_declined",
    "request_cancelled_by_you",
    "request_cancelled",
    "booking_confirmed",
    "booking_completed",
    "review_reminder_parent",
    "review_reminder_friend",
    "membership_activated",
    "membership_renewal_reminder",
    "membership_expiry_reminder",
    "booking_starts_tomorrow_parent",
    "booking_starts_tomorrow_friend",
    "new_message",
    "match_digest",
  ];
  return known.find((type) => uniqueKey.startsWith(type) || prefix.startsWith(type)) ?? null;
}
