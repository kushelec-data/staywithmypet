import {
  ARCHIVE_STATUS_LABELS,
  CATEGORY_LABELS,
  DELIVERY_STATUS_LABELS,
  type HistoryRow,
} from "./types";
import { formatTallinn } from "./time";

function csvCell(value: string | null | undefined): string {
  const raw = value ?? "";
  return `"${raw.replace(/"/g, '""')}"`;
}

export function historyRowsToCsv(rows: HistoryRow[]): string {
  const headers = [
    "Sent (Europe/Tallinn)",
    "Category",
    "Recipient name",
    "Recipient email",
    "Role",
    "Language",
    "Audience",
    "Campaign",
    "Subject",
    "Delivery status",
    "SMTP Message-ID",
    "SMTP response",
    "Archive status",
    "Unique key",
    "Source table",
    "Source event ID",
    "Preview note",
  ];
  const lines = [
    headers.join(","),
    ...rows.map((row) =>
      [
        formatTallinn(row.sentAt),
        CATEGORY_LABELS[row.category],
        row.recipientName,
        row.recipientEmail,
        row.recipientRole,
        row.locale,
        row.audience,
        row.campaignName ?? row.campaignId,
        row.subject,
        DELIVERY_STATUS_LABELS[row.deliveryStatus],
        row.smtpMessageId,
        row.smtpResponse,
        ARCHIVE_STATUS_LABELS[row.archiveStatus],
        row.uniqueKey,
        row.sourceTable,
        row.sourceEventId,
        row.previewIsReconstructed ? "Reconstructed from current template" : row.hasStoredBody ? "Stored snapshot" : "No body stored",
      ]
        .map((cell) => csvCell(typeof cell === "string" ? cell : cell ?? ""))
        .join(","),
    ),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
