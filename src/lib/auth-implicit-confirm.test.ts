import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  confirmExchangeErrorPath,
  implicitConfirmBootstrapHtml,
  implicitConfirmClientTarget,
  MISSING_RECOVERY_TOKEN_MESSAGE,
} from "@/lib/auth-implicit-confirm";
import { redactAuthDebugHref } from "@/lib/auth-recovery-dev";

function readSource(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

describe("implicit email confirmation", () => {
  it("sends a signup fragment to the session page and keeps the hash for the browser", () => {
    expect(
      implicitConfirmClientTarget({
        type: "signup",
        next: "/dashboard",
        hasAccessToken: true,
        hasRefreshToken: true,
      }),
    ).toEqual({ path: "/auth/session?next=%2Fdashboard", keepHash: true });
  });

  it("does not send a signup link with no query token to password reset", () => {
    expect(
      implicitConfirmClientTarget({
        type: "signup",
        next: "/dashboard",
        hasAccessToken: false,
        hasRefreshToken: false,
      }),
    ).toEqual({ path: "/login?error=auth", keepHash: false });
  });

  it("keeps a real recovery link on the reset page", () => {
    expect(
      implicitConfirmClientTarget({
        type: "recovery",
        next: "/reset-password",
        hasAccessToken: true,
        hasRefreshToken: true,
      }),
    ).toEqual({ path: "/reset-password", keepHash: true });
    expect(
      implicitConfirmClientTarget({
        type: "recovery",
        next: "/reset-password",
        hasAccessToken: false,
        hasRefreshToken: false,
      }).path,
    ).toContain(encodeURIComponent(MISSING_RECOVERY_TOKEN_MESSAGE));
  });

  it("sends signup exchange failures to login and recovery failures to reset", () => {
    expect(confirmExchangeErrorPath("signup", "/dashboard", "otp expired")).toBe("/login?error=auth");
    expect(confirmExchangeErrorPath("recovery", "/reset-password", "otp expired")).toBe(
      "/reset-password?recovery_error=otp%20expired",
    );
  });

  it("bootstraps on the confirm URL instead of redirecting signup away before the hash is read", () => {
    const html = implicitConfirmBootstrapHtml();
    expect(html).toContain('location.replace("/auth/session"');
    expect(html).toContain('location.replace("/login?error=auth")');
    expect(html).not.toContain("eyJ");
    const confirm = readSource("src/app/auth/confirm/route.ts");
    expect(confirm).toContain("implicitConfirmBootstrapHtml");
    expect(confirm).not.toContain("Missing recovery token.");
    const resetForm = readSource("src/components/auth/ResetPasswordForm.tsx");
    expect(resetForm).toContain('hashType !== "recovery"');
    expect(resetForm).toContain("/auth/session");
  });
});

describe("auth debug redaction", () => {
  it("removes raw tokens from a debug href", () => {
    const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig";
    const href = `http://localhost:3000/auth/confirm?next=%2Fdashboard&code=${token}#access_token=${token}&refresh_token=refresh-secret&type=signup`;
    const redacted = redactAuthDebugHref(href);
    expect(redacted).not.toContain(token);
    expect(redacted).not.toContain("refresh-secret");
    expect(redacted).not.toContain("#");
    expect(redacted).toContain("code=redacted");
    expect(redacted).toContain("next=%2Fdashboard");
  });
});
