import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as CatalogQueryModule from "@/lib/catalog/query";
import type * as RateLimitModule from "@/lib/rate-limit";

const {
  getCachedPortalStatusMock,
  checkDbHealthMock,
  checkRateLimitMock,
  exchangeCodeForSessionMock,
  hasSupabasePublicEnvMock,
  createServerClientMock,
  listActiveJobsMock,
  getJobDetailByIdMock,
  getAuthSessionContextMock,
} = vi.hoisted(() => ({
  getCachedPortalStatusMock: vi.fn(),
  checkDbHealthMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  exchangeCodeForSessionMock: vi.fn(),
  hasSupabasePublicEnvMock: vi.fn(),
  createServerClientMock: vi.fn(),
  listActiveJobsMock: vi.fn(),
  getJobDetailByIdMock: vi.fn(),
  getAuthSessionContextMock: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: createServerClientMock,
}));

vi.mock("@/lib/catalog/query", async (importOriginal) => {
  const actual = await importOriginal<typeof CatalogQueryModule>();
  return {
    ...actual,
    getCachedPortalStatus: getCachedPortalStatusMock,
  };
});

vi.mock("@/lib/auth", () => ({
  getAuthSessionContext: getAuthSessionContextMock,
}));

vi.mock("@lamarin/db", () => ({
  checkDbHealth: checkDbHealthMock,
  listActiveJobs: listActiveJobsMock,
  getJobDetailById: getJobDetailByIdMock,
  getActiveCvRefForUser: vi.fn().mockResolvedValue(null),
  getSavedApplicationsByJobIds: vi.fn().mockResolvedValue({}),
  isValidUuid: (val: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val),
  InvalidCursorError: class InvalidCursorError extends Error {},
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
      exchangeCodeForSession: exchangeCodeForSessionMock,
    },
  }),
}));

import { GET as getHealth } from "@/app/api/health/route";
import { GET as getJobDetail } from "@/app/api/jobs/[id]/route";
import { GET as getJobs } from "@/app/api/jobs/route";
import { GET as getPublicStatus } from "@/app/api/status/route";
import { GET as getAuthCallback } from "@/app/auth/callback/route";
import { buildContentSecurityPolicy, isPublicStatelessApiPath, proxy } from "@/proxy";

const ALLOWED_RL = {
  allowed: true,
  limit: 60,
  remaining: 59,
  resetAt: new Date("2026-12-04T12:01:00.000Z"),
  retryAfterSeconds: 0,
  headers: {
    "X-RateLimit-Limit": "60",
    "X-RateLimit-Remaining": "59",
    "X-RateLimit-Reset": "1796385660",
  },
};

describe("Security Hardening Routes & CSP Nonce Proxy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");
    vi.stubEnv("RATE_LIMIT_SALT", "test-security-salt");
    checkRateLimitMock.mockResolvedValue({ ...ALLOWED_RL });
    hasSupabasePublicEnvMock.mockReturnValue(true);
    exchangeCodeForSessionMock.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("GET /api/status returns redacted public DTO without triggeredByUserId, githubRunId, or errorSummary", async () => {
    getCachedPortalStatusMock.mockResolvedValue({
      totalActiveJobs: 42,
      totalVectorReadyJobs: 40,
      lastGlobalSyncAt: "2026-12-04T02:00:00.000Z",
      portals: [
        {
          portal: "glints",
          displayName: "Glints",
          activeJobsCount: 20,
          lastJobSeenAt: "2026-12-04T02:00:00.000Z",
          latestRun: {
            id: "run-1",
            status: "failed",
            triggeredBy: "manual",
            jobsFound: 0,
            jobsInserted: 0,
            jobsUpdated: 0,
            jobsArchived: 0,
            vectorIndexedCount: 0,
            hasError: true,
            startedAt: "2026-12-04T01:55:00.000Z",
            finishedAt: "2026-12-04T02:00:00.000Z",
          },
        },
      ],
      clusters: [],
      recentRuns: [
        {
          id: "run-1",
          portal: "glints",
          status: "failed",
          triggeredBy: "manual",
          jobsFound: 0,
          jobsInserted: 0,
          jobsUpdated: 0,
          jobsArchived: 0,
          vectorIndexedCount: 0,
          hasError: true,
          startedAt: "2026-12-04T01:55:00.000Z",
          finishedAt: "2026-12-04T02:00:00.000Z",
        },
      ],
    });

    const res = await getPublicStatus(new Request("https://app.lamarin.id/api/status"));
    const raw = await res.text();
    expect(res.status).toBe(200);
    expect(raw).not.toContain("triggeredByUserId");
    expect(raw).not.toContain("githubRunId");
    expect(raw).not.toContain("errorSummary");
    expect(raw).toContain('"hasError":true');
  });

  it("GET /api/health enforces IP rate limiting (429) and redacts pgvector metadata in production", async () => {
    checkDbHealthMock.mockResolvedValue({
      ok: true,
      pgvectorVersion: "0.8.0",
      supportsIterativeScan: true,
      latencyMs: 12,
    });

    vi.stubEnv("NODE_ENV", "production");
    const prodRes = await getHealth(new Request("https://app.lamarin.id/api/health"));
    const prodJson = (await prodRes.json()) as {
      data: { ok: boolean; db: Record<string, unknown> };
    };
    expect(prodRes.status).toBe(200);
    expect(prodRes.headers.get("Cache-Control")).toBe("no-store");
    expect(prodJson.data.db).toEqual({ ok: true, latencyMs: 12 });
    expect(prodJson.data.db).not.toHaveProperty("pgvectorVersion");
    expect(prodJson.data.db).not.toHaveProperty("supportsIterativeScan");

    vi.stubEnv("NODE_ENV", "development");
    const devRes = await getHealth(new Request("https://app.lamarin.id/api/health"));
    const devJson = (await devRes.json()) as {
      data: { ok: boolean; db: Record<string, unknown> };
    };
    expect(devRes.status).toBe(200);
    expect(devJson.data.db.pgvectorVersion).toBe("0.8.0");
    expect(devJson.data.db.supportsIterativeScan).toBe(true);

    checkRateLimitMock.mockResolvedValueOnce({
      allowed: false,
      limit: 60,
      remaining: 0,
      resetAt: new Date("2026-12-04T12:01:00.000Z"),
      retryAfterSeconds: 30,
      headers: {
        "X-RateLimit-Limit": "60",
        "X-RateLimit-Remaining": "0",
        "Retry-After": "30",
      },
    });
    const rlRes = await getHealth(new Request("https://app.lamarin.id/api/health"));
    expect(rlRes.status).toBe(429);
    expect(checkDbHealthMock).toHaveBeenCalledTimes(2);
  });

  it("GET /auth/callback sets Cache-Control: no-store on both success and error redirects", async () => {
    const okRes = await getAuthCallback(
      new NextRequest("https://app.lamarin.id/auth/callback?code=pkce-123&next=/tracker"),
    );
    expect(okRes.status).toBe(307);
    expect(okRes.headers.get("location")).toBe("https://app.lamarin.id/tracker");
    expect(okRes.headers.get("Cache-Control")).toBe("no-store");

    const errRes = await getAuthCallback(new NextRequest("https://app.lamarin.id/auth/callback"));
    expect(errRes.status).toBe(307);
    expect(errRes.headers.get("location")).toBe("https://app.lamarin.id/login?error=oauth_failed");
    expect(errRes.headers.get("Cache-Control")).toBe("no-store");
  });

  it("buildContentSecurityPolicy emits strict per-request nonce without script unsafe-inline in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://lamarin.id");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");

    const csp = buildContentSecurityPolicy("test-nonce-123");
    expect(csp).toContain("script-src 'self' 'nonce-test-nonce-123' 'strict-dynamic'");
    expect(csp).toContain("https://accounts.google.com/gsi/client");
    expect(csp).toContain("style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain(
      "connect-src 'self' https://proj.supabase.co wss://proj.supabase.co https://accounts.google.com/gsi/",
    );
    expect(csp).toContain("https://vitals.vercel-insights.com");
    expect(csp).toContain("https://va.vercel-scripts.com");
    expect(csp).toContain("frame-src 'self' https://accounts.google.com/gsi/");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("proxy emits distinct per-request CSP nonces and sets no-store on protected redirects", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");

    const res1 = await proxy(new NextRequest("https://app.lamarin.id/"));
    const res2 = await proxy(new NextRequest("https://app.lamarin.id/"));

    const csp1 = res1.headers.get("Content-Security-Policy") ?? "";
    const csp2 = res2.headers.get("Content-Security-Policy") ?? "";
    const nonce1 = /'nonce-([^']+)'/.exec(csp1)?.[1];
    const nonce2 = /'nonce-([^']+)'/.exec(csp2)?.[1];

    expect(nonce1).toBeTruthy();
    expect(nonce2).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);

    const protectedRes = await proxy(new NextRequest("https://app.lamarin.id/cv"));
    expect(protectedRes.status).toBe(307);
    expect(protectedRes.headers.get("Cache-Control")).toBe("no-store");
    expect(protectedRes.headers.get("Content-Security-Policy")).toContain("'strict-dynamic'");
  });

  it("proxy skips Supabase session refresh (no Set-Cookie) on stateless public APIs and fails closed on missing NEXT_PUBLIC_APP_URL in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");

    expect(isPublicStatelessApiPath("/api/status")).toBe(true);
    expect(isPublicStatelessApiPath("/api/jobs/facets")).toBe(true);
    expect(isPublicStatelessApiPath("/api/health")).toBe(true);
    expect(isPublicStatelessApiPath("/api/internal/revalidate")).toBe(true);
    expect(isPublicStatelessApiPath("/api/monitoring/client-error")).toBe(true);
    expect(isPublicStatelessApiPath("/api/cv")).toBe(false);

    for (const apiPath of [
      "/api/status",
      "/api/jobs/facets",
      "/api/health",
      "/api/internal/revalidate",
      "/api/monitoring/client-error",
    ]) {
      const res = await proxy(
        new NextRequest(`https://app.lamarin.id${apiPath}`, {
          headers: { cookie: "sb-proj-auth-token=stale-token" },
        }),
      );
      expect(res.headers.get("set-cookie")).toBeNull();
    }
    expect(createServerClientMock).not.toHaveBeenCalled();

    const guestPublicApiRes = await proxy(new NextRequest("https://app.lamarin.id/api/jobs"));
    expect(guestPublicApiRes.status).toBe(200);
    expect(createServerClientMock).not.toHaveBeenCalled();

    // Missing NEXT_PUBLIC_APP_URL in production must fail closed (500) rather than reflecting request Host
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    const failClosedRes = await proxy(
      new NextRequest("https://evil.example.com/cv", {
        headers: { host: "evil.example.com" },
      }),
    );
    expect(failClosedRes.status).toBe(500);
    expect(failClosedRes.headers.get("location")).toBeNull();
    expect(failClosedRes.headers.get("Cache-Control")).toBe("no-store");
  });

  it("GET /api/jobs and GET /api/jobs/[id] always emit Vary: Cookie and force private, no-store whenever a Supabase auth cookie is present", async () => {
    getAuthSessionContextMock.mockResolvedValue(null);
    listActiveJobsMock.mockResolvedValue({
      items: [],
      nextCursor: null,
      hasNextPage: false,
    });
    const jobId = "33333333-3333-4333-8333-333333333333";
    getJobDetailByIdMock.mockResolvedValue({
      id: jobId,
      title: "Frontend Engineer",
    });

    const guestJobsRes = await getJobs(new Request("https://app.lamarin.id/api/jobs"));
    expect(guestJobsRes.status).toBe(200);
    expect(guestJobsRes.headers.get("Vary")).toBe("Cookie");
    expect(guestJobsRes.headers.get("Cache-Control")).toContain("public, s-maxage=30");

    const cookieJobsRes = await getJobs(
      new Request("https://app.lamarin.id/api/jobs", {
        headers: { cookie: "sb-proj-auth-token=expired-or-refreshing" },
      }),
    );
    expect(cookieJobsRes.status).toBe(200);
    expect(cookieJobsRes.headers.get("Vary")).toBe("Cookie");
    expect(cookieJobsRes.headers.get("Cache-Control")).toBe("private, no-store");

    const guestDetailRes = await getJobDetail(
      new Request(`https://app.lamarin.id/api/jobs/${jobId}`),
      { params: Promise.resolve({ id: jobId }) },
    );
    expect(guestDetailRes.status).toBe(200);
    expect(guestDetailRes.headers.get("Vary")).toBe("Cookie");
    expect(guestDetailRes.headers.get("Cache-Control")).toContain("public, s-maxage=60");

    const cookieDetailRes = await getJobDetail(
      new Request(`https://app.lamarin.id/api/jobs/${jobId}`, {
        headers: { cookie: "sb-proj-auth-token.0=chunk" },
      }),
      { params: Promise.resolve({ id: jobId }) },
    );
    expect(cookieDetailRes.status).toBe(200);
    expect(cookieDetailRes.headers.get("Vary")).toBe("Cookie");
    expect(cookieDetailRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(checkRateLimitMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        bucketKey: expect.stringMatching(/^api:jobs:ip:[0-9a-f]{64}$/),
        limit: 300,
        windowSeconds: 60,
      }),
    );
    expect(checkRateLimitMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        bucketKey: expect.stringMatching(/^api:jobs:ip:[0-9a-f]{64}$/),
        limit: 300,
        windowSeconds: 60,
      }),
    );

    getAuthSessionContextMock.mockResolvedValue({
      userId: "user-catalog-123",
      email: "user@kampus.ac.id",
      emailConfirmedAt: "2026-12-01T00:00:00.000Z",
      isVerified: true,
      role: "user",
      fullName: "User Kampus",
      avatarUrl: null,
    });

    const authJobsRes = await getJobs(
      new Request("https://app.lamarin.id/api/jobs", {
        headers: { cookie: "sb-proj-auth-token=valid" },
      }),
    );
    expect(authJobsRes.status).toBe(200);
    expect(checkRateLimitMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bucketKey: "api:jobs:user:user-catalog-123",
        limit: 120,
        windowSeconds: 60,
      }),
    );

    const authDetailRes = await getJobDetail(
      new Request(`https://app.lamarin.id/api/jobs/${jobId}`, {
        headers: { cookie: "sb-proj-auth-token=valid" },
      }),
      { params: Promise.resolve({ id: jobId }) },
    );
    expect(authDetailRes.status).toBe(200);
    expect(checkRateLimitMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bucketKey: "api:job-detail:user:user-catalog-123",
        limit: 120,
        windowSeconds: 60,
      }),
    );
  });

  it("proxy redirects both user_banned errors and future banned_until users on protected routes to /login?error=account_suspended", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");

    const signOutMock = vi.fn().mockResolvedValue({ error: null });
    createServerClientMock.mockReturnValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: { status: 403, code: "user_banned", message: "User is banned" },
        }),
        signOut: signOutMock,
      },
    });

    const errorBannedRes = await proxy(new NextRequest("https://app.lamarin.id/cv"));
    expect(errorBannedRes.status).toBe(307);
    expect(errorBannedRes.headers.get("location")).toBe(
      "https://app.lamarin.id/login?error=account_suspended",
    );
    expect(signOutMock).toHaveBeenCalledWith({ scope: "local" });

    const signOutMock2 = vi.fn().mockResolvedValue({ error: null });
    createServerClientMock.mockReturnValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              email: "banned@example.com",
              email_confirmed_at: "2026-12-01T00:00:00.000Z",
              banned_until: new Date(Date.now() + 3_600_000).toISOString(),
            },
          },
          error: null,
        }),
        signOut: signOutMock2,
      },
    });

    const untilBannedRes = await proxy(new NextRequest("https://app.lamarin.id/admin"));
    expect(untilBannedRes.status).toBe(307);
    expect(untilBannedRes.headers.get("location")).toBe(
      "https://app.lamarin.id/login?error=account_suspended",
    );
    expect(signOutMock2).toHaveBeenCalledWith({ scope: "local" });
  });
});
