import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { et } from "@/i18n/et";

describe("membership promotion copy", () => {
  it("uses Activate membership instead of Pay with Stripe in English and Estonian", () => {
    expect(en.membershipCheckout.payWithStripe).toBe("Activate membership");
    expect(en.membershipCheckout.activateMembership).toBe("Activate membership");
    expect(et.membershipCheckout.payWithStripe).toBe("Aktiveeri liikmelisus");
    expect(et.membershipCheckout.activateMembership).toBe("Aktiveeri liikmelisus");
  });

  it("keeps reusable campaign copy and uses non-promotional always-on membership strings", () => {
    expect(en.newMemberPromotion.planBadge).toBe("WELCOME OFFER");
    expect(en.newMemberPromotion.discountHeadline).toBe("90% OFF");
    expect(en.newMemberPromotion.stripOfferLine).toContain("90%");
    expect(en.newMemberPromotion.offerSupportingCopy).toContain("90%");
    expect(en.newMemberPromotion.checkoutNote).toContain("checkout");
    expect(en.newMemberPromotion.activateMembershipCta).toBe("Activate membership");
    expect(en.membershipUpgradeModal.membershipHeadline).toBe("Activate membership to continue");
    expect(en.account.membershipPage.floatingBanner.supporting).not.toContain("90%");
    expect(en.account.membershipPage.floatingBanner.supporting).not.toContain("WELCOME90");
    expect(en.requests.membershipLaunchOfferBody).not.toContain("90%");
    expect(en.requests.membershipLaunchOfferBody).not.toContain("WELCOME90");
    expect(en.membershipUpsell.promotionTitle).toBe("Ready to connect?");
    expect(en.membershipUpsell.promotionCta).toBe("Activate membership");
    expect(en.membershipUpsell.notNow).toBe("Not now");

    expect(et.newMemberPromotion.planBadge).toBe("TERVITUSPAKKUMINE");
    expect(et.newMemberPromotion.discountHeadline).toContain("90%");
    expect(et.newMemberPromotion.activateMembershipCta).toBe("Aktiveeri liikmelisus");
    expect(et.membershipUpgradeModal.membershipHeadline).toBe("Aktiveeri liikmelisus, et jätkata");
    expect(et.account.membershipPage.floatingBanner.supporting).not.toContain("90%");
    expect(et.account.membershipPage.floatingBanner.supporting).not.toContain("WELCOME90");
    expect(et.requests.membershipLaunchOfferBody).not.toContain("90%");
    expect(et.membershipUpsell.promotionCta).toBe("Aktiveeri liikmelisus");
    expect(et.membershipUpsell.notNow).toBe("Mitte praegu");
  });

  it("discloses the standard three-month renewal price before checkout", () => {
    expect(en.pricing.threeMonthRenewalNotice).toContain("{price}");
    expect(en.pricing.threeMonthRenewalNotice).toContain("every 3 months");
    expect(en.pricing.threeMonthRenewalNotice).toContain("first 3-month period");
    expect(et.pricing.threeMonthRenewalNotice).toContain("{price}");
    expect(et.pricing.threeMonthRenewalNotice).toContain("3 kuu");
    const plans = readFileSync(
      join(process.cwd(), "src/components/pricing/MembershipPlans.tsx"),
      "utf8",
    );
    expect(plans).toContain("planAllowsManualPromotionCode(plan.id)");
    expect(plans).toContain('data-testid="three-month-renewal-notice"');
  });

  it("does not expose retired access-code copy keys", () => {
    expect(en).not.toHaveProperty("testAccess");
    expect(et).not.toHaveProperty("testAccess");
  });

  it("does not expose removed frontend price-calculation copy keys", () => {
    const promo = en.newMemberPromotion as Record<string, unknown>;
    expect(promo.claimOfferCta).toBeUndefined();
    expect(promo.bannerBody).toBeUndefined();
    expect(promo.discountOffLabel).toBeUndefined();
  });

  it("does not embed calculated euro discount amounts in promotion components", () => {
    for (const relativePath of [
      "src/components/pricing/MembershipPlans.tsx",
      "src/components/membership/NewMemberPromotionBanner.tsx",
      "src/lib/new-member-promotion.ts",
      "src/components/membership/MembershipPageContent.tsx",
    ]) {
      const source = readFileSync(join(process.cwd(), relativePath), "utf8");
      expect(source).not.toMatch(/newMemberPromotionalPricing/);
      expect(source).not.toMatch(/discountedPrice/);
      expect(source).not.toMatch(/line-through/);
    }
  });

  it("places launch offer before membership plans", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/membership/MembershipPageContent.tsx"),
      "utf8",
    );
    const launchOfferIndex = source.indexOf('data-membership-section="launch-offer"');
    const plansIndex = source.indexOf('data-membership-section="membership-plans"');
    expect(launchOfferIndex).toBeGreaterThan(-1);
    expect(plansIndex).toBeGreaterThan(-1);
    expect(launchOfferIndex).toBeLessThan(plansIndex);
    expect(source).not.toContain('data-membership-section="access-code"');
    expect(source).toContain("MembershipPromotionCodePanel");
    expect(source).toContain("sectionId={MEMBERSHIP_PLANS_SECTION_ID}");
  });
});
