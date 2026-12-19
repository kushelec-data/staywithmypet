"use client";

import { implicitConfirmRedirectHref } from "@/lib/auth-implicit-confirm";
import { useEffect } from "react";

const HANDLED_PATHS = new Set(["/auth/confirm", "/auth/session", "/reset-password"]);

/**
 * Recovers confirmation sessions that land on the homepage because Supabase
 * fell back to the Site URL. Fragments are invisible to middleware.
 */
export function AuthHashRecovery() {
  useEffect(() => {
    const { pathname, href, hash } = window.location;
    if (HANDLED_PATHS.has(pathname)) return;

    const hasSessionHash = hash.includes("access_token=") && hash.includes("refresh_token=");
    const hasErrorHash = hash.includes("error=") || hash.includes("error_code=");
    if (!hasSessionHash && !hasErrorHash) return;

    const next = implicitConfirmRedirectHref(href, hash);
    const current = `${pathname}${window.location.search}${hash}`;
    if (next !== current) {
      window.location.replace(next);
    }
  }, []);

  return null;
}
