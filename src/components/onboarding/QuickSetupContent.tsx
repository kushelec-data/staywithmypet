"use client";

import { ProfileAvatarUpload } from "@/components/profile/ProfileAvatarUpload";
import { ProfileLocationField } from "@/components/profile/ProfileLocationField";
import { PetPhotoUpload, type ExistingPetPhotoItem } from "@/components/pets/PetPhotoUpload";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useProfile } from "@/context/ProfileContext";
import { CANONICAL_CARE_TYPE_OPTIONS, localizeCareTypeLabel } from "@/lib/care-type-options";
import { DASHBOARD_PATH, ROLE_ONBOARDING_PATH } from "@/lib/auth-routing";
import { experienceLevelOptions } from "@/lib/pet-care-labels";
import { fetchPetPhotosForOwner, uploadAndAttachPetPhotos } from "@/lib/pet-photos";
import { photoPositionFromPetRow } from "@/lib/photo-position";
import { PET_TYPE_OPTIONS } from "@/lib/pet-type-options";
import { PET_WEIGHT_CATEGORY_OPTIONS } from "@/lib/pet-weight";
import { toProfileLabeledChipOptions } from "@/lib/profile-option-labels";
import {
  EMPTY_PROFILE_LOCATION_FORM,
  hasSavedProfileLocation,
  profileLocationFromRow,
  profileLocationToSaveInput,
  type ProfileLocationFormState,
} from "@/lib/profile-location";
import { needsRoleOnboarding, type ProfileRow } from "@/lib/profile-utils";
import { STATUS_ALERT_ERROR_CLASS } from "@/lib/status-colors";
import {
  isQuickSetupComplete,
  isSimplifiedOnboardingEnabled,
  isStoredPetPhotoUrl,
  isStoredProfilePhoto,
  isUsablePetName,
  needsMandatoryPhotoGate,
  onboardingModeForProfile,
  petSpeciesForEssentials,
  PHOTOS_ONBOARDING_PATH,
  roleProgress,
} from "@/lib/simplified-onboarding";
import {
  friendQuickSetupValues,
  QuickSetupListingGuardError,
  saveQuickSetupBasics,
  saveQuickSetupFriendStep,
  saveQuickSetupPetDraft,
} from "@/lib/simplified-onboarding-save";
import { createClient } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

const SPECIES = ["dog", "cat", "rabbit", "bird", "other"] as const;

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

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function QuickSetupContent() {
  const router = useRouter();
  const { t, locale } = useLanguage();
  const { user, loading: authLoading } = useAuth();
  const { profile, loading: profileLoading, setProfileRow } = useProfile();
  const supabase = useMemo(() => createClient(), []);
  const copy = t.onboarding.quick;
  const speciesOptions = useMemo(
    () =>
      toProfileLabeledChipOptions(
        SPECIES.map((value) => ({
          value,
          label: PET_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? value,
        })),
        locale,
      ),
    [locale],
  );
  const sizeSelectOptions = useMemo(
    () => toProfileLabeledChipOptions(PET_WEIGHT_CATEGORY_OPTIONS, locale),
    [locale],
  );
  const petTypeLabels = useMemo(() => {
    const options = toProfileLabeledChipOptions(PET_TYPE_OPTIONS, locale);
    return Object.fromEntries(options.map((option) => [option.value, option.label]));
  }, [locale]);
  const careLabels = useMemo(() => {
    const careCopy = t.bookings.careTypes;
    return Object.fromEntries(
      CANONICAL_CARE_TYPE_OPTIONS.map((value) => [value, localizeCareTypeLabel(value, locale, careCopy) ?? value]),
    );
  }, [locale, t.bookings.careTypes]);
  const mode = profile ? onboardingModeForProfile(profile) : "pet_parent";
  const progress = roleProgress(profile, mode);
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [location, setLocation] = useState<ProfileLocationFormState>(EMPTY_PROFILE_LOCATION_FORM);
  const [petTypes, setPetTypes] = useState<string[]>([]);
  const [services, setServices] = useState<string[]>([]);
  const [experience, setExperience] = useState("");
  const [petId, setPetId] = useState<string | null>(null);
  const [petName, setPetName] = useState("");
  const [species, setSpecies] = useState("");
  const [age, setAge] = useState("");
  const [size, setSize] = useState("");
  const [petCare, setPetCare] = useState<string[]>([]);
  const [hasPetPhoto, setHasPetPhoto] = useState(false);
  const [existingPetPhotos, setExistingPetPhotos] = useState<ExistingPetPhotoItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const lastSaved = useRef("");
  const petWrite = useRef<Promise<{ profile: ProfileRow; petId: string }> | null>(null);

  useEffect(() => {
    if (authLoading || profileLoading) return;
    if (!isSimplifiedOnboardingEnabled()) {
      router.replace(DASHBOARD_PATH);
      return;
    }
    if (!user) router.replace("/login");
    else if (!profile || needsRoleOnboarding(profile)) router.replace(ROLE_ONBOARDING_PATH);
    else if (needsMandatoryPhotoGate(profile)) router.replace(PHOTOS_ONBOARDING_PATH);
  }, [authLoading, profileLoading, user, profile, router]);

  useEffect(() => {
    if (!profile || ready) return;
    const stored = roleProgress(profile);
    setStep(stored.step === 2 ? 2 : 1);
    setName(profile.display_name?.trim() ?? "");
    setLocation(profileLocationFromRow(profile));
    const friend = friendQuickSetupValues(profile);
    setPetTypes(friend.petTypes);
    setServices(friend.careServices);
    setExperience(friend.experience);
    setPetId(stored.petId ?? null);
    setReady(true);
  }, [profile, ready]);

  useEffect(() => {
    if (!profile || !petId) return;
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.from("pets").select("*").eq("id", petId).eq("owner_id", profile.id).maybeSingle();
      const row = data as {
        name?: string;
        species?: string;
        age_label?: string;
        size_label?: string;
        details?: { care_types?: unknown; onboarding_species_pending?: unknown } | null;
        is_public?: boolean | null;
      } | null;
      if (cancelled || !row || row.is_public !== false) return;
      setPetName(typeof row.name === "string" ? row.name : "");
      setSpecies(petSpeciesForEssentials(typeof row.species === "string" ? row.species : "", row.details));
      setAge(typeof row.age_label === "string" ? row.age_label : "");
      setSize(typeof row.size_label === "string" ? row.size_label : "");
      const details = row.details;
      setPetCare(Array.isArray(details?.care_types) ? details.care_types.filter((item) => typeof item === "string") : []);
      const photos = await fetchPetPhotosForOwner(supabase, profile.id, petId);
      if (!cancelled) {
        const existing = toExistingPetPhotos(photos);
        setExistingPetPhotos(existing);
        setHasPetPhoto(existing.some((photo) => isStoredPetPhotoUrl(photo.url)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile, petId, supabase]);

  const hasPhoto = Boolean(user && profile && isStoredProfilePhoto(user.id, profile.avatar_url));
  const hasLocation = Boolean(location.formattedAddress.trim() || (profile && hasSavedProfileLocation(profile)));
  const screen1Ready = Boolean(name.trim() && hasPhoto && hasLocation);
  const friendReady = petTypes.length > 0 && services.length > 0 && Boolean(experience);
  const parentReady =
    hasPetPhoto &&
    Boolean(petName.trim()) &&
    Boolean(species) &&
    Boolean(age) &&
    Boolean(size) &&
    petCare.length > 0;
  const complete = isQuickSetupComplete(mode, {
    displayName: name,
    hasPhoto,
    hasLocation,
    petTypes: petTypes.length,
    careServices: services.length,
    hasExperience: Boolean(experience),
    petName,
    petSpecies: species,
    petAge: age,
    petSize: size,
    petCareServices: petCare.length,
    hasPetPhoto,
  });

  function writePetDraft(current: ProfileRow, draft: { name: string; species: string }) {
    if (!petWrite.current) {
      petWrite.current = saveQuickSetupPetDraft(supabase, current, {
        petId,
        name: draft.name,
        species: draft.species,
        age,
        size,
        careServices: petCare,
      }).finally(() => {
        petWrite.current = null;
      });
    }
    return petWrite.current;
  }

  async function saveBasics(current: ProfileRow) {
    const saved = await saveQuickSetupBasics(supabase, current, {
      displayName: name,
      location: profileLocationToSaveInput(location),
    });
    setProfileRow(saved);
    return saved;
  }

  async function saveCurrent(current: ProfileRow, advance: boolean) {
    setSaving(true);
    setError(null);
    try {
      let next = current;
      if (!advance) {
        if (step === 1 && (!name.trim() || !hasLocation)) return current;
        if (step === 2 && mode === "pet_friend" && !friendReady) return current;
        if (step === 2 && mode !== "pet_friend" && (!petName.trim() || !species)) return current;
      }
      if (step === 1) next = await saveBasics(current);
      else if (mode === "pet_friend") {
        next = await saveQuickSetupFriendStep(supabase, current, { petTypes, careServices: services, experience });
        setProfileRow(next);
      } else if (petName.trim() && species) {
        const saved = await writePetDraft(current, { name: petName.trim(), species });
        setPetId(saved.petId);
        setProfileRow(saved.profile);
        next = saved.profile;
      }
      if (advance && step === 1 && screen1Ready) setStep(2);
      else if (advance && complete) router.push(DASHBOARD_PATH);
      return next;
    } catch (err) {
      setError(
        err instanceof QuickSetupListingGuardError
          ? copy.listingGuard
          : err instanceof Error
            ? err.message
            : copy.photoRequired,
      );
      return current;
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!ready || !profile || saving) return;
    const payload = JSON.stringify({ step, name, location, petTypes, services, experience, petName, species, age, size, petCare });
    if (payload === lastSaved.current) return;
    const timer = window.setTimeout(() => {
      lastSaved.current = payload;
      void saveCurrent(profile, false);
    }, 800);
    return () => window.clearTimeout(timer);
    // Autosave uses the latest form snapshot. saveCurrent is recreated each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, step, name, location, petTypes, services, experience, petName, species, age, size, petCare, profile?.id]);

  async function onPetPhoto(file: File) {
    if (!profile || !user) return;
    if (!petName.trim() || !species) {
      setError(copy.photoRequired);
      return;
    }
    const saved = await writePetDraft(profile, { name: petName.trim(), species });
    setPetId(saved.petId);
    setProfileRow(saved.profile);
    await uploadAndAttachPetPhotos(supabase, user.id, saved.petId, [file], petName.trim(), { append: true });
    const photos = await fetchPetPhotosForOwner(supabase, user.id, saved.petId);
    const existing = toExistingPetPhotos(photos);
    setExistingPetPhotos(existing);
    setHasPetPhoto(existing.some((photo) => isStoredPetPhotoUrl(photo.url)));
  }

  if (
    authLoading ||
    profileLoading ||
    !profile ||
    !user ||
    needsRoleOnboarding(profile) ||
    needsMandatoryPhotoGate(profile)
  ) {
    return null;
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6 flex justify-center">
        <Logo className="h-10 w-auto" />
      </div>
      <p className="text-sm text-foreground/70">{copy.notVisible}</p>
      <h1 className="mt-2 text-2xl font-semibold text-foreground">
        {step === 1 ? copy.screen1Title : mode === "pet_friend" ? copy.friendScreen2Title : copy.screen2Title}
      </h1>
      {error ? <p className={`${STATUS_ALERT_ERROR_CLASS} mt-4`}>{error}</p> : null}

      {step === 1 ? (
        <div className="mt-6 space-y-5">
          <label className="block text-sm font-medium" htmlFor="quick-name">
            {copy.name}
            <input
              id="quick-name"
              className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {!hasPhoto ? (
            <div>
              <p className="text-sm font-medium">{copy.photo}</p>
              <ProfileAvatarUpload
                userId={user.id}
                displayName={name || profile.display_name || ""}
                email={user.email}
                avatarUrl={profile.avatar_url}
                profileDetails={profile.details}
                onAvatarUpdated={(updated) => setProfileRow(updated)}
              />
              <p className="mt-2 text-sm text-foreground/70">{copy.photoRequired}</p>
            </div>
          ) : null}
          <ProfileLocationField
            label={copy.location}
            placeholder={copy.location}
            hintGoogle={copy.location}
            hintFallback={copy.location}
            value={location}
            onChange={setLocation}
            required
          />
        </div>
      ) : mode === "pet_friend" ? (
        <div className="mt-6 space-y-5">
          <ChipGroup label={copy.petTypes} values={PET_TYPE_OPTIONS.map((option) => option.value)} labels={petTypeLabels} selected={petTypes} onToggle={(value) => setPetTypes((current) => toggle(current, value))} />
          <ChipGroup label={copy.services} values={[...CANONICAL_CARE_TYPE_OPTIONS]} labels={careLabels} selected={services} onToggle={(value) => setServices((current) => toggle(current, value))} />
          <label className="block text-sm font-medium" htmlFor="quick-experience">
            {copy.experience}
            <select id="quick-experience" className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2" value={experience} onChange={(event) => setExperience(event.target.value)}>
              <option value="">{copy.experience}</option>
              {experienceLevelOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <div className="mt-6 space-y-5">
          {!hasPetPhoto ? (
            <div>
              <p className="text-sm font-medium">{copy.petPhoto}</p>
              <PetPhotoUpload petId={petId} existingPhotos={existingPetPhotos} onUploadPhoto={onPetPhoto} />
              <p className="mt-2 text-sm text-foreground/70">{copy.photoRequired}</p>
            </div>
          ) : null}
          {!isUsablePetName(petName) ? (
            <label className="block text-sm font-medium" htmlFor="pet-name">
              {copy.petName}
              <input id="pet-name" className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2" value={petName} onChange={(event) => setPetName(event.target.value)} />
            </label>
          ) : null}
          <SelectField id="pet-species" label={copy.species} value={species} onChange={setSpecies} options={speciesOptions} />
          <SelectField id="pet-age" label={copy.age} value={age} onChange={setAge} options={[{ value: "young", label: copy.ages.young }, { value: "adult", label: copy.ages.adult }, { value: "senior", label: copy.ages.senior }]} />
          <SelectField id="pet-size" label={copy.size} value={size} onChange={setSize} options={sizeSelectOptions} />
          <ChipGroup label={copy.care} values={[...CANONICAL_CARE_TYPE_OPTIONS]} labels={careLabels} selected={petCare} onToggle={(value) => setPetCare((current) => toggle(current, value))} />
        </div>
      )}

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        {step === 2 ? (
          <Button variant="outline" onClick={() => setStep(1)}>{copy.back}</Button>
        ) : null}
        <Button
          disabled={saving || (step === 1 ? !screen1Ready : mode === "pet_friend" ? !friendReady : !parentReady)}
          onClick={() => void saveCurrent(profile, true)}
        >
          {saving ? copy.saving : step === 1 ? copy.next : copy.save}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            if (needsMandatoryPhotoGate(profile)) {
              router.push(PHOTOS_ONBOARDING_PATH);
              return;
            }
            void saveCurrent(profile, false).then(() => router.push(DASHBOARD_PATH));
          }}
        >
          {copy.finishLater}
        </Button>
      </div>
    </div>
  );
}

function SelectField({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block text-sm font-medium" htmlFor={id}>
      {label}
      <select id={id} className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{label}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

function ChipGroup({
  label,
  values,
  labels,
  selected,
  onToggle,
}: {
  label: string;
  values: string[];
  labels?: Record<string, string>;
  selected: string[];
  onToggle: (value: string) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">{label}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {values.map((value) => (
          <button
            key={value}
            type="button"
            className={`rounded-full border px-3 py-1 text-sm ${selected.includes(value) ? "border-brand-teal bg-brand-teal text-white" : "border-foreground/15"}`}
            onClick={() => onToggle(value)}
          >
            {labels?.[value] ?? value}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
