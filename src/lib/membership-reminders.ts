import { membershipEmailContext } from "@/lib/membership-email-content";
import { sendTransactionalEmail } from "@/lib/email-send";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadMembershipReminderCandidates } from "@/lib/membership-reminder-candidates";

export {
  MEMBERSHIP_REMINDER_CORE_SELECT,
  MEMBERSHIP_REMINDER_EXTENDED_SELECT,
  loadMembershipReminderCandidates,
  membershipFromReminderRow,
} from "@/lib/membership-reminder-candidates";

export type { MembershipReminderCandidate } from "@/lib/membership-reminder-candidates";

export type MembershipReminderRunResult = {
  ok: true;
  dry_run: boolean;
  expiry_candidates: number;
  renewal_candidates: number;
  expiry_sent: number;
  renewal_sent: number;
  expiry_target_date: string;
  renewal_target_date: string;
};

export async function processMembershipReminders(options?: {
  now?: Date;
  dryRun?: boolean;
}): Promise<MembershipReminderRunResult | { ok: false; error: string; status: number }> {
  const admin = createAdminClient();
  if (!admin) {
    return { ok: false, error: "Admin client not configured", status: 503 };
  }

  const loaded = await loadMembershipReminderCandidates(admin, options?.now ?? new Date());
  if (!loaded.ok) {
    return { ok: false, error: loaded.error, status: 500 };
  }

  const dryRun = Boolean(options?.dryRun);
  let expirySent = 0;
  let renewalSent = 0;

  if (!dryRun) {
    for (const row of loaded.expiring) {
      const result = await sendTransactionalEmail({
        eventType: "membership_expiry_reminder",
        userId: row.user_id,
        requestId: row.id,
        context: membershipEmailContext(row),
      });
      if (result.sent) expirySent += 1;
    }
    for (const row of loaded.renewing) {
      const result = await sendTransactionalEmail({
        eventType: "membership_renewal_reminder",
        userId: row.user_id,
        requestId: row.id,
        context: membershipEmailContext(row),
      });
      if (result.sent) renewalSent += 1;
    }
  }

  return {
    ok: true,
    dry_run: dryRun,
    expiry_candidates: loaded.expiring.length,
    renewal_candidates: loaded.renewing.length,
    expiry_sent: expirySent,
    renewal_sent: renewalSent,
    expiry_target_date: loaded.expiryDay,
    renewal_target_date: loaded.renewalDay,
  };
}

export function membershipReminderDryRunRequested(request: Request): boolean {
  const url = new URL(request.url);
  const raw = (url.searchParams.get("dry_run") ?? url.searchParams.get("dryRun") ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}
