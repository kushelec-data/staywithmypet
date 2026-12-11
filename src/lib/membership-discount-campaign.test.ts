import { afterEach, describe, expect, it } from "vitest";
import {
  isMembershipDiscountCampaignActive,
  readMembershipDiscountCampaign,
  shouldShowMembershipDiscountBanner,
  planAllowsManualPromotionCode,
  stripeCheckoutPromotionParams,
} from "@/lib/membership-discount-campaign";

const FLAG_KEYS = [
  "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_ENABLED",
  "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_PERCENT",
  "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_BANNER",
  "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_START",
  "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_END",
  "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_PLANS",
  "NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_AUDIENCE",
  "MEMBERSHIP_DISCOUNT_AUTO_APPLY",
  "MEMBERSHIP_DISCOUNT_COUPON_ID",
  "MEMBERSHIP_DISCOUNT_SELECTED_USER_IDS",
] as const;

afterEach(() => {
  for (const key of FLAG_KEYS) delete process.env[key];
});

describe("membership discount campaign", () => {
  it("defaults to disabled with 90% stored and no auto-apply or banner", () => {
    const config = readMembershipDiscountCampaign({});
    expect(config.enabled).toBe(false);
    expect(config.discountPercent).toBe(90);
    expect(config.autoApplyCoupon).toBe(false);
    expect(config.bannerVisible).toBe(false);
    expect(isMembershipDiscountCampaignActive({ env: {} })).toBe(false);
    expect(shouldShowMembershipDiscountBanner({ env: {} })).toBe(false);
    expect(stripeCheckoutPromotionParams({ planId: "3-month-owner", env: {} })).toEqual({
      allow_promotion_codes: true,
    });
    expect(stripeCheckoutPromotionParams({ planId: "3-month-friend", env: {} })).toEqual({
      allow_promotion_codes: true,
    });
    expect(stripeCheckoutPromotionParams({ planId: "one-time-owner", env: {} })).toEqual({
      allow_promotion_codes: false,
    });
    expect(stripeCheckoutPromotionParams({ planId: "1-year-owner", env: {} })).toEqual({
      allow_promotion_codes: false,
    });
    expect(stripeCheckoutPromotionParams({ planId: "one-time-friend", env: {} })).toEqual({
      allow_promotion_codes: false,
    });
    expect(stripeCheckoutPromotionParams({ planId: "1-year-friend", env: {} })).toEqual({
      allow_promotion_codes: false,
    });
    expect(planAllowsManualPromotionCode("3-month-owner")).toBe(true);
    expect(planAllowsManualPromotionCode("1-year-friend")).toBe(false);
  });

  it("requires both enabled and banner flags before showing promotional UI", () => {
    expect(
      shouldShowMembershipDiscountBanner({
        env: { NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_ENABLED: "true" },
      }),
    ).toBe(false);
    expect(
      shouldShowMembershipDiscountBanner({
        env: {
          NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_ENABLED: "true",
          NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_BANNER: "true",
        },
      }),
    ).toBe(true);
  });

  it("honors campaign dates and plan filters", () => {
    const env = {
      NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_ENABLED: "true",
      NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_START: "2026-12-01T00:00:00.000Z",
      NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_END: "2026-12-31T00:00:00.000Z",
      NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_PLANS: "3-month-owner,3-month-friend",
    };
    expect(
      isMembershipDiscountCampaignActive({
        env,
        now: new Date("2026-11-30T23:59:59.000Z"),
        planId: "3-month-owner",
      }),
    ).toBe(false);
    expect(
      isMembershipDiscountCampaignActive({
        env,
        now: new Date("2026-12-15T12:00:00.000Z"),
        planId: "one-time-owner",
      }),
    ).toBe(false);
    expect(
      isMembershipDiscountCampaignActive({
        env,
        now: new Date("2026-12-15T12:00:00.000Z"),
        planId: "3-month-friend",
      }),
    ).toBe(true);
  });

  it("does not auto-apply a coupon while the campaign is off", () => {
    expect(
      stripeCheckoutPromotionParams({
        planId: "3-month-owner",
        env: {
          MEMBERSHIP_DISCOUNT_AUTO_APPLY: "true",
          MEMBERSHIP_DISCOUNT_COUPON_ID: "coupon_welcome90",
        },
      }),
    ).toEqual({ allow_promotion_codes: true });
  });

  it("auto-applies a coupon only when the campaign is on and auto-apply is approved", () => {
    expect(
      stripeCheckoutPromotionParams({
        planId: "1-year-friend",
        env: {
          NEXT_PUBLIC_MEMBERSHIP_DISCOUNT_ENABLED: "true",
          MEMBERSHIP_DISCOUNT_AUTO_APPLY: "true",
          MEMBERSHIP_DISCOUNT_COUPON_ID: "coupon_welcome90",
        },
      }),
    ).toEqual({ discounts: [{ coupon: "coupon_welcome90" }] });
  });
});
