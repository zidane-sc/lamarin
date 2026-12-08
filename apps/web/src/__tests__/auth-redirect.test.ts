import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatSupabaseAuthError,
  isBannedAuthError,
  mapInitialAuthError,
} from "@/components/auth/authErrors";
import { safeRedirectPath } from "@/lib/security/url";
import { EMAIL_REGEX, isValidEmail, MIN_PASSWORD_LENGTH } from "@/lib/validation/auth";
import { proxy } from "@/proxy";

describe("safeRedirectPath", () => {
  it("preserves valid relative paths with query parameters and fragments", () => {
    expect(safeRedirectPath("/jobs?mode=remote")).toBe("/jobs?mode=remote");
    expect(safeRedirectPath("/cv#hasil-review")).toBe("/cv#hasil-review");
    expect(safeRedirectPath("  /tracker?status=applied  ")).toBe("/tracker?status=applied");
  });

  it("rejects protocol-relative and backslash open-redirect vectors", () => {
    expect(safeRedirectPath("//evil.com")).toBe("/cv");
    expect(safeRedirectPath("/\\evil.com")).toBe("/cv");
    expect(safeRedirectPath("\\\\evil.com")).toBe("/cv");
  });

  it("rejects absolute external URLs and encoded bypasses", () => {
    expect(safeRedirectPath("https://evil.com")).toBe("/cv");
    expect(safeRedirectPath("http://evil.com/cv")).toBe("/cv");
    expect(safeRedirectPath("%2f%2fevil.com")).toBe("/cv");
    expect(safeRedirectPath("/%2f/evil.com")).toBe("/cv");
    expect(safeRedirectPath("/%5cevil.com")).toBe("/cv");
    expect(safeRedirectPath("%E0%A4%A")).toBe("/cv");
  });

  it("rejects control characters and empty or nullish values", () => {
    expect(safeRedirectPath(`/jobs${String.fromCharCode(0x0a)}evil`)).toBe("/cv");
    expect(safeRedirectPath(`/jobs${String.fromCharCode(0x00)}`)).toBe("/cv");
    expect(safeRedirectPath("/jobs%0d%0aSet-Cookie:evil=1")).toBe("/cv");
    expect(safeRedirectPath("")).toBe("/cv");
    expect(safeRedirectPath(null)).toBe("/cv");
    expect(safeRedirectPath(undefined)).toBe("/cv");
  });

  it("respects a safe custom fallback and guards against unsafe fallbacks", () => {
    expect(safeRedirectPath("https://evil.com", "/reset-password")).toBe("/reset-password");
    expect(safeRedirectPath("https://evil.com", "//evil-fallback.com")).toBe("/cv");
  });
});

describe("auth validation helpers", () => {
  it("exposes expected MIN_PASSWORD_LENGTH and EMAIL_REGEX", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(EMAIL_REGEX.test("budi@kampus.ac.id")).toBe(true);
    expect(EMAIL_REGEX.test("invalid-email")).toBe(false);
  });

  it("accepts valid email addresses and rejects malformed, injection, or numeric-TLD emails", () => {
    expect(isValidEmail("budi@kampus.ac.id")).toBe(true);
    expect(isValidEmail("siti.nurhaliza+magang@sub.domain.co.id")).toBe(true);
    expect(isValidEmail("a@b.co")).toBe(true);

    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail("   ")).toBe(false);
    expect(isValidEmail("budi")).toBe(false);
    expect(isValidEmail("budi@localhost")).toBe(false);
    expect(isValidEmail("budi@domain.c")).toBe(false);
    expect(isValidEmail("budi@192.168.1.1")).toBe(false);
    expect(isValidEmail("budi..santoso@kampus.ac.id")).toBe(false);
    expect(isValidEmail(".budi@kampus.ac.id")).toBe(false);
    expect(isValidEmail("budi.@kampus.ac.id")).toBe(false);
    expect(isValidEmail("budi@-kampus.ac.id")).toBe(false);
    expect(isValidEmail("budi@kampus-.ac.id")).toBe(false);
    expect(isValidEmail("budi @kampus.ac.id")).toBe(false);
    expect(isValidEmail("budi@kampus.ac.id\r\n")).toBe(false);
    expect(isValidEmail(`${"a".repeat(65)}@kampus.ac.id`)).toBe(false);
    expect(isValidEmail(`${"a".repeat(245)}@kampus.id`)).toBe(false);
  });
});

describe("proxy fail-closed protection when Supabase env is missing", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("redirects protected routes to /login?next=... and passes public routes through", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");

    const protectedReq = new NextRequest("http://127.0.0.1:3000/cv?tab=review");
    const protectedRes = await proxy(protectedReq);
    expect(protectedRes.status).toBe(307);
    expect(protectedRes.headers.get("location")).toBe(
      "https://app.lamarin.id/login?next=%2Fcv%3Ftab%3Dreview",
    );

    const profileReq = new NextRequest("http://127.0.0.1:3000/profile?tab=preferensi");
    const profileRes = await proxy(profileReq);
    expect(profileRes.status).toBe(307);
    expect(profileRes.headers.get("location")).toBe(
      "https://app.lamarin.id/login?next=%2Fprofile%3Ftab%3Dpreferensi",
    );

    const publicReq = new NextRequest("http://127.0.0.1:3000/");
    const publicRes = await proxy(publicReq);
    expect(publicRes.status).toBe(200);
  });
});

describe("authErrors banned user handling", () => {
  it("recognizes user_banned error code and message and surfaces suspended message", () => {
    expect(isBannedAuthError("User is banned", "user_banned")).toBe(true);
    expect(isBannedAuthError("Invalid login credentials", "invalid_credentials")).toBe(false);

    const mappedFromApi = formatSupabaseAuthError("User is banned", "login", "user_banned");
    expect(mappedFromApi).toBe(mapInitialAuthError("account_suspended"));
    expect(mappedFromApi).toContain("dinonaktifkan sementara");
  });
});
