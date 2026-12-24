import { describe, expect, it } from "vitest";
import {
  canonicalMailbox,
  isExcludedFromAutomatedCustomerEmail,
  isInternalTestAccountEmail,
  shouldBlockAutomatedCustomerSend,
} from "./internal-accounts";
import { decideRoleSelectionAction } from "./role-selection-reminders/eligibility";
import { classifyAudience } from "./outgoing-email/classify";

describe("internal account matching", () => {
  it("treats Gmail plus-aliases and dot variants as the same mailbox", () => {
    expect(canonicalMailbox("KushEducation+swmpconfirm1219h@gmail.com")).toBe("kusheducation@gmail.com");
    expect(canonicalMailbox("kush.education@googlemail.com")).toBe("kusheducation@gmail.com");
    expect(isInternalTestAccountEmail("kusheducation+swmpconfirm1219@gmail.com")).toBe(true);
    expect(isInternalTestAccountEmail("kusheducation+swmpparent@gmail.com")).toBe(true);
    expect(isInternalTestAccountEmail("janashatenok@gmail.com")).toBe(false);
    expect(isInternalTestAccountEmail("gerly.kullamaa@gmail.com")).toBe(false);
  });

  it("excludes aliases from reminder campaigns, including founder reminder exclusions", () => {
    expect(isExcludedFromAutomatedCustomerEmail("kusheducation+swmpconfirm1219b@gmail.com")).toBe(true);
    expect(isExcludedFromAutomatedCustomerEmail("gerlykullamaa@gmail.com")).toBe(true);
    expect(isExcludedFromAutomatedCustomerEmail("impik024@gmail.com")).toBe(false);
  });

  it("blocks automated sends to test aliases and leaves auth mail alone", () => {
    expect(
      shouldBlockAutomatedCustomerSend({
        email: "kusheducation+swmpconfirm1219@gmail.com",
        category: "role_selection_reminder_1",
        uniqueKey: "role_selection_reminder_v1_1_abc",
      }),
    ).toBe(true);
    expect(
      shouldBlockAutomatedCustomerSend({
        email: "kusheducation+swmpconfirm1219@gmail.com",
        category: "email_verification",
      }),
    ).toBe(false);
    expect(
      shouldBlockAutomatedCustomerSend({
        email: "kusheducation@gmail.com",
        category: "password_reset",
      }),
    ).toBe(false);
    expect(
      shouldBlockAutomatedCustomerSend({
        email: "kusheducation@gmail.com",
        category: "internal_test",
        uniqueKey: "internal_test_prod_verify",
      }),
    ).toBe(false);
    expect(
      shouldBlockAutomatedCustomerSend({
        email: "impik024@gmail.com",
        category: "role_selection_reminder_1",
      }),
    ).toBe(false);
  });

  it("skips the 19 December confirmation aliases on the role-selection reminder", () => {
    const decision = decideRoleSelectionAction({
      now: new Date("2026-12-24T09:30:00.000Z"),
      config: {
        campaignId: "role_selection_reminder_v1",
        enabled: true,
        dryRun: false,
        historicalRolloutApproved: true,
        stage2Approved: false,
        organicAfter: new Date("2026-01-01T00:00:00.000Z"),
        dailyCap: 50,
        excludedEmails: ["info@staywithmypet.ee", "kusheducation@gmail.com"],
      },
      user: {
        userId: "63096902-a122-461f-b4c5-90ef6b507233",
        email: "kusheducation+swmpconfirm1219@gmail.com",
        registeredAt: new Date("2026-12-19T13:21:35.894Z"),
        displayName: null,
        givenName: null,
        fullName: null,
        metadataName: null,
        locale: "en",
        banned: false,
        hasAccount: true,
        hasProfile: true,
        rolePending: true,
        roleColumn: "pet_friend",
      },
      events: [],
    });
    expect(decision).toEqual({ action: "skip", reason: "internal_address" });
  });

  it("classifies confirmation aliases as internal audience", () => {
    expect(classifyAudience("kusheducation+swmpconfirm1219h@gmail.com")).toBe("internal");
    expect(classifyAudience("natalia1502@mail.ru")).toBe("customer");
  });
});
