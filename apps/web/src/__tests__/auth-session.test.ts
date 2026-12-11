import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createServerSupabaseClientMock, hasSupabasePublicEnvMock, getUserProfileRoleMock } =
  vi.hoisted(() => ({
    createServerSupabaseClientMock: vi.fn(),
    hasSupabasePublicEnvMock: vi.fn(() => true),
    getUserProfileRoleMock: vi.fn(),
  }));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: createServerSupabaseClientMock,
  hasSupabasePublicEnv: hasSupabasePublicEnvMock,
}));

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lamarin/db")>();
  return {
    ...actual,
    getUserProfileRole: getUserProfileRoleMock,
  };
});

import { getAuthSessionContext } from "@/lib/auth";
import {
  fetchSupabaseJwksFromOrigin,
  getCachedSupabaseJwks,
  resetCachedSupabaseJwksForTests,
} from "@/lib/auth/jwks";

describe("getAuthSessionContext JWKS fast path & ban checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCachedSupabaseJwksForTests();
    hasSupabasePublicEnvMock.mockReturnValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses local auth.getClaims() fast path without calling auth.getUser() when sub claim is valid", async () => {
    const getClaimsMock = vi.fn(async () => ({
      data: {
        claims: {
          sub: "11111111-1111-4111-8111-111111111111",
          email: "budi@example.com",
          user_metadata: { full_name: "Claim Name" },
        },
      },
      error: null,
    }));
    const getUserMock = vi.fn();

    createServerSupabaseClientMock.mockResolvedValue({
      auth: { getClaims: getClaimsMock, getUser: getUserMock },
    });
    getUserProfileRoleMock.mockResolvedValue({
      role: "user",
      fullName: "Budi Santoso",
      emailVerifiedAt: new Date("2026-12-10T00:00:00.000Z"),
      bannedUntil: null,
    });

    const session = await getAuthSessionContext();

    expect(getClaimsMock).toHaveBeenCalledTimes(1);
    expect(getUserMock).not.toHaveBeenCalled();
    expect(getUserProfileRoleMock).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111");
    expect(session).toEqual({
      userId: "11111111-1111-4111-8111-111111111111",
      email: "budi@example.com",
      emailConfirmedAt: "2026-12-10T00:00:00.000Z",
      isVerified: true,
      role: "user",
      fullName: "Budi Santoso",
      avatarUrl: null,
    });
  });

  it("rejects session when profile.bannedUntil is in the future", async () => {
    createServerSupabaseClientMock.mockResolvedValue({
      auth: {
        getClaims: vi.fn(async () => ({
          data: {
            claims: {
              sub: "22222222-2222-4222-8222-222222222222",
              email: "banned@example.com",
            },
          },
          error: null,
        })),
        getUser: vi.fn(),
      },
    });
    getUserProfileRoleMock.mockResolvedValue({
      role: "user",
      fullName: "Banned User",
      emailVerifiedAt: new Date("2026-12-10T00:00:00.000Z"),
      bannedUntil: new Date(Date.now() + 60 * 60 * 1000),
    });

    const session = await getAuthSessionContext();
    expect(session).toBeNull();
  });

  it("falls back to auth.getUser() when getClaims() fails or has no sub", async () => {
    const getClaimsMock = vi.fn(async () => ({
      data: { claims: null },
      error: { message: "JWKS unavailable" },
    }));
    const getUserMock = vi.fn(async () => ({
      data: {
        user: {
          id: "33333333-3333-4333-8333-333333333333",
          email: "fallback@example.com",
          email_confirmed_at: "2026-12-11T01:00:00.000Z",
          user_metadata: { full_name: "Fallback User" },
        },
      },
      error: null,
    }));

    createServerSupabaseClientMock.mockResolvedValue({
      auth: { getClaims: getClaimsMock, getUser: getUserMock },
    });
    getUserProfileRoleMock.mockResolvedValue({
      role: "admin",
      fullName: null,
      emailVerifiedAt: new Date("2026-12-11T01:00:00.000Z"),
      bannedUntil: null,
    });

    const session = await getAuthSessionContext();

    expect(getClaimsMock).toHaveBeenCalledTimes(1);
    expect(getUserMock).toHaveBeenCalledTimes(1);
    expect(session?.userId).toBe("33333333-3333-4333-8333-333333333333");
    expect(session?.role).toBe("admin");
    expect(session?.isVerified).toBe(true);
  });

  it("passes cached SUPABASE_JWKS_JSON into auth.getClaims() options and validates fetched JWKS payloads", async () => {
    const sampleJwks = {
      keys: [
        {
          kty: "EC",
          kid: "kid-es256-1",
          alg: "ES256",
          crv: "P-256",
          x: "abc",
          y: "def",
          key_ops: ["verify"],
        },
      ],
    };
    vi.stubEnv("SUPABASE_JWKS_JSON", JSON.stringify(sampleJwks));

    const getClaimsMock = vi.fn(async () => ({
      data: { claims: { sub: "44444444-4444-4444-8444-444444444444", email: "jwks@example.com" } },
      error: null,
    }));
    createServerSupabaseClientMock.mockResolvedValue({
      auth: { getClaims: getClaimsMock, getUser: vi.fn() },
    });
    getUserProfileRoleMock.mockResolvedValue({
      role: "user",
      fullName: "JWKS User",
      emailVerifiedAt: new Date("2026-12-11T02:00:00.000Z"),
      bannedUntil: null,
    });

    const session = await getAuthSessionContext();
    expect(session?.userId).toBe("44444444-4444-4444-8444-444444444444");
    expect(getClaimsMock).toHaveBeenCalledWith(undefined, { jwks: sampleJwks });

    const cachedFromEnv = await getCachedSupabaseJwks("https://proj.supabase.co");
    expect(cachedFromEnv).toEqual(sampleJwks);

    const mockFetch = vi.fn(async () => new Response(JSON.stringify(sampleJwks), { status: 200 }));
    const fetched = await fetchSupabaseJwksFromOrigin("https://proj.supabase.co", mockFetch);
    expect(fetched).toEqual(sampleJwks);
  });
});
