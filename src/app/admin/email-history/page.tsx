import Link from "next/link";
import { AdminCard, AdminPager, AdminShell, AdminTable } from "@/components/admin/AdminUi";
import {
  EMAIL_HISTORY_PAGE_SIZE,
  dailyStats,
  filterHistoryRows,
  historyQueryString,
  paginateHistory,
  parseHistoryFilters,
  sortHistoryRows,
} from "@/lib/outgoing-email/filters";
import { fillMissingSubjects, loadAllHistoryRows } from "@/lib/outgoing-email/history";
import { formatTallinn } from "@/lib/outgoing-email/time";
import {
  ARCHIVE_STATUS_LABELS,
  CATEGORY_LABELS,
  DELIVERY_STATUS_LABELS,
  type OutgoingEmailCategory,
} from "@/lib/outgoing-email/types";

export const dynamic = "force-dynamic";

const CATEGORY_OPTIONS = Object.entries(CATEGORY_LABELS) as Array<[OutgoingEmailCategory, string]>;

export default async function AdminEmailHistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const filters = parseHistoryFilters(sp);
  const { rows, logTableReady } = await loadAllHistoryRows();
  const filtered = sortHistoryRows(filterHistoryRows(rows, filters));
  const stats = dailyStats(filtered);
  const page = filters.page ?? 1;
  const { items, total } = paginateHistory(filtered, page, EMAIL_HISTORY_PAGE_SIZE);
  const visible = fillMissingSubjects(items);
  const qs = historyQueryString({ ...filters, page: undefined });
  const exportHref = `/api/admin/email-history/export${historyQueryString(filters)}`;

  return (
    <AdminShell
      wide
      title="Email history"
      pathname="/admin/email-history"
      description="All logged outgoing mail. SMTP accepted is not inbox delivery. Historical previews without stored bodies are reconstructed from current templates."
      actions={
        <a href={exportHref} className="text-sm font-semibold text-[#2E6B3F]">
          Export Excel/CSV
        </a>
      }
    >
      {!logTableReady ? (
        <AdminCard>
          <p className="text-sm text-muted">
            The centralized `outgoing_emails` table is not applied yet. This page still shows historical
            records from reminder, campaign, and transactional tables. Future SMTP Message-IDs, bodies, and
            Sent-folder status require the migration SQL.
          </p>
        </AdminCard>
      ) : null}

      <form className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4" method="get">
        <input name="q" defaultValue={filters.q ?? ""} placeholder="Name, email, subject, Message-ID" className="rounded-xl border border-[#E5E2D8] px-3 py-2" />
        <input name="email" defaultValue={filters.email ?? ""} placeholder="Exact email" className="rounded-xl border border-[#E5E2D8] px-3 py-2" />
        <select name="category" defaultValue={filters.category ?? "all"} className="rounded-xl border border-[#E5E2D8] px-3 py-2">
          <option value="all">All categories</option>
          {CATEGORY_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select name="audience" defaultValue={filters.audience ?? "all"} className="rounded-xl border border-[#E5E2D8] px-3 py-2">
          <option value="all">Customer and internal</option>
          <option value="customer">Customers</option>
          <option value="internal">Internal tests</option>
        </select>
        <select name="status" defaultValue={filters.status ?? "all"} className="rounded-xl border border-[#E5E2D8] px-3 py-2">
          <option value="all">All statuses</option>
          <option value="smtp_accepted">SMTP accepted</option>
          <option value="failed">Failed</option>
          <option value="outcome_unknown">Outcome unknown</option>
          <option value="scheduled">Scheduled</option>
          <option value="attempted">Attempted</option>
          <option value="bounced">Bounced</option>
        </select>
        <select name="campaign" defaultValue={filters.campaign ?? ""} className="rounded-xl border border-[#E5E2D8] px-3 py-2">
          <option value="">All campaigns</option>
          {[...new Set(rows.map((row) => row.campaignName || row.campaignId).filter((name): name is string => Boolean(name)))]
            .sort()
            .map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
        </select>
        <input type="date" name="from" defaultValue={filters.from ?? ""} className="rounded-xl border border-[#E5E2D8] px-3 py-2" />
        <input type="date" name="to" defaultValue={filters.to ?? ""} className="rounded-xl border border-[#E5E2D8] px-3 py-2" />
        <button type="submit" className="rounded-xl bg-[#2E6B3F] px-3 py-2 font-semibold text-white">
          Filter
        </button>
      </form>

      {filters.email ? (
        <AdminCard>
          <h2 className="font-heading text-lg">Complete history for {filters.email}</h2>
          <p className="mt-1 text-sm text-muted">
            Every stored outgoing record for this address, across reminder, campaign, and transactional sources.
          </p>
        </AdminCard>
      ) : null}

      <AdminCard>
        <h2 className="font-heading text-lg">Daily statistics (filtered)</h2>
        <p className="mt-1 text-sm text-muted">{filtered.length} records · Europe/Tallinn</p>
        {stats.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-[#2E6B3F]">
                  <th className="py-1 pr-3">Day</th>
                  <th className="py-1 pr-3">Total</th>
                  <th className="py-1 pr-3">SMTP accepted</th>
                  <th className="py-1 pr-3">Failed</th>
                  <th className="py-1 pr-3">Unknown</th>
                  <th className="py-1 pr-3">Internal</th>
                </tr>
              </thead>
              <tbody>
                {stats.slice(0, 21).map((row) => (
                  <tr key={row.day} className="border-t border-[#E5E2D8]">
                    <td className="py-1 pr-3">{row.day}</td>
                    <td className="py-1 pr-3">{row.total}</td>
                    <td className="py-1 pr-3">{row.smtpAccepted}</td>
                    <td className="py-1 pr-3">{row.failed}</td>
                    <td className="py-1 pr-3">{row.unknown}</td>
                    <td className="py-1 pr-3">{row.internal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">No dated records in this filter.</p>
        )}
      </AdminCard>

      <AdminTable
        headers={["Sent", "Recipient", "Category", "Subject", "Status", "SMTP", "Archive", "Preview"]}
        empty="No emails match these filters."
        rows={visible.map((row) => [
          formatTallinn(row.sentAt),
          <span key={`${row.id}-who`}>
            <Link
              href={`/admin/email-history${historyQueryString({ ...filters, email: row.recipientEmail, page: 1 })}`}
              className="font-semibold text-[#2E6B3F]"
            >
              {row.recipientName || row.recipientEmail}
            </Link>
            <br />
            <span className="text-xs text-muted">{row.recipientEmail}</span>
            <br />
            <span className="text-xs text-muted">{row.recipientRole} · {row.audience}</span>
          </span>,
          CATEGORY_LABELS[row.category],
          <span key={`${row.id}-subject`} className="whitespace-normal">
            {row.subject || "—"}
            {row.locale ? <span className="block text-xs text-muted">{row.locale.toUpperCase()}</span> : null}
          </span>,
          DELIVERY_STATUS_LABELS[row.deliveryStatus],
          <span key={`${row.id}-smtp`} className="whitespace-normal text-xs">
            {row.smtpMessageId || "Not stored"}
            {row.smtpResponse ? <span className="block text-muted">{row.smtpResponse}</span> : null}
          </span>,
          ARCHIVE_STATUS_LABELS[row.archiveStatus],
          <Link key={`${row.id}-view`} href={`/admin/email-history/${row.sourceTable}/${row.id}${qs}`} className="font-semibold text-[#2E6B3F]">
            {row.previewIsReconstructed ? "Reconstructed" : "Snapshot"}
          </Link>,
        ])}
      />
      <AdminPager
        page={page}
        pageSize={EMAIL_HISTORY_PAGE_SIZE}
        total={total}
        href={(next) => `/admin/email-history${historyQueryString(filters, next)}`}
      />
    </AdminShell>
  );
}
