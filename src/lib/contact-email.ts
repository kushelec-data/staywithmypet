import "server-only";

import { randomUUID } from "node:crypto";
import { escapeHtml } from "@/lib/emails/layout";
import { sendTrackedSmtp } from "@/lib/outgoing-email/transport";
import { readSmtpConfig } from "@/lib/smtp-config";

export const CONTACT_FORM_RECIPIENT = "info@staywithmypet.ee";
const CONTACT_FORM_FROM = "info@staywithmypet.ee";

export type ContactFormPayload = {
  fullName: string;
  email: string;
  phone?: string | null;
  subject: string;
  message: string;
};

export type SendContactFormResult =
  | { ok: true }
  | { ok: false; reason: "no_api_key" | "send_failed" };

export async function sendContactFormEmail(
  payload: ContactFormPayload,
): Promise<SendContactFormResult> {
  const smtp = readSmtpConfig();
  if (!smtp) {
    console.warn("[contact] SMTP credentials not set — cannot send contact form");
    return { ok: false, reason: "no_api_key" };
  }

  const timestamp = new Date().toISOString();
  const phoneDisplay = payload.phone?.trim() || "—";
  const mailSubject = `[Contact form] ${payload.subject}`;

  const text = [
    "New contact form submission",
    "",
    `Full name: ${payload.fullName}`,
    `Email: ${payload.email}`,
    `Phone: ${phoneDisplay}`,
    `Subject: ${payload.subject}`,
    `Page/source: Contact form`,
    `Timestamp: ${timestamp}`,
    "",
    "Message:",
    payload.message,
  ].join("\n");

  const html = `
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#333;"><strong>New contact form submission</strong></p>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#333;"><strong>Full name:</strong> ${escapeHtml(payload.fullName)}</p>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#333;"><strong>Email:</strong> ${escapeHtml(payload.email)}</p>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#333;"><strong>Phone:</strong> ${escapeHtml(phoneDisplay)}</p>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#333;"><strong>Subject:</strong> ${escapeHtml(payload.subject)}</p>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#333;"><strong>Page/source:</strong> Contact form</p>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#333;"><strong>Timestamp:</strong> ${escapeHtml(timestamp)}</p>
    <p style="margin:0 0 8px;font-size:14px;font-weight:600;color:#333;">Message</p>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#333;white-space:pre-wrap;">${escapeHtml(payload.message)}</p>
  `.trim();

  try {
    console.log("[contact] from", CONTACT_FORM_FROM);
    console.log("[contact] recipient", CONTACT_FORM_RECIPIENT);

    const outcome = await sendTrackedSmtp({
      from: CONTACT_FORM_FROM,
      to: CONTACT_FORM_RECIPIENT,
      replyTo: payload.email,
      subject: mailSubject,
      html,
      text,
      uniqueKey: `contact_form:${randomUUID()}`,
      category: "contact_form",
      sourceTable: "contact_form",
      recipientName: payload.fullName,
      audience: "internal",
      templateVersion: "contact_form",
    });
    if (outcome.outcome === "failed_before_acceptance") {
      return { ok: false, reason: outcome.reason === "no_smtp" ? "no_api_key" : "send_failed" };
    }
    return { ok: true };
  } catch (err) {
    console.error("[contact:smtp] error", {
      host: process.env.SMTP_HOST,
      port: process.env.SMTP_PORT,
      user: process.env.SMTP_USER,
      hasPassword: Boolean(process.env.SMTP_PASSWORD),
      message: err instanceof Error ? err.message : String(err),
      code: (err as { code?: string })?.code,
      command: (err as { command?: string })?.command,
      response: (err as { response?: string })?.response,
      responseCode: (err as { responseCode?: number })?.responseCode,
    });
    return { ok: false, reason: "send_failed" };
  }
}
