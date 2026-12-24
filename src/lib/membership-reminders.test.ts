import { beforeEach, describe, expect, it, vi } from "vitest";

const sendTransactionalEmail = vi.fn(async () => ({ sent: true, skipped: false }));
const createAdminClient = vi.fn();

vi.mock("@/lib/email-send", () => ({
  sendTransactionalEmail: (...args: unknown[]) => sendTransactionalEmail(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => createAdminClient(),
}));

import {
  MEMBERSHIP_REMINDER_CORE_SELECT,
  MEMBERSHIP_REMINDER_EXTENDED_SELECT,
  membershipReminderDryRunRequested,
  processMembershipReminders,
} from "./membership-reminders";

type QueryResult = { data: Record<string, unknown>[] | null; error: { code: string; message: string } | null };

function adminWithSelects(handlers: Record<string, QueryResult>) {
  return {
    from() {
      return {
        select(select: string) {
          const result = handlers[select] ?? {
            data: null,
            error: { code: "42703", message: `column user_memberships missing for ${select}` },
          };
          const chain = {
            eq() {
              return chain;
            },
            gte() {
              return chain;
            },
            lte() {
              return Promise.resolve(result);
            },
          };
          return chain;
        },
      };
    },
  };
}

const NOW = new Date("2026-12-24T09:11:20.000Z");

const EXPIRING = {
  id: "mem-expiry",
  user_id: "user-expiry",
  role: "pet_parent",
  plan_id: "3-month-owner",
  status: "active",
  start_date: "2026-10-01",
  end_date: "2026-12-31",
  auto_renew: false,
};

const RENEWING = {
  id: "mem-renew",
  user_id: "user-renew",
  role: "pet_friend",
  plan_id: "3-month-friend",
  status: "active",
  start_date: "2026-09-26",
  end_date: "2026-12-26",
  auto_renew: true,
};

describe("membership reminders", () => {
  beforeEach(() => {
    sendTransactionalEmail.mockClear();
    createAdminClient.mockReset();
  });

  it("falls back to core columns when production is missing plan_name", async () => {
    createAdminClient.mockReturnValue(
      adminWithSelects({
        [MEMBERSHIP_REMINDER_EXTENDED_SELECT]: {
          data: null,
          error: { code: "42703", message: "column user_memberships.plan_name does not exist" },
        },
        [MEMBERSHIP_REMINDER_CORE_SELECT]: { data: [EXPIRING], error: null },
      }),
    );

    const result = await processMembershipReminders({ now: NOW, dryRun: true });
    expect(result).toMatchObject({
      ok: true,
      dry_run: true,
      expiry_candidates: 1,
      renewal_candidates: 1,
      expiry_sent: 0,
      renewal_sent: 0,
      expiry_target_date: "2026-12-31",
      renewal_target_date: "2026-12-26",
    });
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });

  it("sends expiry and renewal reminders when not a dry run", async () => {
    createAdminClient.mockReturnValue(
      adminWithSelects({
        [MEMBERSHIP_REMINDER_EXTENDED_SELECT]: { data: [RENEWING], error: null },
      }),
    );

    const first = await processMembershipReminders({ now: NOW, dryRun: false });
    expect(first.ok).toBe(true);
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(2);
    expect(sendTransactionalEmail.mock.calls[0]?.[0]).toMatchObject({
      eventType: "membership_expiry_reminder",
      userId: "user-renew",
    });
    expect(sendTransactionalEmail.mock.calls[1]?.[0]).toMatchObject({
      eventType: "membership_renewal_reminder",
      userId: "user-renew",
    });
  });

  it("reads dry_run from the cron request", () => {
    expect(
      membershipReminderDryRunRequested(new Request("https://example.com/api/cron/membership-reminders?dry_run=1")),
    ).toBe(true);
    expect(membershipReminderDryRunRequested(new Request("https://example.com/api/cron/membership-reminders"))).toBe(
      false,
    );
  });
});
