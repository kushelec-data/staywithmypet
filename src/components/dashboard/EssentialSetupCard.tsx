"use client";

import { useLanguage } from "@/context/LanguageContext";
import { isPetFriendFindCareListingEligible } from "@/lib/profile-required-fields";
import type { ProfileCompleteness } from "@/lib/profile-completeness";
import type { ProfileRow } from "@/lib/profile-utils";
import {
  friendListingInput,
  isQuickSetupComplete,
  isSimplifiedOnboardingEnabled,
  isStoredProfilePhoto,
  needsOnboardingChoice,
  ONBOARDING_PATH,
  onboardingModeForProfile,
  QUICK_SETUP_PATH,
  roleProgress,
  isStoredPetPhotoUrl,
} from "@/lib/simplified-onboarding";
import { friendQuickSetupValues } from "@/lib/simplified-onboarding-save";
import { hasSavedProfileLocation } from "@/lib/profile-location";
import { fetchPetPhotosForOwner } from "@/lib/pet-photos";
import { createClient } from "@/lib/supabase";
import Link from "next/link";
import { useEffect, useState } from "react";

export function EssentialSetupCard({
  profile,
  userId,
  completeness,
}: {
  profile: ProfileRow;
  userId: string;
  completeness: ProfileCompleteness;
}) {
  const { t } = useLanguage();
  const copy = t.dashboardHome;
  if (!isSimplifiedOnboardingEnabled() || completeness.percent === 100) return null;

  const mode = onboardingModeForProfile(profile);
  const progress = roleProgress(profile, mode);
  const friend = friendQuickSetupValues(profile);
  const [petFields, setPetFields] = useState({
    petName: "",
    petSpecies: "",
    petAge: "",
    petSize: "",
    petCareServices: 0,
    hasPetPhoto: false,
  });

  useEffect(() => {
    const petId = progress.petId;
    if (mode !== "pet_parent" || !petId) return;
    const supabase = createClient();
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from("pets")
        .select("*")
        .eq("id", petId)
        .eq("owner_id", profile.id)
        .maybeSingle();
      const row = data as {
        name?: string;
        species?: string;
        age_label?: string;
        size_label?: string;
        details?: { care_types?: unknown } | null;
        is_public?: boolean | null;
      } | null;
      if (cancelled || !row || row.is_public !== false) return;
      const details = row.details;
      const photos = await fetchPetPhotosForOwner(supabase, profile.id, petId);
      if (cancelled) return;
      setPetFields({
        petName: typeof row.name === "string" ? row.name : "",
        petSpecies: typeof row.species === "string" ? row.species : "",
        petAge: typeof row.age_label === "string" ? row.age_label : "",
        petSize: typeof row.size_label === "string" ? row.size_label : "",
        petCareServices: Array.isArray(details?.care_types) ? details.care_types.length : 0,
        hasPetPhoto: photos.some((photo) => isStoredPetPhotoUrl(photo.public_url)),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, progress.petId, profile.id]);

  const quickDone = isQuickSetupComplete(mode, {
    displayName: profile.display_name ?? "",
    hasPhoto: isStoredProfilePhoto(userId, profile.avatar_url),
    hasLocation: hasSavedProfileLocation(profile),
    petTypes: friend.petTypes.length,
    careServices: friend.careServices.length,
    hasExperience: Boolean(friend.experience),
    ...petFields,
  });
  const visible = mode !== "pet_parent" && isPetFriendFindCareListingEligible(friendListingInput(profile));
  const href = needsOnboardingChoice(profile) ? ONBOARDING_PATH : QUICK_SETUP_PATH;

  return (
    <section aria-label={copy.essentialSetupTitle} className="rounded-2xl border border-foreground/10 p-4 sm:p-5">
      <h2 className="text-base font-semibold">{copy.essentialSetupTitle}</h2>
      <p className="mt-1 text-sm text-foreground/80">{copy.essentialSetupBody}</p>
      <p className="mt-3 text-sm">
        {quickDone ? copy.essentialSetupDone : progress.choice === "explore" ? copy.essentialSetupExplore : copy.essentialSetupBody}
      </p>
      <p className="mt-2 text-sm font-medium">{visible ? copy.essentialSetupVisible : copy.essentialSetupHidden}</p>
      {!quickDone ? (
        <Link href={href} className="mt-3 inline-flex text-sm font-medium text-brand-teal underline">
          {copy.essentialSetupCta}
        </Link>
      ) : null}
      <p className="mt-4 text-sm font-medium">{copy.essentialSetupListing}</p>
      <div className="mt-2 flex flex-wrap gap-3 text-sm">
        <Link href="/profile/edit" className="text-brand-teal underline">{copy.essentialSetupProfileLink}</Link>
        <Link href="/pets" className="text-brand-teal underline">{copy.essentialSetupPetsLink}</Link>
      </div>
    </section>
  );
}
