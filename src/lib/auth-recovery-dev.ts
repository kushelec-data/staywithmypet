import type { EmailOtpType } from "@supabase/supabase-js";

const SENSITIVE_AUTH_PARAMS = new Set([
  "code",
  "token",
  "token_hash",
  "access_token",
  "refresh_token",
  "provider_token",
  "id_token",
]);

export type RecoveryUrlDebug = {
  href: string;
  pathname: string;
  query: Record<string, string | null>;
  recoveryType: string | null;
  hasCode: boolean;
  hasTokenHash: boolean;
  hasHashAccessToken: boolean;
  hasHashRefreshToken: boolean;
};

/** Debug views and logs may show that a token exists, never the token itself. */
export function redactAuthDebugHref(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return "[redacted]";
  }
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (SENSITIVE_AUTH_PARAMS.has(key)) url.searchParams.set(key, "redacted");
  }
  return url.toString();
}

export function isRecoveryDebugEnabled(): boolean {
  return process.env.NODE_ENV !== "production";
}

export function captureRecoveryUrlDebug(): RecoveryUrlDebug | null {
  if (typeof window === "undefined") return null;

  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));
  const query: Record<string, string | null> = {};
  for (const [key, value] of url.searchParams.entries()) {
    query[key] = SENSITIVE_AUTH_PARAMS.has(key) ? "redacted" : value;
  }

  return {
    href: redactAuthDebugHref(url.href),
    pathname: url.pathname,
    query,
    recoveryType: query.type ?? hashParams.get("type"),
    hasCode: Boolean(url.searchParams.get("code")),
    hasTokenHash: Boolean(url.searchParams.get("token_hash")),
    hasHashAccessToken: Boolean(hashParams.get("access_token")),
    hasHashRefreshToken: Boolean(hashParams.get("refresh_token")),
  };
}

export function logRecoveryUrlDebug(context: string, extra?: Record<string, unknown>): void {
  if (!isRecoveryDebugEnabled()) return;
  const snapshot = captureRecoveryUrlDebug();
  console.info(`[auth:recovery:${context}]`, { ...snapshot, ...extra });
}

export function logRecoveryExchangeDev(
  context: string,
  result: { error: string | null; method: "verifyOtp" | "exchangeCodeForSession" | "setSession" },
): void {
  if (!isRecoveryDebugEnabled()) return;
  console.info(`[auth:recovery:${context}]`, result);
}

export function recoveryTypeFromQuery(type: string | null): EmailOtpType | null {
  if (
    type === "recovery" ||
    type === "signup" ||
    type === "invite" ||
    type === "magiclink" ||
    type === "email_change" ||
    type === "email"
  ) {
    return type;
  }
  return null;
}
