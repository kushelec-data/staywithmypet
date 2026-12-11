import { PURCHASABLE_MEMBERSHIP_PLAN_IDS } from "@/lib/membership";

export const MEMBERSHIP_DISCOUNT_CODE = "WELCOME90";

export type MembershipDiscountAudience = "all" | "new_customers" | "selected";

export type MembershipDiscountCampaignConfig = {
  enabled: boolean;
  discountPercent: number;
  autoApplyCoupon: boolean;
  bannerVisible: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  eligiblePlanIds: readonly string[] | "all";
  audience: MembershipDiscountAudience;
  code: string;
  couponId: string | null;
  selectedUserIds: readonly string[];
};

export type StripeCheckoutPromotionParams =
  | { allow_promotion_codes: false }
  | { allow_promotion_codes: true }
  | { discounts: Array<{ coupon: string }> };

function envFlag(env: NodeJS.ProcessEnv, name: string, defaultValue: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === "true" || raw === "1" || raw === "yes") return true;
  if (raw === "false" || raw === "0" || raw === "no") return false;
  return defaultValue;
}

function envString(env: NodeJS.ProcessEnv, name: string): string {
  return env[name]?.trim() ?? "";
}

function envDate(env: NodeJS.ProcessEnv, name: string): Date | null {
  const raw = envString(env, name);
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function envPercent(env: NodeJS.ProcessEnv, name: string, defaultValue: number): number {
  const raw = envString(env, name);
  if (!raw) return defaultValue;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return defaultValue;
  return Math.min(100, Math.max(1, parsed));
}

function envPlanIds(env: NodeJS.ProcessEnv, name: string): readonly string[] | "all" {
  const raw = envString(env, name).toLowerCase();
  if (!raw || raw === "all") return "all";
  const ids = raw
    .split(/[,;\s]+/)
    .map((value) => value.trim())
    .filter((value) => (PURCHASABLE_MEMBERSHIP_PLAN_IDS as readonly string[]).includes(value));
  return ids.length > 0 ? ids : "all";
}

function envAudience(env: NodeJS.ProcessEnv, name: string): MembershipDiscountAudience {
  const raw = envString(env, name).toLowerCase();
  if (raw === "all" || raw === "selected") return raw;
  return "new_customers";
}

function envIdList(env: NodeJS.ProcessEnv, name: string): string[] {
  const raw = envString(env, name);
  if (!raw) return [];
  return [...new Set(raw.split(/[,;\s]+/).map((value) => value.trim()).filter(Boolean))];
}

/** Fail-closed launch-offer config shared by UI and Stripe checkout. */
export function readMembershipDiscountCampaign(
  env: NodeJS.ProcessEnv = process.env,
): MembershipDiscountCampaignConfig {
  return {
    enabled: envFlag(env, "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_ENABLED", false),
    discountPercent: envPercent(env, "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_PERCENT", 90),
    autoApplyCoupon: envFlag(env, "MEMBERSHIP_DISCOUNT_AUTO_APPLY", false),
    bannerVisible: envFlag(env, "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_BANNER", false),
    startsAt: envDate(env, "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_START"),
    endsAt: envDate(env, "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_END"),
    eligiblePlanIds: envPlanIds(env, "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_PLANS"),
    audience: envAudience(env, "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_AUDIENCE"),
    code: envString(env, "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_CODE") || MEMBERSHIP_DISCOUNT_CODE,
    couponId: envString(env, "MEMBERSHIP_DISCOUNT_COUPON_ID") || null,
    selectedUserIds: envIdList(env, "MEMBERSHIP_DISCOUNT_SELECTED_USER_IDS"),
  };
}

export function isMembershipDiscountWindowOpen(
  config: MembershipDiscountCampaignConfig,
  now: Date = new Date(),
): boolean {
  if (config.startsAt && now.getTime() < config.startsAt.getTime()) return false;
  if (config.endsAt && now.getTime() > config.endsAt.getTime()) return false;
  return true;
}

export function isMembershipDiscountAudienceEligible(
  config: MembershipDiscountCampaignConfig,
  input: { isNewCustomer?: boolean; userId?: string | null },
): boolean {
  if (config.audience === "all") return true;
  if (config.audience === "selected") {
    const userId = input.userId?.trim();
    return Boolean(userId && config.selectedUserIds.includes(userId));
  }
  return input.isNewCustomer !== false;
}

export function isMembershipDiscountPlanEligible(
  config: MembershipDiscountCampaignConfig,
  planId?: string | null,
): boolean {
  if (config.eligiblePlanIds === "all") return true;
  if (!planId) return true;
  return config.eligiblePlanIds.includes(planId.trim());
}

export function isMembershipDiscountCampaignActive(input: {
  now?: Date;
  env?: NodeJS.ProcessEnv;
  config?: MembershipDiscountCampaignConfig;
  planId?: string | null;
  isNewCustomer?: boolean;
  userId?: string | null;
} = {}): boolean {
  const config = input.config ?? readMembershipDiscountCampaign(input.env);
  if (!config.enabled) return false;
  if (!isMembershipDiscountWindowOpen(config, input.now ?? new Date())) return false;
  if (!isMembershipDiscountPlanEligible(config, input.planId)) return false;
  if (!isMembershipDiscountAudienceEligible(config, input)) return false;
  return true;
}

export function shouldShowMembershipDiscountBanner(input: {
  now?: Date;
  env?: NodeJS.ProcessEnv;
  config?: MembershipDiscountCampaignConfig;
  isNewCustomer?: boolean;
  userId?: string | null;
} = {}): boolean {
  const config = input.config ?? readMembershipDiscountCampaign(input.env);
  if (!config.bannerVisible) return false;
  return isMembershipDiscountCampaignActive(input);
}

const MANUAL_PROMOTION_CODE_PLAN_IDS = new Set(["3-month-owner", "3-month-friend"]);

/** Three-month subscriptions can accept a manually entered Stripe promotion code. */
export function planAllowsManualPromotionCode(planId: string | null | undefined): boolean {
  return MANUAL_PROMOTION_CODE_PLAN_IDS.has((planId ?? "").trim().toLowerCase());
}

/**
 * Stripe checkout params.
 * The launch campaign can still auto-apply its own coupon when that campaign is on.
 * Otherwise only the three-month plans offer a promotion-code field. Nothing is applied automatically.
 */
export function stripeCheckoutPromotionParams(input: {
  planId: string;
  isNewCustomer?: boolean;
  userId?: string | null;
  now?: Date;
  env?: NodeJS.ProcessEnv;
} = { planId: "" }): StripeCheckoutPromotionParams {
  const config = readMembershipDiscountCampaign(input.env);
  const active = isMembershipDiscountCampaignActive({ ...input, config });
  if (active && config.autoApplyCoupon && config.couponId) {
    return { discounts: [{ coupon: config.couponId }] };
  }
  if (active || planAllowsManualPromotionCode(input.planId)) {
    return { allow_promotion_codes: true };
  }
  return { allow_promotion_codes: false };
}
