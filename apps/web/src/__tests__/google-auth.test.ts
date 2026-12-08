import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { signInWithIdTokenMock } = vi.hoisted(() => ({
  signInWithIdTokenMock: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({
  createBrowserSupabaseClient: () => ({
    auth: {
      signInWithIdToken: signInWithIdTokenMock,
    },
  }),
}));

import {
  GoogleOAuthButton,
  generateGoogleOAuthNoncePair,
  signInWithGoogleIdTokenSession,
} from "@/components/auth/GoogleOAuthButton";
import { getGoogleClientId, isGoogleOAuthEnabled } from "@/lib/auth/client-config";

describe("Google Identity Services auth helpers & button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reads Google login enablement and trimmed public client ID", () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED", " true ");
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "  12345-abc.apps.googleusercontent.com  ");
    expect(isGoogleOAuthEnabled()).toBe(true);
    expect(getGoogleClientId()).toBe("12345-abc.apps.googleusercontent.com");

    vi.stubEnv("NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED", "false");
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "   ");
    expect(isGoogleOAuthEnabled()).toBe(false);
    expect(getGoogleClientId()).toBeNull();
  });

  it("generates a raw base64 nonce whose SHA-256 hex matches hashedNonce", async () => {
    const { rawNonce, hashedNonce } = await generateGoogleOAuthNoncePair();
    expect(rawNonce.length).toBeGreaterThanOrEqual(40);
    expect(hashedNonce).toMatch(/^[0-9a-f]{64}$/);

    const expectedHex = createHash("sha256").update(rawNonce, "utf8").digest("hex");
    expect(hashedNonce).toBe(expectedHex);
  });

  it("exchanges Google ID token via Supabase signInWithIdToken and enforces safeRedirectPath", async () => {
    signInWithIdTokenMock.mockResolvedValueOnce({
      data: {
        user: {
          id: "user-1",
          email: "pelamar@example.com",
          email_confirmed_at: "2026-12-08T10:00:00.000Z",
        },
      },
      error: null,
    });

    const navigateMock = vi.fn();
    const res = await signInWithGoogleIdTokenSession({
      credential: "eyJhbGciOiJSUzI1NiJ9.payload.sig",
      rawNonce: "raw-nonce-xyz",
      nextPath: "/tracker?status=applied",
      navigate: navigateMock,
    });

    expect(res).toEqual({ ok: true });
    expect(signInWithIdTokenMock).toHaveBeenCalledWith({
      provider: "google",
      token: "eyJhbGciOiJSUzI1NiJ9.payload.sig",
      nonce: "raw-nonce-xyz",
    });
    expect(navigateMock).toHaveBeenCalledWith("/tracker?status=applied");

    signInWithIdTokenMock.mockResolvedValueOnce({
      data: {
        user: {
          id: "user-1",
          email: "pelamar@example.com",
          email_confirmed_at: "2026-12-08T10:00:00.000Z",
        },
      },
      error: null,
    });
    const openRedirectNav = vi.fn();
    await signInWithGoogleIdTokenSession({
      credential: "token-2",
      rawNonce: "nonce-2",
      nextPath: "https://evil.example/phish",
      navigate: openRedirectNav,
    });
    expect(openRedirectNav).toHaveBeenCalledWith("/cv");
  });

  it("surfaces banned, rate-limited, and empty credential errors cleanly", async () => {
    const emptyRes = await signInWithGoogleIdTokenSession({
      credential: "   ",
      rawNonce: "raw",
      nextPath: "/cv",
      navigate: vi.fn(),
    });
    expect(emptyRes.ok).toBe(false);
    expect(signInWithIdTokenMock).not.toHaveBeenCalled();

    signInWithIdTokenMock.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "User is banned", code: "user_banned" },
    });
    const bannedRes = await signInWithGoogleIdTokenSession({
      credential: "token-banned",
      rawNonce: "nonce-banned",
      nextPath: "/cv",
      navigate: vi.fn(),
    });
    expect(bannedRes).toEqual({
      ok: false,
      message:
        "Akun kamu sedang dinonaktifkan sementara oleh administrator. Hubungi tim LamarIn jika butuh bantuan.",
    });

    signInWithIdTokenMock.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "For security purposes, rate limit exceeded" },
    });
    const rateRes = await signInWithGoogleIdTokenSession({
      credential: "token-rl",
      rawNonce: "nonce-rl",
      nextPath: "/cv",
      navigate: vi.fn(),
    });
    expect(rateRes).toEqual({
      ok: false,
      message: "Terlalu banyak percobaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.",
    });
  });

  it("renders SSR Google button cleanly with expected label", () => {
    const html = renderToStaticMarkup(
      createElement(GoogleOAuthButton, {
        nextPath: "/cv",
        googleClientId: "12345-abc.apps.googleusercontent.com",
      }),
    );
    expect(html).toContain("Lanjutkan dengan Google");
    expect(html).toContain("<svg");
  });
});
