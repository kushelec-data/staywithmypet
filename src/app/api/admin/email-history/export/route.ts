import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin/require-api";
import { historyRowsToCsv } from "@/lib/outgoing-email/csv";
import { filterHistoryRows, parseHistoryFilters, sortHistoryRows } from "@/lib/outgoing-email/filters";
import { fillMissingSubjects, loadAllHistoryRows } from "@/lib/outgoing-email/history";

export async function GET(request: Request) {
  const gate = await requireAdminApi();
  if (gate.response) return gate.response;

  const url = new URL(request.url);
  const sp = Object.fromEntries(url.searchParams.entries());
  const filters = parseHistoryFilters(sp);
  const { rows } = await loadAllHistoryRows();
  const filtered = fillMissingSubjects(sortHistoryRows(filterHistoryRows(rows, filters)).slice(0, 10_000));
  const csv = historyRowsToCsv(filtered);
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="staywithmypet-email-history.csv"`,
      "cache-control": "no-store",
    },
  });
}
