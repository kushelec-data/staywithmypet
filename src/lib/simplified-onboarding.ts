import { isPetMarketplaceMinimumEligible } from "@/lib/profile-marketplace-eligibility";
import type { ProfileRequiredFieldId } from "@/lib/profile-required-fields";
import { avatarPublicUrlStoragePath } from "@/lib/profile-avatar";
import { resolveSanitizedAvatarUrl } from "@/lib/profile-avatar-display";
import {
  isPetFriendFindCareListingEligible,
  type PetFriendFindCareListingInput,
} from "@/lib/profile-required-fields";
import type { ProfileActiveMode } from "@/lib/profile-mode";
import { resolveActiveMode } from "@/lib/profile-mode";
import type { ProfileRole } from "@/lib/profile-setup";
import type { ProfileRow } from "@/lib/profile-utils";

export const ONBOARDING_PATH = "/onboarding/path";
export const QUICK_SETUP_PATH = "/onboarding/quick";
export const PHOTOS_ONBOARDING_PATH = "/onboarding/photos";

/** DB species used only so a private pet row can hold a photo before species is chosen. */
export const ONBOARDING_DRAFT_SPECIES = "other";

export type OnboardingChoice = "explore" | "quick";

export type RoleOnboardingProgress = {
  choice?: OnboardingChoice | null;
  step?: 1 | 2;
  petId?: string | null;
  /** Typed pet name, kept when a private draft does not exist yet. */
  petName?: string | null;
  /** Set after stored photos for this role were verified. */
  photosReady?: boolean;
};

export type SimplifiedOnboardingState = {
  /** Set only when this account saves a role while the flag is on. */
  pendingChoice?: boolean;
  /**
   * Set when the role is confirmed under the mandatory photo step.
   * Existing confirmed customers never get this flag.
   */
  photoGate?: boolean;
  roles?: Partial<Record<ProfileActiveMode, RoleOnboardingProgress>>;
};

export type OnboardingPhotoFacts = {
  hasProfilePhoto?: boolean;
  /** When true, pet name and pet photo override the stored photosReady flag. */
  petFactsKnown?: boolean;
  petName?: string | null;
  hasPetPhoto?: boolean;
  petPhotoUrl?: string | null;
};

/** Fail closed. Any value other than the exact string "true" keeps today's routing. */
export function isSimplifiedOnboardingEnabled(
  value: string | undefined = process.env.NEXT_PUBLIC_SIMPLIFIED_ONBOARDING_ENABLED,
): boolean {
  return value?.trim() === "true";
}

export function readSimplifiedOnboarding(details: unknown): SimplifiedOnboardingState {
  if (!details || typeof details !== "object" || Array.isArray(details)) return {};
  const raw = (details as Record<string, unknown>).simplified_onboarding;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as SimplifiedOnboardingState;
}

export function onboardingModeForProfile(
  profile: Pick<ProfileRow, "role" | "active_mode"> | null,
): ProfileActiveMode {
  if (!profile) return "pet_parent";
  return resolveActiveMode(profile.role, profile.active_mode);
}

export function roleProgress(
  profile: ProfileRow | null,
  mode?: ProfileActiveMode,
): RoleOnboardingProgress {
  if (!profile) return {};
  const resolved = mode ?? onboardingModeForProfile(profile);
  return readSimplifiedOnboarding(profile.details).roles?.[resolved] ?? {};
}

export function needsOnboardingChoice(profile: ProfileRow | null): boolean {
  if (!profile?.role_chosen_at) return false;
  // Adding the other role later uses /profile/setup and the existing pet form.
  if (profile.role === "both") return false;
  const state = readSimplifiedOnboarding(profile.details);
  const entered = state.pendingChoice === true || Boolean(state.roles && Object.keys(state.roles).length > 0);
  if (!entered) return false;
  const progress = roleProgress(profile);
  return progress.choice !== "explore" && progress.choice !== "quick";
}

export function hasChosenOnboardingPath(profile: ProfileRow | null): boolean {
  const choice = roleProgress(profile).choice;
  return choice === "explore" || choice === "quick";
}

/** Species collected later. A draft row may store `other` until the parent chooses. */
export function petSpeciesForEssentials(species: string | null | undefined, details: unknown): string {
  if (details && typeof details === "object" && !Array.isArray(details)) {
    if ((details as Record<string, unknown>).onboarding_species_pending === true) return "";
  }
  return species?.trim() ?? "";
}

export function isUsablePetName(name: string | null | undefined): boolean {
  const trimmed = name?.trim() ?? "";
  return trimmed.length > 0 && trimmed !== "Pet";
}

/**
 * Resume the same private draft. A public pet is left untouched.
 * The typed name survives in progress when the draft row does not exist yet.
 */
export function resumePrivatePetDraft(input: {
  storedPetId?: string | null;
  petIsPublic?: boolean | null;
  petName?: string | null;
  progressPetName?: string | null;
  photoUrl?: string | null;
}): { petId: string | null; name: string; photoUrl: string | null } {
  const progressName = isUsablePetName(input.progressPetName) ? input.progressPetName!.trim() : "";
  if (!input.storedPetId || input.petIsPublic !== false) {
    return { petId: null, name: progressName, photoUrl: null };
  }
  const rowName = input.petName?.trim() ?? "";
  const name = isUsablePetName(rowName) ? rowName : progressName || rowName;
  const photoUrl = isStoredPetPhotoUrl(input.photoUrl) ? input.photoUrl!.trim() : null;
  return { petId: input.storedPetId, name, photoUrl };
}

/**
 * Profile photo must be stored for this user. Pet parents also need a real pet
 * name and a stored pet photo. OAuth avatars and placeholders do not count.
 * When pet facts are omitted, a parent falls back to the verified photosReady flag.
 */
export function mandatoryPhotosSatisfied(
  profile: ProfileRow | null,
  facts?: OnboardingPhotoFacts,
): boolean {
  if (!profile) return false;
  const hasProfilePhoto =
    facts?.hasProfilePhoto ?? isStoredProfilePhoto(profile.id, profile.avatar_url);
  if (!hasProfilePhoto) return false;
  if (onboardingModeForProfile(profile) === "pet_friend") return true;
  if (facts?.petFactsKnown) {
    if (!isUsablePetName(facts.petName) || !facts.hasPetPhoto) return false;
    return isStoredPetPhotoUrl(facts.petPhotoUrl);
  }
  return roleProgress(profile).photosReady === true;
}

/**
 * Photo gate applies only after this account confirms a role while the gate is on,
 * and only until they choose Explore or Quick Setup. Existing confirmed customers
 * have no photoGate flag and are not redirected.
 */
export function needsMandatoryPhotoGate(
  profile: ProfileRow | null,
  facts?: OnboardingPhotoFacts,
): boolean {
  if (!profile?.role_chosen_at) return false;
  // A Pet Friend who later adds Pet Parent keeps the friend dashboard.
  // That parent side is completed on the existing pet form, not this gate.
  if (profile.role === "both") return false;
  if (readSimplifiedOnboarding(profile.details).photoGate !== true) return false;
  if (hasChosenOnboardingPath(profile)) return false;
  return !mandatoryPhotosSatisfied(profile, facts);
}

/** Uploaded avatar in this user's storage folder. OAuth and placeholder URLs do not count. */
export function isStoredProfilePhoto(
  userId: string,
  avatarUrl: string | null | undefined,
): boolean {
  const url = avatarUrl?.trim();
  if (!userId || !url) return false;
  const path = avatarPublicUrlStoragePath(url);
  if (!path) return false;
  const ownerId = path.split("/")[0]?.trim();
  return ownerId === userId;
}

/** True when the profile photo is visible on the member's own profile. */
export function hasVisibleProfilePhoto(
  userId: string,
  avatarUrl: string | null | undefined,
): boolean {
  return Boolean(resolveSanitizedAvatarUrl(userId, avatarUrl));
}

export function isStoredPetPhotoUrl(url: string | null | undefined): boolean {
  const trimmed = url?.trim() ?? "";
  if (!trimmed) return false;
  if (trimmed.startsWith("data:")) return false;
  if (trimmed.includes("placeholder")) return false;
  return trimmed.startsWith("http://") || trimmed.startsWith("https://");
}

export type QuickSetupFieldSnapshot = {
  displayName: string;
  hasPhoto: boolean;
  hasLocation: boolean;
  petTypes: number;
  careServices: number;
  hasExperience: boolean;
  petName: string;
  petSpecies: string;
  petAge: string;
  petSize: string;
  petCareServices: number;
  hasPetPhoto: boolean;
};

export type EssentialPetFields = {
  name: string;
  species: string;
  age: string;
  size: string;
  careServices: number;
  hasPhoto: boolean;
  isPublic?: boolean | null;
  isActive?: boolean | null;
};

const EMPTY_PET_GAPS: ProfileRequiredFieldId[] = [
  "pet_name",
  "pet_species",
  "pet_age",
  "pet_size",
  "pet_photo",
  "pet_care_needs",
];

function missingPetEssentials(pet: EssentialPetFields): ProfileRequiredFieldId[] {
  const missing: ProfileRequiredFieldId[] = [];
  if (!pet.name.trim() || pet.name.trim() === "Pet") missing.push("pet_name");
  if (!pet.species.trim()) missing.push("pet_species");
  if (!pet.age.trim()) missing.push("pet_age");
  if (!pet.size.trim()) missing.push("pet_size");
  if (!pet.hasPhoto) missing.push("pet_photo");
  if (pet.careServices < 1) missing.push("pet_care_needs");
  return missing;
}

/** Essential Setup gaps from saved fields. Profile Strength is not an input. */
export function missingEssentialFields(
  mode: ProfileActiveMode,
  fields: QuickSetupFieldSnapshot & { pets?: EssentialPetFields[] },
): ProfileRequiredFieldId[] {
  const missing: ProfileRequiredFieldId[] = [];
  if (!fields.displayName.trim()) missing.push("display_name");
  if (!fields.hasPhoto) missing.push("profile_photo");
  if (!fields.hasLocation) missing.push("location");
  if (mode === "pet_friend") {
    if (fields.petTypes < 1) missing.push("pet_types");
    if (fields.careServices < 1) missing.push("care_services");
    if (!fields.hasExperience) missing.push("experience");
    return missing;
  }
  const pets = fields.pets ?? [];
  if (pets.length === 0) return [...missing, ...EMPTY_PET_GAPS];
  const gaps = pets.map(missingPetEssentials);
  if (gaps.some((items) => items.length === 0)) return missing;
  const best = gaps.reduce((chosen, items) => (items.length < chosen.length ? items : chosen));
  return [...missing, ...best];
}

export function isParentPetPubliclyListed(
  ownerIsPublic: boolean | null | undefined,
  pet: EssentialPetFields,
): boolean {
  if (!ownerIsPublic) return false;
  return isPetMarketplaceMinimumEligible({
    name: pet.name,
    species: pet.species,
    is_public: pet.isPublic,
    is_active: pet.isActive,
  });
}

export function isQuickSetupComplete(
  mode: ProfileActiveMode,
  fields: QuickSetupFieldSnapshot,
): boolean {
  const screen1 = Boolean(fields.displayName.trim()) && fields.hasPhoto && fields.hasLocation;
  if (!screen1) return false;
  if (mode === "pet_friend") {
    return fields.petTypes > 0 && fields.careServices > 0 && fields.hasExperience;
  }
  return (
    fields.hasPetPhoto &&
    Boolean(fields.petName.trim()) &&
    Boolean(fields.petSpecies.trim()) &&
    Boolean(fields.petAge.trim()) &&
    Boolean(fields.petSize.trim()) &&
    fields.petCareServices > 0
  );
}

export function friendListingInput(
  profile: Pick<
    ProfileRow,
    | "display_name"
    | "location"
    | "public_location"
    | "city"
    | "country"
    | "google_place_id"
    | "latitude"
    | "longitude"
    | "role"
    | "is_public"
    | "details"
  >,
): PetFriendFindCareListingInput {
  return {
    display_name: profile.display_name,
    location: profile.location,
    public_location: profile.public_location,
    city: profile.city,
    country: profile.country,
    google_place_id: profile.google_place_id,
    latitude: profile.latitude,
    longitude: profile.longitude,
    role: profile.role,
    is_public: profile.is_public,
    details: profile.details,
  };
}

/** True when a proposed profile write would make a non-listed friend newly listable. */
export function wouldNewlyListPetFriend(
  before: PetFriendFindCareListingInput,
  after: PetFriendFindCareListingInput,
): boolean {
  return !isPetFriendFindCareListingEligible(before) && isPetFriendFindCareListingEligible(after);
}

export function mergeDetailsRecord(
  existing: unknown,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const base =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  for (const [key, value] of Object.entries(patch)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      base[key] &&
      typeof base[key] === "object" &&
      !Array.isArray(base[key])
    ) {
      base[key] = { ...(base[key] as Record<string, unknown>), ...(value as Record<string, unknown>) };
    } else {
      base[key] = value;
    }
  }
  return base;
}

export function withOnboardingProgress(
  details: unknown,
  mode: ProfileActiveMode,
  progress: RoleOnboardingProgress,
  options?: { pendingChoice?: boolean },
): Record<string, unknown> {
  const current = readSimplifiedOnboarding(details);
  const roles = { ...(current.roles ?? {}) };
  roles[mode] = { ...(roles[mode] ?? {}), ...progress };
  const next: SimplifiedOnboardingState = {
    ...current,
    roles,
  };
  if (options && "pendingChoice" in options) {
    next.pendingChoice = options.pendingChoice;
  }
  return mergeDetailsRecord(details, { simplified_onboarding: next });
}

export type OnboardingRoleKey = Extract<ProfileRole, "pet_parent" | "pet_friend">;
