import type { MembershipRole, MembershipStatus, UserMembership } from "@/lib/membership";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingColumnError, isPostgrestError } from "@/lib/supabase-errors";

export const MEMBERSHIP_REMINDER_CORE_SELECT =
  "id, user_id, role, plan_id, status, start_date, end_date, auto_renew";

export const MEMBERSHIP_REMINDER_EXTENDED_SELECT =
  `${MEMBERSHIP_REMINDER_CORE_SELECT}, plan_name, stripe_customer_id, stripe_subscription_id, stripe_price_id, stripe_checkout_session_id`;

export type MembershipReminderCandidate = UserMembership;

type MembershipQueryRow = Record<string, unknown>;
type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>;

function utcDayWindow(now: Date, daysAhead: number): { day: string; start: string; end: string } {
  const target = new Date(now);
  target.setUTCDate(target.getUTCDate() + daysAhead);
  const day = target.toISOString().slice(0, 10);
  return {
    day,
    start: `${day}T00:00:00.000Z`,
    end: `${day}T23:59:59.999Z`,
  };
}

function asRole(value: unknown): MembershipRole {
  return value === "pet_friend" ? "pet_friend" : "pet_parent";
}

function asStatus(value: unknown): MembershipStatus {
  if (value === "inactive" || value === "cancelled" || value === "expired") return value;
  return "active";
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export function membershipFromReminderRow(row: MembershipQueryRow): MembershipReminderCandidate {
  return {
    id: String(row.id ?? ""),
    user_id: String(row.user_id ?? ""),
    role: asRole(row.role),
    plan_id: String(row.plan_id ?? ""),
    plan_name: asNullableString(row.plan_name),
    status: asStatus(row.status),
    start_date: String(row.start_date ?? ""),
    end_date: row.end_date == null ? null : String(row.end_date),
    auto_renew: Boolean(row.auto_renew),
    linked_booking_id: asNullableString(row.linked_booking_id),
    consumed_at: asNullableString(row.consumed_at),
    cancellation_restart_used: Boolean(row.cancellation_restart_used),
    stripe_customer_id: asNullableString(row.stripe_customer_id),
    stripe_subscription_id: asNullableString(row.stripe_subscription_id),
    stripe_price_id: asNullableString(row.stripe_price_id),
    stripe_checkout_session_id: asNullableString(row.stripe_checkout_session_id),
  };
}

async function selectReminderRows(
  admin: AdminClient,
  filters: { renewalOnly: boolean; start: string; end: string },
): Promise<{ rows: MembershipQueryRow[]; error: string | null }> {
  const run = (select: string) => {
    let query = admin.from("user_memberships").select(select).eq("status", "active");
    if (filters.renewalOnly) query = query.eq("auto_renew", true);
    return query.gte("end_date", filters.start).lte("end_date", filters.end);
  };

  const extended = await run(MEMBERSHIP_REMINDER_EXTENDED_SELECT);
  if (!extended.error) {
    return { rows: (extended.data ?? []) as unknown as MembershipQueryRow[], error: null };
  }
  if (isPostgrestError(extended.error) && isMissingColumnError(extended.error)) {
    const core = await run(MEMBERSHIP_REMINDER_CORE_SELECT);
    if (core.error) return { rows: [], error: core.error.message };
    return { rows: (core.data ?? []) as unknown as MembershipQueryRow[], error: null };
  }
  return { rows: [], error: extended.error.message };
}

export async function loadMembershipReminderCandidates(
  admin: AdminClient,
  now = new Date(),
): Promise<
  | {
      ok: true;
      expiring: MembershipReminderCandidate[];
      renewing: MembershipReminderCandidate[];
      expiryDay: string;
      renewalDay: string;
    }
  | { ok: false; error: string }
> {
  const expiry = utcDayWindow(now, 7);
  const renewal = utcDayWindow(now, 2);
  const expiring = await selectReminderRows(admin, {
    renewalOnly: false,
    start: expiry.start,
    end: expiry.end,
  });
  if (expiring.error) return { ok: false, error: expiring.error };
  const renewing = await selectReminderRows(admin, {
    renewalOnly: true,
    start: renewal.start,
    end: renewal.end,
  });
  if (renewing.error) return { ok: false, error: renewing.error };
  return {
    ok: true,
    expiring: expiring.rows.map(membershipFromReminderRow),
    renewing: renewing.rows.map(membershipFromReminderRow),
    expiryDay: expiry.day,
    renewalDay: renewal.day,
  };
}
