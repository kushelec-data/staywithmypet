import { PASSWORD_RESET_PATH } from "@/lib/auth-recovery";
import { resolveLoginReturnPath } from "@/lib/auth-routing";

export const MISSING_RECOVERY_TOKEN_MESSAGE = "Missing recovery token.";

const SIGNUP_HASH_TYPES = new Set(["signup", "email", "invite", "magiclink"]);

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

  return { path: "/login?error=auth", keepHash: false };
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
  return "/login?error=auth";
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
  var hashParams = new URLSearchParams(String(location.hash || "").replace(/^#/, ""));
  var type = hashParams.get("type");
  var hasTokens = Boolean(hashParams.get("access_token") && hashParams.get("refresh_token"));
  var next = new URLSearchParams(location.search).get("next") || "";
  var signupType = type === "signup" || type === "email" || type === "invite" || type === "magiclink";
  var resetNext = next === "/reset-password" || next.indexOf("/reset-password?") === 0;
  var recovery = type === "recovery" || (resetNext && !signupType);
  if (hasTokens && recovery) {
    location.replace("/reset-password" + location.hash);
    return;
  }
  if (hasTokens) {
    var safeNext = next.charAt(0) === "/" && next.charAt(1) !== "/" && !resetNext ? next : "";
    var query = safeNext ? "?next=" + encodeURIComponent(safeNext) : "";
    location.replace("/auth/session" + query + location.hash);
    return;
  }
  if (recovery) {
    location.replace("/reset-password?recovery_error=" + encodeURIComponent("Missing recovery token."));
    return;
  }
  location.replace("/login?error=auth");
})();
</script>
</body>
</html>`;
}
