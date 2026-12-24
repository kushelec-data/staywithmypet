/**
 * Central internal/test mailbox rules.
 *
 * Gmail plus-aliases and dot variants of a listed mailbox are the same inbox.
 * Automated customer campaigns use this so a new alias cannot slip through an
 * exact-address check. Registration confirmation and password recovery do not.
 */

export const INTERNAL_TEST_ACCOUNT_EMAILS = [
  "info@staywithmypet.ee",
  "kusheducation@gmail.com",
  "drbridgeforce@gmail.com",
  "kushfrance2016@gmail.com",
  "gerly_4@hotmail.com",
] as const;

/** Reminder campaigns already skip these founder mailboxes. Aliases must match too. */
export const REMINDER_EXCLUSION_EMAILS = [
  ...INTERNAL_TEST_ACCOUNT_EMAILS,
  "gerlykullamaa@gmail.com",
  "gerly.kullamaa@gmail.com",
] as const;

const AUTOMATED_CUSTOMER_EMAIL_EVENTS = new Set([
  "membership_renewal_reminder",
  "membership_expiry_reminder",
  "review_reminder_parent",
  "review_reminder_friend",
  "booking_starts_tomorrow_parent",
  "booking_starts_tomorrow_friend",
  "match_digest",
]);

const AUTOMATED_CUSTOMER_EMAIL_CATEGORIES = new Set([
  "role_selection_reminder_1",
  "role_selection_reminder_2",
  "profile_completion_day5",
  "profile_completion_day10",
  "listing_profile_completion",
  "calendar_reminder_1",
  "calendar_reminder_2",
  "calendar_reminder_3",
  "calendar_reminder_recurring",
  "calendar_reminder_expired",
  "marketing",
]);

export function canonicalMailbox(email: string | null | undefined): string | null {
  const normalized = email?.trim().toLowerCase() ?? "";
  const at = normalized.lastIndexOf("@");
  if (at < 1 || at === normalized.length - 1) return null;
  let local = normalized.slice(0, at);
  let domain = normalized.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus >= 0) local = local.slice(0, plus);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  if (!local || !domain || local.includes("@")) return null;
  return `${local}@${domain}`;
}

export function mailboxMatchesListedAddress(
  email: string | null | undefined,
  listed: string | null | undefined,
): boolean {
  const left = canonicalMailbox(email);
  const right = canonicalMailbox(listed);
  return Boolean(left && right && left === right);
}

export function emailMatchesAnyListedAddress(
  email: string | null | undefined,
  listed: readonly string[],
): boolean {
  return listed.some((entry) => mailboxMatchesListedAddress(email, entry));
}

/** Operator and QA mailboxes, including Gmail plus-aliases. Not a customer. */
export function isInternalTestAccountEmail(email: string | null | undefined): boolean {
  return emailMatchesAnyListedAddress(email, INTERNAL_TEST_ACCOUNT_EMAILS);
}

/**
 * True when an automated customer campaign must not send.
 * `listed` is the campaign's own exclusion list; aliases of those addresses match.
 * Internal test mailboxes are always excluded, even if a future campaign forgets the list.
 */
export function isExcludedFromAutomatedCustomerEmail(
  email: string | null | undefined,
  listed: readonly string[] = REMINDER_EXCLUSION_EMAILS,
): boolean {
  if (isInternalTestAccountEmail(email)) return true;
  return emailMatchesAnyListedAddress(email, listed);
}

export function isAutomatedCustomerEmailEvent(eventType: string | null | undefined): boolean {
  return Boolean(eventType && AUTOMATED_CUSTOMER_EMAIL_EVENTS.has(eventType));
}

export function isAutomatedCustomerEmailCategory(category: string | null | undefined): boolean {
  return Boolean(category && AUTOMATED_CUSTOMER_EMAIL_CATEGORIES.has(category));
}

export function shouldBlockAutomatedCustomerSend(input: {
  email: string | null | undefined;
  category?: string | null;
  eventType?: string | null;
  uniqueKey?: string | null;
  audience?: string | null;
}): boolean {
  if (input.audience === "internal") return false;
  const uniqueKey = input.uniqueKey ?? "";
  if (uniqueKey.startsWith("internal_test") || uniqueKey.includes("INTERNAL TEST")) return false;
  if (input.category === "internal_test") return false;
  const automated =
    isAutomatedCustomerEmailCategory(input.category) || isAutomatedCustomerEmailEvent(input.eventType);
  if (!automated) return false;
  return isInternalTestAccountEmail(input.email);
}
