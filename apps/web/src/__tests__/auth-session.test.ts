import { beforeEach, describe, expect, it, vi } from "vitest";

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

describe("getAuthSessionContext JWKS fast path & ban checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hasSupabasePublicEnvMock.mockReturnValue(true);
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
});
