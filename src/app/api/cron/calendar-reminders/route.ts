import { processCalendarReminders } from "@/lib/calendar-reminders/process";
import { createCronHandlers } from "@/lib/cron-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET+POST /api/cron/calendar-reminders
 *
 * Isolated calendar reminder campaign (calendar_reminder_v1).
 * Never resumes marketing campaigns, Day 5/Day 10, listing-profile,
 * or role-selection reminders.
 *
 * Reminder 1 sends only when CALENDAR_REMINDER_ENABLED=true and
 * CALENDAR_REMINDER_DRY_RUN=false. Historical backlog stays off until
 * CALENDAR_REMINDER_HISTORICAL_ROLLOUT=true. Reminders 2/3, recurring,
 * and expired-calendar emails stay off until their templates are approved.
 */
async function run(_request: Request) {
  const result = await processCalendarReminders();
  return Response.json({
    ...result,
    preview: result.preview.map((row) => ({
      ...row,
      email: "[redacted]",
      firstName: null,
    })),
  });
}

export const { GET, POST } = createCronHandlers(run, { allowEmailInternalHeader: true });
