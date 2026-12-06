/** Parse `#access_token=...&type=recovery` fragments from Supabase implicit recovery links. */
export function parseAuthHash(hash: string): Record<string, string> {
  if (!hash || hash === "#") return {};
  const stripped = hash.startsWith("#") ? hash.slice(1) : hash;
  const params: Record<string, string> = {};
  for (const part of stripped.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    const rawValue = eq === -1 ? "" : part.slice(eq + 1);
    try {
      // Fragments are not form bodies: "+" is a literal plus, not a space.
      params[decodeURIComponent(rawKey)] = decodeURIComponent(rawValue);
    } catch {
      params[rawKey] = rawValue;
    }
  }
  return params;
}

export function buildAuthConfirmPath(params: {
  code?: string | null;
  token_hash?: string | null;
  type?: string | null;
  next?: string;
}): string {
  const search = new URLSearchParams();
  if (params.code) search.set("code", params.code);
  if (params.token_hash) search.set("token_hash", params.token_hash);
  if (params.type) search.set("type", params.type);
  search.set("next", params.next ?? "/reset-password");
  return `/auth/confirm?${search.toString()}`;
}

export const PASSWORD_RESET_PATH = "/reset-password";
