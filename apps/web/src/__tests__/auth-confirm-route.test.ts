import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/auth/confirm/route";

const { verifyOtpMock, exchangeCodeForSessionMock, hasSupabasePublicEnvMock } = vi.hoisted(() => ({
  verifyOtpMock: vi.fn(),
  exchangeCodeForSessionMock: vi.fn(),
  hasSupabasePublicEnvMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  hasSupabasePublicEnv: hasSupabasePublicEnvMock,
  createServerSupabaseClient: async () => ({
    auth: {
      verifyOtp: verifyOtpMock,
      exchangeCodeForSession: exchangeCodeForSessionMock,
    },
  }),
}));

describe("GET /auth/confirm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");
    hasSupabasePublicEnvMock.mockReturnValue(true);
    verifyOtpMock.mockResolvedValue({ error: null });
    exchangeCodeForSessionMock.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("verifies token_hash + type=signup via verifyOtp and redirects safely", async () => {
    const req = new NextRequest(
      "https://app.lamarin.id/auth/confirm?token_hash=tok-123&type=signup&next=/tracker",
    );
    const res = await GET(req);

    expect(verifyOtpMock).toHaveBeenCalledWith({
      token_hash: "tok-123",
      type: "signup",
    });
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.lamarin.id/tracker");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("defaults recovery token_hash redirects to /reset-password and blocks open redirects", async () => {
    const req = new NextRequest(
      "https://app.lamarin.id/auth/confirm?token_hash=tok-rec&type=recovery&next=//evil.com",
    );
    const res = await GET(req);

    expect(verifyOtpMock).toHaveBeenCalledWith({
      token_hash: "tok-rec",
      type: "recovery",
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.lamarin.id/reset-password");
  });

  it("rejects token_hash with unsupported type even if code is also supplied", async () => {
    const req = new NextRequest(
      "https://app.lamarin.id/auth/confirm?token_hash=tok-bad&type=magiclink&code=pkce-123",
    );
    const res = await GET(req);

    expect(verifyOtpMock).not.toHaveBeenCalled();
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.lamarin.id/login?error=verify_failed");
  });

  it("handles Supabase default PKCE ?code= redirects via exchangeCodeForSession", async () => {
    const signupReq = new NextRequest(
      "https://app.lamarin.id/auth/confirm?code=pkce-signup&next=/cv",
    );
    const signupRes = await GET(signupReq);

    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("pkce-signup");
    expect(verifyOtpMock).not.toHaveBeenCalled();
    expect(signupRes.status).toBe(307);
    expect(signupRes.headers.get("location")).toBe("https://app.lamarin.id/cv");

    const recoveryReq = new NextRequest(
      "https://app.lamarin.id/auth/confirm?type=recovery&next=/reset-password&code=pkce-rec",
    );
    const recoveryRes = await GET(recoveryReq);

    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("pkce-rec");
    expect(recoveryRes.status).toBe(307);
    expect(recoveryRes.headers.get("location")).toBe("https://app.lamarin.id/reset-password");
  });

  it("redirects to /login?error=verify_failed when exchangeCodeForSession fails or params are missing", async () => {
    exchangeCodeForSessionMock.mockResolvedValueOnce({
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
});
