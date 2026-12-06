import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRecoveryProofCookieValue,
  OTP_PENDING_COOKIE_NAME,
  parsePendingOtpCookieValue,
  RECOVERY_PROOF_COOKIE_NAME,
  verifyRecoveryProofCookieValue,
} from "@/lib/auth/tokens";
import type * as RateLimitModule from "@/lib/rate-limit";

const {
  verifyOtpMock,
  exchangeCodeForSessionMock,
  getUserMock,
  updateUserMock,
  signOutMock,
  getAalMock,
  hasSupabasePublicEnvMock,
  cookiesGetMock,
  requireVerifiedUserMock,
  checkRateLimitMock,
} = vi.hoisted(() => ({
  verifyOtpMock: vi.fn(),
  exchangeCodeForSessionMock: vi.fn(),
  getUserMock: vi.fn(),
  updateUserMock: vi.fn(),
  signOutMock: vi.fn(),
  getAalMock: vi.fn(),
  hasSupabasePublicEnvMock: vi.fn(),
  cookiesGetMock: vi.fn(),
  requireVerifiedUserMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: cookiesGetMock,
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  hasSupabasePublicEnv: hasSupabasePublicEnvMock,
  createServerSupabaseClient: async () => ({
    auth: {
      verifyOtp: verifyOtpMock,
      exchangeCodeForSession: exchangeCodeForSessionMock,
      getUser: getUserMock,
      updateUser: updateUserMock,
      signOut: signOutMock,
      mfa: {
        getAuthenticatorAssuranceLevel: getAalMock,
      },
    },
  }),
}));

vi.mock("@/lib/auth", () => ({
  requireVerifiedUser: requireVerifiedUserMock,
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof RateLimitModule>();
  return {
    ...actual,
    checkRateLimit: checkRateLimitMock,
  };
});

import { POST as postResetPassword } from "@/app/api/auth/reset-password/route";
import { GET, POST } from "@/app/auth/confirm/route";

const USER_ID = "11111111-1111-4111-8111-111111111111";

describe("GET & POST /auth/confirm (CSRF-safe OTP confirmation & recovery pinning)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");
    vi.stubEnv("RATE_LIMIT_SALT", "test-auth-confirm-salt");
    hasSupabasePublicEnvMock.mockReturnValue(true);
    verifyOtpMock.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    exchangeCodeForSessionMock.mockResolvedValue({
      data: { user: { id: USER_ID } },
      error: null,
    });
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    updateUserMock.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    signOutMock.mockResolvedValue({ error: null });
    getAalMock.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: [] },
      error: null,
    });
    cookiesGetMock.mockReturnValue(undefined);
    requireVerifiedUserMock.mockResolvedValue({
      ok: true,
      user: {
        userId: USER_ID,
        email: "budi@example.com",
        emailConfirmedAt: "2026-12-01T00:00:00.000Z",
        isVerified: true,
        role: "user",
        fullName: "Budi",
        avatarUrl: null,
      },
    });
    checkRateLimitMock.mockResolvedValue({
      allowed: true,
      limit: 5,
      remaining: 4,
      resetAt: new Date(Date.now() + 900_000),
      retryAfterSeconds: 0,
      headers: {
        "X-RateLimit-Limit": "5",
        "X-RateLimit-Remaining": "4",
        "X-RateLimit-Reset": "1800000000",
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("GET /auth/confirm?token_hash=... does NOT redeem OTP on GET; stages signed HttpOnly cookie and redirects to /confirm-auth", async () => {
    const req = new NextRequest(
      "https://app.lamarin.id/auth/confirm?token_hash=tok-123&type=signup&next=/tracker",
    );
    const res = await GET(req);

    expect(verifyOtpMock).not.toHaveBeenCalled();
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled();
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://app.lamarin.id/confirm-auth");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");

    const stagedCookie = res.cookies.get(OTP_PENDING_COOKIE_NAME);
    expect(stagedCookie?.httpOnly).toBe(true);
    expect(stagedCookie?.sameSite).toBe("lax");
    const parsed = parsePendingOtpCookieValue(stagedCookie?.value);
    expect(parsed).toMatchObject({
      tokenHash: "tok-123",
      type: "signup",
      next: "/tracker",
    });
  });

  it("POST /auth/confirm requires same-origin + CSRF token, redeems verifyOtp, clears pending cookie, and redirects safely", async () => {
    const getRes = await GET(
      new NextRequest(
        "https://app.lamarin.id/auth/confirm?token_hash=tok-123&type=signup&next=/tracker",
      ),
    );
    const stagedCookieValue = getRes.cookies.get(OTP_PENDING_COOKIE_NAME)?.value ?? "";
    const parsed = parsePendingOtpCookieValue(stagedCookieValue);
    expect(parsed).not.toBeNull();

    // Cross-origin POST is rejected with 403 INVALID_ORIGIN
    const crossOriginForm = new FormData();
    crossOriginForm.set("csrf", parsed?.csrf ?? "");
    crossOriginForm.set("intent", "confirm");
    const crossOriginRes = await POST(
      new NextRequest("https://app.lamarin.id/auth/confirm", {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          cookie: `${OTP_PENDING_COOKIE_NAME}=${stagedCookieValue}`,
        },
        body: crossOriginForm,
      }),
    );
    expect(crossOriginRes.status).toBe(403);
    expect(verifyOtpMock).not.toHaveBeenCalled();

    // Same-origin POST with wrong CSRF fails closed without calling verifyOtp
    const badCsrfForm = new FormData();
    badCsrfForm.set("csrf", "wrong-csrf-token");
    badCsrfForm.set("intent", "confirm");
    const badCsrfRes = await POST(
      new NextRequest("https://app.lamarin.id/auth/confirm", {
        method: "POST",
        headers: {
          origin: "https://app.lamarin.id",
          cookie: `${OTP_PENDING_COOKIE_NAME}=${stagedCookieValue}`,
        },
        body: badCsrfForm,
      }),
    );
    expect(badCsrfRes.status).toBe(303);
    expect(badCsrfRes.headers.get("location")).toBe(
      "https://app.lamarin.id/login?error=verify_failed",
    );
    expect(verifyOtpMock).not.toHaveBeenCalled();

    // Valid same-origin POST with matching CSRF redeems verifyOtp and clears pending cookie
    const okForm = new FormData();
    okForm.set("csrf", parsed?.csrf ?? "");
    okForm.set("intent", "confirm");
    const okRes = await POST(
      new NextRequest("https://app.lamarin.id/auth/confirm", {
        method: "POST",
        headers: {
          origin: "https://app.lamarin.id",
          cookie: `${OTP_PENDING_COOKIE_NAME}=${stagedCookieValue}`,
        },
        body: okForm,
      }),
    );

    expect(verifyOtpMock).toHaveBeenCalledWith({
      token_hash: "tok-123",
      type: "signup",
    });
    expect(okRes.status).toBe(303);
    expect(okRes.headers.get("location")).toBe("https://app.lamarin.id/tracker");
    expect(okRes.headers.get("Cache-Control")).toBe("no-store");
    expect(okRes.cookies.get(OTP_PENDING_COOKIE_NAME)?.maxAge).toBe(0);
  });

  it("pins recovery token_hash redirects strictly to /reset-password (ignoring next=/cv) and sets recovery proof cookie", async () => {
    const getRes = await GET(
      new NextRequest(
        "https://app.lamarin.id/auth/confirm?token_hash=tok-rec&type=recovery&next=/cv",
      ),
    );
    const stagedCookieValue = getRes.cookies.get(OTP_PENDING_COOKIE_NAME)?.value ?? "";
    const parsed = parsePendingOtpCookieValue(stagedCookieValue);
    expect(parsed?.next).toBe("/reset-password");

    const form = new FormData();
    form.set("csrf", parsed?.csrf ?? "");
    form.set("intent", "confirm");
    const postRes = await POST(
      new NextRequest("https://app.lamarin.id/auth/confirm", {
        method: "POST",
        headers: {
          origin: "https://app.lamarin.id",
          cookie: `${OTP_PENDING_COOKIE_NAME}=${stagedCookieValue}`,
        },
        body: form,
      }),
    );

    expect(verifyOtpMock).toHaveBeenCalledWith({
      token_hash: "tok-rec",
      type: "recovery",
    });
    expect(postRes.status).toBe(303);
    expect(postRes.headers.get("location")).toBe("https://app.lamarin.id/reset-password");

    const recoveryCookie = postRes.cookies.get(RECOVERY_PROOF_COOKIE_NAME);
    expect(recoveryCookie?.httpOnly).toBe(true);
    expect(verifyRecoveryProofCookieValue(recoveryCookie?.value, USER_ID)).toBe(true);
    expect(verifyRecoveryProofCookieValue(recoveryCookie?.value, "other-user")).toBe(false);
  });

  it("ignores prefetch requests with 204 and rejects unsupported token_hash types even if code is supplied", async () => {
    const prefetchRes = await GET(
      new NextRequest("https://app.lamarin.id/auth/confirm?code=pkce-123", {
        headers: { "sec-purpose": "prefetch" },
      }),
    );
    expect(prefetchRes.status).toBe(204);
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled();

    const unsupportedRes = await GET(
      new NextRequest(
        "https://app.lamarin.id/auth/confirm?token_hash=tok-bad&type=magiclink&code=pkce-123",
      ),
    );
    expect(verifyOtpMock).not.toHaveBeenCalled();
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled();
    expect(unsupportedRes.status).toBe(307);
    expect(unsupportedRes.headers.get("location")).toBe(
      "https://app.lamarin.id/login?error=verify_failed",
    );
  });

  it("handles Supabase PKCE ?code= flow, pins recovery redirects to /reset-password, and issues recovery proof cookie", async () => {
    const signupRes = await GET(
      new NextRequest("https://app.lamarin.id/auth/confirm?code=pkce-signup&next=/cv"),
    );
    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("pkce-signup");
    expect(signupRes.status).toBe(307);
    expect(signupRes.headers.get("location")).toBe("https://app.lamarin.id/cv");
    expect(signupRes.cookies.get(RECOVERY_PROOF_COOKIE_NAME)).toBeUndefined();

    // Even if attacker appends next=/cv on a recovery PKCE link, destination MUST stay /reset-password
    const recoveryRes = await GET(
      new NextRequest("https://app.lamarin.id/auth/confirm?type=recovery&next=/cv&code=pkce-rec"),
    );
    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("pkce-rec");
    expect(recoveryRes.status).toBe(307);
    expect(recoveryRes.headers.get("location")).toBe("https://app.lamarin.id/reset-password");
    expect(
      verifyRecoveryProofCookieValue(
        recoveryRes.cookies.get(RECOVERY_PROOF_COOKIE_NAME)?.value,
        USER_ID,
      ),
    ).toBe(true);
  });

  it("cancels pending OTP cleanly without invoking verifyOtp", async () => {
    const getRes = await GET(
      new NextRequest("https://app.lamarin.id/auth/confirm?token_hash=tok-cancel&type=signup"),
    );
    const stagedCookieValue = getRes.cookies.get(OTP_PENDING_COOKIE_NAME)?.value ?? "";
    const parsed = parsePendingOtpCookieValue(stagedCookieValue);

    const cancelForm = new FormData();
    cancelForm.set("csrf", parsed?.csrf ?? "");
    cancelForm.set("intent", "cancel");

    const cancelRes = await POST(
      new NextRequest("https://app.lamarin.id/auth/confirm", {
        method: "POST",
        headers: {
          origin: "https://app.lamarin.id",
          cookie: `${OTP_PENDING_COOKIE_NAME}=${stagedCookieValue}`,
        },
        body: cancelForm,
      }),
    );

    expect(verifyOtpMock).not.toHaveBeenCalled();
    expect(cancelRes.status).toBe(303);
    expect(cancelRes.headers.get("location")).toBe("https://app.lamarin.id/");
    expect(cancelRes.cookies.get(OTP_PENDING_COOKIE_NAME)?.maxAge).toBe(0);
  });

  it("redirects to /login?error=verify_failed when exchangeCodeForSession fails or params are missing", async () => {
    exchangeCodeForSessionMock.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "bad code" },
    });

    const failedCodeRes = await GET(
      new NextRequest("https://app.lamarin.id/auth/confirm?code=expired-code"),
    );
    expect(failedCodeRes.status).toBe(307);
    expect(failedCodeRes.headers.get("location")).toBe(
      "https://app.lamarin.id/login?error=verify_failed",
    );

    const missingParamsRes = await GET(new NextRequest("https://app.lamarin.id/auth/confirm"));
    expect(missingParamsRes.status).toBe(307);
    expect(missingParamsRes.headers.get("location")).toBe(
      "https://app.lamarin.id/login?error=verify_failed",
    );
  });

  describe("POST /api/auth/reset-password", () => {
    it("rejects verified sessions lacking recovery proof or recovery AMR with 403", async () => {
      const res = await postResetPassword(
        new Request("https://app.lamarin.id/api/auth/reset-password", {
          method: "POST",
          headers: {
            origin: "https://app.lamarin.id",
            "content-type": "application/json",
          },
          body: JSON.stringify({ password: "NewStrongPassword123!" }),
        }),
      );

      expect(res.status).toBe(403);
      expect(updateUserMock).not.toHaveBeenCalled();
      expect(signOutMock).not.toHaveBeenCalled();
    });

    it("updates password, revokes other sessions via signOut({ scope: 'others' }), and clears recovery proof cookie", async () => {
      const proofValue = createRecoveryProofCookieValue(USER_ID);
      cookiesGetMock.mockImplementation((name: string) =>
        name === RECOVERY_PROOF_COOKIE_NAME ? { value: proofValue } : undefined,
      );

      const res = await postResetPassword(
        new Request("https://app.lamarin.id/api/auth/reset-password", {
          method: "POST",
          headers: {
            origin: "https://app.lamarin.id",
            "content-type": "application/json",
          },
          body: JSON.stringify({ password: "NewStrongPassword123!" }),
        }),
      );

      const json = (await res.json()) as {
        data: { updated: boolean; otherSessionsRevoked: boolean };
      };
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(json.data).toEqual({ updated: true, otherSessionsRevoked: true });
      expect(updateUserMock).toHaveBeenCalledWith({ password: "NewStrongPassword123!" });
      expect(signOutMock).toHaveBeenCalledWith({ scope: "others" });
      expect(res.cookies.get(RECOVERY_PROOF_COOKIE_NAME)?.maxAge).toBe(0);
    });

    it("accepts Supabase recovery AMR fallback when recovery cookie is absent", async () => {
      getAalMock.mockResolvedValueOnce({
        data: {
          currentLevel: "aal1",
          nextLevel: "aal1",
          currentAuthenticationMethods: [{ method: "recovery", timestamp: 1796385600 }],
        },
        error: null,
      });

      const res = await postResetPassword(
        new Request("https://app.lamarin.id/api/auth/reset-password", {
          method: "POST",
          headers: {
            origin: "https://app.lamarin.id",
            "content-type": "application/json",
          },
          body: JSON.stringify({ password: "AnotherStrongPassword123!" }),
        }),
      );

      expect(res.status).toBe(200);
      expect(updateUserMock).toHaveBeenCalledWith({ password: "AnotherStrongPassword123!" });
      expect(signOutMock).toHaveBeenCalledWith({ scope: "others" });
    });
  });

  describe("GET /auth/confirm email_change flow", () => {
    it("redirects step1 confirmation (without code/token_hash) cleanly to /profile?email_change=step1", async () => {
      const req = new NextRequest(
        "https://app.lamarin.id/auth/confirm?flow=email_change&message=Confirmation+link+accepted",
      );
      const res = await GET(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://app.lamarin.id/profile?email_change=step1");
    });

    it("exchanges PKCE code for email_change and redirects to /profile?email_change=updated", async () => {
      const req = new NextRequest(
        "https://app.lamarin.id/auth/confirm?code=pkce-email-1&type=email_change&flow=email_change&next=%2Fprofile%3Femail_change%3Dupdated",
      );
      const res = await GET(req);

      expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("pkce-email-1");
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        "https://app.lamarin.id/profile?email_change=updated",
      );
    });

    it("redirects email_change errors to /profile?email_change=error", async () => {
      const req = new NextRequest(
        "https://app.lamarin.id/auth/confirm?flow=email_change&error=access_denied&error_code=otp_expired",
      );
      const res = await GET(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://app.lamarin.id/profile?email_change=error");
    });
  });
});
