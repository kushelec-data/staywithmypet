import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { reminderFirstName } from "@/lib/profile-completion-reminders/first-name";
import { resolveReminderLocale } from "@/lib/profile-completion-reminders/locale";
import {
  reminderSendShouldAbortBatch,
  type ReminderSmtpAcceptedMeta,
  type ReminderSmtpOutcome,
} from "@/lib/profile-completion-reminders/smtp-outcome";
import { calendarReminderCtaPath, calendarReminderUniqueKey, readCalendarReminderConfig } from "./config";
import { decideCalendarReminderAction } from "./eligibility";
import { loadCalendarReminderAudience, recheckCalendarStillEligible } from "./load-audience";
import { sendCalendarReminderSmtp } from "./send";
import {
  claimCalendarReminderSend,
  countCalendarReminderSentOnUtcDay,
  loadCalendarReminderEvents,
  markCalendarReminderFailedBeforeAcceptance,
  markCalendarReminderOutcomeUnknown,
  markCalendarReminderSent,
  markCalendarReminderSkipped,
  type CalendarWriteResult,
} from "./store";
import { buildCalendarReminder1Email } from "./templates";
import type {
  CalendarReminderCohort,
  CalendarReminderConfig,
  CalendarReminderEventState,
  CalendarReminderPreview,
  CalendarReminderStage,
  CalendarReminderUser,
} from "./types";
import type { ReminderEmailRole } from "@/lib/profile-completion-reminders/types";

export type ProcessCalendarReminderResult = {
  ok: true;
  campaignId: string;
  disabled?: boolean;
  dryRun: boolean;
  stage2Approved: boolean;
  stage3Approved: boolean;
  recurringApproved: boolean;
  expiredApproved: boolean;
  migrationRequired?: boolean;
  processed: number;
  sent: number;
  skipped: number;
  failed: number;
  failedBeforeAcceptance: number;
  outcomeUnknown: number;
  stoppedComplete: number;
  capped: number;
  delayedCooldown: number;
  stoppedOnFailure: boolean;
  stopReason: string | null;
  preview: CalendarReminderPreview[];
};

export type CalendarReminderProcessorDeps = {
  loadAudience: () => Promise<CalendarReminderUser[]>;
  loadEvents: (
    userIds: string[],
  ) => Promise<
    { ok: true; byUser: Map<string, CalendarReminderEventState[]> } | { ok: false; reason: "missing_table" }
  >;
  sentToday: () => Promise<number>;
  claim: (input: {
    userId: string;
    locale: "en" | "et";
    emailRole: ReminderEmailRole;
    stage: CalendarReminderStage;
    cohort: CalendarReminderCohort;
    now: Date;
    scheduledFor?: Date;
    uniqueExtra?: string | null;
  }) => Promise<"claimed" | "duplicate" | "missing_table">;
  markSent: (
    userId: string,
    stage: CalendarReminderStage,
    emailRole: ReminderEmailRole,
    now: Date,
    smtp?: ReminderSmtpAcceptedMeta | null,
    uniqueExtra?: string | null,
  ) => Promise<CalendarWriteResult>;
  markFailedBeforeAcceptance: (
    userId: string,
    stage: CalendarReminderStage,
    emailRole: ReminderEmailRole,
    error: string,
    now: Date,
    uniqueExtra?: string | null,
  ) => Promise<CalendarWriteResult>;
  markOutcomeUnknown: (
    userId: string,
    stage: CalendarReminderStage,
    emailRole: ReminderEmailRole,
    error: string,
    now: Date,
    uniqueExtra?: string | null,
  ) => Promise<CalendarWriteResult>;
  markSkipped: (
    userId: string,
    stage: CalendarReminderStage,
    emailRole: ReminderEmailRole,
    reason: string,
    now: Date,
    uniqueExtra?: string | null,
  ) => Promise<CalendarWriteResult>;
  recheck: (
    user: CalendarReminderUser,
    emailRole: ReminderEmailRole,
  ) => Promise<"eligible" | "populated" | "private" | "unconfirmed" | "unsubscribed">;
  send: (input: {
    to: string;
    subject: string;
    html: string;
    text: string;
    uniqueKey: string;
  }) => Promise<ReminderSmtpOutcome>;
};

export function createProductionCalendarReminderDeps(now: Date): CalendarReminderProcessorDeps | null {
  const admin = createAdminClient();
  if (!admin) return null;
  return {
    loadAudience: loadCalendarReminderAudience,
    loadEvents: (userIds) => loadCalendarReminderEvents(admin, userIds),
    sentToday: () => countCalendarReminderSentOnUtcDay(admin, now),
    claim: (input) => claimCalendarReminderSend({ admin, ...input }),
    markSent: (userId, stage, emailRole, at, smtp, uniqueExtra) =>
      markCalendarReminderSent({ admin, userId, stage, emailRole, now: at, smtp, uniqueExtra }),
    markFailedBeforeAcceptance: (userId, stage, emailRole, error, at, uniqueExtra) =>
      markCalendarReminderFailedBeforeAcceptance({ admin, userId, stage, emailRole, error, now: at, uniqueExtra }),
    markOutcomeUnknown: (userId, stage, emailRole, error, at, uniqueExtra) =>
      markCalendarReminderOutcomeUnknown({ admin, userId, stage, emailRole, error, now: at, uniqueExtra }),
    markSkipped: (userId, stage, emailRole, reason, at, uniqueExtra) =>
      markCalendarReminderSkipped({ admin, userId, stage, emailRole, reason, now: at, uniqueExtra }),
    recheck: (user, emailRole) => recheckCalendarStillEligible(admin, user, emailRole),
    send: sendCalendarReminderSmtp,
  };
}

export async function processCalendarReminders(input?: {
  now?: Date;
  config?: CalendarReminderConfig;
  deps?: CalendarReminderProcessorDeps;
}): Promise<ProcessCalendarReminderResult> {
  const now = input?.now ?? new Date();
  const config = input?.config ?? readCalendarReminderConfig();
  const preview: CalendarReminderPreview[] = [];
  const result: ProcessCalendarReminderResult = {
    ok: true,
    campaignId: config.campaignId,
    dryRun: config.dryRun,
    stage2Approved: config.stage2Approved,
    stage3Approved: config.stage3Approved,
    recurringApproved: config.recurringApproved,
    expiredApproved: config.expiredApproved,
    processed: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    failedBeforeAcceptance: 0,
    outcomeUnknown: 0,
    stoppedComplete: 0,
    capped: 0,
    delayedCooldown: 0,
    stoppedOnFailure: false,
    stopReason: null,
    preview,
  };

  if (!config.enabled) {
    return { ...result, disabled: true };
  }

  const deps = input?.deps ?? createProductionCalendarReminderDeps(now);
  if (!deps) {
    return { ...result, skipped: 1 };
  }

  const audience = await deps.loadAudience();
  const eventsResult = await deps.loadEvents(audience.map((user) => user.userId));
  if (!eventsResult.ok) {
    return { ...result, migrationRequired: true };
  }

  let sentToday = await deps.sentToday();
  const sentUserIdsToday = new Set<string>();
  const sendQueue: Array<{
    user: CalendarReminderUser;
    decision: Extract<ReturnType<typeof decideCalendarReminderAction>, { action: "send" }>;
  }> = [];

  for (const user of audience) {
    const events = eventsResult.byUser.get(user.userId) ?? [];
    const decision = decideCalendarReminderAction({ now, config, user, events, sentUserIdsToday });
    if (decision.action === "stop") {
      result.stoppedComplete += 1;
      continue;
    }
    if (decision.action !== "send" || !user.email) {
      if (decision.action === "skip" && decision.reason === "engagement_cooldown") {
        result.delayedCooldown += 1;
      }
      result.skipped += 1;
      continue;
    }
    sendQueue.push({ user, decision });
  }

  sendQueue.sort(
    (a, b) => Number(b.decision.stage === "first") - Number(a.decision.stage === "first"),
  );

  for (const { user, decision } of sendQueue) {
    if (!user.email) {
      result.skipped += 1;
      continue;
    }
    if (sentUserIdsToday.has(user.userId)) {
      result.skipped += 1;
      continue;
    }
    const locale = resolveReminderLocale(user.locale);
    const firstName = reminderFirstName({
      email: user.email,
      profileName: user.displayName,
      givenName: user.givenName,
      fullName: user.fullName,
      metadataName: user.metadataName,
    });
    preview.push({
      userId: user.userId,
      email: user.email,
      role: decision.emailRole,
      locale,
      cohort: decision.cohort,
      stage: decision.stage,
      firstName,
      ctaPath: calendarReminderCtaPath(decision.emailRole),
    });

    if (decision.stage !== "first") {
      result.skipped += 1;
      continue;
    }
    if (config.dryRun) {
      result.processed += 1;
      continue;
    }
    if (sentToday >= config.dailyCap) {
      result.capped += 1;
      continue;
    }

    const uniqueExtra =
      decision.stage === "recurring"
        ? now.toISOString().slice(0, 10)
        : decision.stage === "expired_calendar"
          ? (decision.emailRole === "pet_parent" ? user.parentCalendarMaxDate : user.friendCalendarMaxDate)
          : null;

    const claimed = await deps.claim({
      userId: user.userId,
      locale,
      emailRole: decision.emailRole,
      stage: decision.stage,
      cohort: decision.cohort,
      now,
      scheduledFor: decision.dueAt ?? now,
      uniqueExtra,
    });
    if (claimed === "missing_table") {
      return { ...result, migrationRequired: true };
    }
    if (claimed !== "claimed") {
      result.skipped += 1;
      continue;
    }

    let recheck: Awaited<ReturnType<CalendarReminderProcessorDeps["recheck"]>> = "eligible";
    try {
      recheck = await deps.recheck(user, decision.emailRole);
    } catch {
      await deps.markOutcomeUnknown(user.userId, decision.stage, decision.emailRole, "eligibility_recheck_failed", now, uniqueExtra);
      result.outcomeUnknown += 1;
      result.stoppedOnFailure = true;
      result.stopReason = "eligibility_recheck_failed";
      break;
    }
    if (recheck !== "eligible") {
      await deps.markSkipped(user.userId, decision.stage, decision.emailRole, recheck, now, uniqueExtra);
      result.stoppedComplete += 1;
      continue;
    }

    const template = buildCalendarReminder1Email({
      role: decision.emailRole,
      locale,
      firstName,
    });
    const uniqueKey = calendarReminderUniqueKey(
      user.userId,
      decision.stage,
      decision.emailRole,
      uniqueExtra,
      config.campaignId,
    );
    const sent = await deps.send({
      to: user.email,
      subject: template.subject,
      html: template.html,
      text: template.text,
      uniqueKey,
    });
    result.processed += 1;
    if (sent.outcome === "accepted") {
      const recorded = await deps.markSent(user.userId, decision.stage, decision.emailRole, now, {
        messageId: sent.messageId ?? null,
        response: sent.response ?? null,
        acceptedCount: sent.acceptedCount ?? 0,
        rejectedCount: sent.rejectedCount ?? 0,
      }, uniqueExtra);
      if (recorded.ok) {
        sentToday += 1;
        result.sent += 1;
        sentUserIdsToday.add(user.userId);
        continue;
      }
      await deps.markOutcomeUnknown(
        user.userId,
        decision.stage,
        decision.emailRole,
        recorded.error ?? "smtp_accepted_database_update_failed",
        now,
        uniqueExtra,
      );
      result.outcomeUnknown += 1;
      result.stoppedOnFailure = true;
      result.stopReason = "database_update_failed_after_smtp_accept";
      break;
    }
    if (sent.outcome === "failed_before_acceptance") {
      await deps.markFailedBeforeAcceptance(
        user.userId,
        decision.stage,
        decision.emailRole,
        sent.error ?? sent.reason,
        now,
        uniqueExtra,
      );
      result.failed += 1;
      result.failedBeforeAcceptance += 1;
      if (reminderSendShouldAbortBatch(sent)) {
        result.stoppedOnFailure = true;
        result.stopReason = sent.reason;
        break;
      }
      continue;
    }
    await deps.markOutcomeUnknown(
      user.userId,
      decision.stage,
      decision.emailRole,
      sent.error ?? "smtp_outcome_unknown",
      now,
      uniqueExtra,
    );
    result.outcomeUnknown += 1;
    result.stoppedOnFailure = true;
    result.stopReason = "smtp_outcome_unknown";
    break;
  }

  return result;
}
