"use client";

import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useProfile } from "@/context/ProfileContext";
import { DASHBOARD_PATH, ROLE_ONBOARDING_PATH } from "@/lib/auth-routing";
import { STATUS_ALERT_ERROR_CLASS } from "@/lib/status-colors";
import {
  isSimplifiedOnboardingEnabled,
  needsMandatoryPhotoGate,
  PHOTOS_ONBOARDING_PATH,
  QUICK_SETUP_PATH,
  readSimplifiedOnboarding,
} from "@/lib/simplified-onboarding";
import {
  assertMandatoryPhotosStored,
  MandatoryPhotoGateError,
  saveOnboardingChoice,
} from "@/lib/simplified-onboarding-save";
import { needsRoleOnboarding } from "@/lib/profile-utils";
import { createClient } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

export function OnboardingPathContent() {
  const router = useRouter();
  const { t } = useLanguage();
  const { user, loading: authLoading } = useAuth();
  const { profile, loading: profileLoading, setProfileRow } = useProfile();
  const supabase = useMemo(() => createClient(), []);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"explore" | "quick" | null>(null);
  const copy = t.onboarding.path;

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
      return;
    }
    if (needsMandatoryPhotoGate(profile)) {
      router.replace(PHOTOS_ONBOARDING_PATH);
    }
  }, [authLoading, profileLoading, user, profile, router]);

  useEffect(() => {
    if (!profile || !isSimplifiedOnboardingEnabled()) return;
    if (readSimplifiedOnboarding(profile.details).photoGate !== true) return;
    if (needsMandatoryPhotoGate(profile)) return;
    let cancelled = false;
    void assertMandatoryPhotosStored(supabase, profile).catch(() => {
      if (!cancelled) router.replace(PHOTOS_ONBOARDING_PATH);
    });
    return () => {
      cancelled = true;
    };
  }, [profile, router, supabase]);

  async function choose(choice: "explore" | "quick") {
    if (!profile || pending) return;
    setPending(choice);
    setError(null);
    try {
      const saved = await saveOnboardingChoice(supabase, profile, choice);
      setProfileRow(saved);
      router.push(choice === "quick" ? QUICK_SETUP_PATH : DASHBOARD_PATH);
    } catch (err) {
      setError(
        err instanceof MandatoryPhotoGateError
          ? t.onboarding.photos.photoRequired
          : err instanceof Error
            ? err.message
            : copy.title,
      );
      if (err instanceof MandatoryPhotoGateError) router.replace(PHOTOS_ONBOARDING_PATH);
      setPending(null);
    }
  }

  if (
    authLoading ||
    profileLoading ||
    !profile ||
    needsRoleOnboarding(profile) ||
    needsMandatoryPhotoGate(profile)
  ) {
    return null;
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6 flex justify-center">
        <Logo className="h-10 w-auto" />
      </div>
      <h1 className="text-2xl font-semibold text-foreground sm:text-3xl">{copy.title}</h1>
      <p className="mt-2 text-sm text-foreground/80 sm:text-base">{copy.subtitle}</p>
      {error ? <p className={`${STATUS_ALERT_ERROR_CLASS} mt-4`}>{error}</p> : null}
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <section className="rounded-2xl border border-foreground/10 p-4 sm:p-5">
          <h2 className="text-lg font-semibold">{copy.quickTitle}</h2>
          <p className="mt-2 text-sm text-foreground/80">{copy.quickBody}</p>
          <Button className="mt-4 w-full" disabled={pending !== null} onClick={() => void choose("quick")}>
            {copy.continueQuick}
          </Button>
        </section>
        <section className="rounded-2xl border border-foreground/10 p-4 sm:p-5">
          <h2 className="text-lg font-semibold">{copy.exploreTitle}</h2>
          <p className="mt-2 text-sm text-foreground/80">{copy.exploreBody}</p>
          <Button className="mt-4 w-full" variant="secondary" disabled={pending !== null} onClick={() => void choose("explore")}>
            {copy.continueExplore}
          </Button>
        </section>
      </div>
    </div>
  );
}
