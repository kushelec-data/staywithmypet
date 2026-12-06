"use client";

import { EssentialSetupCard } from "@/components/dashboard/EssentialSetupCard";
import { RoleOnboardingIllustration } from "@/components/onboarding/RoleOnboardingIllustration";
import { PetPhotoUpload } from "@/components/pets/PetPhotoUpload";
import { ProfileAvatarUpload } from "@/components/profile/ProfileAvatarUpload";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { useLanguage } from "@/context/LanguageContext";
import { CANONICAL_CARE_TYPE_OPTIONS, localizeCareTypeLabel } from "@/lib/care-type-options";
import { experienceLevelOptions } from "@/lib/pet-care-labels";
import { PET_TYPE_OPTIONS } from "@/lib/pet-type-options";
import { PET_WEIGHT_CATEGORY_OPTIONS } from "@/lib/pet-weight";
import { toProfileLabeledChipOptions } from "@/lib/profile-option-labels";
import type { ProfileCompleteness } from "@/lib/profile-completeness";
import type { ProfileRow } from "@/lib/profile-utils";
import type { EssentialPetFields } from "@/lib/simplified-onboarding";

const PHOTO =
  "https://proj.supabase.co/storage/v1/object/public/avatars/fixture-user/photo.jpg";

const incompleteParent = {
  id: "fixture-user",
  display_name: "Ada",
  role: "pet_parent",
  active_mode: "pet_parent",
  role_chosen_at: "2026-01-01T00:00:00.000Z",
  location: "",
  is_public: false,
  avatar_url: null,
  details: {},
  languages: [],
  bio: "",
} as unknown as ProfileRow;

const completeFriend = {
  id: "fixture-user",
  display_name: "Ada",
  role: "pet_friend",
  active_mode: "pet_friend",
  role_chosen_at: "2026-01-01T00:00:00.000Z",
  location: "Tallinn",
  public_location: "Tallinn",
  city: "Tallinn",
  country: "Estonia",
  is_public: false,
  avatar_url: PHOTO,
  bio: "",
  languages: [],
  details: {
    pet_care_preferences: {
      experience_level: "experienced",
      pet_types_willing_to_care_for: ["dog"],
      available_care_types: ["Daycare"],
    },
  },
} as unknown as ProfileRow;

const incompleteStrength: ProfileCompleteness = {
  percent: 42,
  completedCount: 5,
  totalCount: 12,
  marketplaceReady: false,
  marketplaceMinimumEligible: false,
  items: [],
  missing: [],
};

const strengthBase: ProfileCompleteness = {
  percent: 68,
  completedCount: 8,
  totalCount: 12,
  marketplaceReady: false,
  marketplaceMinimumEligible: false,
  items: [],
  missing: [],
};

const privatePet: EssentialPetFields[] = [
  {
    name: "Lumi",
    species: "dog",
    age: "adult",
    size: "under_5_kg",
    careServices: 1,
    hasPhoto: true,
    isPublic: false,
    isActive: true,
  },
];

const QUICK_SPECIES = ["dog", "cat", "rabbit", "bird", "other"] as const;

export function OnboardingFixturePreview() {
  const { t, locale, setLocale } = useLanguage();
  const path = t.onboarding.path;
  const quick = t.onboarding.quick;
  const speciesOptions = toProfileLabeledChipOptions(
    QUICK_SPECIES.map((value) => ({
      value,
      label: PET_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? value,
    })),
    locale,
  );
  const sizeSelectOptions = toProfileLabeledChipOptions(PET_WEIGHT_CATEGORY_OPTIONS, locale);
  const petTypeOptions = toProfileLabeledChipOptions(PET_TYPE_OPTIONS, locale);
  const careOptions = CANONICAL_CARE_TYPE_OPTIONS.map((value) => ({
    value,
    label: localizeCareTypeLabel(value, locale, t.bookings.careTypes) ?? value,
  }));
  const home = t.dashboardHome;
  const fields = t.profileCompleteness;
  const completeStrength: ProfileCompleteness = {
    ...strengthBase,
    missing: [
      { id: "bio", label: fields.bio, done: false, href: "/profile/edit" },
      { id: "languages", label: fields.languages, done: false, href: "/profile/edit" },
      { id: "pet_sizes", label: fields.pet_sizes, done: false, href: "/profile/edit" },
      { id: "availability", label: fields.availability, done: false, href: "/profile/edit" },
      { id: "service_area", label: fields.service_area, done: false, href: "/profile/edit" },
      { id: "care_preference_toggles", label: fields.care_preference_toggles, done: false, href: "/profile/edit" },
    ],
  };

  return (
    <main className="bg-[#F8F6F1] pb-16">
      <div className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        Fixture preview only. These screens use sample data and do not read or write an account.
        <div className="mt-2 flex gap-2">
          <button type="button" className="underline" onClick={() => setLocale("en")}>English</button>
          <button type="button" className="underline" onClick={() => setLocale("et")}>Eesti</button>
          <span>{locale.toUpperCase()}</span>
        </div>
      </div>

      <section id="role" className="mx-auto w-full max-w-5xl px-4 py-8">
        <Logo className="mb-6 h-10 w-auto" />
        <div className="card-elevated overflow-hidden rounded-3xl">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(280px,42%)] lg:items-stretch">
            <div className="order-2 space-y-6 p-6 sm:p-8 lg:order-1">
              <p className="text-sm font-semibold uppercase tracking-wider text-brand-teal">{t.onboarding.role.eyebrow}</p>
              <h1 className="font-heading mt-2 text-2xl font-semibold text-foreground sm:text-3xl">{t.onboarding.role.title}</h1>
              <p className="mt-2 text-sm text-muted">{t.onboarding.role.subtitle}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-black/5 bg-surface p-4">
                  <span className="font-heading text-sm font-semibold text-foreground">{t.roles.petParent.label}</span>
                  <p className="mt-1 text-xs text-muted">{t.onboarding.role.petParentDescription}</p>
                </div>
                <div className="rounded-2xl border border-black/5 bg-surface p-4">
                  <span className="font-heading text-sm font-semibold text-foreground">{t.roles.petFriend.label}</span>
                  <p className="mt-1 text-xs text-muted">{t.onboarding.role.petFriendDescription}</p>
                </div>
              </div>
              <Button type="button">{t.onboarding.role.continue}</Button>
            </div>
            <div className="relative order-1 p-4 pb-0 sm:p-5 sm:pb-0 lg:order-2 lg:p-0">
              <RoleOnboardingIllustration />
            </div>
          </div>
        </div>
      </section>

      <section id="photos-parent" className="mx-auto w-full max-w-2xl px-4 py-8">
        <Logo className="mb-6 h-10 w-auto" />
        <p className="text-sm text-foreground/70">{t.onboarding.photos.notVisible}</p>
        <h1 className="mt-2 text-2xl font-semibold">{t.onboarding.photos.parentTitle}</h1>
        <p className="mt-2 text-sm text-foreground/80">{t.onboarding.photos.parentSubtitle}</p>
        <div className="mt-6 space-y-5 rounded-2xl border border-foreground/10 bg-white p-4">
          <div>
            <p className="text-sm font-medium">{t.onboarding.photos.profilePhoto}</p>
            <ProfileAvatarUpload
              userId="fixture-user"
              displayName="Ada"
              email="ada@example.com"
              avatarUrl={null}
              onAvatarUpdated={() => undefined}
            />
          </div>
          <label className="block text-sm font-medium" htmlFor="fixture-pet-name">
            {t.onboarding.photos.petName}
            <input id="fixture-pet-name" className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2" defaultValue="" readOnly />
          </label>
          <div>
            <p className="text-sm font-medium">{t.onboarding.photos.petPhoto}</p>
            <PetPhotoUpload uploadBeforePetId onUploadPhoto={async () => undefined} />
            <p className="mt-2 text-sm text-foreground/70">{t.onboarding.photos.photoRequired}</p>
          </div>
        </div>
        <Button className="mt-6" disabled>{t.onboarding.photos.continue}</Button>
      </section>

      <section id="photos-friend" className="mx-auto w-full max-w-2xl px-4 py-8">
        <Logo className="mb-6 h-10 w-auto" />
        <p className="text-sm text-foreground/70">{t.onboarding.photos.notVisible}</p>
        <h1 className="mt-2 text-2xl font-semibold">{t.onboarding.photos.friendTitle}</h1>
        <p className="mt-2 text-sm text-foreground/80">{t.onboarding.photos.friendSubtitle}</p>
        <div className="mt-6 space-y-5 rounded-2xl border border-foreground/10 bg-white p-4">
          <div>
            <p className="text-sm font-medium">{t.onboarding.photos.profilePhoto}</p>
            <ProfileAvatarUpload
              userId="fixture-user"
              displayName="Ada"
              email="ada@example.com"
              avatarUrl={null}
              onAvatarUpdated={() => undefined}
            />
          </div>
        </div>
        <Button className="mt-6" disabled>{t.onboarding.photos.continue}</Button>
      </section>

      <section id="choice" className="mx-auto w-full max-w-3xl px-4 py-8">
        <Logo className="mb-6 h-10 w-auto" />
        <h1 className="text-2xl font-semibold sm:text-3xl">{path.title}</h1>
        <p className="mt-2 text-sm text-foreground/80 sm:text-base">{path.subtitle}</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <article className="rounded-2xl border border-foreground/10 bg-white p-4 sm:p-5">
            <h2 className="text-lg font-semibold">{path.quickTitle}</h2>
            <p className="mt-2 text-sm text-foreground/80">{path.quickBody}</p>
            <Button className="mt-4 w-full">{path.continueQuick}</Button>
          </article>
          <article className="rounded-2xl border border-foreground/10 bg-white p-4 sm:p-5">
            <h2 className="text-lg font-semibold">{path.exploreTitle}</h2>
            <p className="mt-2 text-sm text-foreground/80">{path.exploreBody}</p>
            <Button className="mt-4 w-full" variant="secondary">{path.continueExplore}</Button>
          </article>
        </div>
      </section>

      <FixtureScreen id="parent-1" kicker="Pet Parent" title={quick.screen1Title} note={quick.notVisible}>
        <ScreenOne copy={quick} name="Ada" />
      </FixtureScreen>
      <FixtureScreen id="parent-2" kicker="Pet Parent" title={quick.screen2Title} note={quick.notVisible}>
        <ParentScreenTwo copy={quick} speciesOptions={speciesOptions} sizeOptions={sizeSelectOptions} careOptions={careOptions} />
      </FixtureScreen>
      <FixtureScreen id="friend-1" kicker="Pet Friend" title={quick.screen1Title} note={quick.notVisible}>
        <ScreenOne copy={quick} name="Ada" />
      </FixtureScreen>
      <FixtureScreen id="friend-2" kicker="Pet Friend" title={quick.friendScreen2Title} note={quick.notVisible}>
        <FriendScreenTwo copy={quick} petTypeOptions={petTypeOptions} careOptions={careOptions} />
      </FixtureScreen>

      <section id="dashboard-before" className="mx-auto w-full max-w-3xl px-4 py-8">
        <p className="text-sm text-foreground/70">{home.pageTitle}</p>
        <h2 className="text-2xl font-semibold">{home.essentialSetupTitle}</h2>
        <div className="mt-4">
          <EssentialSetupCard
            profile={incompleteParent}
            userId="fixture-user"
            completeness={incompleteStrength}
            pets={[]}
            enabled
          />
        </div>
      </section>

      <section id="dashboard-after" className="mx-auto w-full max-w-3xl px-4 py-8">
        <p className="text-sm text-foreground/70">{home.pageTitle}</p>
        <h2 className="text-2xl font-semibold">{home.essentialSetupOptional}</h2>
        <div className="mt-4">
          <EssentialSetupCard
            profile={completeFriend}
            userId="fixture-user"
            completeness={completeStrength}
            pets={privatePet}
            enabled
          />
        </div>
      </section>
    </main>
  );
}

function FixtureScreen({
  id,
  kicker,
  title,
  note,
  children,
}: {
  id: string;
  kicker: string;
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  const quick = useLanguage().t.onboarding.quick;
  return (
    <section id={id} className="mx-auto w-full max-w-2xl px-4 py-8">
      <Logo className="mb-6 h-10 w-auto" />
      <p className="text-xs font-semibold uppercase tracking-wide text-foreground/60">{kicker}</p>
      <p className="mt-2 text-sm text-foreground/70">{note}</p>
      <h1 className="mt-2 text-2xl font-semibold">{title}</h1>
      {children}
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Button>{id.endsWith("1") ? quick.next : quick.save}</Button>
        <Button variant="ghost">{quick.finishLater}</Button>
      </div>
    </section>
  );
}

function ScreenOne({
  copy,
  name,
}: {
  copy: {
    name: string;
    location: string;
  };
  name: string;
}) {
  return (
    <div className="mt-6 space-y-5 rounded-2xl border border-foreground/10 bg-white p-4">
      <label className="block text-sm font-medium" htmlFor={`${name}-quick-name`}>
        {copy.name}
        <input id={`${name}-quick-name`} className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2" defaultValue={name} readOnly />
      </label>
      <label className="block text-sm font-medium">
        {copy.location}
        <input className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2" defaultValue="Tallinn, Estonia" readOnly />
      </label>
    </div>
  );
}

function ParentScreenTwo({
  copy,
  speciesOptions,
  sizeOptions,
  careOptions,
}: {
  copy: {
    species: string;
    age: string;
    size: string;
    care: string;
    ages: { young: string; adult: string; senior: string };
  };
  speciesOptions: { value: string; label: string }[];
  sizeOptions: { value: string; label: string }[];
  careOptions: { value: string; label: string }[];
}) {
  return (
    <div className="mt-6 space-y-5 rounded-2xl border border-foreground/10 bg-white p-4">
      <FakeSelect
        label={copy.species}
        value={speciesOptions.find((option) => option.value === "dog")?.label ?? "Dog"}
        options={speciesOptions.map((option) => option.label)}
      />
      <FakeSelect label={copy.age} value={copy.ages.adult} options={[copy.ages.young, copy.ages.adult, copy.ages.senior]} />
      <FakeSelect
        label={copy.size}
        value={sizeOptions.find((option) => option.value === "under_5_kg")?.label ?? "Tiny / Under 5 kg"}
        options={sizeOptions.map((option) => option.label)}
      />
      <fieldset>
        <legend className="text-sm font-medium">{copy.care}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {careOptions.map((option) => (
            <span key={option.value} className={`rounded-full border px-3 py-1 text-sm ${option.value === "Daycare" ? "border-brand-teal bg-brand-teal text-white" : "border-foreground/15"}`}>
              {option.label}
            </span>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function FriendScreenTwo({
  copy,
  petTypeOptions,
  careOptions,
}: {
  copy: { petTypes: string; services: string; experience: string };
  petTypeOptions: { value: string; label: string }[];
  careOptions: { value: string; label: string }[];
}) {
  return (
    <div className="mt-6 space-y-5 rounded-2xl border border-foreground/10 bg-white p-4">
      <fieldset>
        <legend className="text-sm font-medium">{copy.petTypes}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {petTypeOptions.map((option) => (
            <span key={option.value} className={`rounded-full border px-3 py-1 text-sm ${option.value === "dog" ? "border-brand-teal bg-brand-teal text-white" : "border-foreground/15"}`}>
              {option.label}
            </span>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-medium">{copy.services}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {careOptions.map((option) => (
            <span key={option.value} className={`rounded-full border px-3 py-1 text-sm ${option.value === "Daycare" ? "border-brand-teal bg-brand-teal text-white" : "border-foreground/15"}`}>
              {option.label}
            </span>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm font-medium">
        {copy.experience}
        <select className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2" defaultValue="experienced">
          {experienceLevelOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

function FakeSelect({ label, value, options }: { label: string; value: string; options: string[] }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <select className="mt-1 w-full rounded-xl border border-foreground/15 px-3 py-2" defaultValue={value}>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}
