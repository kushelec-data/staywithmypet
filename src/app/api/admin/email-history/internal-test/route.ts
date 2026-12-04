import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin/require-api";
import { probeSentForMessageId } from "@/lib/outgoing-email/archive";
import { loadOutgoingEmailByUniqueKey } from "@/lib/outgoing-email/log";
import { sendTrackedSmtp } from "@/lib/outgoing-email/transport";
import { isInternalSecretAuthorized } from "@/lib/security/internal-secret-auth";

function secretsEqual(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isOneShotTestAuthorized(request: Request): boolean {
  const expected = process.env.EMAIL_HISTORY_INTERNAL_TEST_KEY?.trim();
  const provided = request.headers.get("x-email-history-test-key")?.trim();
  return Boolean(expected && provided && secretsEqual(expected, provided));
}

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const INTERNAL_TEST_TO = "kusheducation@gmail.com";

export async function POST(request: Request) {
  const gate = await requireAdminApi();
  const authorized =
    !gate.response ||
    isInternalSecretAuthorized(request, { allowEmailInternalHeader: true }) ||
    isOneShotTestAuthorized(request);
  if (!authorized) {
    return gate.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { confirm?: unknown } | null;
  if (body?.confirm !== "send-one-internal-test") {
    return NextResponse.json({ error: "confirm send-one-internal-test required" }, { status: 400 });
  }

  const uniqueKey = `internal_test_prod_verify_${new Date().toISOString()}`;
  const subject = `[SWMP INTERNAL TEST — EMAIL HISTORY] ${uniqueKey}`;
  const html = `<p>Internal production Email History / Sent-folder verification.</p><p>Unique key: ${uniqueKey}</p>`;
  const text = `Internal production Email History / Sent-folder verification. Unique key: ${uniqueKey}`;

  const outcome = await sendTrackedSmtp({
    from: "Stay With My Pet <info@staywithmypet.ee>",
    to: INTERNAL_TEST_TO,
    subject,
    html,
    text,
    uniqueKey,
    category: "internal_test",
    sourceTable: "outgoing_emails",
    audience: "internal",
    recipientName: "Kush Chadha",
    locale: "en",
    templateVersion: "internal_test / production_verify",
  });

  const messageId = outcome.outcome === "accepted" ? outcome.messageId : null;
  const sentProbe = messageId ? await probeSentForMessageId(messageId).catch(() => null) : null;
  const row = await loadOutgoingEmailByUniqueKey(uniqueKey);

  return NextResponse.json({
    ok: outcome.outcome === "accepted",
    recipient: INTERNAL_TEST_TO,
    uniqueKey,
    smtp: {
      outcome: outcome.outcome,
      messageId,
      response: outcome.outcome === "accepted" ? outcome.response : null,
    },
    archive: sentProbe,
    history: row
      ? {
          id: row.id,
          smtpMessageId: row.smtp_message_id,
          deliveryStatus: row.delivery_status,
          archiveStatus: row.archive_status,
          archiveMailbox: row.archive_mailbox,
          bodyRetainUntil: row.body_retain_until,
          audience: row.audience,
        }
      : null,
  });
}
