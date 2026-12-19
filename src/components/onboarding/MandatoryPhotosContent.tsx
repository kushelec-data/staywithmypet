"use client";

import { ProfileAvatarUpload } from "@/components/profile/ProfileAvatarUpload";
import { PetPhotoUpload, type ExistingPetPhotoItem } from "@/components/pets/PetPhotoUpload";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useProfile } from "@/context/ProfileContext";
import { DASHBOARD_PATH, ROLE_ONBOARDING_PATH } from "@/lib/auth-routing";
import { fetchPetPhotosForOwner, uploadAndAttachPetPhotos } from "@/lib/pet-photos";
import { photoPositionFromPetRow } from "@/lib/photo-position";
import { needsRoleOnboarding, type ProfileRow } from "@/lib/profile-utils";
import { STATUS_ALERT_ERROR_CLASS } from "@/lib/status-colors";
import {
  isSimplifiedOnboardingEnabled,
  isStoredPetPhotoUrl,
  isStoredProfilePhoto,
  isUsablePetName,
  mandatoryPhotosSatisfied,
  needsMandatoryPhotoGate,
  needsOnboardingChoice,
  ONBOARDING_PATH,
  onboardingModeForProfile,
  resumePrivatePetDraft,
  roleProgress,
  type OnboardingPhotoFacts,
} from "@/lib/simplified-onboarding";
import {
  MandatoryPhotoGateError,
  markMandatoryPhotosReady,
  saveMandatoryPetDraft,
  saveMandatoryPetName,
} from "@/lib/simplified-onboarding-save";
import { createClient } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

function toExistingPetPhotos(
  photos: Awaited<ReturnType<typeof fetchPetPhotosForOwner>>,
): ExistingPetPhotoItem[] {
  return photos
    .slice()
    .sort((a, b) => {
      if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
      return a.sort_order - b.sort_order;
    })
    .map((photo) => ({
      id: photo.id,
      url: photo.public_url?.trim() || "",
      isPrimary: photo.is_primary,
      mediaType:
        photo.media_type === "video" || /\.(mp4|webm|mov)(\?|$)/i.test(photo.public_url ?? "")
          ? ("video" as const)
          : ("image" as const),
      position: photoPositionFromPetRow(photo),
    }))
    .filter((photo) => photo.url.length > 0);
}

export function MandatoryPhotosContent() {
  const router = useRouter();
  const { t } = useLanguage();
  const { user, loading: authLoading } = useAuth();
  const { profile, loading: profileLoading, setProfileRow } = useProfile();
  const supabase = useMemo(() => createClient(), []);
  const copy = t.onboarding.photos;
  const mode = profile ? onboardingModeForProfile(profile) : "pet_friend";
  const [petId, setPetId] = useState<string | null>(null);
  const [petName, setPetName] = useState("");
  const [hasPetPhoto, setHasPetPhoto] = useState(false);
  const [petPhotoUrl, setPetPhotoUrl] = useState<string | null>(null);
  const [existingPetPhotos, setExistingPetPhotos] = useState<ExistingPetPhotoItem[]>([]);
  const [loadedPetId, setLoadedPetId] = useState<string | null>(null);
  const [stayOnForm, setStayOnForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const lastNameSave = useRef("");
  const continueErrorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (authLoading || profileLoading) return;
    if (!isSimplifiedOnboardingEnabled()) {
      router.replace(DASHBOARD_PATH);
      return;
    }
    if (!user) {
      router.replace("/login");
      return;
    }
    if (!profile || needsRoleOnboarding(profile)) {
      router.replace(ROLE_ONBOARDING_PATH);
    }
  }, [authLoading, profileLoading, user, profile, router]);

  const storedPetId = profile ? (roleProgress(profile, "pet_parent").petId ?? null) : null;
  const petFactsKnown = mode !== "pet_parent" || !storedPetId || loadedPetId === storedPetId;

  useEffect(() => {
    if (!profile || mode !== "pet_parent" || !storedPetId || loadedPetId === storedPetId) return;
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from("pets")
        .select("name, is_public")
        .eq("id", storedPetId)
        .eq("owner_id", profile.id)
        .maybeSingle();
      const row = data as { name?: string; is_public?: boolean | null } | null;
      if (cancelled) return;
      const progressName = roleProgress(profile, "pet_parent").petName ?? null;
      if (!row || row.is_public !== false) {
        const resume = resumePrivatePetDraft({
          storedPetId,
          petIsPublic: row?.is_public,
          progressPetName: progressName,
        });
        setPetId(null);
        if (resume.name) setPetName(resume.name);
        setLoadedPetId(storedPetId);
        return;
      }
      const photos = await fetchPetPhotosForOwner(supabase, profile.id, storedPetId);
      if (cancelled) return;
      const existing = toExistingPetPhotos(photos);
      const stored = existing.find((photo) => isStoredPetPhotoUrl(photo.url));
      const resume = resumePrivatePetDraft({
        storedPetId,
        petIsPublic: false,
        petName: typeof row.name === "string" ? row.name : "",
        progressPetName: progressName,
        photoUrl: stored?.url ?? null,
      });
      setPetId(resume.petId);
      setPetName(resume.name);
      setExistingPetPhotos(existing);
      setHasPetPhoto(Boolean(resume.photoUrl));
      setPetPhotoUrl(resume.photoUrl);
      setLoadedPetId(storedPetId);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadedPetId, mode, profile, storedPetId, supabase]);

  const hydratedName = useRef(false);
  useEffect(() => {
    if (!profile || mode !== "pet_parent" || hydratedName.current || storedPetId) return;
    hydratedName.current = true;
    const saved = roleProgress(profile, "pet_parent").petName;
    if (typeof saved === "string" && isUsablePetName(saved)) setPetName(saved.trim());
  }, [mode, profile, storedPetId]);

  const hasPhoto = Boolean(user && profile && isStoredProfilePhoto(user.id, profile.avatar_url));
  const facts: OnboardingPhotoFacts = {
    hasProfilePhoto: hasPhoto,
    petFactsKnown,
    petName,
    hasPetPhoto,
    petPhotoUrl,
  };
  const satisfied = Boolean(profile && mandatoryPhotosSatisfied(profile, facts));
  const choiceStillOpen = Boolean(profile && needsOnboardingChoice(profile));
  const autoContinue = petFactsKnown && satisfied && choiceStillOpen && !stayOnForm;

  useEffect(() => {
    if (!profile || !user || !petFactsKnown) return;
    if (!needsMandatoryPhotoGate(profile, facts) && !needsOnboardingChoice(profile)) {
      router.replace(DASHBOARD_PATH);
      return;
    }
    if (!autoContinue) return;
    let cancelled = false;
    void (async () => {
      try {
        const saved = roleProgress(profile).photosReady
          ? profile
          : await markMandatoryPhotosReady(supabase, profile);
        if (cancelled) return;
        setProfileRow(saved);
        router.replace(ONBOARDING_PATH);
      } catch {
        if (!cancelled) setStayOnForm(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Redirect uses the same photo facts that computed autoContinue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoContinue, petFactsKnown, profile, router, supabase, user]);

  useEffect(() => {
    if (!profile || !user || mode !== "pet_parent" || saving) return;
    if (!petFactsKnown) return;
    if (!isUsablePetName(petName)) return;
    const trimmed = petName.trim();
    const savedId = roleProgress(profile, "pet_parent").petId ?? "";
    const key = `${petId ?? savedId}:${trimmed}`;
    if (lastNameSave.current === key) return;
    if (!petId && roleProgress(profile, "pet_parent").petName?.trim() === trimmed) {
      lastNameSave.current = key;
      return;
    }
    const timer = window.setTimeout(() => {
      lastNameSave.current = key;
      void saveMandatoryPetName(supabase, profile, trimmed)
        .then((saved) => setProfileRow(saved))
        .catch((err: unknown) => {
          lastNameSave.current = "";
          setError(err instanceof Error ? err.message : copy.petNameRequired);
        });
    }, 800);
    return () => window.clearTimeout(timer);
    // Name autosave writes only the pet draft name and onboarding progress.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, petFactsKnown, petId, petName, profile, saving, supabase, user]);

  async function onPetPhoto(file: File) {
    if (!profile || !user) throw new Error(copy.photoRequired);
    if (!isUsablePetName(petName)) {
      setError(copy.petNameRequired);
      throw new Error(copy.petNameRequired);
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await saveMandatoryPetDraft(supabase, profile, { petId, name: petName.trim() });
      setPetId(saved.petId);
      setProfileRow(saved.profile);
      lastNameSave.current = `${saved.petId}:${petName.trim()}`;
      await uploadAndAttachPetPhotos(supabase, user.id, saved.petId, [file], petName.trim(), { append: true });
      const photos = await fetchPetPhotosForOwner(supabase, user.id, saved.petId);
      const existing = toExistingPetPhotos(photos);
      const stored = existing.find((photo) => isStoredPetPhotoUrl(photo.url));
      setExistingPetPhotos(existing);
      setHasPetPhoto(Boolean(stored));
      setPetPhotoUrl(stored?.url ?? null);
      if (!stored) throw new Error(copy.photoRequired);
    } catch (err) {
      const message = err instanceof Error ? err.message : copy.photoRequired;
      setError(message);
      throw err instanceof Error ? err : new Error(message);
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!error) return;
    continueErrorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);

  async function continueNext() {
    if (!profile || saving) return;
    if (!hasPhoto) {
      setError(copy.photoRequired);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let current: ProfileRow = profile;
      if (mode === "pet_parent") {
        if (!isUsablePetName(petName)) {
          setError(copy.petNameRequired);
          setSaving(false);
          return;
        }
        if (!hasPetPhoto || !isStoredPetPhotoUrl(petPhotoUrl)) {
          setError(copy.photoRequired);
          setSaving(false);
          return;
        }
        const drafted = await saveMandatoryPetDraft(supabase, current, { petId, name: petName.trim() });
        setPetId(drafted.petId);
        current = drafted.profile;
        setProfileRow(current);
      }
      const saved = await markMandatoryPhotosReady(supabase, current);
      setProfileRow(saved);
      router.push(ONBOARDING_PATH);
    } catch (err) {
      setError(err instanceof MandatoryPhotoGateError ? copy.photoRequired : err instanceof Error ? err.message : copy.photoRequired);
    } finally {
      setSaving(false);
    }
  }

  if (
    authLoading ||
    profileLoading ||
    !profile ||
    !user ||
    needsRoleOnboarding(profile) ||
    !petFactsKnown ||
    autoContinue ||
    (!needsMandatoryPhotoGate(profile, facts) && !needsOnboardingChoice(profile))
  ) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        <p className="text-center text-sm text-muted">{t.onboarding.role.loading}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6 flex justify-center">
        <Logo className="h-10 w-auto" />
      </div>
      <p className="text-sm text-foreground/70">{copy.notVisible}</p>
      <h1 className="mt-2 text-2xl font-semibold text-foreground">
        {mode === "pet_friend" ? copy.friendTitle : copy.parentTitle}
      </h1>
      <p className="mt-2 text-sm text-foreground/80">
        {mode === "pet_friend" ? copy.friendSubtitle : copy.parentSubtitle}
      </p>
      <div className="mt-6 space-y-5">
        <div>
          <p className="text-sm font-medium">{copy.profilePhoto}</p>
          <ProfileAvatarUpload
            userId={user.id}
            displayName={profile.display_name || ""}
            email={user.email}
            avatarUrl={profile.avatar_url}
            profileDetails={profile.details}
            onAvatarUpdated={(updated) => setProfileRow(updated)}
          />
          {!hasPhoto ? <p className="mt-2 text-sm text-foreground/70">{copy.photoRequired}</p> : null}
        </div>

        {mode === "pet_parent" ? (
          <>
            <label className="block text-sm font-medium" htmlFor="mandatory-pet-name">
              {copy.petName}
              <input
                id="mandatory-pet-name"
                className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2"
                value={petName}
                onChange={(event) => setPetName(event.target.value)}
              />
            </label>
            <div>
              <p className="text-sm font-medium">{copy.petPhoto}</p>
              <PetPhotoUpload
                petId={petId}
                uploadBeforePetId={!petId}
                existingPhotos={existingPetPhotos}
                onUploadPhoto={onPetPhoto}
              />
              {!hasPetPhoto ? <p className="mt-2 text-sm text-foreground/70">{copy.photoRequired}</p> : null}
            </div>
          </>
        ) : null}
      </div>

      <div className="mt-8">
        {error ? (
          <p ref={continueErrorRef} className={`${STATUS_ALERT_ERROR_CLASS} mb-4`} role="alert">
            {error}
          </p>
        ) : null}
        <Button className="w-full sm:w-auto" disabled={saving} onClick={() => void continueNext()}>
          {saving ? copy.saving : copy.continue}
        </Button>
      </div>
    </div>
  );
}
