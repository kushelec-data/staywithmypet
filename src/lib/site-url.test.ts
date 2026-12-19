import { describe, expect, it } from "vitest";
import {
  canonicalizeProductionAuthConfirmOrigin,
  getRequestOrigin,
} from "@/lib/site-url";

describe("getRequestOrigin", () => {
  it("uses the incoming request URL origin", () => {
    const request = new Request(
      "https://staywithmypet-git-development-kushelec-datas-projects.vercel.app/membership",
    );
    expect(getRequestOrigin(request)).toBe(
      "https://staywithmypet-git-development-kushelec-datas-projects.vercel.app",
    );
  });
});

describe("canonicalizeProductionAuthConfirmOrigin", () => {
  it("sends www confirmation links to the allowlisted apex origin", () => {
    expect(
      canonicalizeProductionAuthConfirmOrigin("https://www.staywithmypet.ee"),
    ).toBe("https://staywithmypet.ee");
  });

  it("keeps the apex confirmation origin unchanged", () => {
    expect(canonicalizeProductionAuthConfirmOrigin("https://staywithmypet.ee")).toBe(
      "https://staywithmypet.ee",
    );
  });

  it("leaves preview and local origins unchanged", () => {
    expect(
      canonicalizeProductionAuthConfirmOrigin(
        "https://staywithmypet-git-development-kushelec-datas-projects.vercel.app",
      ),
    ).toBe("https://staywithmypet-git-development-kushelec-datas-projects.vercel.app");
    expect(canonicalizeProductionAuthConfirmOrigin("http://localhost:3000")).toBe(
      "http://localhost:3000",
    );
  });
});
