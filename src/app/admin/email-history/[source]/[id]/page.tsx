import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminCard, AdminShell } from "@/components/admin/AdminUi";
import { ArchiveRetryButton } from "@/components/admin/ArchiveRetryButton";
import { loadHistoryPreview } from "@/lib/outgoing-email/history";
import { formatTallinn } from "@/lib/outgoing-email/time";
import {
  ARCHIVE_STATUS_LABELS,
  CATEGORY_LABELS,
  DELIVERY_STATUS_LABELS,
} from "@/lib/outgoing-email/types";

export const dynamic = "force-dynamic";

export default async function AdminEmailHistoryDetailPage({
  params,
}: {
  params: Promise<{ source: string; id: string }>;
}) {
  const { source, id } = await params;
  const preview = await loadHistoryPreview(source, id);
  if (!preview) notFound();
  const { row } = preview;
  const canRetryArchive =
    row.sourceTable === "outgoing_emails" &&
    row.deliveryStatus === "smtp_accepted" &&
    row.hasStoredBody &&
    (row.archiveStatus === "failed" || row.archiveStatus === "not_attempted" || row.archiveStatus === "disabled");

  return (
    <AdminShell
      wide
      title={row.subject || "Email"}
      pathname="/admin/email-history"
      description={`${CATEGORY_LABELS[row.category]} · ${row.recipientEmail}`}
      actions={
        <Link href="/admin/email-history" className="text-sm font-semibold text-[#2E6B3F]">
          Back to history
        </Link>
      }
    >
      <AdminCard>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase text-muted">Recipient</dt>
            <dd>
              <Link href={`/admin/email-history?email=${encodeURIComponent(row.recipientEmail)}`} className="font-semibold text-[#2E6B3F]">
                {row.recipientName || row.recipientEmail}
              </Link>
              <div className="text-muted">{row.recipientEmail}</div>
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">Role</dt>
            <dd>{row.recipientRole}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">Audience</dt>
            <dd>{row.audience}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">Language</dt>
            <dd>{row.locale?.toUpperCase() ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">Sent (Europe/Tallinn)</dt>
            <dd>{formatTallinn(row.sentAt)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">Sending status</dt>
            <dd>{DELIVERY_STATUS_LABELS[row.deliveryStatus]}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">SMTP Message-ID</dt>
            <dd className="break-all">{row.smtpMessageId || "Not stored"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">SMTP response</dt>
            <dd className="break-all">{row.smtpResponse || "Not stored"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">Sent-folder archive</dt>
            <dd>
              {ARCHIVE_STATUS_LABELS[row.archiveStatus]}
              {row.archiveMailbox ? ` · ${row.archiveMailbox}` : ""}
              {row.archiveError ? <div className="text-muted">{row.archiveError}</div> : null}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">Campaign</dt>
            <dd>{row.campaignName || row.campaignId || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted">Template</dt>
            <dd>{row.templateVersion || "—"}</dd>
          </div>
        </dl>
        {canRetryArchive ? <ArchiveRetryButton uniqueKey={row.uniqueKey} /> : null}
      </AdminCard>

      <AdminCard>
        <h2 className="font-heading text-lg">Email preview</h2>
        <p className="mt-2 text-sm text-muted">
          {preview.reconstructed
            ? preview.reconstructionNote
            : "Stored snapshot captured at send time. Auth tokens are stripped."}
        </p>
        {preview.reconstructed ? (
          <p className="mt-2 rounded-xl bg-[#FFF4D6] px-3 py-2 text-sm text-[#664d03]">
            This preview is reconstructed from the current template. It is not the original email snapshot.
          </p>
        ) : null}
        {preview.html ? (
          <iframe
            title="Email preview"
            sandbox=""
            className="mt-4 h-[640px] w-full rounded-xl border border-[#E5E2D8] bg-white"
            srcDoc={preview.html}
          />
        ) : (
          <p className="mt-4 text-sm text-muted">No HTML body is available for this record.</p>
        )}
        {preview.text ? (
          <pre className="mt-4 overflow-x-auto whitespace-pre-wrap rounded-xl bg-[#F8F6F1] p-3 text-xs">{preview.text}</pre>
        ) : null}
      </AdminCard>
    </AdminShell>
  );
}
