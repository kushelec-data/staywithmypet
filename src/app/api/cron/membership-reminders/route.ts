import {
  membershipReminderDryRunRequested,
  processMembershipReminders,
} from "@/lib/membership-reminders";
import { createCronHandlers } from "@/lib/cron-handler";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET+POST /api/cron/membership-reminders
 * Scheduled job: send 7-day expiry and 2-day auto-renewal reminders.
 *
 * Vercel Cron (see vercel.json): daily at 09:00 UTC. Cron issues HTTP GET.
 * Auth: Authorization: Bearer CRON_SECRET (Vercel) or x-email-internal-secret / x-cron-secret
 * Pass dry_run=1 to count candidates without sending.
 */
async function run(request: Request) {
  const result = await processMembershipReminders({
    dryRun: membershipReminderDryRunRequested(request),
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result);
}

export const { GET, POST } = createCronHandlers(run, { allowEmailInternalHeader: true });
