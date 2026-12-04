import "server-only";

import { connect, type TLSSocket } from "node:tls";
import { readImapConfig, type ImapConfig } from "./config";
import {
  discoverSentMailbox,
  parseImapListLine,
  quoteImapString,
  searchUids,
  type ImapMailbox,
} from "./imap-protocol";

const TIMEOUT_MS = 20_000;

export class ImapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImapError";
  }
}

export class ImapSession {
  private tag = 0;
  private buffer = Buffer.alloc(0);

  private constructor(private readonly socket: TLSSocket) {}

  static async connect(config: ImapConfig): Promise<ImapSession> {
    const socket = await new Promise<TLSSocket>((resolve, reject) => {
      const timer = setTimeout(() => reject(new ImapError("imap_connect_timeout")), TIMEOUT_MS);
      const sock = connect(
        { host: config.host, port: config.port, servername: config.host },
        () => {
          clearTimeout(timer);
          resolve(sock);
        },
      );
      sock.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    const session = new ImapSession(socket);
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

  async sentMailbox(): Promise<string> {
    const boxes = await this.listMailboxes();
    const name = discoverSentMailbox(boxes);
    if (!name) throw new ImapError("imap_sent_mailbox_missing");
    return name;
  }

  async select(mailbox: string): Promise<void> {
    const tagged = await this.command(`SELECT ${quoteImapString(mailbox)}`);
    if (!tagged.ok) throw new ImapError(`imap_select_failed:${mailbox}`);
  }

  async hasMessageId(messageId: string): Promise<boolean> {
    return (await this.countMessageId(messageId)) > 0;
  }

  async countMessageId(messageId: string): Promise<number> {
    const tagged = await this.command(`UID SEARCH HEADER Message-ID ${quoteImapString(messageId)}`);
    if (!tagged.ok) return 0;
    return searchUids(tagged.raw).length;
  }

  async append(mailbox: string, raw: Buffer): Promise<void> {
    this.tag += 1;
    const tag = `A${String(this.tag).padStart(4, "0")}`;
    const header = `${tag} APPEND ${quoteImapString(mailbox)} (\\Seen) {${raw.length}}\r\n`;
    await this.write(Buffer.from(header, "utf8"));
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
    while (Date.now() - started < TIMEOUT_MS) {
      const line = await this.readLine();
      lines.push(line);
      if (line.startsWith(`${tag} `)) {
        const ok = /^(?:A\d+)\s+OK\b/i.test(line);
        return { ok, raw: lines.join("\n"), lines };
      }
    }
    throw new ImapError("imap_command_timeout");
  }

  private async readLine(): Promise<string> {
    const started = Date.now();
    while (Date.now() - started < TIMEOUT_MS) {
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
    return new Promise((resolve, reject) => {
      const onData = (data: Buffer) => {
        cleanup();
        resolve(data);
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
    return new Promise((resolve, reject) => {
      this.socket.write(chunk, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
}

export async function withImapSession<T>(fn: (session: ImapSession, sentMailbox: string) => Promise<T>): Promise<T> {
  const config = readImapConfig();
  if (!config) throw new ImapError("imap_not_configured");
  const session = await ImapSession.connect(config);
  try {
    await session.login(config.user, config.password);
    const sentMailbox = await session.sentMailbox();
    return await fn(session, sentMailbox);
  } finally {
    await session.logout().catch(() => undefined);
  }
}
