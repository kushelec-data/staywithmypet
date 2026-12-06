import type { SupabaseClient } from "@supabase/supabase-js";
import { buildProfileLocationDbFields, type ProfileLocationSaveInput } from "@/lib/profile-location";
import { fetchUserProfile } from "@/lib/profile-load";
import type { ProfileActiveMode } from "@/lib/profile-mode";
import { parseProfileDetails, resolvedPetCarePreferences } from "@/lib/profile-details";
import type { ProfileRow } from "@/lib/profile-utils";
import { fetchPetPhotosForOwner } from "@/lib/pet-photos";
import {
  friendListingInput,
  isStoredPetPhotoUrl,
  isStoredProfilePhoto,
  isUsablePetName,
  mergeDetailsRecord,
  ONBOARDING_DRAFT_SPECIES,
  onboardingModeForProfile,
  readSimplifiedOnboarding,
  roleProgress,
  withOnboardingProgress,
  wouldNewlyListPetFriend,
  type OnboardingChoice,
  type RoleOnboardingProgress,
} from "@/lib/simplified-onboarding";

export class QuickSetupListingGuardError extends Error {
  constructor() {
    super("LISTING_GUARD");
    this.name = "QuickSetupListingGuardError";
  }
}

export class MandatoryPhotoGateError extends Error {
  constructor() {
    super("PHOTO_GATE");
    this.name = "MandatoryPhotoGateError";
  }
}

async function loadDetails(supabase: SupabaseClient, userId: string): Promise<unknown> {
  const { data, error } = await supabase.from("my_profile").select("details").eq("id", userId).maybeSingle();
  if (error) throw error;
  return data?.details ?? {};
}

async function writeDetails(
  supabase: SupabaseClient,
  userId: string,
  details: Record<string, unknown>,
): Promise<ProfileRow> {
  const { error } = await supabase
    .from("profiles")
    .update({ details, updated_at: new Date().toISOString() })
    .eq("id", userId);
  if (error) throw error;
  const row = await fetchUserProfile(supabase, userId);
  if (!row) throw new Error("Profile could not be reloaded.");
  return row;
}

function assertFriendSaveAllowed(before: ProfileRow, afterDetails: unknown, afterName: string, afterLocation: ProfileRow): void {
  const after: ProfileRow = {
    ...before,
    display_name: afterName,
    location: afterLocation.location,
    public_location: afterLocation.public_location,
    city: afterLocation.city,
    country: afterLocation.country,
    google_place_id: afterLocation.google_place_id,
    latitude: afterLocation.latitude,
    longitude: afterLocation.longitude,
    details: afterDetails as ProfileRow["details"],
  };
  if (wouldNewlyListPetFriend(friendListingInput(before), friendListingInput(after))) {
    throw new QuickSetupListingGuardError();
  }
}

export async function markOnboardingChoicePending(
  supabase: SupabaseClient,
  userId: string,
  mode: ProfileActiveMode,
): Promise<ProfileRow> {
  const details = await loadDetails(supabase, userId);
  const withProgress = withOnboardingProgress(details, mode, {}, { pendingChoice: true });
  const state = readSimplifiedOnboarding(withProgress);
  const next = mergeDetailsRecord(withProgress, {
    simplified_onboarding: { ...state, photoGate: true },
  });
  return writeDetails(supabase, userId, next);
}

/** Stored profile photo, and for pet parents a private named pet with a stored photo. */
export async function assertMandatoryPhotosStored(
  supabase: SupabaseClient,
  profile: ProfileRow,
): Promise<void> {
  if (!isStoredProfilePhoto(profile.id, profile.avatar_url)) {
    throw new MandatoryPhotoGateError();
  }
  if (onboardingModeForProfile(profile) !== "pet_parent") return;
  const petId = roleProgress(profile).petId;
  if (!petId) throw new MandatoryPhotoGateError();
  const { data, error } = await supabase
    .from("pets")
    .select("name, is_public")
    .eq("id", petId)
    .eq("owner_id", profile.id)
    .maybeSingle();
  if (error) throw error;
  const name = typeof data?.name === "string" ? data.name : "";
  if (!data || data.is_public !== false || !isUsablePetName(name)) {
    throw new MandatoryPhotoGateError();
  }
  const photos = await fetchPetPhotosForOwner(supabase, profile.id, petId);
  if (!photos.some((photo) => isStoredPetPhotoUrl(photo.public_url))) {
    throw new MandatoryPhotoGateError();
  }
}

export async function saveOnboardingChoice(
  supabase: SupabaseClient,
  profile: ProfileRow,
  choice: OnboardingChoice,
): Promise<ProfileRow> {
  if (readSimplifiedOnboarding(profile.details).photoGate === true) {
    await assertMandatoryPhotosStored(supabase, profile);
  }
  const mode = onboardingModeForProfile(profile);
  const details = await loadDetails(supabase, profile.id);
  const next = withOnboardingProgress(
    details,
    mode,
    { choice, step: 1 },
    { pendingChoice: false },
  );
  return writeDetails(supabase, profile.id, next);
}

export async function saveQuickSetupBasics(
  supabase: SupabaseClient,
  profile: ProfileRow,
  input: { displayName: string; location: ProfileLocationSaveInput },
): Promise<ProfileRow> {
  const mode = onboardingModeForProfile(profile);
  const name = input.displayName.trim();
  const locationFields = buildProfileLocationDbFields(input.location);
  const projected = { ...profile, display_name: name, ...locationFields } as ProfileRow;
  const details = await loadDetails(supabase, profile.id);
  const nextDetails = withOnboardingProgress(details, mode, { choice: "quick", step: 1 }, { pendingChoice: false });
  assertFriendSaveAllowed(profile, nextDetails, name, projected);

  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: name,
      ...locationFields,
      details: nextDetails,
      updated_at: new Date().toISOString(),
    })
    .eq("id", profile.id);
  if (error) throw error;
  const row = await fetchUserProfile(supabase, profile.id);
  if (!row) throw new Error("Profile could not be reloaded.");
  return row;
}

export async function saveQuickSetupFriendStep(
  supabase: SupabaseClient,
  profile: ProfileRow,
  input: { petTypes: string[]; careServices: string[]; experience: string },
): Promise<ProfileRow> {
  const mode = onboardingModeForProfile(profile);
  const details = await loadDetails(supabase, profile.id);
  const raw =
    details && typeof details === "object" && !Array.isArray(details)
      ? (details as Record<string, unknown>)
      : {};
  const care =
    raw.pet_care_preferences && typeof raw.pet_care_preferences === "object"
      ? { ...(raw.pet_care_preferences as Record<string, unknown>) }
      : {};
  care.pet_types_willing_to_care_for = input.petTypes;
  care.available_care_types = input.careServices;
  care.experience_level = input.experience;
  const merged = mergeDetailsRecord(raw, { pet_care_preferences: care });
  const nextDetails = withOnboardingProgress(merged, mode, { choice: "quick", step: 2 }, { pendingChoice: false });
  assertFriendSaveAllowed(profile, nextDetails, profile.display_name, profile);

  return writeDetails(supabase, profile.id, nextDetails);
}

export async function saveQuickSetupProgress(
  supabase: SupabaseClient,
  profile: ProfileRow,
  progress: RoleOnboardingProgress,
): Promise<ProfileRow> {
  const mode = onboardingModeForProfile(profile);
  const details = await loadDetails(supabase, profile.id);
  return writeDetails(supabase, profile.id, withOnboardingProgress(details, mode, progress));
}

export async function saveQuickSetupPetDraft(
  supabase: SupabaseClient,
  profile: ProfileRow,
  input: {
    petId?: string | null;
    name: string;
    species: string;
    age: string;
    size: string;
    careServices: string[];
  },
): Promise<{ profile: ProfileRow; petId: string }> {
  let petId = input.petId ?? null;
  let existingDetails: unknown = {};
  if (petId) {
    const { data } = await supabase
      .from("pets")
      .select("id, is_public, details")
      .eq("id", petId)
      .eq("owner_id", profile.id)
      .maybeSingle();
    if (!data || data.is_public !== false) {
      petId = null;
    } else {
      existingDetails = data.details;
    }
  }
  const details = mergeDetailsRecord(existingDetails, {
    care_types: input.careServices,
    care_type: input.careServices,
    onboarding_species_pending: false,
  });
  const fields = {
    name: input.name.trim(),
    species: input.species,
    age_label: input.age,
    size_label: input.size,
    details,
    is_active: true,
  };
  if (!petId) {
    const inserted = await supabase
      .from("pets")
      .insert({ ...fields, owner_id: profile.id, is_public: false })
      .select("id")
      .single();
    if (inserted.error) throw inserted.error;
    petId = inserted.data.id as string;
  } else {
    const updated = await supabase.from("pets").update(fields).eq("id", petId).eq("owner_id", profile.id);
    if (updated.error) throw updated.error;
  }
  const saved = await saveQuickSetupProgress(supabase, profile, {
    choice: "quick",
    step: 2,
    petId,
  });
  return { profile: saved, petId };
}

/**
 * Persist a usable pet name without creating a pet row.
 * A private draft that already exists only gets its name updated.
 */
export async function saveMandatoryPetName(
  supabase: SupabaseClient,
  profile: ProfileRow,
  name: string,
): Promise<ProfileRow> {
  const trimmed = name.trim();
  if (!isUsablePetName(trimmed)) {
    throw new Error("PET_NAME");
  }
  const mode = onboardingModeForProfile(profile);
  const petId = roleProgress(profile, mode).petId ?? null;
  if (petId) {
    const { data, error } = await supabase
      .from("pets")
      .select("id, is_public")
      .eq("id", petId)
      .eq("owner_id", profile.id)
      .maybeSingle();
    if (error) throw error;
    if (data && data.is_public === false) {
      const updated = await supabase.from("pets").update({ name: trimmed }).eq("id", petId).eq("owner_id", profile.id);
      if (updated.error) throw updated.error;
      const details = await loadDetails(supabase, profile.id);
      return writeDetails(
        supabase,
        profile.id,
        withOnboardingProgress(details, mode, { petId, petName: trimmed }),
      );
    }
  }
  const details = await loadDetails(supabase, profile.id);
  return writeDetails(supabase, profile.id, withOnboardingProgress(details, mode, { petName: trimmed }));
}

export async function saveMandatoryPetDraft(
  supabase: SupabaseClient,
  profile: ProfileRow,
  input: { petId?: string | null; name: string },
): Promise<{ profile: ProfileRow; petId: string }> {
  let petId = input.petId ?? roleProgress(profile).petId ?? null;
  if (petId) {
    const { data } = await supabase
      .from("pets")
      .select("id, is_public")
      .eq("id", petId)
      .eq("owner_id", profile.id)
      .maybeSingle();
    if (!data || data.is_public !== false) {
      petId = null;
    }
  }
  const name = input.name.trim();
  if (!petId) {
    // pets.species is NOT NULL. Age and size are omitted.
    // The pending flag keeps this placeholder from counting as a chosen species.
    const inserted = await supabase
      .from("pets")
      .insert({
        name,
        species: ONBOARDING_DRAFT_SPECIES,
        owner_id: profile.id,
        is_public: false,
        is_active: true,
        details: { onboarding_species_pending: true },
      })
      .select("id")
      .single();
    if (inserted.error) throw inserted.error;
    petId = inserted.data.id as string;
  } else {
    const updated = await supabase.from("pets").update({ name }).eq("id", petId).eq("owner_id", profile.id);
    if (updated.error) throw updated.error;
  }
  const saved = await saveQuickSetupProgress(supabase, profile, { petId, petName: name });
  return { profile: saved, petId };
}

export async function markMandatoryPhotosReady(
  supabase: SupabaseClient,
  profile: ProfileRow,
): Promise<ProfileRow> {
  await assertMandatoryPhotosStored(supabase, profile);
  const mode = onboardingModeForProfile(profile);
  const details = await loadDetails(supabase, profile.id);
  const petId = roleProgress(profile, mode).petId ?? null;
  const next = withOnboardingProgress(
    details,
    mode,
    { photosReady: true, ...(petId ? { petId } : {}) },
    { pendingChoice: true },
  );
  return writeDetails(supabase, profile.id, next);
}

export function friendQuickSetupValues(profile: ProfileRow): {
  petTypes: string[];
  careServices: string[];
  experience: string;
} {
  const care = resolvedPetCarePreferences(parseProfileDetails(profile.details));
  return {
    petTypes: care.pet_types_willing_to_care_for ?? [],
    careServices: care.available_care_types ?? [],
    experience: care.experience_level?.trim() ?? "",
  };
}
