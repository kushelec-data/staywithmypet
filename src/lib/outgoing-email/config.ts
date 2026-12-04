import "server-only";

import { readSmtpConfig } from "@/lib/smtp-config";

function envFlag(name: string, defaultValue: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === "true" || raw === "1" || raw === "yes") return true;
  if (raw === "false" || raw === "0" || raw === "no") return false;
  return defaultValue;
}

export function isOutgoingEmailLogEnabled(): boolean {
  return envFlag("OUTGOING_EMAIL_LOG_ENABLED", true);
}

export function isImapArchiveEnabled(): boolean {
  return envFlag("EMAIL_IMAP_ARCHIVE_ENABLED", false);
}

export type ImapConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
};

export function readImapConfig(): ImapConfig | null {
  const smtp = readSmtpConfig();
  const host = process.env.IMAP_HOST?.trim() || smtp?.host || "mail.spacemail.com";
  const portRaw = process.env.IMAP_PORT?.trim() || "993";
  const port = Number.parseInt(portRaw, 10);
  const user = process.env.IMAP_USER?.trim() || smtp?.user;
  const password = process.env.IMAP_PASSWORD?.trim() || smtp?.password;
  if (!user || !password || !Number.isFinite(port)) return null;
  return { host, port, user, password };
}
