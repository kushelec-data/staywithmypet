import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  confirmExchangeErrorPath,
  EMAIL_CONFIRM_FAILED_LOGIN_PATH,
  EMAIL_CONFIRMED_LOGIN_PATH,
  emailConfirmationLoginPath,
  implicitConfirmBootstrapHtml,
  implicitConfirmClientTarget,
  implicitConfirmRedirectHref,
  MISSING_RECOVERY_TOKEN_MESSAGE,
} from "@/lib/auth-implicit-confirm";
import { redactAuthDebugHref } from "@/lib/auth-recovery-dev";

const RECOVERY_FRAGMENT = "#access_token=access-token&refresh_token=refresh-token&type=recovery";

function runConfirmBootstrap(href: string, hashProperty = ""): string {
  const html = implicitConfirmBootstrapHtml();
  const script = html.match(/<script>([\s\S]*)<\/script>/)?.[1];
  if (!script) throw new Error("confirm bootstrap script missing");
  const url = new URL(href);
  let landed = "";
  const location = {
    href,
    hash: hashProperty,
    search: url.search,
    replace(next: string) {
      landed = next;
    },
  };
  vm.runInNewContext(script, { location, URLSearchParams, encodeURIComponent });
  return landed;
}

function readSource(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

describe("implicit email confirmation", () => {
  it("recovers a homepage signup fragment onto the session page", () => {
    expect(
      implicitConfirmRedirectHref(
        "https://www.staywithmypet.ee/#access_token=access-token&refresh_token=refresh-token&type=signup",
      ),
    ).toBe("/auth/session#access_token=access-token&refresh_token=refresh-token&type=signup");
  });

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
    ).toEqual({ path: EMAIL_CONFIRM_FAILED_LOGIN_PATH, keepHash: false });
    expect(emailConfirmationLoginPath({ type: "signup" })).toBe(EMAIL_CONFIRM_FAILED_LOGIN_PATH);
    expect(
      emailConfirmationLoginPath({ type: "signup", confirmationSucceeded: true }),
    ).toBe(EMAIL_CONFIRMED_LOGIN_PATH);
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
    expect(confirmExchangeErrorPath("signup", "/dashboard", "otp expired")).toBe(
      EMAIL_CONFIRM_FAILED_LOGIN_PATH,
    );
    expect(confirmExchangeErrorPath("signup", "/dashboard", "code verifier missing")).toBe(
      EMAIL_CONFIRMED_LOGIN_PATH,
    );
    expect(confirmExchangeErrorPath(null, "/dashboard", "Google sign-in was cancelled")).toBe(
      "/login?error=auth",
    );
    expect(confirmExchangeErrorPath("recovery", "/reset-password", "otp expired")).toBe(
      "/reset-password?recovery_error=otp%20expired",
    );
  });

  it("bootstraps on the confirm URL instead of redirecting signup away before the hash is read", () => {
    const html = implicitConfirmBootstrapHtml();
    expect(html).toContain('location.replace("/auth/session"');
    expect(html).toContain('location.replace("/login?error=auth")');
    expect(html).toContain('location.replace("/login?error=confirm")');
    expect(html).toContain('location.replace("/login?verified=email")');
    expect(html).not.toContain("eyJ");
    const confirm = readSource("src/app/auth/confirm/route.ts");
    expect(confirm).toContain("implicitConfirmBootstrapHtml");
    expect(confirm).not.toContain("Missing recovery token.");
    const resetForm = readSource("src/components/auth/ResetPasswordForm.tsx");
    expect(resetForm).toContain('hashType !== "recovery"');
    expect(resetForm).toContain("/auth/session");
    expect(resetForm).toContain("window.location.href");
    expect(resetForm).not.toContain("if (cancelled) return");
  });

  it("does not treat type=signup without a session as a confirmed email", () => {
    const href = "http://localhost:3000/auth/confirm?type=signup&next=%2Fdashboard";
    expect(runConfirmBootstrap(href)).toBe(EMAIL_CONFIRM_FAILED_LOGIN_PATH);
    expect(implicitConfirmRedirectHref(href)).toBe(EMAIL_CONFIRM_FAILED_LOGIN_PATH);
  });

  it("treats a consumed PKCE confirmation as confirmed", () => {
    const href =
      "http://localhost:3000/auth/confirm?error_code=flow_state_not_found&error_description=Flow%20state%20not%20found";
    expect(runConfirmBootstrap(href)).toBe(EMAIL_CONFIRMED_LOGIN_PATH);
    expect(implicitConfirmRedirectHref(href)).toBe(EMAIL_CONFIRMED_LOGIN_PATH);
  });

  it("keeps a recovery fragment on the reset page instead of showing a missing token", () => {
    const href = `http://localhost:3000/auth/confirm?next=%2Freset-password${RECOVERY_FRAGMENT}`;
    const landed = runConfirmBootstrap(href, RECOVERY_FRAGMENT);
    expect(landed).toBe(`/reset-password${RECOVERY_FRAGMENT}`);
    expect(landed).not.toContain(MISSING_RECOVERY_TOKEN_MESSAGE);
    expect(implicitConfirmRedirectHref(href, RECOVERY_FRAGMENT)).toBe(
      `/reset-password${RECOVERY_FRAGMENT}`,
    );
  });

  it("does not drop a recovery fragment when location.hash is empty", () => {
    const href = `http://localhost:3000/auth/confirm?next=%2Freset-password${RECOVERY_FRAGMENT}`;
    const landed = runConfirmBootstrap(href, "");
    expect(landed.startsWith("/reset-password#")).toBe(true);
    expect(landed).toContain("type=recovery");
    expect(landed).not.toContain("recovery_error");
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
