export type ImapMailbox = {
  name: string;
  attributes: string[];
};

export function quoteImapString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function parseImapListLine(line: string): ImapMailbox | null {
  const match = line.match(/^\* LIST \(([^)]*)\) (?:NIL|"[^"]*") (.+)$/i);
  if (!match) return null;
  const attributes = match[1]
    .split(/\s+/)
    .map((attr) => attr.replace(/^\\/, "").toLowerCase())
    .filter(Boolean);
  let name = match[2].trim();
  if (name.startsWith('"') && name.endsWith('"')) {
    name = name.slice(1, -1).replace(/\\"/g, '"');
  }
  return { name, attributes };
}

export function discoverSentMailbox(mailboxes: ImapMailbox[]): string | null {
  const flagged = mailboxes.find((box) => box.attributes.includes("sent"));
  if (flagged?.name) return flagged.name;
  const names = ["Sent", "Sent Items", "Sent Mail", "INBOX.Sent"];
  for (const name of names) {
    const found = mailboxes.find((box) => box.name.toLowerCase() === name.toLowerCase());
    if (found) return found.name;
  }
  return null;
}

export function normalizeMessageId(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("<") && trimmed.endsWith(">")) return trimmed;
  return `<${trimmed}>`;
}

export function searchUids(response: string): string[] {
  const search = response.match(/\* SEARCH(?: ([^\r\n]+))?/i);
  if (!search) return [];
  return (search[1] ?? "").trim().split(/\s+/).filter(Boolean);
}

export function searchExists(response: string): boolean {
  return searchUids(response).length > 0;
}
