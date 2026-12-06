import type * as DbModule from "@lamarin/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as RateLimitModule from "@/lib/rate-limit";

const {
  requireVerifiedUserMock,
  checkRateLimitMock,
  getUserProfileSettingsMock,
  getUserJobPreferencesMock,
  updateUserProfileSettingsMock,
  getActiveCvProfileForUserMock,
  listUserCvStoragePathsMock,
  getAiUsageQuotaStatusMock,
  findTopVectorJobCandidatesForCvMock,
  batchUpsertJobMatchReviewsMock,
  hasSupabasePublicEnvMock,
  serverGetUserMock,
  serverUpdateUserMock,
  serverSignOutMock,
  statelessSignInWithPasswordMock,
} = vi.hoisted(() => ({
  requireVerifiedUserMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  getUserProfileSettingsMock: vi.fn(),
  getUserJobPreferencesMock: vi.fn(),
  updateUserProfileSettingsMock: vi.fn(),
  getActiveCvProfileForUserMock: vi.fn(),
  listUserCvStoragePathsMock: vi.fn(),
  getAiUsageQuotaStatusMock: vi.fn(),
  findTopVectorJobCandidatesForCvMock: vi.fn(),
  batchUpsertJobMatchReviewsMock: vi.fn(),
  hasSupabasePublicEnvMock: vi.fn(),
  serverGetUserMock: vi.fn(),
  serverUpdateUserMock: vi.fn(),
  serverSignOutMock: vi.fn(),
  statelessSignInWithPasswordMock: vi.fn(),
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

vi.mock("@/lib/supabase/server", () => ({
  hasSupabasePublicEnv: hasSupabasePublicEnvMock,
  createServerSupabaseClient: async () => ({
    auth: {
      getUser: serverGetUserMock,
      updateUser: serverUpdateUserMock,
      signOut: serverSignOutMock,
    },
  }),
  createStatelessAnonSupabaseClient: () => ({
    auth: {
      signInWithPassword: statelessSignInWithPasswordMock,
    },
  }),
}));

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    getUserProfileSettings: getUserProfileSettingsMock,
    getUserJobPreferences: getUserJobPreferencesMock,
    updateUserProfileSettings: updateUserProfileSettingsMock,
    getActiveCvProfileForUser: getActiveCvProfileForUserMock,
    listUserCvStoragePaths: listUserCvStoragePathsMock,
    getAiUsageQuotaStatus: getAiUsageQuotaStatusMock,
    findTopVectorJobCandidatesForCv: findTopVectorJobCandidatesForCvMock,
    batchUpsertJobMatchReviews: batchUpsertJobMatchReviewsMock,
  };
});

import { POST as postProfileEmail } from "@/app/api/profile/email/route";
import { POST as postProfilePassword } from "@/app/api/profile/password/route";
import { GET as getProfile, PATCH as patchProfile } from "@/app/api/profile/route";
import { POST as postRevokeSessions } from "@/app/api/profile/sessions/revoke/route";
import { resolveMatchPreferences } from "@/lib/matches/preferences";
import { extractAuthProviderInfo } from "@/lib/profile/overview";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CV_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID = "33333333-3333-4333-8333-333333333333";

function makeSameOriginHeaders(extra: Record<string, string> = {}) {
  return {
    origin: "https://app.lamarin.id",
    host: "app.lamarin.id",
    ...extra,
  };
}

function makeProfileSettingsRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: USER_ID,
    email: "budi@example.com",
    fullName: "Budi Santoso",
    avatarUrl: null,
    emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
    role: "user" as const,
    preferredCity: null,
    preferredWorkMode: null,
    preferredClusters: [],
    preferredRoles: [],
    preferredEmploymentTypes: [],
    preferredExperienceLevels: [],
    preferredSalaryMin: null,
    preferSalaryDisclosed: false,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-02T00:00:00.000Z"),
    ...overrides,
  };
}

describe("Profile & Account Settings APIs + Helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");
    hasSupabasePublicEnvMock.mockReturnValue(true);

    requireVerifiedUserMock.mockResolvedValue({
      ok: true,
      user: {
        userId: USER_ID,
        email: "budi@example.com",
        emailConfirmedAt: "2026-12-01T00:00:00.000Z",
        isVerified: true,
        role: "user",
        fullName: "Budi Santoso",
        avatarUrl: null,
      },
    });

    checkRateLimitMock.mockResolvedValue({
      allowed: true,
      limit: 30,
      remaining: 29,
      resetAt: new Date(Date.now() + 300_000),
      retryAfterSeconds: 0,
      headers: {
        "X-RateLimit-Limit": "30",
        "X-RateLimit-Remaining": "29",
        "X-RateLimit-Reset": "1800000000",
      },
    });

    getUserProfileSettingsMock.mockResolvedValue(makeProfileSettingsRecord());
    getUserJobPreferencesMock.mockResolvedValue({
      preferredCity: null,
      preferredWorkMode: null,
      preferredClusters: [],
      preferredRoles: [],
      preferredEmploymentTypes: [],
      preferredExperienceLevels: [],
      preferredSalaryMin: null,
      preferSalaryDisclosed: false,
    });
    updateUserProfileSettingsMock.mockResolvedValue(makeProfileSettingsRecord());
    getActiveCvProfileForUserMock.mockResolvedValue(null);
    listUserCvStoragePathsMock.mockResolvedValue([]);
    getAiUsageQuotaStatusMock.mockImplementation(async ({ limit }: { limit: number }) => ({
      used: 1,
      limit,
      remaining: Math.max(0, limit - 1),
      resetAt: "2026-12-07T00:00:00.000Z",
    }));
    findTopVectorJobCandidatesForCvMock.mockResolvedValue({
      locked: false,
      cvFound: false,
      cv: null,
      candidates: [],
      usedVectorSearch: false,
    });
    batchUpsertJobMatchReviewsMock.mockResolvedValue([]);

    serverGetUserMock.mockResolvedValue({
      data: {
        user: {
          id: USER_ID,
          email: "budi@example.com",
          new_email: null,
          identities: [{ provider: "email" }],
          app_metadata: { provider: "email", providers: ["email"] },
        },
      },
      error: null,
    });
    serverUpdateUserMock.mockResolvedValue({
      data: { user: { id: USER_ID, email: "budi@example.com", new_email: null } },
      error: null,
    });
    serverSignOutMock.mockResolvedValue({ error: null });
    statelessSignInWithPasswordMock.mockResolvedValue({
      data: { user: { id: USER_ID } },
      error: null,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("resolveMatchPreferences & extractAuthProviderInfo", () => {
    it("prioritizes explicit user preferences over CV-extracted city and clusters", () => {
      const resolved = resolveMatchPreferences(
        {
          preferred_city: "Jakarta",
          identity: { location: "Depok" },
          inferred_clusters: ["software-it"],
        },
        {
          preferredCity: "Bandung",
          preferredWorkMode: "remote",
          preferredClusters: ["uiux-design", "product-ops"],
          preferredRoles: ["Product Designer", "UI/UX Designer"],
          preferredEmploymentTypes: ["internship", "full_time"],
          preferredExperienceLevels: ["intern", "fresh_grad"],
          preferredSalaryMin: 6_000_000,
          preferSalaryDisclosed: true,
        },
      );

      expect(resolved).toEqual({
        city: "Bandung",
        preferredWorkMode: "remote",
        clusters: ["uiux-design", "product-ops"],
        preferredRoles: ["Product Designer", "UI/UX Designer"],
        preferredEmploymentTypes: ["internship", "full_time"],
        preferredExperienceLevels: ["intern", "fresh_grad"],
      });
    });

    it("falls back to CV-extracted city and inferred clusters when preferences are empty", () => {
      const resolved = resolveMatchPreferences(
        {
          preferred_city: null,
          identity: { location: "Surabaya" },
          inferred_clusters: ["data-analytics"],
        },
        null,
      );

      expect(resolved).toEqual({
        city: "Surabaya",
        preferredWorkMode: null,
        clusters: ["data-analytics"],
        preferredRoles: [],
        preferredEmploymentTypes: [],
        preferredExperienceLevels: [],
      });
    });

    it("extracts email, google, and pendingEmail state from Supabase user object", () => {
      expect(
        extractAuthProviderInfo({
          new_email: "Baru@Example.com",
          identities: [{ provider: "google" }],
          app_metadata: { provider: "google", providers: ["google"] },
        }),
      ).toEqual({
        providers: ["google"],
        hasPasswordProvider: false,
        pendingEmail: "baru@example.com",
      });

      expect(
        extractAuthProviderInfo({
          identities: [{ provider: "email" }, { provider: "google" }],
          app_metadata: { providers: ["email", "google"] },
        }),
      ).toEqual({
        providers: ["email", "google"],
        hasPasswordProvider: true,
        pendingEmail: null,
      });
    });
  });

  describe("GET & PATCH /api/profile", () => {
    it("GET /api/profile rejects unverified/unauthenticated users and returns full overview on 200", async () => {
      requireVerifiedUserMock.mockResolvedValueOnce({
        ok: false,
        response: new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED" } }), {
          status: 401,
        }),
      });
      const unauthRes = await getProfile();
      expect(unauthRes.status).toBe(401);

      listUserCvStoragePathsMock.mockResolvedValueOnce([`${USER_ID}/cv.pdf`]);
      const okRes = await getProfile();
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("Cache-Control")).toBe("private, no-store");

      const json = (await okRes.json()) as {
        data: {
          profile: { email: string; fullName: string | null };
          auth: { hasPasswordProvider: boolean };
          storedCvFileCount: number;
          quotas: { cvReview: { limit: number }; deepMatch: { limit: number } };
        };
      };
      expect(json.data.profile.email).toBe("budi@example.com");
      expect(json.data.auth.hasPasswordProvider).toBe(true);
      expect(json.data.storedCvFileCount).toBe(1);
      expect(json.data.quotas.cvReview.limit).toBe(10);
      expect(json.data.quotas.deepMatch.limit).toBe(5);
    });

    it("PATCH /api/profile enforces same-origin CSRF and strict Zod schema against mass assignment", async () => {
      const csrfRes = await patchProfile(
        new Request("https://app.lamarin.id/api/profile", {
          method: "PATCH",
          headers: {
            origin: "https://evil.example",
            host: "app.lamarin.id",
            "content-type": "application/json",
          },
          body: JSON.stringify({ fullName: "Hacker" }),
        }),
      );
      expect(csrfRes.status).toBe(403);

      const massAssignRes = await patchProfile(
        new Request("https://app.lamarin.id/api/profile", {
          method: "PATCH",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({ fullName: "Budi", role: "admin" }),
        }),
      );
      expect(massAssignRes.status).toBe(400);
      expect(updateUserProfileSettingsMock).not.toHaveBeenCalled();
    });

    it("PATCH /api/profile updates fullName, preferences, syncs auth metadata, and recalculates active CV matches with 0 LLM tokens", async () => {
      updateUserProfileSettingsMock.mockResolvedValueOnce(
        makeProfileSettingsRecord({
          fullName: "Budi Pratama",
          preferredCity: "Bandung",
          preferredWorkMode: "remote",
          preferredClusters: ["software-it"],
        }),
      );
      getActiveCvProfileForUserMock.mockResolvedValueOnce({
        id: CV_ID,
        parsedProfile: {
          skills: ["TypeScript", "React"],
          years_of_experience: 1,
          inferred_clusters: ["data-analytics"],
          preferred_city: "Jakarta",
        },
      });
      findTopVectorJobCandidatesForCvMock.mockResolvedValueOnce({
        locked: false,
        cvFound: true,
        usedVectorSearch: true,
        candidates: [
          {
            id: JOB_ID,
            sourcePortal: "glints",
            sourceUrl: "https://glints.com/id/jobs/fe",
            title: "Frontend Engineer",
            companyName: "Tech Nusantara",
            companyLogoUrl: null,
            locationRaw: "Bandung",
            city: "Bandung",
            workMode: "remote",
            employmentType: "full_time",
            categoryCluster: "software-it",
            experienceLevel: "junior",
            salaryMin: 8_000_000,
            salaryMax: 12_000_000,
            salaryCurrency: "IDR",
            summaryShort: "React & TypeScript",
            requiredSkills: ["TypeScript", "React"],
            preferredSkills: [],
            isFeatured: false,
            status: "active",
            postedAt: new Date("2026-12-01T00:00:00.000Z"),
            lastSeenAt: new Date("2026-12-01T00:00:00.000Z"),
            vectorDistance: 0.2,
          },
        ],
      });

      const res = await patchProfile(
        new Request("https://app.lamarin.id/api/profile", {
          method: "PATCH",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            fullName: "Budi Pratama",
            preferredCity: "Bandung",
            preferredWorkMode: "remote",
            preferredClusters: ["software-it"],
          }),
        }),
      );

      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        data: {
          profile: { fullName: string | null; preferredCity: string | null };
          matchesRecalculated: boolean;
        };
      };
      expect(json.data.profile.fullName).toBe("Budi Pratama");
      expect(json.data.profile.preferredCity).toBe("Bandung");
      expect(json.data.matchesRecalculated).toBe(true);
      expect(serverUpdateUserMock).toHaveBeenCalledWith({
        data: { full_name: "Budi Pratama" },
      });
      expect(batchUpsertJobMatchReviewsMock).toHaveBeenCalledTimes(1);
    });

    it("PATCH /api/profile validates extended preferences and skips match recalculation when only salary preferences change", async () => {
      const tooManyRolesRes = await patchProfile(
        new Request("https://app.lamarin.id/api/profile", {
          method: "PATCH",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            preferredRoles: ["Role 1", "Role 2", "Role 3", "Role 4", "Role 5", "Role 6"],
          }),
        }),
      );
      expect(tooManyRolesRes.status).toBe(400);

      const lowSalaryRes = await patchProfile(
        new Request("https://app.lamarin.id/api/profile", {
          method: "PATCH",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            preferredSalaryMin: 100_000,
          }),
        }),
      );
      expect(lowSalaryRes.status).toBe(400);
      expect(updateUserProfileSettingsMock).not.toHaveBeenCalled();

      updateUserProfileSettingsMock.mockResolvedValueOnce(
        makeProfileSettingsRecord({
          preferredSalaryMin: 6_000_000,
          preferSalaryDisclosed: true,
        }),
      );

      const salaryOnlyRes = await patchProfile(
        new Request("https://app.lamarin.id/api/profile", {
          method: "PATCH",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            preferredSalaryMin: 6_000_000,
            preferSalaryDisclosed: true,
          }),
        }),
      );
      expect(salaryOnlyRes.status).toBe(200);
      const salaryJson = (await salaryOnlyRes.json()) as {
        data: {
          profile: { preferredSalaryMin: number | null; preferSalaryDisclosed: boolean };
          matchesRecalculated: boolean;
        };
      };
      expect(salaryJson.data.profile.preferredSalaryMin).toBe(6_000_000);
      expect(salaryJson.data.profile.preferSalaryDisclosed).toBe(true);
      expect(salaryJson.data.matchesRecalculated).toBe(false);
      expect(getActiveCvProfileForUserMock).not.toHaveBeenCalled();

      updateUserProfileSettingsMock.mockResolvedValueOnce(
        makeProfileSettingsRecord({
          preferredRoles: ["Backend Engineer", "Fullstack Developer"],
          preferredEmploymentTypes: ["internship", "full_time"],
          preferredExperienceLevels: ["fresh_grad", "junior"],
        }),
      );
      getActiveCvProfileForUserMock.mockResolvedValueOnce({
        id: CV_ID,
        parsedProfile: {
          skills: ["Go", "PostgreSQL"],
          years_of_experience: 0.5,
          inferred_clusters: ["software-it"],
          preferred_city: "Jakarta",
        },
      });
      findTopVectorJobCandidatesForCvMock.mockResolvedValueOnce({
        locked: false,
        cvFound: true,
        usedVectorSearch: true,
        candidates: [
          {
            id: JOB_ID,
            sourcePortal: "glints",
            sourceUrl: "https://glints.com/id/jobs/be",
            title: "Backend Engineer Intern",
            companyName: "Tech Nusantara",
            companyLogoUrl: null,
            locationRaw: "Jakarta",
            city: "Jakarta",
            workMode: "hybrid",
            employmentType: "internship",
            categoryCluster: "software-it",
            experienceLevel: "intern",
            salaryMin: 4_000_000,
            salaryMax: 5_000_000,
            salaryCurrency: "IDR",
            summaryShort: "Backend Go",
            requiredSkills: ["Go", "PostgreSQL"],
            preferredSkills: [],
            isFeatured: false,
            status: "active",
            postedAt: new Date("2026-12-01T00:00:00.000Z"),
            lastSeenAt: new Date("2026-12-01T00:00:00.000Z"),
            vectorDistance: 0.2,
          },
        ],
      });

      const rejectedInternLevelRes = await patchProfile(
        new Request("https://app.lamarin.id/api/profile", {
          method: "PATCH",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            preferredExperienceLevels: ["intern", "fresh_grad"],
          }),
        }),
      );
      expect(rejectedInternLevelRes.status).toBe(400);

      const fullPrefsRes = await patchProfile(
        new Request("https://app.lamarin.id/api/profile", {
          method: "PATCH",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            preferredRoles: ["Backend Engineer", "Fullstack Developer"],
            preferredEmploymentTypes: ["internship", "full_time"],
            preferredExperienceLevels: ["fresh_grad", "junior"],
          }),
        }),
      );
      expect(fullPrefsRes.status).toBe(200);
      const fullJson = (await fullPrefsRes.json()) as {
        data: {
          profile: {
            preferredRoles: string[];
            preferredEmploymentTypes: string[];
            preferredExperienceLevels: string[];
          };
          matchesRecalculated: boolean;
        };
      };
      expect(fullJson.data.profile.preferredRoles).toEqual([
        "Backend Engineer",
        "Fullstack Developer",
      ]);
      expect(fullJson.data.profile.preferredEmploymentTypes).toEqual(["internship", "full_time"]);
      expect(fullJson.data.profile.preferredExperienceLevels).toEqual(["fresh_grad", "junior"]);
      expect(fullJson.data.matchesRecalculated).toBe(true);
      expect(batchUpsertJobMatchReviewsMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("POST /api/profile/password", () => {
    it("requires currentPassword and verifies it via stateless client for password accounts", async () => {
      const missingRes = await postProfilePassword(
        new Request("https://app.lamarin.id/api/profile/password", {
          method: "POST",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({ newPassword: "NewPassword123!" }),
        }),
      );
      expect(missingRes.status).toBe(400);

      statelessSignInWithPasswordMock.mockResolvedValueOnce({
        data: { user: null },
        error: { message: "Invalid login credentials" },
      });
      const wrongRes = await postProfilePassword(
        new Request("https://app.lamarin.id/api/profile/password", {
          method: "POST",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            currentPassword: "WrongPassword123!",
            newPassword: "NewPassword123!",
          }),
        }),
      );
      expect(wrongRes.status).toBe(403);
      expect(serverUpdateUserMock).not.toHaveBeenCalled();

      const okRes = await postProfilePassword(
        new Request("https://app.lamarin.id/api/profile/password", {
          method: "POST",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            currentPassword: "OldPassword123!",
            newPassword: "NewPassword123!",
          }),
        }),
      );
      expect(okRes.status).toBe(200);
      expect(statelessSignInWithPasswordMock).toHaveBeenCalledWith({
        email: "budi@example.com",
        password: "OldPassword123!",
      });
      expect(serverUpdateUserMock).toHaveBeenCalledWith({ password: "NewPassword123!" });
      expect(serverSignOutMock).toHaveBeenCalledWith({ scope: "others" });
    });

    it("allows Google-only OAuth users to create an initial password without currentPassword", async () => {
      serverGetUserMock.mockResolvedValueOnce({
        data: {
          user: {
            id: USER_ID,
            email: "budi@example.com",
            identities: [{ provider: "google" }],
            app_metadata: { provider: "google", providers: ["google"] },
          },
        },
        error: null,
      });

      const res = await postProfilePassword(
        new Request("https://app.lamarin.id/api/profile/password", {
          method: "POST",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({ newPassword: "FirstPassword123!" }),
        }),
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        data: { updated: boolean; hadPasswordProvider: boolean; hasPasswordProvider: boolean };
      };
      expect(json.data).toMatchObject({
        updated: true,
        hadPasswordProvider: false,
        hasPasswordProvider: true,
      });
      expect(statelessSignInWithPasswordMock).not.toHaveBeenCalled();
      expect(serverUpdateUserMock).toHaveBeenCalledWith({ password: "FirstPassword123!" });
    });

    it("enforces rate limit (429)", async () => {
      checkRateLimitMock.mockResolvedValueOnce({
        allowed: false,
        limit: 5,
        remaining: 0,
        resetAt: new Date(Date.now() + 60_000),
        retryAfterSeconds: 60,
        headers: { "Retry-After": "60" },
      });

      const res = await postProfilePassword(
        new Request("https://app.lamarin.id/api/profile/password", {
          method: "POST",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            currentPassword: "OldPassword123!",
            newPassword: "NewPassword123!",
          }),
        }),
      );
      expect(res.status).toBe(429);
    });
  });

  describe("POST /api/profile/email & POST /api/profile/sessions/revoke", () => {
    it("verifies currentPassword and triggers Supabase email change with trusted redirect", async () => {
      const sameRes = await postProfileEmail(
        new Request("https://app.lamarin.id/api/profile/email", {
          method: "POST",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            newEmail: "BUDI@example.com",
            currentPassword: "OldPassword123!",
          }),
        }),
      );
      expect(sameRes.status).toBe(400);

      serverUpdateUserMock.mockResolvedValueOnce({
        data: {
          user: { id: USER_ID, email: "budi@example.com", new_email: "budi.baru@example.com" },
        },
        error: null,
      });

      const okRes = await postProfileEmail(
        new Request("https://app.lamarin.id/api/profile/email", {
          method: "POST",
          headers: makeSameOriginHeaders({ "content-type": "application/json" }),
          body: JSON.stringify({
            newEmail: "budi.baru@example.com",
            currentPassword: "OldPassword123!",
          }),
        }),
      );
      expect(okRes.status).toBe(200);
      const json = (await okRes.json()) as { data: { pendingEmail: string } };
      expect(json.data.pendingEmail).toBe("budi.baru@example.com");
      expect(serverUpdateUserMock).toHaveBeenCalledWith(
        { email: "budi.baru@example.com" },
        {
          emailRedirectTo:
            "https://app.lamarin.id/auth/confirm?type=email_change&flow=email_change&next=%2Fprofile%3Femail_change%3Dupdated",
        },
      );
    });

    it("revokes other active sessions via POST /api/profile/sessions/revoke", async () => {
      const csrfRes = await postRevokeSessions(
        new Request("https://app.lamarin.id/api/profile/sessions/revoke", {
          method: "POST",
          headers: {
            origin: "https://evil.example",
            host: "app.lamarin.id",
          },
        }),
      );
      expect(csrfRes.status).toBe(403);

      const okRes = await postRevokeSessions(
        new Request("https://app.lamarin.id/api/profile/sessions/revoke", {
          method: "POST",
          headers: makeSameOriginHeaders(),
        }),
      );
      expect(okRes.status).toBe(200);
      expect(serverSignOutMock).toHaveBeenCalledWith({ scope: "others" });
    });
  });
});
