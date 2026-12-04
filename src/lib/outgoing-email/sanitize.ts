const AUTH_TOKEN_RE =
  /(?:access_token|refresh_token|token_hash|type=(?:recovery|invite|magiclink|email_change))\s*[=:]\s*[^&\s"'<>]+/gi;
const SECRET_QUERY_RE =
  /([?&](?:token|code|access_token|refresh_token|token_hash)=)[^&\s"'<>]+/gi;
const PASSWORD_RESET_PATH_RE = /\/auth\/v1\/verify[^"'<\s]*/gi;

export function stripSensitiveEmailContent(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(PASSWORD_RESET_PATH_RE, "/auth/v1/verify?[redacted]")
    .replace(AUTH_TOKEN_RE, "[redacted-auth]")
    .replace(SECRET_QUERY_RE, "$1[redacted]");
}

export function looksLikePasswordResetOrAuthEmail(subject: string | null | undefined, html: string | null | undefined): boolean {
  const hay = `${subject ?? ""}\n${html ?? ""}`.toLowerCase();
  return (
    hay.includes("reset your password") ||
    hay.includes("type=recovery") ||
    hay.includes("confirm your email") ||
    hay.includes("/auth/v1/verify")
  );
}

export function sanitizeHtmlForPreview(html: string): string {
  return stripSensitiveEmailContent(html)
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/\son\w+="[^"]*"/gi, "")
    .replace(/\son\w+='[^']*'/gi, "")
    .replace(/javascript:/gi, "");
}
