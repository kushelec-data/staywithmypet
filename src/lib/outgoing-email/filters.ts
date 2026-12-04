import type { DailyStat, HistoryFilters, HistoryRow, OutgoingEmailCategory } from "./types";
import { tallinnDay } from "./time";

export const EMAIL_HISTORY_PAGE_SIZE = 50;

export function parseHistoryFilters(sp: Record<string, string | undefined>): HistoryFilters {
  const rawCategory = sp.category?.trim();
  const category =
    rawCategory && rawCategory !== "all" ? (rawCategory as OutgoingEmailCategory) : "all";
  return {
    q: sp.q?.trim() || undefined,
    category,
    audience: sp.audience === "customer" || sp.audience === "internal" ? sp.audience : "all",
    status:
      sp.status === "scheduled" ||
      sp.status === "attempted" ||
      sp.status === "smtp_accepted" ||
      sp.status === "failed" ||
      sp.status === "outcome_unknown" ||
      sp.status === "bounced" ||
      sp.status === "confirmed_delivered"
        ? sp.status
        : "all",
    email: sp.email?.trim().toLowerCase() || undefined,
    campaign: sp.campaign?.trim() || undefined,
    from: sp.from?.trim() || undefined,
    to: sp.to?.trim() || undefined,
    page: Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1),
    pageSize: EMAIL_HISTORY_PAGE_SIZE,
  };
}

export function filterHistoryRows(rows: HistoryRow[], filters: HistoryFilters): HistoryRow[] {
  const q = filters.q?.trim().toLowerCase();
  const email = filters.email?.trim().toLowerCase();
  return rows.filter((row) => {
    if (email && row.recipientEmail.toLowerCase() !== email) return false;
    if (filters.campaign) {
      const wanted = filters.campaign.toLowerCase();
      const hay = [row.campaignId, row.campaignName, row.templateVersion].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(wanted)) return false;
    }
    if (filters.category && filters.category !== "all" && row.category !== filters.category) return false;
    if (filters.audience && filters.audience !== "all" && row.audience !== filters.audience) return false;
    if (filters.status && filters.status !== "all" && row.deliveryStatus !== filters.status) return false;
    const day = tallinnDay(row.sentAt);
    if (filters.from && (!day || day < filters.from)) return false;
    if (filters.to && (!day || day > filters.to)) return false;
    if (q) {
      const hay = [
        row.recipientName,
        row.recipientEmail,
        row.subject,
        row.smtpMessageId,
        row.uniqueKey,
        row.category,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function sortHistoryRows(rows: HistoryRow[]): HistoryRow[] {
  return [...rows].sort((a, b) => {
    const aTime = a.sentAt ? Date.parse(a.sentAt) : 0;
    const bTime = b.sentAt ? Date.parse(b.sentAt) : 0;
    return bTime - aTime;
  });
}

export function paginateHistory<T>(rows: T[], page: number, pageSize: number): { items: T[]; total: number } {
  const total = rows.length;
  const start = (page - 1) * pageSize;
  return { items: rows.slice(start, start + pageSize), total };
}

export function dailyStats(rows: HistoryRow[]): DailyStat[] {
  const byDay = new Map<string, DailyStat>();
  for (const row of rows) {
    const day = tallinnDay(row.sentAt);
    if (!day) continue;
    const current = byDay.get(day) ?? {
      day,
      total: 0,
      smtpAccepted: 0,
      failed: 0,
      unknown: 0,
      internal: 0,
    };
    current.total += 1;
    if (row.deliveryStatus === "smtp_accepted") current.smtpAccepted += 1;
    if (row.deliveryStatus === "failed") current.failed += 1;
    if (row.deliveryStatus === "outcome_unknown") current.unknown += 1;
    if (row.audience === "internal") current.internal += 1;
    byDay.set(day, current);
  }
  return [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day));
}

export function mergeHistoryRows(outgoing: HistoryRow[], legacy: HistoryRow[]): HistoryRow[] {
  const uniqueKeys = new Set(outgoing.map((row) => row.uniqueKey).filter(Boolean));
  const originKeys = new Set(outgoing.map((row) => row.originSourceKey).filter((key): key is string => Boolean(key)));
  const keptLegacy = legacy.filter((row) => {
    if (row.uniqueKey && uniqueKeys.has(row.uniqueKey)) return false;
    const origin = row.sourceEventId ? `${row.sourceTable}:${row.sourceEventId}` : null;
    if (origin && originKeys.has(origin)) return false;
    return true;
  });
  return sortHistoryRows([...outgoing, ...keptLegacy]);
}

export function historyQueryString(filters: HistoryFilters, page = filters.page ?? 1): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.category && filters.category !== "all") params.set("category", filters.category);
  if (filters.audience && filters.audience !== "all") params.set("audience", filters.audience);
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  if (filters.email) params.set("email", filters.email);
  if (filters.campaign) params.set("campaign", filters.campaign);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
