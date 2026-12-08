import {
  confirmExchangeErrorPath,
  emailConfirmationLoginPath,
  implicitConfirmBootstrapHtml,
} from "@/lib/auth-implicit-confirm";
import { isRecoveryConfirmType } from "@/lib/auth-confirm-redirect";
import { logRecoveryExchangeDev, recoveryTypeFromQuery } from "@/lib/auth-recovery-dev";
import { ensureOAuthProfile, waitForAuthUser } from "@/lib/auth-callback";
import { resolveConfirmRedirectPath } from "@/lib/auth-confirm-redirect";
import { createRouteHandlerClient } from "@/lib/supabase/route-handler";
import type { EmailOtpType, SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const token_hash = url.searchParams.get("token_hash");
  const typeRaw = url.searchParams.get("type");
  const code = url.searchParams.get("code");
  const requestedNext = url.searchParams.get("next");

  if (process.env.NODE_ENV !== "production") {
    console.info("[auth:confirm] request", {
      hasCode: Boolean(code),
      hasTokenHash: Boolean(token_hash),
      type: typeRaw,
      next: requestedNext,
      pathname: url.pathname,
    });
  }

  const { supabase, redirectTo } = createRouteHandlerClient(request);

  if (token_hash && typeRaw) {
    const type = recoveryTypeFromQuery(typeRaw) ?? (typeRaw as EmailOtpType);
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash,
    });

    logRecoveryExchangeDev("verifyOtp", {
      method: "verifyOtp",
      error: error?.message ?? null,
    });

    if (error) {
      return redirectTo(confirmExchangeErrorPath(typeRaw, requestedNext, error.message));
    }

    return finishConfirm(supabase, redirectTo, typeRaw, requestedNext);
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    logRecoveryExchangeDev("exchangeCodeForSession", {
      method: "exchangeCodeForSession",
      error: error?.message ?? null,
    });

    if (error) {
      return redirectTo(confirmExchangeErrorPath(typeRaw, requestedNext, error.message));
    }

    return finishConfirm(supabase, redirectTo, typeRaw, requestedNext);
  }

  return new NextResponse(implicitConfirmBootstrapHtml(), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function finishConfirm(
  supabase: SupabaseClient,
  redirectTo: (path: string) => NextResponse,
  confirmType: string | null,
  requestedNext: string | null,
) {
  const user = await waitForAuthUser(supabase);

  if (!user) {
    if (isRecoveryConfirmType(confirmType)) {
      return redirectTo("/login?error=auth");
    }
    return redirectTo(
      emailConfirmationLoginPath({
        type: confirmType,
        confirmationSucceeded: true,
      }) ?? "/login?error=auth",
    );
  }

  if (confirmType === "recovery") {
    return redirectTo(resolveConfirmRedirectPath(null, requestedNext, confirmType));
  }

  const { profile } = await ensureOAuthProfile(supabase, user);

  if (profile && profile.id !== user.id) {
    return redirectTo("/login?error=profile_session");
  }

  return redirectTo(resolveConfirmRedirectPath(profile, requestedNext, confirmType));
}
