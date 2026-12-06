import { afterEach, describe, expect, it } from "vitest";
import { DASHBOARD_PATH, PROFILE_SETUP_PATH, resolvePostAuthPath, resolvePostLoginPath } from "@/lib/auth-routing";
import { parseProfileDetails } from "@/lib/profile-details";
import { isPetFriendFindCareListingEligible } from "@/lib/profile-required-fields";
import {
  isParentPetPubliclyListed,
  isQuickSetupComplete,
  isSimplifiedOnboardingEnabled,
  isStoredProfilePhoto,
  missingEssentialFields,
  needsOnboardingChoice,
  withOnboardingProgress,
  wouldNewlyListPetFriend,
} from "@/lib/simplified-onboarding";
import type { ProfileRow } from "@/lib/profile-utils";

const PHOTO =
  "https://proj.supabase.co/storage/v1/object/public/avatars/user-1/photo.jpg";

function profile(partial: Partial<ProfileRow>): ProfileRow {
  return {
    id: "user-1",
    display_name: "Ada",
    role: "pet_friend",
    active_mode: "pet_friend",
    role_chosen_at: "2026-01-01T00:00:00.000Z",
    bio: "A long enough biography for the community profile.",
    location: "Tallinn, Estonia",
    public_location: "Tallinn, Estonia",
    city: "Tallinn",
    country: "Estonia",
    is_public: true,
    details: {},
    languages: ["English"],
    avatar_url: PHOTO,
    ...partial,
  } as ProfileRow;
}

const fullFriendDetails = {
  pet_care_preferences: {
    experience_level: "experienced",
    pet_types_willing_to_care_for: ["dog"],
    preferred_pet_sizes: ["under_5_kg"],
    available_care_types: ["Daycare"],
    preferred_care_location: "flexible",
    willing_seniors: true,
    willing_puppies_kittens: false,
    willing_behavioral_quirks: false,
    willing_special_medical_needs: false,
  },
  living_situation: { living_type: "Apartment" },
  availability: { selected_dates: ["2026-08-01"] },
};

describe("simplified onboarding routing", () => {
  const previous = process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED;

  afterEach(() => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = previous;
  });

  it("keeps incomplete customers on the dashboard after Explore First", () => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = "true";
    const exploring = profile({
      bio: "",
      languages: [],
      location: "",
      public_location: "",
      display_name: "New Parent",
      details: {
        simplified_onboarding: {
          pendingChoice: false,
          roles: { pet_friend: { choice: "explore", step: 1 } },
        },
      },
    });
    expect(resolvePostAuthPath(exploring)).toBe(DASHBOARD_PATH);
    expect(resolvePostLoginPath(exploring, "/messages")).toBe("/messages");
    expect(resolvePostLoginPath(exploring, null)).toBe(DASHBOARD_PATH);
  });

  it("still sends incomplete customers to full setup when the flag is off", () => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = "false";
    const exploring = profile({
      bio: "",
      languages: [],
      location: "",
      public_location: "",
      display_name: "New Parent",
    });
    expect(resolvePostAuthPath(exploring)).toBe(PROFILE_SETUP_PATH);
  });
});

describe("essential setup fields", () => {
  const screen1 = {
    displayName: "Ada",
    hasPhoto: true,
    hasLocation: true,
    petTypes: 1,
    careServices: 1,
    hasExperience: true,
    petName: "",
    petSpecies: "",
    petAge: "",
    petSize: "",
    petCareServices: 0,
    hasPetPhoto: false,
  };

  it("treats a friend with the essential fields as complete below full profile strength", () => {
    expect(missingEssentialFields("pet_friend", screen1)).toEqual([]);
  });

  it("lists only the missing essential friend fields", () => {
    expect(
      missingEssentialFields("pet_friend", { ...screen1, hasPhoto: false, hasExperience: false }),
    ).toEqual(["profile_photo", "experience"]);
  });

  it("accepts any saved pet that already has the essential pet fields", () => {
    expect(
      missingEssentialFields("pet_parent", {
        ...screen1,
        pets: [
          { name: "Lumi", species: "dog", age: "adult", size: "under_5_kg", careServices: 1, hasPhoto: true },
        ],
      }),
    ).toEqual([]);
  });

  it("does not treat a private pet name and species as a public listing", () => {
    expect(
      isParentPetPubliclyListed(true, {
        name: "Lumi",
        species: "dog",
        age: "adult",
        size: "under_5_kg",
        careServices: 1,
        hasPhoto: true,
        isPublic: false,
        isActive: true,
      }),
    ).toBe(false);
  });
});

describe("simplified onboarding flag", () => {
  it("fails closed unless the flag is exactly true", () => {
    expect(isSimplifiedOnboardingEnabled(undefined)).toBe(false);
    expect(isSimplifiedOnboardingEnabled("false")).toBe(false);
    expect(isSimplifiedOnboardingEnabled("true")).toBe(true);
  });
});

describe("onboarding choice persistence", () => {
  it("asks only accounts marked pending without a stored choice", () => {
    const pending = profile({
      details: { simplified_onboarding: { pendingChoice: true, roles: {} } },
    });
    expect(needsOnboardingChoice(pending)).toBe(true);
    const exploring = profile({
      details: {
        simplified_onboarding: {
          pendingChoice: false,
          roles: { pet_friend: { choice: "explore", step: 1 } },
        },
      },
    });
    expect(needsOnboardingChoice(exploring)).toBe(false);
    expect(needsOnboardingChoice(profile({ details: {} }))).toBe(false);
    const otherRole = profile({
      active_mode: "pet_parent",
      role: "both",
      details: {
        simplified_onboarding: {
          pendingChoice: false,
          roles: { pet_friend: { choice: "explore", step: 1 } },
        },
      },
    });
    expect(needsOnboardingChoice(otherRole)).toBe(true);
  });

  it("merges onboarding keys without dropping preferences", () => {
    const merged = withOnboardingProgress(
      { pet_care_preferences: { experience_level: "experienced" }, living_situation: { living_type: "house" } },
      "pet_friend",
      { choice: "explore", step: 1 },
      { pendingChoice: false },
    );
    expect(merged.pet_care_preferences).toEqual({ experience_level: "experienced" });
    expect(merged.living_situation).toEqual({ living_type: "house" });
    expect((merged.simplified_onboarding as { roles: { pet_friend: { choice: string } } }).roles.pet_friend.choice).toBe(
      "explore",
    );
  });
});

describe("quick setup completion", () => {
  it("derives parent and friend completion from saved fields", () => {
    const base = {
      displayName: "Ada",
      hasPhoto: true,
      hasLocation: true,
      petTypes: 0,
      careServices: 0,
      hasExperience: false,
      petName: "",
      petSpecies: "",
      petAge: "",
      petSize: "",
      petCareServices: 0,
      hasPetPhoto: false,
    };
    expect(isQuickSetupComplete("pet_friend", { ...base, petTypes: 1, careServices: 1, hasExperience: true })).toBe(true);
    expect(isQuickSetupComplete("pet_friend", base)).toBe(false);
    expect(
      isQuickSetupComplete("pet_parent", {
        ...base,
        petName: "Paula",
        petSpecies: "dog",
        petAge: "adult",
        petSize: "5_10_kg",
        petCareServices: 1,
        hasPetPhoto: true,
      }),
    ).toBe(true);
  });

  it("rejects avatars that are not stored for the user", () => {
    expect(isStoredProfilePhoto("user-1", PHOTO)).toBe(true);
    expect(isStoredProfilePhoto("user-1", "https://lh3.googleusercontent.com/a/photo")).toBe(false);
    expect(isStoredProfilePhoto("user-2", PHOTO)).toBe(false);
  });
});

describe("marketplace listing guard", () => {
  it("blocks a public friend who would become listable by filling the last gaps", () => {
    const before = {
      display_name: "",
      location: "Tallinn, Estonia",
      public_location: "Tallinn, Estonia",
      city: "Tallinn",
      country: "Estonia",
      role: "pet_friend" as const,
      is_public: true,
      details: fullFriendDetails,
    };
    const after = { ...before, display_name: "Ada" };
    expect(isPetFriendFindCareListingEligible(before)).toBe(false);
    expect(isPetFriendFindCareListingEligible(after)).toBe(true);
    expect(wouldNewlyListPetFriend(before, after)).toBe(true);
  });

  it("allows a new friend save that still misses listing requirements", () => {
    const before = {
      display_name: "Ada",
      location: null,
      role: "pet_friend" as const,
      is_public: true,
      details: {},
    };
    const after = { ...before, location: "Tallinn", public_location: "Tallinn" };
    expect(wouldNewlyListPetFriend(before, after)).toBe(false);
  });

  it("does not treat is_public false profiles as newly listed", () => {
    const before = {
      display_name: "",
      location: "Tallinn",
      role: "pet_friend" as const,
      is_public: false,
      details: fullFriendDetails,
    };
    const after = { ...before, display_name: "Ada" };
    expect(wouldNewlyListPetFriend(before, after)).toBe(false);
  });
});

describe("profile details keep quick setup progress", () => {
  it("keeps simplified onboarding and drops unrelated keys", () => {
    const parsed = parseProfileDetails({
      simplified_onboarding: { roles: { pet_parent: { petId: "pet-1", step: 2 } } },
      kept_marker: "onboarding-test",
    });
    expect(parsed.simplified_onboarding).toEqual({
      roles: { pet_parent: { petId: "pet-1", step: 2 } },
    });
    expect(parsed).not.toHaveProperty("kept_marker");
  });
});
