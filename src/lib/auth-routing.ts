import { canUseMembershipFeaturesForMode } from "@/lib/membership";
import type { ProfileRow } from "@/lib/profile-utils";
import { isProfileIncomplete, needsRoleOnboarding } from "@/lib/profile-utils";
import {
  isSimplifiedOnboardingEnabled,
  needsMandatoryPhotoGate,
  needsOnboardingChoice,
  ONBOARDING_PATH,
  PHOTOS_ONBOARDING_PATH,
  QUICK_SETUP_PATH,
} from "@/lib/simplified-onboarding";

export const ROLE_ONBOARDING_PATH = "/onboarding/role";
export const DASHBOARD_PATH = "/dashboard";
export const MEMBERSHIP_PATH = "/membership";
export const PROFILE_SETUP_PATH = "/profile/setup";

const INITIAL_ONBOARDING_APP_PREFIXES = [
  "/dashboard",
  "/find-care",
  "/find-pets",
  "/matches",
  "/messages",
  "/requests",
  "/saved",
  "/pets",
  "/bookings",
  "/gallery",
  "/profile",
  "/preferences",
] as const;

function pathMatches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isAuthExemptPath(pathname: string): boolean {
  return (
    pathMatches(pathname, "/login") ||
    pathMatches(pathname, "/signup") ||
    pathMatches(pathname, "/forgot-password") ||
    pathMatches(pathname, "/reset-password") ||
    pathMatches(pathname, "/auth")
  );
}

function isMarketplaceOrAccountPath(pathname: string): boolean {
  return INITIAL_ONBOARDING_APP_PREFIXES.some((prefix) => pathMatches(pathname, prefix));
}

function isLaterOnboardingPath(pathname: string): boolean {
  return pathMatches(pathname, ONBOARDING_PATH) || pathMatches(pathname, QUICK_SETUP_PATH);
}

/**
 * Blocks dashboard and marketplace during initial onboarding.
 * Returns null for existing confirmed customers and for anyone outside the new photo gate.
 */
export function initialOnboardingHoldPath(
  pathname: string,
  profile: ProfileRow | null,
  enabled: boolean = isSimplifiedOnboardingEnabled(),
): string | null {
  if (!enabled || !profile || isAuthExemptPath(pathname)) return null;

  if (needsRoleOnboarding(profile)) {
    if (pathMatches(pathname, ROLE_ONBOARDING_PATH)) return null;
    return isMarketplaceOrAccountPath(pathname) ? ROLE_ONBOARDING_PATH : null;
  }

  if (needsMandatoryPhotoGate(profile)) {
    if (pathMatches(pathname, PHOTOS_ONBOARDING_PATH) || pathMatches(pathname, ROLE_ONBOARDING_PATH)) {
      return null;
    }
    if (isMarketplaceOrAccountPath(pathname) || isLaterOnboardingPath(pathname)) {
      return PHOTOS_ONBOARDING_PATH;
    }
    return null;
  }

  if (needsOnboardingChoice(profile)) {
    if (
      pathMatches(pathname, ONBOARDING_PATH) ||
      pathMatches(pathname, QUICK_SETUP_PATH) ||
      pathMatches(pathname, PHOTOS_ONBOARDING_PATH) ||
      pathMatches(pathname, ROLE_ONBOARDING_PATH)
    ) {
      return null;
    }
    return isMarketplaceOrAccountPath(pathname) ? ONBOARDING_PATH : null;
  }

  return null;
}

/** Where an existing session should land from signup, pricing, or login guards. */
export function resolveAuthenticatedSessionPath(profile: ProfileRow | null): string {
  if (needsRoleOnboarding(profile)) {
    return ROLE_ONBOARDING_PATH;
  }
  if (!profile || !canUseMembershipFeaturesForMode(profile.memberships, profile.active_mode)) {
    return MEMBERSHIP_PATH;
  }
  return DASHBOARD_PATH;
}

export function resolvePostAuthPath(profile: ProfileRow | null): string {
  if (needsRoleOnboarding(profile)) {
    return ROLE_ONBOARDING_PATH;
  }
  if (isSimplifiedOnboardingEnabled()) {
    if (profile && needsMandatoryPhotoGate(profile)) return PHOTOS_ONBOARDING_PATH;
    if (profile && needsOnboardingChoice(profile)) return ONBOARDING_PATH;
    return DASHBOARD_PATH;
  }
  if (profile && isProfileIncomplete(profile)) {
    return PROFILE_SETUP_PATH;
  }
  return DASHBOARD_PATH;
}

/** Safe internal path from ?next= query (login redirect). */
export function resolveLoginReturnPath(nextParam: string | null): string | null {
  if (!nextParam) return null;
  const decoded = decodeURIComponent(nextParam).trim();
  if (!decoded.startsWith("/") || decoded.startsWith("//")) return null;
  if (decoded === "/") return null;
  return decoded;
}

export function resolvePostLoginPath(
  profile: ProfileRow | null,
  nextParam: string | null,
): string {
  if (needsRoleOnboarding(profile)) {
    return ROLE_ONBOARDING_PATH;
  }
  if (isSimplifiedOnboardingEnabled()) {
    if (profile && needsMandatoryPhotoGate(profile)) return PHOTOS_ONBOARDING_PATH;
    if (profile && needsOnboardingChoice(profile)) return ONBOARDING_PATH;
    const returnPathWhenEnabled = resolveLoginReturnPath(nextParam);
    return returnPathWhenEnabled ?? DASHBOARD_PATH;
  }
  if (profile && isProfileIncomplete(profile)) {
    return PROFILE_SETUP_PATH;
  }
  const returnPath = resolveLoginReturnPath(nextParam);
  if (returnPath) {
    return returnPath;
  }
  return DASHBOARD_PATH;
}
