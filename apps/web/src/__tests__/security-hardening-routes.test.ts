import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as RateLimitModule from "@/lib/rate-limit";

const {
  getCachedPortalStatusMock,
  checkDbHealthMock,
  checkRateLimitMock,
  exchangeCodeForSessionMock,
  hasSupabasePublicEnvMock,
} = vi.hoisted(() => ({
  getCachedPortalStatusMock: vi.fn(),
  checkDbHealthMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  exchangeCodeForSessionMock: vi.fn(),
  hasSupabasePublicEnvMock: vi.fn(),
}));

vi.mock("@/lib/catalog/query", () => ({
  getCachedPortalStatus: getCachedPortalStatusMock,
}));

vi.mock("@lamarin/db", () => ({
  checkDbHealth: checkDbHealthMock,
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
import { GET as getPublicStatus } from "@/app/api/status/route";
import { GET as getAuthCallback } from "@/app/auth/callback/route";
import { buildContentSecurityPolicy, proxy } from "@/proxy";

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
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("connect-src 'self' https://proj.supabase.co wss://proj.supabase.co");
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
});
