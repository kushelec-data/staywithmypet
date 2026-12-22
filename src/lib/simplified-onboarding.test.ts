import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { en } from "@/i18n/en";
import { et } from "@/i18n/et";
import {
  DASHBOARD_PATH,
  initialOnboardingHoldPath,
  PROFILE_SETUP_PATH,
  resolvePostAuthPath,
  resolvePostLoginPath,
  ROLE_ONBOARDING_PATH,
} from "@/lib/auth-routing";
import { CANONICAL_CARE_TYPE_OPTIONS, localizeCareTypeLabel } from "@/lib/care-type-options";
import { parseProfileDetails } from "@/lib/profile-details";
import { evaluateProfileRequiredFields, isPetFriendFindCareListingEligible } from "@/lib/profile-required-fields";
import { PET_TYPE_OPTIONS } from "@/lib/pet-type-options";
import { PET_WEIGHT_CATEGORY_OPTIONS } from "@/lib/pet-weight";
import { toProfileLabeledChipOptions } from "@/lib/profile-option-labels";
import {
  isParentPetPubliclyListed,
  isQuickSetupComplete,
  isSimplifiedOnboardingEnabled,
  hasVisibleProfilePhoto,
  isStoredProfilePhoto,
  missingEssentialFields,
  needsMandatoryPhotoGate,
  needsOnboardingChoice,
  petSpeciesForEssentials,
  PHOTOS_ONBOARDING_PATH,
  resumePrivatePetDraft,
  withOnboardingProgress,
  wouldNewlyListPetFriend,
} from "@/lib/simplified-onboarding";
import { isEnablingSecondRole, profileSetupEnableHref } from "@/lib/profile-mode";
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
    expect(needsOnboardingChoice(otherRole)).toBe(false);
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

  it("treats a visible Google profile photo as present for Essential Setup", () => {
    expect(hasVisibleProfilePhoto("user-1", "https://lh3.googleusercontent.com/a/photo")).toBe(true);
    expect(hasVisibleProfilePhoto("user-1", PHOTO)).toBe(true);
    expect(hasVisibleProfilePhoto("user-1", null)).toBe(false);
    expect(isStoredProfilePhoto("user-1", "https://lh3.googleusercontent.com/a/photo")).toBe(false);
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

const PET_PHOTO = "https://proj.supabase.co/storage/v1/object/public/pet-photos/pet-1/photo.jpg";

function gated(partial: Partial<ProfileRow> = {}): ProfileRow {
  return profile({
    avatar_url: null,
    details: {
      simplified_onboarding: {
        photoGate: true,
        pendingChoice: true,
        roles: { pet_friend: {} },
      },
    },
    ...partial,
  });
}

describe("mandatory photo gate", () => {
  const previous = process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED;

  afterEach(() => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = previous;
  });

  it("still requires role_chosen_at before photos", () => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = "true";
    const row = gated({ role_chosen_at: null });
    expect(needsMandatoryPhotoGate(row)).toBe(false);
    expect(resolvePostAuthPath(row)).toBe(ROLE_ONBOARDING_PATH);
    expect(resolvePostLoginPath(row, "/dashboard")).toBe(ROLE_ONBOARDING_PATH);
  });

  it("blocks explore, dashboard, and marketplace until a stored photo exists", () => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = "true";
    const row = gated({ avatar_url: "https://lh3.googleusercontent.com/a/photo" });
    expect(isStoredProfilePhoto(row.id, row.avatar_url)).toBe(false);
    expect(needsMandatoryPhotoGate(row)).toBe(true);
    expect(resolvePostAuthPath(row)).toBe(PHOTOS_ONBOARDING_PATH);
    expect(resolvePostLoginPath(row, "/dashboard")).toBe(PHOTOS_ONBOARDING_PATH);
    expect(resolvePostLoginPath(row, "/find-care")).toBe(PHOTOS_ONBOARDING_PATH);
    expect(initialOnboardingHoldPath("/dashboard", row, true)).toBe(PHOTOS_ONBOARDING_PATH);
    expect(initialOnboardingHoldPath("/find-care", row, true)).toBe(PHOTOS_ONBOARDING_PATH);
    expect(initialOnboardingHoldPath("/onboarding/path", row, true)).toBe(PHOTOS_ONBOARDING_PATH);
    expect(initialOnboardingHoldPath("/onboarding/quick", row, true)).toBe(PHOTOS_ONBOARDING_PATH);
  });

  it("lets a pet friend continue after a stored profile photo", () => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = "true";
    const row = gated({ avatar_url: PHOTO });
    expect(needsMandatoryPhotoGate(row)).toBe(false);
    expect(resolvePostAuthPath(row)).toBe("/onboarding/path");
    expect(initialOnboardingHoldPath("/onboarding/photos", row, true)).toBeNull();
  });

  it("requires a real pet name and a stored pet photo for a pet parent", () => {
    const parent = gated({
      role: "pet_parent",
      active_mode: "pet_parent",
      avatar_url: PHOTO,
      details: {
        simplified_onboarding: {
          photoGate: true,
          pendingChoice: true,
          roles: { pet_parent: { photosReady: true, petId: "pet-1" } },
        },
      },
    });
    expect(needsMandatoryPhotoGate(parent)).toBe(false);
    expect(
      needsMandatoryPhotoGate(parent, {
        petFactsKnown: true,
        petName: "Lumi",
        hasPetPhoto: true,
        petPhotoUrl: PET_PHOTO,
      }),
    ).toBe(false);
    expect(
      needsMandatoryPhotoGate(parent, {
        petFactsKnown: true,
        petName: "Pet",
        hasPetPhoto: true,
        petPhotoUrl: PET_PHOTO,
      }),
    ).toBe(true);
    expect(
      needsMandatoryPhotoGate(parent, {
        petFactsKnown: true,
        petName: "Lumi",
        hasPetPhoto: true,
        petPhotoUrl: "https://example.com/placeholder-pet.png",
      }),
    ).toBe(true);
    const unverified = gated({
      role: "pet_parent",
      active_mode: "pet_parent",
      avatar_url: PHOTO,
      details: {
        simplified_onboarding: {
          photoGate: true,
          pendingChoice: true,
          roles: { pet_parent: {} },
        },
      },
    });
    expect(needsMandatoryPhotoGate(unverified)).toBe(true);
  });

  it("does not redirect existing confirmed customers who are missing photos", () => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = "true";
    const existing = profile({ avatar_url: null, details: {} });
    expect(existing.role_chosen_at).toBeTruthy();
    expect(needsMandatoryPhotoGate(existing)).toBe(false);
    expect(resolvePostAuthPath(existing)).toBe(DASHBOARD_PATH);
    expect(resolvePostLoginPath(existing, "/find-care")).toBe("/find-care");
    expect(initialOnboardingHoldPath("/dashboard", existing, true)).toBeNull();
    expect(initialOnboardingHoldPath("/find-pets", existing, true)).toBeNull();
  });

  it("keeps customers who already chose Explore on the dashboard", () => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = "true";
    const exploring = gated({
      avatar_url: null,
      details: {
        simplified_onboarding: {
          photoGate: true,
          pendingChoice: false,
          roles: { pet_friend: { choice: "explore", step: 1 } },
        },
      },
    });
    expect(needsMandatoryPhotoGate(exploring)).toBe(false);
    expect(resolvePostAuthPath(exploring)).toBe(DASHBOARD_PATH);
    expect(resolvePostLoginPath(exploring, "/messages")).toBe("/messages");
  });

  it("does not apply the photo gate when the flag is off or unset", () => {
    delete process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED;
    const row = gated({ bio: "", languages: [], location: "", public_location: "" });
    expect(needsMandatoryPhotoGate(row)).toBe(true);
    expect(resolvePostAuthPath(row)).toBe(PROFILE_SETUP_PATH);
    expect(initialOnboardingHoldPath("/dashboard", row, false)).toBeNull();
  });

  it("sends an older pending choice without the photo gate to the path screen", () => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = "true";
    const pending = profile({
      avatar_url: null,
      details: { simplified_onboarding: { pendingChoice: true, roles: {} } },
    });
    expect(needsMandatoryPhotoGate(pending)).toBe(false);
    expect(resolvePostAuthPath(pending)).toBe("/onboarding/path");
  });

  it("localizes Quick Setup species, size, and care labels from existing dictionaries", () => {
    const species = ["dog", "cat", "rabbit", "bird", "other"] as const;
    const speciesOptions = (locale: "en" | "et") =>
      toProfileLabeledChipOptions(
        species.map((value) => ({
          value,
          label: PET_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? value,
        })),
        locale,
      );
    expect(speciesOptions("en").map((option) => option.label)).toEqual(["Dog", "Cat", "Rabbit", "Bird", "Other"]);
    expect(speciesOptions("et").map((option) => option.label)).toEqual(["Koer", "Kass", "Jänes", "Lind", "Muu"]);
    expect(toProfileLabeledChipOptions(PET_WEIGHT_CATEGORY_OPTIONS, "en").map((option) => option.label)).toEqual([
      "Tiny / Under 5 kg",
      "Small–Medium / 5–10 kg",
      "Medium–Large / 10–15 kg",
      "Large / Over 15 kg",
    ]);
    expect(toProfileLabeledChipOptions(PET_WEIGHT_CATEGORY_OPTIONS, "et").find((option) => option.value === "under_5_kg")?.label).toBe(
      "Väike / alla 5 kg",
    );
    expect(localizeCareTypeLabel("Walks only", "en", en.bookings.careTypes)).toBe("Walks");
    expect(localizeCareTypeLabel("Daycare", "en", en.bookings.careTypes)).toBe("Daycare");
    expect(localizeCareTypeLabel("Walks only", "et", et.bookings.careTypes)).toBe("Jalutuskäigud");
    expect(localizeCareTypeLabel("Daycare", "et", et.bookings.careTypes)).toBe("Päevahoid");
    expect(localizeCareTypeLabel("Home visits", "et", et.bookings.careTypes)).toBe("Kodukülastused");
    const quick = readFileSync(join(process.cwd(), "src/components/onboarding/QuickSetupContent.tsx"), "utf8");
    expect(quick).toContain("toProfileLabeledChipOptions");
    expect(quick).toContain("localizeCareTypeLabel");
    expect(quick).toContain("options={speciesOptions}");
    expect(quick).toContain("options={sizeSelectOptions}");
    expect(quick).toContain("labels={careLabels}");
    expect(CANONICAL_CARE_TYPE_OPTIONS).toContain("Walks only");
  });

  it("does not treat a draft species placeholder as a chosen species", () => {
    expect(petSpeciesForEssentials("other", { onboarding_species_pending: true })).toBe("");
    expect(petSpeciesForEssentials("dog", { onboarding_species_pending: false })).toBe("dog");
    expect(
      missingEssentialFields("pet_parent", {
        displayName: "Ada",
        hasPhoto: true,
        hasLocation: true,
        petTypes: 0,
        careServices: 0,
        hasExperience: false,
        petName: "Lumi",
        petSpecies: "",
        petAge: "",
        petSize: "",
        petCareServices: 0,
        hasPetPhoto: true,
        pets: [
          {
            name: "Lumi",
            species: petSpeciesForEssentials("other", { onboarding_species_pending: true }),
            age: "",
            size: "",
            careServices: 0,
            hasPhoto: true,
          },
        ],
      }),
    ).toEqual(["pet_species", "pet_age", "pet_size", "pet_care_needs"]);
  });

  it("keeps onboarding saves from publishing or sending email", () => {
    const source = readFileSync(join(process.cwd(), "src/lib/simplified-onboarding-save.ts"), "utf8");
    expect(source).toContain("wouldNewlyListPetFriend");
    expect(source).toContain("is_public: false");
    expect(source).not.toContain("is_public: true");
    expect(source).not.toContain("sendWelcome");
    expect(source).not.toContain("sendProfileCompleted");
    const photos = readFileSync(join(process.cwd(), "src/components/onboarding/MandatoryPhotosContent.tsx"), "utf8");
    expect(photos).toContain("ProfileAvatarUpload");
    expect(photos).toContain("PetPhotoUpload");
    expect(photos).toContain("uploadBeforePetId={!petId}");
    expect(photos).toContain("disabled={saving}");
    expect(photos).not.toContain("disabled={saving || !canContinue}");
    expect(photos).toContain("copy.personalPhotoRequired");
    expect(photos).toContain("copy.petPhotoRequired");
    expect(photos).toContain("copy.required");
    expect(photos).toContain("personalPhotoRef");
    expect(photos).toContain("petPhotoRef");
    expect(photos).toContain("scrollIntoView");
    expect(photos).toContain("showMissingField(\"petName\", copy.petNameRequired)");
    expect(photos).toContain("showMissingField(\"personalPhoto\", copy.personalPhotoRequired)");
    expect(photos).toContain("showMissingField(\"petPhoto\", copy.petPhotoRequired)");
    expect(en.onboarding.photos.personalPhotoRequired).toBe(
      "Please upload a photo of yourself to continue. Your pet's photo is not sufficient.",
    );
    expect(en.onboarding.photos.petPhotoRequired).toBe("Please upload a photo of your pet to continue.");
    expect(et.onboarding.photos.personalPhotoRequired).toBe(
      "Jätkamiseks laadi üles foto endast. Ainult lemmiklooma fotost ei piisa.",
    );
    expect(et.onboarding.photos.petPhotoRequired).toBe("Jätkamiseks laadi üles oma lemmiklooma foto.");
    expect(photos).not.toContain("finishLater");
    expect(photos).not.toContain("sendWelcome");
    const quick = readFileSync(join(process.cwd(), "src/components/onboarding/QuickSetupContent.tsx"), "utf8");
    expect(quick).toContain("needsMandatoryPhotoGate");
    expect(quick).toContain("!hasPhoto");
    expect(quick).toContain("!isUsablePetName(petName)");
  });
});

describe("second role stays on the existing setup form", () => {
  it("does not block a pet friend dashboard when pet parent is added later", () => {
    process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED = "true";
    const friend = profile({
      role: "pet_friend",
      active_mode: "pet_friend",
      role_chosen_at: "2026-01-01T00:00:00.000Z",
    });
    expect(isEnablingSecondRole(friend, "pet_parent")).toBe(true);
    expect(profileSetupEnableHref("pet_parent")).toBe("/profile/setup?enable=pet_parent");

    const both = profile({
      role: "both",
      active_mode: "pet_friend",
      avatar_url: null,
      details: {
        simplified_onboarding: {
          photoGate: true,
          pendingChoice: true,
          roles: { pet_friend: { choice: "explore", photosReady: true } },
        },
      },
    });
    expect(needsMandatoryPhotoGate(both)).toBe(false);
    expect(needsOnboardingChoice(both)).toBe(false);
    expect(resolvePostAuthPath(both)).toBe(DASHBOARD_PATH);
    expect(resolvePostLoginPath(both, "/dashboard")).toBe("/dashboard");
    expect(initialOnboardingHoldPath("/dashboard", both, true)).toBeNull();

    const parentMode = profile({ ...both, active_mode: "pet_parent" });
    expect(needsMandatoryPhotoGate(parentMode)).toBe(false);
    expect(initialOnboardingHoldPath("/dashboard", parentMode, true)).toBeNull();

    const setup = readFileSync(join(process.cwd(), "src/components/profile/ProfileSetupForm.tsx"), "utf8");
    expect(setup).toContain("isEnablingSecondRole");
    expect(setup).not.toContain("PetPhotoUpload");
    expect(setup).not.toContain("MandatoryPhotosContent");
  });

  it("requires a pet name and stored pet photo before the added parent side is complete", () => {
    const both = profile({
      role: "both",
      active_mode: "pet_parent",
      details: {
        pet_care_preferences: {
          experience_level: "experienced",
          pet_types_willing_to_care_for: ["dog"],
          available_care_types: ["Daycare"],
        },
      },
    });
    const parent = evaluateProfileRequiredFields({
      profile: both,
      activeMode: "pet_parent",
      petIntros: [],
    });
    expect(parent.missing.some((field) => field.id === "pet_name")).toBe(true);
    expect(parent.missing.some((field) => field.id === "pet_photo")).toBe(true);
    expect(parent.marketplaceReady).toBe(false);
    expect(parent.fields.find((field) => field.id === "pet_name")?.href).toBe("/pets");
    expect(parent.fields.find((field) => field.id === "pet_photo")?.href).toBe("/pets");

    const friend = evaluateProfileRequiredFields({
      profile: { ...both, active_mode: "pet_friend" },
      activeMode: "pet_friend",
      petIntros: [],
    });
    expect(friend.fields.some((field) => field.id === "pet_name" || field.id === "pet_photo")).toBe(false);
  });

  it("resumes the same private draft name and stored photo", () => {
    expect(
      resumePrivatePetDraft({
        storedPetId: "pet-1",
        petIsPublic: false,
        petName: "Lumi",
        progressPetName: "Lumi",
        photoUrl: PET_PHOTO,
      }),
    ).toEqual({ petId: "pet-1", name: "Lumi", photoUrl: PET_PHOTO });
    expect(
      resumePrivatePetDraft({
        storedPetId: "pet-1",
        petIsPublic: true,
        petName: "Lumi",
        progressPetName: "Lumi",
        photoUrl: PET_PHOTO,
      }).petId,
    ).toBeNull();
    expect(
      resumePrivatePetDraft({
        progressPetName: "Pet",
      }).name,
    ).toBe("");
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
