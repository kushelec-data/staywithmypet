"use client";

import { useLanguage } from "@/context/LanguageContext";
import { isPetFriendFindCareListingEligible } from "@/lib/profile-required-fields";
import type { ProfileRequiredFieldId } from "@/lib/profile-required-fields";
import type { ProfileCompleteness } from "@/lib/profile-completeness";
import { parseProfileDetails, resolvedLivingSituation } from "@/lib/profile-details";
import type { ProfileRow } from "@/lib/profile-utils";
import {
  friendListingInput,
  isParentPetPubliclyListed,
  isSimplifiedOnboardingEnabled,
  hasVisibleProfilePhoto,
  isStoredPetPhotoUrl,
  missingEssentialFields,
  needsOnboardingChoice,
  ONBOARDING_PATH,
  onboardingModeForProfile,
  petSpeciesForEssentials,
  QUICK_SETUP_PATH,
  type EssentialPetFields,
} from "@/lib/simplified-onboarding";
import { friendQuickSetupValues } from "@/lib/simplified-onboarding-save";
import { hasSavedProfileLocation } from "@/lib/profile-location";
import { fetchPetPhotosForOwner } from "@/lib/pet-photos";
import { createClient } from "@/lib/supabase";
import Link from "next/link";
import { useEffect, useState } from "react";

const PARENT_ESSENTIAL = new Set<ProfileRequiredFieldId>([
  "display_name",
  "profile_photo",
  "location",
  "pet_name",
  "pet_species",
  "pet_age",
  "pet_size",
  "pet_photo",
  "pet_care_needs",
]);

const FRIEND_ESSENTIAL = new Set<ProfileRequiredFieldId>([
  "display_name",
  "profile_photo",
  "location",
  "pet_types",
  "care_services",
  "experience",
]);

export function EssentialSetupCard({
  profile,
  userId,
  completeness,
  pets,
  enabled = isSimplifiedOnboardingEnabled(),
}: {
  profile: ProfileRow;
  userId: string;
  completeness: ProfileCompleteness;
  /** Fixture or preloaded pets. Omit to load the signed-in customer's pets. */
  pets?: EssentialPetFields[];
  enabled?: boolean;
}) {
  const { t } = useLanguage();
  const copy = t.dashboardHome;
  const labels = t.profileCompleteness;
  const mode = onboardingModeForProfile(profile);
  const [loadedPets, setLoadedPets] = useState<EssentialPetFields[] | null>(pets ?? null);

  useEffect(() => {
    if (pets) {
      setLoadedPets(pets);
      return;
    }
    if (!enabled || mode !== "pet_parent") {
      setLoadedPets([]);
      return;
    }
    const supabase = createClient();
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.from("pets").select("*").eq("owner_id", profile.id);
      const rows = (data ?? []) as Array<{
        id?: string;
        name?: string;
        species?: string;
        age_label?: string;
        size_label?: string;
        details?: { care_types?: unknown; onboarding_species_pending?: unknown } | null;
        is_public?: boolean | null;
        is_active?: boolean | null;
      }>;
      const snapshots = await Promise.all(
        rows.map(async (row) => {
          const details = row.details;
          const careCount = Array.isArray(details?.care_types) ? details.care_types.length : 0;
          let hasPhoto = false;
          if (row.id) {
            const photos = await fetchPetPhotosForOwner(supabase, profile.id, row.id).catch(() => []);
            hasPhoto = photos.some((photo) => isStoredPetPhotoUrl(photo.public_url));
          }
          return {
            name: typeof row.name === "string" ? row.name : "",
            species: petSpeciesForEssentials(typeof row.species === "string" ? row.species : "", row.details),
            age: typeof row.age_label === "string" ? row.age_label : "",
            size: typeof row.size_label === "string" ? row.size_label : "",
            careServices: careCount,
            hasPhoto,
            isPublic: row.is_public,
            isActive: row.is_active,
          } satisfies EssentialPetFields;
        }),
      );
      if (!cancelled) setLoadedPets(snapshots);
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, mode, pets, profile.id]);

  if (!enabled) return null;
  if (mode === "pet_parent" && !loadedPets) return null;

  const friend = friendQuickSetupValues(profile);
  const petSnapshots = loadedPets ?? [];
  const missing = missingEssentialFields(mode, {
    displayName: profile.display_name ?? "",
    hasPhoto: hasVisibleProfilePhoto(userId, profile.avatar_url),
    hasLocation: hasSavedProfileLocation(profile),
    petTypes: friend.petTypes.length,
    careServices: friend.careServices.length,
    hasExperience: Boolean(friend.experience),
    petName: "",
    petSpecies: "",
    petAge: "",
    petSize: "",
    petCareServices: 0,
    hasPetPhoto: false,
    pets: petSnapshots,
  });
  const essentialDone = missing.length === 0;
  const friendVisible = mode !== "pet_parent" && isPetFriendFindCareListingEligible(friendListingInput(profile));
  const parentVisible = mode === "pet_parent" && petSnapshots.some((pet) => isParentPetPubliclyListed(profile.is_public, pet));
  const visible = friendVisible || parentVisible;
  const essentialIds = mode === "pet_parent" ? PARENT_ESSENTIAL : FRIEND_ESSENTIAL;
  const optional = completeness.missing.filter((item) => !essentialIds.has(item.id));
  const livingMissing =
    mode !== "pet_parent" && !resolvedLivingSituation(parseProfileDetails(profile.details)).living_type?.trim();
  const visibilityHidden = profile.is_public === false;
  const href = needsOnboardingChoice(profile) ? ONBOARDING_PATH : QUICK_SETUP_PATH;
  const nothingFurther = essentialDone && completeness.percent === 100 && visible && optional.length === 0 && !livingMissing;
  if (nothingFurther) return null;

  return (
    <section aria-label={copy.essentialSetupTitle} className="rounded-2xl border border-foreground/10 p-4 sm:p-5">
      <h2 className="text-base font-semibold">{copy.essentialSetupTitle}</h2>
      <p className="mt-1 text-sm text-foreground/80">{essentialDone ? copy.essentialSetupOptionalBody : copy.essentialSetupBody}</p>
      <p className="mt-2 text-sm text-foreground/80">{copy.essentialSetupSeparate}</p>
      <p className="mt-2 text-sm font-medium">{visible ? copy.essentialSetupVisible : copy.essentialSetupHidden}</p>
      {!essentialDone ? (
        <>
          <p className="mt-4 text-sm font-medium">{copy.essentialSetupChecklist}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {missing.map((id) => (
              <li key={id}>{labels[id]}</li>
            ))}
          </ul>
          <Link href={href} className="mt-3 inline-flex text-sm font-medium text-brand-teal underline">
            {copy.essentialSetupCta}
          </Link>
        </>
      ) : (
        <>
          <p className="mt-3 text-sm">{copy.essentialSetupDone}</p>
          <p className="mt-4 text-sm font-medium">{copy.essentialSetupOptional}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {optional.map((item) => (
              <li key={item.id}>
                <Link href={item.href ?? "/profile/edit"} className="text-brand-teal underline">
                  {item.label}
                </Link>
              </li>
            ))}
            {livingMissing ? (
              <li>
                <Link href="/profile/edit" className="text-brand-teal underline">
                  {copy.essentialSetupLiving}
                </Link>
              </li>
            ) : null}
            {visibilityHidden ? (
              <li>
                <Link href="/profile/edit" className="text-brand-teal underline">
                  {copy.essentialSetupVisibility}
                </Link>
              </li>
            ) : null}
            {mode === "pet_parent" && !parentVisible ? (
              <li>
                <Link href="/pets" className="text-brand-teal underline">
                  {copy.essentialSetupPublishPet}
                </Link>
              </li>
            ) : null}
          </ul>
        </>
      )}
    </section>
  );
}
