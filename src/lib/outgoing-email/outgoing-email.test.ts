import { describe, expect, it } from "vitest";
import { classifyAudience, formatRecipientRole, categoryFromUniqueKey, categoryFromEmailEventType } from "./classify";
import { filterHistoryRows, mergeHistoryRows, parseHistoryFilters } from "./filters";
import {
  discoverSentMailbox,
  parseImapListLine,
  quoteImapString,
  searchExists,
  searchUids,
} from "./imap-protocol";
import { bodiesVisibleForRetention, bodyRetainUntilIso } from "./types";
import { looksLikePasswordResetOrAuthEmail, stripSensitiveEmailContent } from "./sanitize";
import { deliveryStatusFromSmtpOutcome, neverMarkDeliveredFromSmtp } from "./status";
import { historyRowsToCsv } from "./csv";
import type { HistoryRow } from "./types";

function row(overrides: Partial<HistoryRow>): HistoryRow {
  return {
    id: "1",
    sourceTable: "calendar_reminder_events",
    sourceEventId: "1",
    uniqueKey: "calendar_reminder_v1_first_u1",
    category: "calendar_reminder_1",
    templateVersion: "calendar_reminder_v1 / first",
    userId: "u1",
    recipientName: "Ada",
    recipientEmail: "ada@example.com",
    recipientRole: "Pet Parent",
    locale: "en",
    subject: "Hello",
    sentAt: "2026-11-22T09:54:05.000Z",
    audience: "customer",
    smtpMessageId: "<id@staywithmypet.ee>",
    smtpResponse: "250 queued",
    smtpAcceptedCount: 1,
    smtpRejectedCount: 0,
    deliveryStatus: "smtp_accepted",
    failureReason: null,
    archiveStatus: "ineligible",
    archiveMailbox: null,
    archiveError: null,
    archivedAt: null,
    bodyKind: "reconstructed",
    hasStoredBody: false,
    previewIsReconstructed: true,
    fromHeader: "Stay With My Pet <info@staywithmypet.ee>",
    campaignId: "calendar_reminder_v1",
    campaignName: "calendar_reminder_v1",
    originSourceKey: "calendar_reminder_events:1",
    ...overrides,
  };
}

describe("outgoing email classification", () => {
  it("marks Gerly and Kush as internal", () => {
    expect(classifyAudience("gerlykullamaa@gmail.com")).toBe("internal");
    expect(classifyAudience("kusheducation@gmail.com")).toBe("internal");
    expect(classifyAudience("customer@example.com")).toBe("customer");
  });

  it("labels role-selection as unconfirmed", () => {
    expect(
      formatRecipientRole({
        sourceTable: "role_selection_reminder_events",
        storedRole: "pet_parent",
        roleChosen: true,
      }),
    ).toBe("Unconfirmed role");
  });

  it("maps unique keys to campaigns", () => {
    expect(categoryFromUniqueKey("role_selection_reminder_v1_2_abc")).toBe("role_selection_reminder_2");
    expect(categoryFromUniqueKey("calendar_reminder_v1_first_x")).toBe("calendar_reminder_1");
    expect(categoryFromEmailEventType("new_message")).toBe("chat_message");
    expect(categoryFromEmailEventType("membership_activated")).toBe("membership_payment");
  });
});

describe("delivery status", () => {
  it("never treats SMTP 250 as confirmed delivery", () => {
    expect(
      deliveryStatusFromSmtpOutcome({
        outcome: "accepted",
        messageId: "<a@b>",
        response: "250 2.0.0 Ok: queued as 1",
        acceptedCount: 1,
        rejectedCount: 0,
      }),
    ).toBe("smtp_accepted");
    expect(neverMarkDeliveredFromSmtp("confirmed_delivered")).toBe("smtp_accepted");
  });
});

describe("filters and dedup", () => {
  it("filters by email and date", () => {
    const filters = parseHistoryFilters({
      email: "ada@example.com",
      from: "2026-11-22",
      to: "2026-11-22",
    });
    const rows = [
      row({}),
      row({ id: "2", recipientEmail: "bob@example.com", uniqueKey: "other" }),
      row({ id: "3", sentAt: "2026-11-10T10:00:00.000Z", uniqueKey: "old" }),
    ];
    expect(filterHistoryRows(rows, filters).map((item) => item.id)).toEqual(["1"]);
  });

  it("does not duplicate outgoing and legacy rows", () => {
    const outgoing = [row({ sourceTable: "outgoing_emails", uniqueKey: "same-key", originSourceKey: "calendar_reminder_events:1" })];
    const legacy = [
      row({ uniqueKey: "same-key", originSourceKey: "calendar_reminder_events:1" }),
      row({ id: "9", uniqueKey: "other-key", sourceEventId: "9", originSourceKey: "calendar_reminder_events:9" }),
    ];
    const merged = mergeHistoryRows(outgoing, legacy);
    expect(merged).toHaveLength(2);
    expect(merged.map((item) => item.uniqueKey).sort()).toEqual(["other-key", "same-key"]);
  });

  it("dedupes by origin source key when unique keys differ", () => {
    const outgoing = [
      row({
        sourceTable: "outgoing_emails",
        uniqueKey: "logged-key",
        originSourceKey: "calendar_reminder_events:1",
      }),
    ];
    const legacy = [row({ uniqueKey: "calendar_reminder_v1_first_u1", originSourceKey: "calendar_reminder_events:1" })];
    expect(mergeHistoryRows(outgoing, legacy)).toHaveLength(1);
  });

  it("filters by campaign name", () => {
    const filters = parseHistoryFilters({ campaign: "Launch" });
    const rows = [
      row({ campaignName: "November Launch", campaignId: "abc" }),
      row({ id: "2", uniqueKey: "other", campaignName: "Other", campaignId: "zzz" }),
    ];
    expect(filterHistoryRows(rows, filters).map((item) => item.id)).toEqual(["1"]);
  });
});

describe("sanitize", () => {
  it("strips recovery tokens and does not keep password-reset bodies", () => {
    const html = "Click https://xxx.supabase.co/auth/v1/verify?token=secret&type=recovery";
    expect(stripSensitiveEmailContent(html)).not.toContain("secret");
    expect(looksLikePasswordResetOrAuthEmail("Reset your password", html)).toBe(true);
  });
});

describe("imap protocol", () => {
  it("discovers the \\Sent mailbox", () => {
    const line = '* LIST (\\HasNoChildren \\Sent) "/" "Sent"';
    const box = parseImapListLine(line);
    expect(box).toEqual({ name: "Sent", attributes: ["hasnochildren", "sent"] });
    expect(discoverSentMailbox([box!])).toBe("Sent");
  });

  it("quotes IMAP strings and detects SEARCH hits", () => {
    expect(quoteImapString('a"b')).toBe('"a\\"b"');
    expect(searchExists("* SEARCH 12 18\r\nA0001 OK done")).toBe(true);
    expect(searchExists("* SEARCH\r\nA0001 OK done")).toBe(false);
    expect(searchUids("* SEARCH 12 18\r\nA0001 OK done")).toEqual(["12", "18"]);
  });
});

describe("body retention", () => {
  it("stores a 24 calendar month retain-until timestamp", () => {
    expect(bodyRetainUntilIso(new Date("2026-12-04T20:00:00.000Z"))).toBe("2028-12-04T20:00:00.000Z");
  });

  it("hides and treats bodies as purged after retain-until", () => {
    expect(
      bodiesVisibleForRetention({
        bodyRetainUntil: "2028-12-04T20:00:00.000Z",
        bodyPurgedAt: null,
        now: Date.parse("2026-12-04T20:00:00.000Z"),
      }),
    ).toBe(true);
    expect(
      bodiesVisibleForRetention({
        bodyRetainUntil: "2026-12-01T00:00:00.000Z",
        bodyPurgedAt: null,
        now: Date.parse("2026-12-04T20:00:00.000Z"),
      }),
    ).toBe(false);
    expect(
      bodiesVisibleForRetention({
        bodyRetainUntil: "2028-12-04T20:00:00.000Z",
        bodyPurgedAt: "2026-12-04T20:00:00.000Z",
        now: Date.parse("2026-12-04T20:00:00.000Z"),
      }),
    ).toBe(false);
  });
});

describe("csv", () => {
  it("exports a BOM CSV without claiming inbox delivery", () => {
    const csv = historyRowsToCsv([row({})]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("SMTP accepted (not inbox-confirmed)");
    expect(csv).not.toContain("smtp-password");
  });
});
