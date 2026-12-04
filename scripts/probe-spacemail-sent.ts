/**
 * One internal SMTP + IMAP Sent probe. Does not import Next server-only modules.
 * Does not enable production IMAP archiving. Does not send to customers.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { connect, type TLSSocket } from "node:tls";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { compileRfc822 } from "../src/lib/outgoing-email/mime";
import {
  discoverSentMailbox,
  parseImapListLine,
  quoteImapString,
  searchExists,
  type ImapMailbox,
} from "../src/lib/outgoing-email/imap-protocol";

function loadEnvLocal() {
  const text = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const name = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[name]) process.env[name] = value;
  }
}

class ImapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImapError";
  }
}

class ProbeImap {
  private tag = 0;
  private buffer = Buffer.alloc(0);
  private constructor(private readonly socket: TLSSocket) {}

  static async connect(host: string, port: number): Promise<ProbeImap> {
    const socket = await new Promise<TLSSocket>((resolveSock, reject) => {
      const timer = setTimeout(() => reject(new ImapError("imap_connect_timeout")), 20_000);
      const sock = connect({ host, port, servername: host }, () => {
        clearTimeout(timer);
        resolveSock(sock);
      });
      sock.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    const session = new ProbeImap(socket);
    await session.readLine();
    return session;
  }

  async login(user: string, password: string): Promise<void> {
    const tagged = await this.command(`LOGIN ${quoteImapString(user)} ${quoteImapString(password)}`);
    if (!tagged.ok) throw new ImapError(`imap_login_failed:${tagged.raw.slice(0, 180)}`);
  }

  async listMailboxes(): Promise<ImapMailbox[]> {
    const tagged = await this.command(`LIST ${quoteImapString("")} ${quoteImapString("*")}`);
    if (!tagged.ok) throw new ImapError("imap_list_failed");
    return tagged.lines.map(parseImapListLine).filter((box): box is ImapMailbox => Boolean(box));
  }

  async select(mailbox: string): Promise<void> {
    const tagged = await this.command(`SELECT ${quoteImapString(mailbox)}`);
    if (!tagged.ok) throw new ImapError(`imap_select_failed:${mailbox}`);
  }

  async hasMessageId(messageId: string): Promise<boolean> {
    const tagged = await this.command(`UID SEARCH HEADER Message-ID ${quoteImapString(messageId)}`);
    if (!tagged.ok) return false;
    return searchExists(tagged.raw);
  }

  async append(mailbox: string, raw: Buffer): Promise<void> {
    this.tag += 1;
    const tag = `A${String(this.tag).padStart(4, "0")}`;
    await this.write(Buffer.from(`${tag} APPEND ${quoteImapString(mailbox)} (\\Seen) {${raw.length}}\r\n`, "utf8"));
    const continuation = await this.readLine();
    if (!continuation.startsWith("+")) {
      throw new ImapError(`imap_append_not_ready:${continuation.slice(0, 180)}`);
    }
    await this.write(raw);
    await this.write(Buffer.from("\r\n", "utf8"));
    const tagged = await this.readUntilTag(tag);
    if (!tagged.ok) throw new ImapError(`imap_append_failed:${tagged.raw.slice(0, 180)}`);
  }

  async logout(): Promise<void> {
    try {
      await this.command("LOGOUT");
    } finally {
      this.socket.destroy();
    }
  }

  private async command(payload: string): Promise<{ ok: boolean; raw: string; lines: string[] }> {
    this.tag += 1;
    const tag = `A${String(this.tag).padStart(4, "0")}`;
    await this.write(Buffer.from(`${tag} ${payload}\r\n`, "utf8"));
    return this.readUntilTag(tag);
  }

  private async readUntilTag(tag: string): Promise<{ ok: boolean; raw: string; lines: string[] }> {
    const lines: string[] = [];
    const started = Date.now();
    while (Date.now() - started < 20_000) {
      const line = await this.readLine();
      lines.push(line);
      if (line.startsWith(`${tag} `)) {
        return { ok: /^(?:A\d+)\s+OK\b/i.test(line), raw: lines.join("\n"), lines };
      }
    }
    throw new ImapError("imap_command_timeout");
  }

  private async readLine(): Promise<string> {
    const started = Date.now();
    while (Date.now() - started < 20_000) {
      const idx = this.buffer.indexOf("\n");
      if (idx >= 0) {
        const line = this.buffer.subarray(0, idx).toString("utf8").replace(/\r$/, "");
        this.buffer = this.buffer.subarray(idx + 1);
        return line;
      }
      const chunk = await this.readChunk();
      this.buffer = Buffer.concat([this.buffer, chunk]);
    }
    throw new ImapError("imap_read_timeout");
  }

  private readChunk(): Promise<Buffer> {
    return new Promise((resolveChunk, reject) => {
      const onData = (data: Buffer) => {
        cleanup();
        resolveChunk(data);
      };
      const onError = (err: Error) => {
        cleanup();
        reject(err);
      };
      const onEnd = () => {
        cleanup();
        reject(new ImapError("imap_closed"));
      };
      const cleanup = () => {
        this.socket.off("data", onData);
        this.socket.off("error", onError);
        this.socket.off("end", onEnd);
      };
      this.socket.once("data", onData);
      this.socket.once("error", onError);
      this.socket.once("end", onEnd);
    });
  }

  private write(chunk: Buffer): Promise<void> {
    return new Promise((resolveWrite, reject) => {
      this.socket.write(chunk, (err) => {
        if (err) reject(err);
        else resolveWrite();
      });
    });
  }
}

async function withProbeImap<T>(fn: (session: ProbeImap, sentMailbox: string, boxes: ImapMailbox[]) => Promise<T>): Promise<T> {
  const host = process.env.IMAP_HOST?.trim() || process.env.SMTP_HOST?.trim() || "mail.spacemail.com";
  const port = Number.parseInt(process.env.IMAP_PORT?.trim() || "993", 10);
  const user = process.env.IMAP_USER?.trim() || process.env.SMTP_USER?.trim();
  const password = process.env.IMAP_PASSWORD?.trim() || process.env.SMTP_PASSWORD?.trim();
  if (!user || !password) throw new Error("imap_not_configured");
  const session = await ProbeImap.connect(host, port);
  try {
    await session.login(user, password);
    const boxes = await session.listMailboxes();
    const sentMailbox = discoverSentMailbox(boxes);
    if (!sentMailbox) throw new Error("imap_sent_mailbox_missing");
    return await fn(session, sentMailbox, boxes);
  } finally {
    await session.logout().catch(() => undefined);
  }
}

async function main() {
  loadEnvLocal();

  const host = process.env.SMTP_HOST?.trim() || "mail.spacemail.com";
  const port = Number.parseInt(process.env.SMTP_PORT?.trim() || "465", 10);
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASSWORD?.trim();
  if (!user || !password) {
    console.log(JSON.stringify({ ok: false, stage: "config", error: "smtp_not_configured" }));
    process.exitCode = 1;
    return;
  }

  const uniqueKey = `internal_test_imap_probe_${new Date().toISOString()}`;
  const messageId = `<${randomUUID()}@staywithmypet.ee>`;
  const subject = `[SWMP INTERNAL TEST — EMAIL HISTORY IMAP] ${uniqueKey}`;
  const html = `<p>Internal IMAP Sent-folder probe. Unique key: ${uniqueKey}</p>`;
  const text = `Internal IMAP Sent-folder probe. Unique key: ${uniqueKey}`;
  const from = process.env.EMAIL_FROM?.trim() || "StayWithMyPet <info@staywithmypet.ee>";
  const to = "kusheducation@gmail.com";
  const date = new Date();

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass: password },
  });

  const info = await transporter.sendMail({
    from,
    to,
    subject,
    html,
    text,
    messageId,
    date,
  });

  const accepted = (info.accepted ?? []).length > 0;
  const smtp = {
    outcome: accepted ? "accepted" : "failed",
    messageId: info.messageId ?? messageId,
    response: info.response ?? null,
    accepted: info.accepted,
    rejected: info.rejected,
  };

  if (!accepted) {
    console.log(JSON.stringify({ ok: false, stage: "smtp", smtp }, null, 2));
    process.exitCode = 1;
    return;
  }

  await new Promise((r) => setTimeout(r, 4000));

  const probe = await withProbeImap(async (session, sentMailbox, boxes) => {
    await session.select(sentMailbox);
    const autoFiled = await session.hasMessageId(smtp.messageId);
    let append: { status: string; error: string | null } | null = null;
    let presentAfter = autoFiled;
    if (!autoFiled) {
      const raw = await compileRfc822({
        from,
        to,
        subject,
        html,
        text,
        messageId: smtp.messageId,
        date,
      });
      try {
        await session.append(sentMailbox, raw);
        append = { status: "appended", error: null };
      } catch (err) {
        append = {
          status: "failed",
          error: err instanceof Error ? err.message.slice(0, 180) : "append_failed",
        };
      }
      presentAfter = await session.hasMessageId(smtp.messageId);
    }
    return {
      mailbox: sentMailbox,
      mailboxNames: boxes.map((box) => box.name),
      providerAutoFiled: autoFiled,
      append,
      presentAfterAppend: presentAfter,
    };
  });

  // Duplicate-protection check: SEARCH again should still find one copy; we do not APPEND twice.
  const duplicateCheck = await withProbeImap(async (session, sentMailbox) => {
    await session.select(sentMailbox);
    const present = await session.hasMessageId(smtp.messageId);
    return { skippedBecausePresent: present, mailbox: sentMailbox };
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        smtp,
        ...probe,
        duplicatePrevention: duplicateCheck,
        uniqueKey,
        recipient: to,
        note: "One internal SMTP message. Production IMAP auto-archive stays off until EMAIL_IMAP_ARCHIVE_ENABLED=true.",
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : err);
  process.exitCode = 1;
});
