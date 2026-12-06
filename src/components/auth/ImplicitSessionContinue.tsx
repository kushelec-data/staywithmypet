"use client";

import { useLanguage } from "@/context/LanguageContext";
import { parseAuthHash } from "@/lib/auth-recovery";
import { resolveLoginReturnPath } from "@/lib/auth-routing";
import { createClient } from "@/lib/supabase";
import { useEffect, useMemo, useRef } from "react";

/**
 * Applies an email-confirmation session from the URL fragment, then leaves
 * this page. The fragment is removed before any network call and is never rendered.
 */
export function ImplicitSessionContinue() {
  const { t } = useLanguage();
  const supabase = useMemo(() => createClient(), []);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const hashParams = parseAuthHash(window.location.hash);
    const accessToken = hashParams.access_token;
    const refreshToken = hashParams.refresh_token;
    const hashType = hashParams.type ?? null;
    const next = new URLSearchParams(window.location.search).get("next");
    window.history.replaceState(null, "", window.location.pathname);

    async function continueSession() {
      if (!accessToken || !refreshToken) {
        window.location.replace("/login?error=auth");
        return;
      }

      const { error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

      if (error) {
        window.location.replace("/login?error=auth");
        return;
      }

      if (hashType === "recovery") {
        window.location.replace("/reset-password");
        return;
      }

      const safeNext = resolveLoginReturnPath(next);
      const destination =
        safeNext && safeNext !== "/reset-password" && !safeNext.startsWith("/reset-password?")
          ? safeNext
          : "/dashboard";
      window.location.replace(destination);
    }

    void continueSession();
  }, [supabase]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-16">
      <p className="text-sm text-muted">{t.auth.pleaseWait}</p>
    </div>
  );
}
