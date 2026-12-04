import "server-only";

import { isImapArchiveEnabled } from "./config";
import { ImapError, withImapSession } from "./imap-client";
import { updateOutgoingArchive } from "./log";
import { normalizeMessageId } from "./imap-protocol";
import type { OutgoingArchiveStatus } from "./types";

export type ArchiveResult = {
  status: OutgoingArchiveStatus;
  mailbox: string | null;
  error: string | null;
};

export async function archiveAcceptedMessage(input: {
  uniqueKey: string;
  messageId: string | null;
  raw: Buffer | null;
  record?: boolean;
  force?: boolean;
}): Promise<ArchiveResult> {
  if (!input.force && !isImapArchiveEnabled()) {
    const result: ArchiveResult = { status: "disabled", mailbox: null, error: null };
    if (input.record) await updateOutgoingArchive({ uniqueKey: input.uniqueKey, archiveStatus: "disabled" });
    return result;
  }
  if (!input.raw?.length || !input.messageId) {
    const result: ArchiveResult = {
      status: "ineligible",
      mailbox: null,
      error: "no_original_rfc822",
    };
    if (input.record) {
      await updateOutgoingArchive({
        uniqueKey: input.uniqueKey,
        archiveStatus: "ineligible",
        archiveError: result.error,
      });
    }
    return result;
  }

  const messageId = normalizeMessageId(input.messageId);
  try {
    const result = await withImapSession(async (session, mailbox) => {
      await session.select(mailbox);
      if (messageId && (await session.hasMessageId(messageId))) {
        return { status: "duplicate_skipped" as const, mailbox, error: null };
      }
      await session.append(mailbox, input.raw!);
      return { status: "appended" as const, mailbox, error: null };
    });
    if (input.record) {
      await updateOutgoingArchive({
        uniqueKey: input.uniqueKey,
        archiveStatus: result.status,
        archiveMailbox: result.mailbox,
      });
    }
    return result;
  } catch (err) {
    const error =
      err instanceof ImapError
        ? err.message
        : err instanceof Error
          ? err.message.slice(0, 180)
          : "imap_archive_failed";
    const result: ArchiveResult = { status: "failed", mailbox: null, error };
    if (input.record) {
      await updateOutgoingArchive({
        uniqueKey: input.uniqueKey,
        archiveStatus: "failed",
        archiveError: error,
      });
    }
    console.error("[outgoing-email] IMAP archive failed", { uniqueKey: input.uniqueKey, error });
    return result;
  }
}

export async function probeSentForMessageId(messageId: string): Promise<{
  mailbox: string;
  present: boolean;
  copies: number;
}> {
  const normalized = normalizeMessageId(messageId);
  if (!normalized) throw new ImapError("missing_message_id");
  return withImapSession(async (session, mailbox) => {
    await session.select(mailbox);
    const copies = await session.countMessageId(normalized);
    return { mailbox, present: copies > 0, copies };
  });
}
