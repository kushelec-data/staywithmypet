import { PASSWORD_RESET_PATH } from "@/lib/auth-recovery";
import { resolveLoginReturnPath } from "@/lib/auth-routing";

export const MISSING_RECOVERY_TOKEN_MESSAGE = "Missing recovery token.";

const SIGNUP_HASH_TYPES = new Set(["signup", "email", "invite", "magiclink"]);

/** Login page query after a confirmation that succeeded without a browser session. */
export const EMAIL_CONFIRMED_LOGIN_PATH = "/login?verified=email";

/** Login page query when an email confirmation did not succeed. */
export const EMAIL_CONFIRM_FAILED_LOGIN_PATH = "/login?error=confirm";

export function isEmailConfirmationType(type: string | null | undefined): boolean {
  return SIGNUP_HASH_TYPES.has((type ?? "").trim().toLowerCase());
}

function pkceSessionLost(errorCode?: string | null, errorDescription?: string | null): boolean {
  const code = (errorCode ?? "").trim().toLowerCase();
  const description = (errorDescription ?? "").toLowerCase();
  return (
    code === "flow_state_not_found" ||
    code === "flow_state_expired" ||
    description.includes("code verifier") ||
    description.includes("flow state")
  );
}

/**
 * Where an email confirmation lands when this browser has no session.
 * Success requires a completed verify/exchange, or a PKCE flow-state error that
 * Supabase returns only after the address is already confirmed.
 * `type=signup` by itself is not confirmation success.
 * Returns null when the return is not an email confirmation.
 */
export function emailConfirmationLoginPath(input: {
  type?: string | null;
  errorCode?: string | null;
  errorDescription?: string | null;
  confirmationSucceeded?: boolean;
}): string | null {
  if (input.confirmationSucceeded || pkceSessionLost(input.errorCode, input.errorDescription)) {
    return EMAIL_CONFIRMED_LOGIN_PATH;
  }
  if (!isEmailConfirmationType(input.type)) return null;
  return EMAIL_CONFIRM_FAILED_LOGIN_PATH;
}

function isPasswordResetNext(nextParam: string | null): boolean {
  const next = resolveLoginReturnPath(nextParam);
  return next === PASSWORD_RESET_PATH || Boolean(next?.startsWith(`${PASSWORD_RESET_PATH}?`));
}

/**
 * Where a browser should go after a Supabase email link.
 * Session tokens arrive in the URL fragment, which a server redirect cannot read.
 * Signup fragments must not be sent to the password-reset page.
 */
export function implicitConfirmClientTarget(input: {
  type: string | null;
  next: string | null;
  hasAccessToken: boolean;
  hasRefreshToken: boolean;
  errorCode?: string | null;
  errorDescription?: string | null;
}): { path: string; keepHash: boolean } {
  const hasSession = input.hasAccessToken && input.hasRefreshToken;
  const signupType = input.type != null && SIGNUP_HASH_TYPES.has(input.type);
  const recovery = input.type === "recovery" || (isPasswordResetNext(input.next) && !signupType);

  if (hasSession && recovery) {
    return { path: PASSWORD_RESET_PATH, keepHash: true };
  }

  if (hasSession) {
    const next = resolveLoginReturnPath(input.next);
    const search =
      next && !isPasswordResetNext(next) ? `?next=${encodeURIComponent(next)}` : "";
    return { path: `/auth/session${search}`, keepHash: true };
  }

  if (recovery) {
    return {
      path: `${PASSWORD_RESET_PATH}?recovery_error=${encodeURIComponent(MISSING_RECOVERY_TOKEN_MESSAGE)}`,
      keepHash: false,
    };
  }

  return {
    path:
      emailConfirmationLoginPath({
        type: input.type,
        errorCode: input.errorCode,
        errorDescription: input.errorDescription,
      }) ?? "/login?error=auth",
    keepHash: false,
  };
}

/** Failed code or token_hash exchange. Signup failures stay off the reset page. */
export function confirmExchangeErrorPath(
  confirmType: string | null,
  requestedNext: string | null,
  message: string,
): string {
  const target = implicitConfirmClientTarget({
    type: confirmType,
    next: requestedNext,
    hasAccessToken: false,
    hasRefreshToken: false,
  });
  if (target.path.startsWith(PASSWORD_RESET_PATH)) {
    return `${PASSWORD_RESET_PATH}?recovery_error=${encodeURIComponent(message)}`;
  }
  return (
    emailConfirmationLoginPath({
      type: confirmType,
      errorDescription: message,
    }) ?? "/login?error=auth"
  );
}

/**
 * Fragment from the full URL, including the leading "#".
 * Prefer the href slice: `location.hash` can be empty while the fragment is
 * still on `href`, and the slice keeps the original encoding for the next navigation.
 */
export function fragmentFromHref(href: string, hashProperty = ""): string {
  const marker = href.indexOf("#");
  const fromHref = marker >= 0 ? href.slice(marker) : "";
  if (fromHref.length > 1) return fromHref;
  if (hashProperty.length > 1) return hashProperty.startsWith("#") ? hashProperty : `#${hashProperty}`;
  return "";
}

/** Where the confirm bootstrap should send the browser. Token values stay in the fragment only. */
export function implicitConfirmRedirectHref(href: string, hashProperty = ""): string {
  const absolute = href.includes("://") ? href : `http://localhost${href.startsWith("/") ? href : `/${href}`}`;
  const url = new URL(absolute);
  const fragment = fragmentFromHref(href, hashProperty);
  const raw = fragment.startsWith("#") ? fragment.slice(1) : fragment;
  const hashParams = new URLSearchParams(raw);
  const type = hashParams.get("type") || url.searchParams.get("type");
  const target = implicitConfirmClientTarget({
    type,
    next: url.searchParams.get("next"),
    hasAccessToken: Boolean(hashParams.get("access_token")),
    hasRefreshToken: Boolean(hashParams.get("refresh_token")),
    errorCode: url.searchParams.get("error_code"),
    errorDescription: url.searchParams.get("error_description") || hashParams.get("error_description"),
  });
  if (target.keepHash && fragment.length > 1) return `${target.path}${fragment}`;
  return target.path;
}

/**
 * Same-document bootstrap. The fragment is still on this URL because the
 * response is not an HTTP redirect. The script never writes token values.
 */
export function implicitConfirmBootstrapHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<title>Confirming…</title>
</head>
<body>
<p>Please wait…</p>
<script>
(function () {
  var href = String(location.href || "");
  var fromHref = href.indexOf("#") >= 0 ? href.slice(href.indexOf("#")) : "";
  var hash = fromHref.length > 1 ? fromHref : String(location.hash || "");
  var raw = hash.charAt(0) === "#" ? hash.slice(1) : hash;
  var hashParams = new URLSearchParams(raw);
  var search = new URLSearchParams(location.search);
  var type = hashParams.get("type") || search.get("type");
  var errorCode = (search.get("error_code") || "").toLowerCase();
  var errorDescription = (search.get("error_description") || hashParams.get("error_description") || "").toLowerCase();
  var hasTokens = Boolean(hashParams.get("access_token") && hashParams.get("refresh_token"));
  var next = search.get("next") || "";
  var signupType = type === "signup" || type === "email" || type === "invite" || type === "magiclink";
  var resetNext = next === "/reset-password" || next.indexOf("/reset-password?") === 0;
  var recovery = type === "recovery" || (resetNext && !signupType);
  var pkceLost = errorCode === "flow_state_not_found" || errorCode === "flow_state_expired" || errorDescription.indexOf("code verifier") !== -1 || errorDescription.indexOf("flow state") !== -1;
  if (hasTokens && recovery) {
    location.replace("/reset-password" + hash);
    return;
  }
  if (hasTokens) {
    var safeNext = next.charAt(0) === "/" && next.charAt(1) !== "/" && !resetNext ? next : "";
    var query = safeNext ? "?next=" + encodeURIComponent(safeNext) : "";
    location.replace("/auth/session" + query + hash);
    return;
  }
  if (recovery) {
    location.replace("/reset-password?recovery_error=" + encodeURIComponent("Missing recovery token."));
    return;
  }
  if (pkceLost) {
    location.replace("/login?verified=email");
    return;
  }
  if (signupType) {
    location.replace("/login?error=confirm");
    return;
  }
  location.replace("/login?error=auth");
})();
</script>
</body>
</html>`;
}
