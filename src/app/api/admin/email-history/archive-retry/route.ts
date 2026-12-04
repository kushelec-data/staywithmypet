import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin/require-api";
import { archiveAcceptedMessage } from "@/lib/outgoing-email/archive";
import { compileRfc822 } from "@/lib/outgoing-email/mime";
import { loadOutgoingEmailByUniqueKey } from "@/lib/outgoing-email/log";

export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (gate.response) return gate.response;

  const body = (await request.json().catch(() => null)) as { uniqueKey?: unknown } | null;
  const uniqueKey = typeof body?.uniqueKey === "string" ? body.uniqueKey.trim() : "";
  if (!uniqueKey) return NextResponse.json({ error: "uniqueKey required" }, { status: 400 });

  const row = await loadOutgoingEmailByUniqueKey(uniqueKey);
  if (!row) return NextResponse.json({ error: "Record not found in outgoing_emails" }, { status: 404 });
  if (row.delivery_status !== "smtp_accepted") {
    return NextResponse.json({ error: "Archive retry is only for SMTP-accepted messages" }, { status: 409 });
  }
  if (!row.html_body || !row.subject || !row.smtp_message_id || !row.from_header) {
    return NextResponse.json(
      { error: "No original send snapshot. Historical template reconstructions are not filed to Sent." },
      { status: 409 },
    );
  }

  let raw: Buffer;
  try {
    raw = await compileRfc822({
      from: String(row.from_header),
      to: String(row.recipient_email),
      subject: String(row.subject),
      html: String(row.html_body),
      text: String(row.text_body ?? ""),
      messageId: String(row.smtp_message_id),
      date: row.sent_at ? new Date(String(row.sent_at)) : new Date(),
    });
  } catch {
    return NextResponse.json({ error: "Could not rebuild MIME from stored snapshot" }, { status: 500 });
  }

  const result = await archiveAcceptedMessage({
    uniqueKey,
    messageId: String(row.smtp_message_id),
    raw,
    record: true,
    force: true,
  });
  return NextResponse.json(result);
}
