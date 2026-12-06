"use client";

import { useAuth } from "@/context/AuthContext";
import { useProfile } from "@/context/ProfileContext";
import { initialOnboardingHoldPath } from "@/lib/auth-routing";
import { isSimplifiedOnboardingEnabled } from "@/lib/simplified-onboarding";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

/** Sends initial onboarding back to role or photos before dashboard or marketplace. */
export function InitialOnboardingRedirect() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { profile, loading: profileLoading } = useProfile();

  useEffect(() => {
    if (authLoading || profileLoading || !user || !profile) return;
    if (!isSimplifiedOnboardingEnabled()) return;
    const next = initialOnboardingHoldPath(pathname, profile);
    if (next && next !== pathname) router.replace(next);
  }, [authLoading, profileLoading, user, profile, pathname, router]);

  return null;
}
