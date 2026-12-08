import type * as DbModule from "@lamarin/db";
import {
  type AdminAiUsageSummaryDto,
  type AdminFeedbackItemDto,
  type AdminFeedbackSummaryDto,
  type AdminJobCurationItemDto,
  InvalidCursorError,
  type PortalStatusSummaryDto,
  type ScrapeRunSummaryDto,
} from "@lamarin/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getAdminAiUsage } from "@/app/api/admin/ai-usage/route";
import { GET as getAdminFeedback } from "@/app/api/admin/feedback/route";
import { PATCH as patchAdminJob } from "@/app/api/admin/jobs/[id]/route";
import { GET as getAdminScraper } from "@/app/api/admin/scraper/route";
import { POST as triggerAdminScraper } from "@/app/api/admin/scraper/trigger/route";
import { FEEDBACK_CSV_HEADERS, formatFeedbackCsvRow, sanitizeCsvCell } from "@/lib/admin/csv";
import type * as RateLimitModule from "@/lib/rate-limit";

const {
  getSupabaseUserMock,
  getUserProfileRoleMock,
  checkRateLimitMock,
  deleteRateLimitBucketMock,
  revalidateTagMock,
  getPortalStatusSummaryMock,
  listAdminScrapeRunsMock,
  listAdminJobsForCurationMock,
  updateAdminJobCurationMock,
  listAdminFeedbackMock,
  getAdminFeedbackSummaryMock,
  recordManualQueuedScrapeRunMock,
  recordAdminAuditLogMock,
  getAdminAiUsageSummaryMock,
} = vi.hoisted(() => ({
  getSupabaseUserMock: vi.fn(),
  getUserProfileRoleMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  deleteRateLimitBucketMock: vi.fn(),
  revalidateTagMock: vi.fn(),
  getPortalStatusSummaryMock: vi.fn(),
  listAdminScrapeRunsMock: vi.fn(),
  listAdminJobsForCurationMock: vi.fn(),
  updateAdminJobCurationMock: vi.fn(),
  listAdminFeedbackMock: vi.fn(),
  getAdminFeedbackSummaryMock: vi.fn(),
  recordManualQueuedScrapeRunMock: vi.fn(),
  recordAdminAuditLogMock: vi.fn(),
  getAdminAiUsageSummaryMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: revalidateTagMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  hasSupabasePublicEnv: () => true,
  createServerSupabaseClient: async () => ({
    auth: {
      getUser: getSupabaseUserMock,
    },
  }),
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof RateLimitModule>();
  return {
    ...actual,
    checkRateLimit: checkRateLimitMock,
    deleteRateLimitBucket: deleteRateLimitBucketMock,
  };
});

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    getUserProfileRole: getUserProfileRoleMock,
    getPortalStatusSummary: getPortalStatusSummaryMock,
    listAdminScrapeRuns: listAdminScrapeRunsMock,
    listAdminJobsForCuration: listAdminJobsForCurationMock,
    updateAdminJobCuration: updateAdminJobCurationMock,
    listAdminFeedback: listAdminFeedbackMock,
    getAdminFeedbackSummary: getAdminFeedbackSummaryMock,
    recordManualQueuedScrapeRun: recordManualQueuedScrapeRunMock,
    recordAdminAuditLog: recordAdminAuditLogMock,
    getAdminAiUsageSummary: getAdminAiUsageSummaryMock,
  };
});

const ADMIN_USER_ID = "11111111-1111-4111-8111-111111111111";
const NORMAL_USER_ID = "22222222-2222-4222-8222-222222222222";
const TEST_JOB_ID = "33333333-3333-4333-8333-333333333333";
const TEST_RUN_ID = "44444444-4444-4444-8444-444444444444";
const TEST_FEEDBACK_ID = "55555555-5555-4555-8555-555555555555";

const ALLOWED_DISPATCH_RL = {
  allowed: true,
  hits: 1,
  limit: 1,
  remaining: 0,
  resetAt: new Date("2026-12-03T12:05:00.000Z"),
  retryAfterSeconds: 0,
  headers: {
    "X-RateLimit-Limit": "1",
    "X-RateLimit-Remaining": "0",
    "X-RateLimit-Reset": "1796299500",
  },
};

const BLOCKED_DISPATCH_RL = {
  allowed: false,
  hits: 2,
  limit: 1,
  remaining: 0,
  resetAt: new Date("2026-12-03T12:05:00.000Z"),
  retryAfterSeconds: 290,
  headers: {
    "X-RateLimit-Limit": "1",
    "X-RateLimit-Remaining": "0",
    "X-RateLimit-Reset": "1796299500",
    "Retry-After": "290",
  },
};

const SAMPLE_STATUS_SUMMARY: PortalStatusSummaryDto = {
  totalActiveJobs: 120,
  totalVectorReadyJobs: 118,
  lastGlobalSyncAt: "2026-12-03T02:00:00.000Z",
  portals: [
    {
      portal: "glints",
      displayName: "Glints",
      activeJobsCount: 45,
      lastJobSeenAt: "2026-12-03T02:00:00.000Z",
      latestRun: {
        id: TEST_RUN_ID,
        status: "success",
        triggeredBy: "cron",
        jobsFound: 50,
        jobsInserted: 10,
        jobsUpdated: 35,
        jobsArchived: 2,
        vectorIndexedCount: 45,
        errorSummary: null,
        startedAt: "2026-12-03T01:55:00.000Z",
        finishedAt: "2026-12-03T02:00:00.000Z",
      },
    },
  ],
  clusters: [{ cluster: "software-it", count: 80 }],
  recentRuns: [],
};

const SAMPLE_SCRAPE_RUN: ScrapeRunSummaryDto = {
  id: TEST_RUN_ID,
  triggeredBy: "manual",
  triggeredByUserId: ADMIN_USER_ID,
  githubRunId: "998877",
  sourcePortal: "glints",
  status: "success",
  jobsFound: 30,
  jobsInserted: 8,
  jobsUpdated: 22,
  jobsArchived: 0,
  vectorIndexedCount: 30,
  errorSummary: null,
  startedAt: "2026-12-03T02:00:00.000Z",
  finishedAt: "2026-12-03T02:03:00.000Z",
};

const SAMPLE_JOB_ITEM: AdminJobCurationItemDto = {
  id: TEST_JOB_ID,
  title: "Backend Engineer Intern",
  companyName: "PT Nusantara Digital",
  sourcePortal: "glints",
  categoryCluster: "software-it",
  status: "active",
  isFeatured: false,
  lastSeenAt: new Date("2026-12-03T01:00:00.000Z"),
  createdAt: new Date("2026-12-01T01:00:00.000Z"),
};

const SAMPLE_FEEDBACK_SUMMARY: AdminFeedbackSummaryDto = {
  totalCount: 2,
  avgUsability: 4.5,
  avgUi: 5,
  avgBusinessValue: 4.5,
  roleBreakdown: [
    {
      role: "Mahasiswa",
      count: 2,
      avgUsability: 4.5,
      avgUi: 5,
      avgBusinessValue: 4.5,
    },
  ],
};

const SAMPLE_FEEDBACK_ITEM: AdminFeedbackItemDto = {
  id: TEST_FEEDBACK_ID,
  userId: NORMAL_USER_ID,
  visitorName: "Raka Pratama",
  visitorRole: "Mahasiswa",
  ratingUsability: 5,
  ratingUi: 5,
  ratingBusinessValue: 4,
  comment: "Sangat membantu mencari magang.",
  createdAt: new Date("2026-12-03T01:30:00.000Z"),
};

function mockSessionUser(options: {
  userId: string;
  email: string;
  verified: boolean;
  role: "admin" | "user";
}) {
  getSupabaseUserMock.mockResolvedValue({
    data: {
      user: {
        id: options.userId,
        email: options.email,
        email_confirmed_at: options.verified ? "2026-12-01T00:00:00.000Z" : null,
        user_metadata: { full_name: "Tester" },
      },
    },
    error: null,
  });
  getUserProfileRoleMock.mockResolvedValue({
    id: options.userId,
    role: options.role,
  });
}

function buildSameOriginRequest(
  url: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Request {
  const headers = new Headers({
    host: "localhost:3000",
    origin: "http://localhost:3000",
    ...init.headers,
  });
  if (init.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new Request(url, {
    method: init.method ?? "GET",
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

describe("M6 Admin CSV Guard & Admin API Routes", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");

    mockSessionUser({
      userId: ADMIN_USER_ID,
      email: "admin@lamarin.id",
      verified: true,
      role: "admin",
    });

    checkRateLimitMock.mockResolvedValue(ALLOWED_DISPATCH_RL);
    deleteRateLimitBucketMock.mockResolvedValue(undefined);
    recordManualQueuedScrapeRunMock.mockResolvedValue(TEST_RUN_ID);
    recordAdminAuditLogMock.mockResolvedValue("audit-1");
    getPortalStatusSummaryMock.mockResolvedValue(SAMPLE_STATUS_SUMMARY);
    listAdminScrapeRunsMock.mockResolvedValue({
      items: [SAMPLE_SCRAPE_RUN],
      nextCursor: null,
      hasNextPage: false,
    });
    listAdminJobsForCurationMock.mockResolvedValue({
      items: [SAMPLE_JOB_ITEM],
      nextCursor: null,
      hasNextPage: false,
    });
    updateAdminJobCurationMock.mockResolvedValue({
      ...SAMPLE_JOB_ITEM,
      isFeatured: true,
    });
    getAdminFeedbackSummaryMock.mockResolvedValue(SAMPLE_FEEDBACK_SUMMARY);
    listAdminFeedbackMock.mockResolvedValue({
      items: [SAMPLE_FEEDBACK_ITEM],
      nextCursor: null,
      hasNextPage: false,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  describe("Pure CSV Formula-Injection Guard (sanitizeCsvCell & formatFeedbackCsvRow)", () => {
    it("converts null and undefined to empty string", () => {
      expect(sanitizeCsvCell(null)).toBe("");
      expect(sanitizeCsvCell(undefined)).toBe("");
      expect(sanitizeCsvCell("")).toBe("");
    });

    it("neutralizes formula prefixes (=, +, -, @, \\t, \\r) even after leading whitespace", () => {
      expect(sanitizeCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
      expect(sanitizeCsvCell("+2+2")).toBe("'+2+2");
      expect(sanitizeCsvCell("-1+1")).toBe("'-1+1");
      expect(sanitizeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
      expect(sanitizeCsvCell("\t=1")).toBe("'\t=1");
      expect(sanitizeCsvCell("   =1+1")).toBe("'   =1+1");
      expect(sanitizeCsvCell(" \t +SUM(A1:A2)")).toBe("' \t +SUM(A1:A2)");
      expect(sanitizeCsvCell("\r=1")).toBe('"\'\r=1"');
    });

    it("applies RFC-4180 double-quote escaping and quoting for commas, semicolons, quotes, and newlines", () => {
      expect(sanitizeCsvCell('=HYPERLINK("https://evil.com","Klik")')).toBe(
        '"\'=HYPERLINK(""https://evil.com"",""Klik"")"',
      );
      expect(sanitizeCsvCell('Bagus, "cepat" sekali\nTerima kasih')).toBe(
        '"Bagus, ""cepat"" sekali\nTerima kasih"',
      );
      expect(sanitizeCsvCell("Mantap; =CMD()")).toBe('"Mantap; =CMD()"');
      expect(sanitizeCsvCell("=1;2")).toBe('"\'=1;2"');
      expect(sanitizeCsvCell("Normal teks")).toBe("Normal teks");
      expect(sanitizeCsvCell(5)).toBe("5");
    });

    it("formats feedback item rows matching FEEDBACK_CSV_HEADERS order", () => {
      expect(FEEDBACK_CSV_HEADERS).toEqual([
        "id",
        "visitor_name",
        "visitor_role",
        "rating_usability",
        "rating_ui",
        "rating_business_value",
        "comment",
        "created_at",
      ]);

      const row = formatFeedbackCsvRow({
        ...SAMPLE_FEEDBACK_ITEM,
        visitorName: "=CMD|'/C calc'!A0",
        comment: 'Hebat, "mantap"!',
      });

      expect(row).toBe(
        `${TEST_FEEDBACK_ID},'=CMD|'/C calc'!A0,Mahasiswa,5,5,4,"Hebat, ""mantap""!",2026-12-03T01:30:00.000Z`,
      );
    });
  });

  describe("Authorization across all 4 admin endpoints", () => {
    it("returns 403 FORBIDDEN on ALL 4 admin endpoints for verified non-admin users", async () => {
      mockSessionUser({
        userId: NORMAL_USER_ID,
        email: "mahasiswa@kampus.ac.id",
        verified: true,
        role: "user",
      });

      const resScraper = await getAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper"),
      );
      expect(resScraper.status).toBe(403);
      expect((await resScraper.json()).error.code).toBe("FORBIDDEN");

      const resTrigger = await triggerAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper/trigger", {
          method: "POST",
          body: { portal: "all" },
        }),
      );
      expect(resTrigger.status).toBe(403);
      expect((await resTrigger.json()).error.code).toBe("FORBIDDEN");

      const resJobPatch = await patchAdminJob(
        buildSameOriginRequest(`http://localhost:3000/api/admin/jobs/${TEST_JOB_ID}`, {
          method: "PATCH",
          body: { isFeatured: true },
        }),
        { params: Promise.resolve({ id: TEST_JOB_ID }) },
      );
      expect(resJobPatch.status).toBe(403);
      expect((await resJobPatch.json()).error.code).toBe("FORBIDDEN");

      const resFeedbackJson = await getAdminFeedback(
        buildSameOriginRequest("http://localhost:3000/api/admin/feedback"),
      );
      expect(resFeedbackJson.status).toBe(403);
      expect((await resFeedbackJson.json()).error.code).toBe("FORBIDDEN");

      const resFeedbackCsv = await getAdminFeedback(
        buildSameOriginRequest("http://localhost:3000/api/admin/feedback?format=csv"),
      );
      expect(resFeedbackCsv.status).toBe(403);
      expect((await resFeedbackCsv.json()).error.code).toBe("FORBIDDEN");
    });

    it("returns 401 UNAUTHENTICATED when no user session exists", async () => {
      getSupabaseUserMock.mockResolvedValue({ data: { user: null }, error: null });

      const res = await getAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper"),
      );
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
    });

    it("returns 403 EMAIL_NOT_VERIFIED when user email is unverified", async () => {
      mockSessionUser({
        userId: ADMIN_USER_ID,
        email: "admin@lamarin.id",
        verified: false,
        role: "admin",
      });

      const res = await getAdminFeedback(
        buildSameOriginRequest("http://localhost:3000/api/admin/feedback"),
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("EMAIL_NOT_VERIFIED");
    });
  });

  describe("GET /api/admin/scraper", () => {
    it("fetches summary, scrapeRuns, curationJobs, and feedbackSummary concurrently with private no-store", async () => {
      const res = await getAdminScraper(
        buildSameOriginRequest(
          "http://localhost:3000/api/admin/scraper?portal=glints&jobStatus=active&q=Backend",
        ),
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(res.headers.get("Server-Timing")).toBeTruthy();

      expect(listAdminScrapeRunsMock).toHaveBeenCalledWith(
        expect.objectContaining({
          portal: "glints",
          status: "all",
          cursor: null,
        }),
      );
      expect(listAdminJobsForCurationMock).toHaveBeenCalledWith(
        expect.objectContaining({
          q: "Backend",
          portal: "glints",
          status: "active",
          cursor: null,
        }),
      );

      const body = await res.json();
      expect(body.data.statusSummary.totalActiveJobs).toBe(120);
      expect(body.data.scrapeRuns.items).toHaveLength(1);
      expect(body.data.curationJobs.items).toHaveLength(1);
      expect(body.data.feedbackSummary.totalCount).toBe(2);
    });
  });

  describe("POST /api/admin/scraper/trigger", () => {
    it("enforces same-origin CSRF protection with 403 INVALID_ORIGIN", async () => {
      const req = new Request("http://localhost:3000/api/admin/scraper/trigger", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "https://evil.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ portal: "all" }),
      });

      const res = await triggerAdminScraper(req);
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("INVALID_ORIGIN");
      expect(checkRateLimitMock).not.toHaveBeenCalled();
    });

    it("returns 503 AI_UNAVAILABLE when GitHub dispatch env vars are not configured without consuming cooldown", async () => {
      vi.stubEnv("GITHUB_DISPATCH_TOKEN", "");
      vi.stubEnv("GITHUB_REPO_OWNER", "");
      vi.stubEnv("GITHUB_REPO_NAME", "");

      const res = await triggerAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper/trigger", {
          method: "POST",
          body: { portal: "all" },
        }),
      );

      expect(res.status).toBe(503);
      expect(checkRateLimitMock).not.toHaveBeenCalled();
      expect(recordManualQueuedScrapeRunMock).not.toHaveBeenCalled();
      const body = await res.json();
      expect(body.error.code).toBe("AI_UNAVAILABLE");
      expect(body.error.message).toBe(
        "Konfigurasi GitHub Actions dispatch belum tersedia di environment server.",
      );
    });

    it("enforces global 5-minute (300s) cooldown returning 429 RATE_LIMITED", async () => {
      vi.stubEnv("GITHUB_DISPATCH_TOKEN", "ghp_test_token");
      vi.stubEnv("GITHUB_REPO_OWNER", "lamarin-org");
      vi.stubEnv("GITHUB_REPO_NAME", "lamarin-app");
      checkRateLimitMock.mockResolvedValue(BLOCKED_DISPATCH_RL);

      const res = await triggerAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper/trigger", {
          method: "POST",
          body: { portal: "glints" },
        }),
      );

      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("290");
      expect(checkRateLimitMock).toHaveBeenCalledWith({
        bucketKey: "admin:scraper:workflow-dispatch",
        limit: 1,
        windowSeconds: 300,
      });

      const body = await res.json();
      expect(body.error.code).toBe("RATE_LIMITED");
      expect(body.error.message).toBe(
        "Sinkronisasi manual baru saja dipicu. Tunggu 5 menit sebelum memicu ulang.",
      );
    });

    it("releases cooldown bucket when GitHub dispatch fails or returns non-OK", async () => {
      vi.stubEnv("GITHUB_DISPATCH_TOKEN", "ghp_test_token");
      vi.stubEnv("GITHUB_REPO_OWNER", "lamarin-org");
      vi.stubEnv("GITHUB_REPO_NAME", "lamarin-app");

      globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error("timeout"));

      const errRes = await triggerAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper/trigger", {
          method: "POST",
          body: { portal: "glints" },
        }),
      );
      expect(errRes.status).toBe(503);
      expect(deleteRateLimitBucketMock).toHaveBeenCalledTimes(1);
      expect(deleteRateLimitBucketMock).toHaveBeenCalledWith("admin:scraper:workflow-dispatch");
      expect(recordManualQueuedScrapeRunMock).not.toHaveBeenCalled();

      deleteRateLimitBucketMock.mockClear();
      globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 502 }));

      const nonOkRes = await triggerAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper/trigger", {
          method: "POST",
          body: { portal: "dealls" },
        }),
      );
      expect(nonOkRes.status).toBe(503);
      expect(deleteRateLimitBucketMock).toHaveBeenCalledTimes(1);
      expect(deleteRateLimitBucketMock).toHaveBeenCalledWith("admin:scraper:workflow-dispatch");
      expect(recordManualQueuedScrapeRunMock).not.toHaveBeenCalled();
    });

    it("dispatches GitHub workflow_dispatch, records queued manual run, and returns 202 without leaking token", async () => {
      const secretToken = "ghp_super_secret_dispatch_token_12345";
      vi.stubEnv("GITHUB_DISPATCH_TOKEN", secretToken);
      vi.stubEnv("GITHUB_REPO_OWNER", "lamarin-org");
      vi.stubEnv("GITHUB_REPO_NAME", "lamarin-app");

      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
      globalThis.fetch = fetchMock;

      const res = await triggerAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper/trigger", {
          method: "POST",
          body: { portal: "kalibrr" },
        }),
      );

      expect(res.status).toBe(202);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(deleteRateLimitBucketMock).not.toHaveBeenCalled();
      expect(recordManualQueuedScrapeRunMock).toHaveBeenCalledWith({
        portal: "kalibrr",
        triggeredByUserId: ADMIN_USER_ID,
      });
      expect(revalidateTagMock).toHaveBeenCalledWith("portal-status", { expire: 0 });

      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(calledUrl).toBe(
        "https://api.github.com/repos/lamarin-org/lamarin-app/actions/workflows/scrape-jobs.yml/dispatches",
      );
      expect(calledInit.method).toBe("POST");
      expect(calledInit.redirect).toBe("manual");
      expect(JSON.parse(String(calledInit.body))).toEqual({
        ref: "main",
        inputs: { portal: "kalibrr" },
      });

      const authHeader = new Headers(calledInit.headers).get("Authorization");
      expect(authHeader).toBe(`Bearer ${secretToken}`);

      const rawJson = await res.text();
      expect(rawJson).not.toContain(secretToken);
      const body = JSON.parse(rawJson);
      expect(body.data.dispatched).toBe(true);
      expect(body.data.portal).toBe("kalibrr");
      expect(body.data.queuedRunId).toBe(TEST_RUN_ID);
      expect(typeof body.data.triggeredAt).toBe("string");
    });

    it("still returns 202 when best-effort recordManualQueuedScrapeRun fails", async () => {
      vi.stubEnv("GITHUB_DISPATCH_TOKEN", "ghp_test_token");
      vi.stubEnv("GITHUB_REPO_OWNER", "lamarin-org");
      vi.stubEnv("GITHUB_REPO_NAME", "lamarin-app");
      globalThis.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
      recordManualQueuedScrapeRunMock.mockRejectedValueOnce(new Error("db write skipped"));

      const res = await triggerAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper/trigger", {
          method: "POST",
          body: { portal: "all" },
        }),
      );

      expect(res.status).toBe(202);
      const body = await res.json();
      expect(body.data.dispatched).toBe(true);
      expect(body.data.queuedRunId).toBeNull();
    });

    it("rejects malformed GITHUB_REPO_OWNER or GITHUB_REPO_NAME with 503 before calling fetch", async () => {
      vi.stubEnv("GITHUB_DISPATCH_TOKEN", "ghp_test_token");
      vi.stubEnv("GITHUB_REPO_OWNER", "../evil");
      vi.stubEnv("GITHUB_REPO_NAME", "lamarin-app");
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock;

      const badOwnerRes = await triggerAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper/trigger", {
          method: "POST",
          body: { portal: "all" },
        }),
      );
      expect(badOwnerRes.status).toBe(503);
      expect(fetchMock).not.toHaveBeenCalled();

      vi.stubEnv("GITHUB_REPO_OWNER", "lamarin-org");
      vi.stubEnv("GITHUB_REPO_NAME", "..");
      const badRepoRes = await triggerAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper/trigger", {
          method: "POST",
          body: { portal: "all" },
        }),
      );
      expect(badRepoRes.status).toBe(503);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("enforces per-admin rate limit (60/60s) on GET /api/admin/scraper", async () => {
      checkRateLimitMock.mockResolvedValueOnce(BLOCKED_DISPATCH_RL);
      const res = await getAdminScraper(
        buildSameOriginRequest("http://localhost:3000/api/admin/scraper"),
      );
      expect(res.status).toBe(429);
      expect(getPortalStatusSummaryMock).not.toHaveBeenCalled();
    });
  });

  describe("PATCH /api/admin/jobs/[id]", () => {
    it("enforces CSRF and strict Zod body validation", async () => {
      const badOriginRes = await patchAdminJob(
        new Request(`http://localhost:3000/api/admin/jobs/${TEST_JOB_ID}`, {
          method: "PATCH",
          headers: {
            host: "localhost:3000",
            origin: "https://evil.example.com",
            "content-type": "application/json",
          },
          body: JSON.stringify({ isFeatured: true }),
        }),
        { params: Promise.resolve({ id: TEST_JOB_ID }) },
      );
      expect(badOriginRes.status).toBe(403);

      const emptyBodyRes = await patchAdminJob(
        buildSameOriginRequest(`http://localhost:3000/api/admin/jobs/${TEST_JOB_ID}`, {
          method: "PATCH",
          body: {},
        }),
        { params: Promise.resolve({ id: TEST_JOB_ID }) },
      );
      expect(emptyBodyRes.status).toBe(400);
      expect(revalidateTagMock).not.toHaveBeenCalled();
    });

    it("returns 404 NOT_FOUND when target job does not exist", async () => {
      updateAdminJobCurationMock.mockResolvedValue(null);

      const res = await patchAdminJob(
        buildSameOriginRequest(`http://localhost:3000/api/admin/jobs/${TEST_JOB_ID}`, {
          method: "PATCH",
          body: { status: "archived" },
        }),
        { params: Promise.resolve({ id: TEST_JOB_ID }) },
      );

      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("NOT_FOUND");
      expect(revalidateTagMock).not.toHaveBeenCalled();
    });

    it("revalidates only jobs-catalog with { expire: 0 } when only isFeatured changes", async () => {
      const res = await patchAdminJob(
        buildSameOriginRequest(`http://localhost:3000/api/admin/jobs/${TEST_JOB_ID}`, {
          method: "PATCH",
          body: { isFeatured: true },
        }),
        { params: Promise.resolve({ id: TEST_JOB_ID }) },
      );

      expect(res.status).toBe(200);
      expect(revalidateTagMock).toHaveBeenCalledTimes(1);
      expect(revalidateTagMock).toHaveBeenCalledWith("jobs-catalog", { expire: 0 });
    });

    it("updates job curation and revalidates both jobs-catalog and portal-status with { expire: 0 } when status changes", async () => {
      const res = await patchAdminJob(
        buildSameOriginRequest(`http://localhost:3000/api/admin/jobs/${TEST_JOB_ID}`, {
          method: "PATCH",
          body: { isFeatured: true, status: "active" },
        }),
        { params: Promise.resolve({ id: TEST_JOB_ID }) },
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(updateAdminJobCurationMock).toHaveBeenCalledWith({
        jobId: TEST_JOB_ID,
        isFeatured: true,
        status: "active",
      });
      expect(revalidateTagMock).toHaveBeenCalledTimes(2);
      expect(revalidateTagMock).toHaveBeenNthCalledWith(1, "jobs-catalog", { expire: 0 });
      expect(revalidateTagMock).toHaveBeenNthCalledWith(2, "portal-status", { expire: 0 });

      const body = await res.json();
      expect(body.data.id).toBe(TEST_JOB_ID);
      expect(body.data.isFeatured).toBe(true);
    });
  });

  describe("GET /api/admin/feedback (JSON & streaming CSV export)", () => {
    it("returns JSON summary and paginated feedback items by default", async () => {
      const res = await getAdminFeedback(
        buildSameOriginRequest("http://localhost:3000/api/admin/feedback"),
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      const body = await res.json();
      expect(body.data.summary.totalCount).toBe(2);
      expect(body.data.items).toHaveLength(1);
      expect(body.data.items[0].visitorName).toBe("Raka Pratama");
    });

    it("returns HTTP 500 JSON instead of broken 200 CSV when batch 1 DB query fails", async () => {
      listAdminFeedbackMock.mockRejectedValueOnce(new Error("database unavailable"));

      const res = await getAdminFeedback(
        buildSameOriginRequest("http://localhost:3000/api/admin/feedback?format=csv"),
      );

      expect(res.status).toBe(500);
      expect(res.headers.get("Content-Type")).toContain("application/json");
      const body = await res.json();
      expect(body.error.code).toBe("INTERNAL_ERROR");
    });

    it("returns HTTP 400 VALIDATION_ERROR when format=csv receives an invalid cursor", async () => {
      listAdminFeedbackMock.mockRejectedValueOnce(new InvalidCursorError("invalid cursor"));

      const res = await getAdminFeedback(
        buildSameOriginRequest(
          "http://localhost:3000/api/admin/feedback?format=csv&cursor=bad-cursor",
        ),
      );

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(listAdminFeedbackMock).toHaveBeenCalledWith({
        cursor: "bad-cursor",
        limit: 100,
      });
    });

    it("streams multi-batch CSV with UTF-8 BOM, attachment headers, and neutralized formula payloads", async () => {
      listAdminFeedbackMock
        .mockResolvedValueOnce({
          items: [
            {
              ...SAMPLE_FEEDBACK_ITEM,
              id: "fb-1",
              visitorName: "=CMD|'/C calc'!A0",
              comment: "+2+2",
            },
            {
              ...SAMPLE_FEEDBACK_ITEM,
              id: "fb-2",
              visitorName: "-1+1",
              comment: "@SUM(A1)",
            },
          ],
          nextCursor: "cursor-page-2",
          hasNextPage: true,
        })
        .mockResolvedValueOnce({
          items: [
            {
              ...SAMPLE_FEEDBACK_ITEM,
              id: "fb-3",
              visitorName: "\t=1",
              comment: 'Bagus, "terima kasih"',
            },
          ],
          nextCursor: null,
          hasNextPage: false,
        });

      const res = await getAdminFeedback(
        buildSameOriginRequest("http://localhost:3000/api/admin/feedback?format=csv"),
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
      expect(res.headers.get("Content-Disposition")).toBe(
        'attachment; filename="lamarin-feedback.csv"',
      );
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");

      const rawBytes = new Uint8Array(await res.arrayBuffer());
      expect(Array.from(rawBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);

      const csvText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(rawBytes);
      expect(csvText.charCodeAt(0)).toBe(0xfeff);

      const lines = csvText
        .replace(/^\uFEFF/, "")
        .trim()
        .split("\r\n");
      expect(lines).toHaveLength(4);
      expect(lines[0]).toBe(
        "id,visitor_name,visitor_role,rating_usability,rating_ui,rating_business_value,comment,created_at",
      );
      expect(lines[1]).toContain("'=CMD|'/C calc'!A0");
      expect(lines[1]).toContain("'+2+2");
      expect(lines[2]).toContain("'-1+1");
      expect(lines[2]).toContain("'@SUM(A1)");
      expect(lines[3]).toContain("'\t=1");
      expect(lines[3]).toContain('"Bagus, ""terima kasih"""');

      expect(listAdminFeedbackMock).toHaveBeenNthCalledWith(1, { cursor: null, limit: 100 });
      expect(listAdminFeedbackMock).toHaveBeenNthCalledWith(2, {
        cursor: "cursor-page-2",
        limit: 100,
      });
    });
  });

  describe("GET /api/admin/ai-usage", () => {
    const SAMPLE_AI_SUMMARY: AdminAiUsageSummaryDto = {
      generatedAt: "2026-12-06T12:00:00.000Z",
      poolSize: 2,
      vectorIndex: {
        activeJobs: 11088,
        vectorReadyJobs: 11088,
        embeddingModel: "gemini-embedding-001:768:v1",
      },
      queryCache: {
        activeEntries: 15,
        expiredEntries: 1,
        totalHits: 22,
        activeLast24h: 10,
        uncachedNlSearch24h: 18,
        uncachedNlSearch7d: 60,
        l2SharePercent: 26.8,
      },
      actions: [],
      topFailureReasons7d: [],
      keyPool: [],
      recentKeyIssues: [],
    };

    it("enforces admin role and rate limits on /api/admin/ai-usage", async () => {
      mockSessionUser({
        userId: NORMAL_USER_ID,
        email: "user@example.com",
        verified: true,
        role: "user",
      });
      const forbidden = await getAdminAiUsage();
      expect(forbidden.status).toBe(403);

      mockSessionUser({
        userId: ADMIN_USER_ID,
        email: "admin@lamarin.id",
        verified: true,
        role: "admin",
      });
      checkRateLimitMock.mockResolvedValueOnce(BLOCKED_DISPATCH_RL);
      const limited = await getAdminAiUsage();
      expect(limited.status).toBe(429);
    });

    it("returns AI usage summary with sha8 fingerprints only and never leaks raw API keys", async () => {
      const secretKeyA = "AQ.Ab8TestSecretKeyAlpha123456";
      const secretKeyB = "AQ.Ab8TestSecretKeyBeta654321";
      vi.stubEnv("GEMINI_API_KEY", `${secretKeyA},${secretKeyB}`);
      getAdminAiUsageSummaryMock.mockResolvedValue(SAMPLE_AI_SUMMARY);

      const res = await getAdminAiUsage();
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");

      expect(getAdminAiUsageSummaryMock).toHaveBeenCalledWith({
        poolKeySha8s: [
          expect.stringMatching(/^[0-9a-f]{8}$/),
          expect.stringMatching(/^[0-9a-f]{8}$/),
        ],
      });

      const bodyText = await res.text();
      expect(bodyText).not.toContain(secretKeyA);
      expect(bodyText).not.toContain(secretKeyB);
      const parsed = JSON.parse(bodyText);
      expect(parsed.data.summary.vectorIndex.vectorReadyJobs).toBe(11088);
    });
  });
});
