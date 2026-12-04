"use client";

import { useState } from "react";

export function ArchiveRetryButton({ uniqueKey }: { uniqueKey: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function retry() {
    setBusy(true);
    setStatus(null);
    try {
      const response = await fetch("/api/admin/email-history/archive-retry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ uniqueKey }),
      });
      const body = (await response.json().catch(() => null)) as { error?: string; status?: string } | null;
      if (!response.ok) {
        setStatus(body?.error ?? "Archive retry failed");
      } else {
        setStatus(`Archive result: ${body?.status ?? "ok"}`);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Archive retry failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={() => void retry()}
        disabled={busy}
        className="rounded-xl bg-[#2E6B3F] px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
      >
        {busy ? "Archiving…" : "Retry Sent-folder archive"}
      </button>
      {status ? <p className="mt-2 text-sm text-muted">{status}</p> : null}
      <p className="mt-1 text-xs text-muted">Does not resend the email. Skips IMAP APPEND if the Message-ID is already in Sent.</p>
    </div>
  );
}
