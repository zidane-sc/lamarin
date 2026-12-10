import type { EmbedSearchQueryResult, ParsedNlFilters } from "@lamarin/ai";
import type * as DbModule from "@lamarin/db";
import type {
  ActiveUnlockedCvRef,
  AiQuotaStatus,
  DbHealthResult,
  HybridSearchItemDto,
  HybridSearchResult,
} from "@lamarin/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/search/ai/route";
import type * as RateLimitModule from "@/lib/rate-limit";
import {
  buildClearAllFiltersOverrides,
  buildOverridesAfterChipRemoval,
  mergeNlFiltersWithOverrides,
} from "@/lib/search/ai-search";

const {
  getSupabaseUserMock,
  getUserProfileRoleMock,
  checkRateLimitMock,
  hasActiveRateLimitBucketMock,
  setSessionBucketMock,
  acquireInFlightLockMock,
  releaseInFlightLockMock,
  getAiUsageQuotaStatusMock,
  getCreditBalanceForUserMock,
  reserveCreditsForAiActionMock,
  refundCreditsForAiActionMock,
  recordAiUsageLogMock,
  getActiveCvRefForUserMock,
  getAiFeatureRuntimeConfigMock,
  checkDbHealthMock,
  hybridSearchJobsMock,
  parseNaturalLanguageQueryMock,
  embedSearchQueryWithCacheMock,
} = vi.hoisted(() => ({
  getSupabaseUserMock: vi.fn(),
  getUserProfileRoleMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  hasActiveRateLimitBucketMock: vi.fn(),
  setSessionBucketMock: vi.fn(),
  acquireInFlightLockMock: vi.fn(),
  releaseInFlightLockMock: vi.fn(),
  getAiUsageQuotaStatusMock: vi.fn(),
  getCreditBalanceForUserMock: vi.fn(),
  reserveCreditsForAiActionMock: vi.fn(),
  refundCreditsForAiActionMock: vi.fn(),
  recordAiUsageLogMock: vi.fn(),
  getActiveCvRefForUserMock: vi.fn(),
  getAiFeatureRuntimeConfigMock: vi.fn(),
  checkDbHealthMock: vi.fn(),
  hybridSearchJobsMock: vi.fn(),
  parseNaturalLanguageQueryMock: vi.fn(),
  embedSearchQueryWithCacheMock: vi.fn(),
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
    hasActiveRateLimitBucket: hasActiveRateLimitBucketMock,
    setSessionBucket: setSessionBucketMock,
    acquireInFlightLock: acquireInFlightLockMock,
    releaseInFlightLock: releaseInFlightLockMock,
  };
});

vi.mock("@lamarin/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lamarin/ai")>();
  return {
    extractSafeErrorDetails: actual.extractSafeErrorDetails,
    parseNaturalLanguageQuery: parseNaturalLanguageQueryMock,
    embedSearchQueryWithCache: embedSearchQueryWithCacheMock,
  };
});

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    AI_SEARCH_HOURLY_LIMIT: 30,
    getUserProfileRole: getUserProfileRoleMock,
    getAiUsageQuotaStatus: getAiUsageQuotaStatusMock,
    getCreditBalanceForUser: getCreditBalanceForUserMock,
    reserveCreditsForAiAction: reserveCreditsForAiActionMock,
    refundCreditsForAiAction: refundCreditsForAiActionMock,
    recordAiUsageLog: recordAiUsageLogMock,
    getActiveCvRefForUser: getActiveCvRefForUserMock,
    getAiFeatureRuntimeConfig: getAiFeatureRuntimeConfigMock,
    checkDbHealth: checkDbHealthMock,
    hybridSearchJobs: hybridSearchJobsMock,
  };
});

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_CV_ID = "22222222-2222-4222-8222-222222222222";
const TEST_JOB_ID = "33333333-3333-4333-8333-333333333333";

const ALLOWED_BURST_RL = {
  allowed: true,
  limit: 6,
  remaining: 5,
  resetAt: new Date("2026-12-03T12:01:00.000Z"),
  retryAfterSeconds: 0,
  headers: {
    "X-RateLimit-Limit": "6",
    "X-RateLimit-Remaining": "5",
    "X-RateLimit-Reset": "1796299260",
  },
};

const DEFAULT_PARSED_FILTERS: ParsedNlFilters = {
  rawQuery: "magang backend golang remote di Jakarta",
  normalizedQuery: "backend golang",
  roleTerms: ["backend", "golang", "postgresql"],
  skills: ["Golang", "PostgreSQL"],
  cluster: "software-it",
  workMode: "remote",
  employmentType: "internship",
  experienceLevel: "intern",
  city: "Jakarta",
  salaryMin: 4_000_000,
  detectedChips: [
    { key: "employmentType", value: "internship", label: "Magang / Intern" },
    { key: "cluster", value: "software-it", label: "Software & IT" },
    { key: "workMode", value: "remote", label: "Remote" },
    { key: "city", value: "Jakarta", label: "Kota: Jakarta" },
    { key: "skill", value: "Golang", label: "Golang" },
    { key: "skill", value: "PostgreSQL", label: "PostgreSQL" },
  ],
};

const DEFAULT_JOB_ITEM: HybridSearchItemDto = {
  id: TEST_JOB_ID,
  sourcePortal: "glints",
  sourceUrl: "https://glints.com/id/opportunities/jobs/backend-golang-intern/123",
  title: "Backend Engineer Intern (Golang)",
  companyName: "PT Awan Nusantara",
  companyLogoUrl: null,
  locationRaw: "Jakarta Selatan",
  city: "Jakarta",
  workMode: "remote",
  employmentType: "internship",
  categoryCluster: "software-it",
  experienceLevel: "intern",
  salaryMin: 4_500_000,
  salaryMax: 6_000_000,
  salaryCurrency: "IDR",
  summaryShort: "Membangun layanan API Golang.",
  requiredSkills: ["Golang", "PostgreSQL"],
  preferredSkills: ["Docker"],
  isFeatured: true,
  status: "active",
  postedAt: new Date("2026-12-02T09:00:00.000Z"),
  lastSeenAt: new Date("2026-12-03T09:00:00.000Z"),
  matchSummary: null,
  relevanceScore: 92,
  vectorSimilarity: 0.89,
  keywordScore: 0.78,
  matchedTerms: ["Golang", "Backend", "Remote"],
};

function makeQuota(overrides: Partial<AiQuotaStatus> = {}): AiQuotaStatus {
  const futureReset = new Date(Date.now() + 35 * 60 * 1000).toISOString();
  return {
    used: 5,
    limit: 30,
    remaining: 25,
    resetAt: futureReset,
    ...overrides,
  };
}

function makePostRequest(
  body: unknown,
  options: { origin?: string | null; rawBody?: string } = {},
): Request {
  const origin = options.origin === undefined ? "https://app.lamarin.id" : options.origin;
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (origin !== null) {
    headers.origin = origin;
  }

  return new Request("https://app.lamarin.id/api/search/ai", {
    method: "POST",
    headers,
    body: options.rawBody ?? JSON.stringify(body),
  });
}

describe("GET & POST /api/search/ai", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");

    getSupabaseUserMock.mockResolvedValue({
      data: {
        user: {
          id: TEST_USER_ID,
          email: "mahasiswa@kampus.ac.id",
          email_confirmed_at: "2026-12-01T10:00:00.000Z",
          user_metadata: { full_name: "Budi Santoso" },
        },
      },
      error: null,
    });
    getUserProfileRoleMock.mockResolvedValue({ role: "user" });
    checkRateLimitMock.mockResolvedValue(ALLOWED_BURST_RL);
    hasActiveRateLimitBucketMock.mockResolvedValue(false);
    setSessionBucketMock.mockResolvedValue(undefined);
    acquireInFlightLockMock.mockResolvedValue("lock-token-1");
    releaseInFlightLockMock.mockResolvedValue(undefined);
    getAiUsageQuotaStatusMock.mockResolvedValue(makeQuota());
    getCreditBalanceForUserMock.mockResolvedValue(20);
    reserveCreditsForAiActionMock.mockResolvedValue({
      ok: true,
      balance: 15,
      required: 5,
      alreadyProcessed: false,
    });
    refundCreditsForAiActionMock.mockResolvedValue({
      ok: true,
      balance: 20,
      alreadyProcessed: false,
    });
    recordAiUsageLogMock.mockResolvedValue(undefined);
    getActiveCvRefForUserMock.mockResolvedValue({
      id: TEST_CV_ID,
      shareUnlockedAt: new Date("2026-12-02T08:00:00.000Z"),
      targetRole: "Backend Engineer",
    } satisfies ActiveUnlockedCvRef);
    getAiFeatureRuntimeConfigMock.mockResolvedValue({
      featureKey: "nl_search",
      isEnabled: true,
      creditCost: 5,
      geminiModel: null,
      temperature: null,
      maxOutputTokens: null,
      burstLimitPerMin: 6,
      dailyQuotaLimit: null,
      maintenanceMessage: null,
      customGuidance: null,
      updatedByUserId: null,
      updatedAt: new Date(0),
    });
    checkDbHealthMock.mockResolvedValue({
      ok: true,
      pgvectorVersion: "0.8.0",
      supportsIterativeScan: true,
      latencyMs: 4,
    } satisfies DbHealthResult);
    parseNaturalLanguageQueryMock.mockReturnValue(DEFAULT_PARSED_FILTERS);
    embedSearchQueryWithCacheMock.mockResolvedValue({
      embedding: [0.1, 0.2, 0.3],
      cacheHit: false,
      usedVectorSearch: true,
      degradedReason: null,
    } satisfies EmbedSearchQueryResult);
    hybridSearchJobsMock.mockResolvedValue({
      items: [DEFAULT_JOB_ITEM],
      totalCandidates: 1,
      relaxed: false,
      relaxedFilters: [],
      relaxationMessage: null,
      usedVectorSearch: true,
      iterativeScanApplied: true,
    } satisfies HybridSearchResult);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("GET /api/search/ai", () => {
    it("returns 401 UNAUTHENTICATED when no active session exists", async () => {
      getSupabaseUserMock.mockResolvedValue({ data: { user: null }, error: null });

      const res = await GET();
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error.code).toBe("UNAUTHENTICATED");
    });

    it("returns 403 EMAIL_NOT_VERIFIED when user email is unverified", async () => {
      getSupabaseUserMock.mockResolvedValue({
        data: {
          user: {
            id: TEST_USER_ID,
            email: "unverified@kampus.ac.id",
            email_confirmed_at: null,
            user_metadata: {},
          },
        },
        error: null,
      });

      const res = await GET();
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error.code).toBe("EMAIL_NOT_VERIFIED");
    });

    it("returns 200 with creditBalance, costPerQuery, and private no-store cache headers", async () => {
      getCreditBalanceForUserMock.mockResolvedValue(20);

      const res = await GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(res.headers.get("Server-Timing")).toContain("db_credits_balance");

      const json = await res.json();
      expect(json.data).toEqual({
        creditBalance: 20,
        costPerQuery: 5,
        isEnabled: true,
        maintenanceMessage: null,
      });
      expect(getCreditBalanceForUserMock).toHaveBeenCalledWith(TEST_USER_ID, {
        assumeVerified: true,
      });
    });
  });

  describe("POST /api/search/ai", () => {
    it("rejects cross-origin POST with 403 INVALID_ORIGIN", async () => {
      const res = await POST(
        makePostRequest({ query: "magang backend golang" }, { origin: "https://evil.example.com" }),
      );

      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error.code).toBe("INVALID_ORIGIN");
      expect(getSupabaseUserMock).not.toHaveBeenCalled();
    });

    it("rejects unauthenticated requests with 401 UNAUTHENTICATED", async () => {
      getSupabaseUserMock.mockResolvedValue({ data: { user: null }, error: null });

      const res = await POST(makePostRequest({ query: "magang backend golang" }));
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error.code).toBe("UNAUTHENTICATED");
    });

    it("rejects unverified email users with 403 EMAIL_NOT_VERIFIED", async () => {
      getSupabaseUserMock.mockResolvedValue({
        data: {
          user: {
            id: TEST_USER_ID,
            email: "belum-verif@kampus.ac.id",
            email_confirmed_at: null,
            user_metadata: {},
          },
        },
        error: null,
      });

      const res = await POST(makePostRequest({ query: "magang backend golang" }));
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error.code).toBe("EMAIL_NOT_VERIFIED");
    });

    it("rejects invalid body (too short query and unknown strict keys) with 400 VALIDATION_ERROR", async () => {
      const shortRes = await POST(makePostRequest({ query: "go" }));
      expect(shortRes.status).toBe(400);
      const shortJson = await shortRes.json();
      expect(shortJson.error.code).toBe("VALIDATION_ERROR");

      const extraKeyRes = await POST(
        makePostRequest({ query: "magang backend golang", unexpectedField: "hack" }),
      );
      expect(extraKeyRes.status).toBe(400);
      const extraJson = await extraKeyRes.json();
      expect(extraJson.error.code).toBe("VALIDATION_ERROR");

      const badOverrideRes = await POST(
        makePostRequest({
          query: "magang backend golang",
          overrides: { unknownFilter: "abc" },
        }),
      );
      expect(badOverrideRes.status).toBe(400);
      const badOverrideJson = await badOverrideRes.json();
      expect(badOverrideJson.error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 429 RATE_LIMITED with Retry-After when burst rate limit is exceeded", async () => {
      checkRateLimitMock.mockResolvedValue({
        allowed: false,
        limit: 6,
        remaining: 0,
        resetAt: new Date("2026-12-03T12:01:00.000Z"),
        retryAfterSeconds: 27,
        headers: {
          "X-RateLimit-Limit": "6",
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Reset": "1796299260",
          "Retry-After": "27",
        },
      });

      const res = await POST(makePostRequest({ query: "magang backend golang" }));
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("27");
      const json = await res.json();
      expect(json.error.code).toBe("RATE_LIMITED");
      expect(checkRateLimitMock).toHaveBeenCalledWith({
        bucketKey: `api:search:ai:burst:${TEST_USER_ID}`,
        limit: 6,
        windowSeconds: 60,
      });
      expect(acquireInFlightLockMock).not.toHaveBeenCalled();
      expect(reserveCreditsForAiActionMock).not.toHaveBeenCalled();
    });

    it("returns 409 ANALYSIS_IN_PROGRESS when per-user in-flight lock is already held", async () => {
      acquireInFlightLockMock.mockResolvedValue(null);

      const res = await POST(makePostRequest({ query: "magang backend golang" }));
      expect(res.status).toBe(409);

      const json = await res.json();
      expect(json.error.code).toBe("ANALYSIS_IN_PROGRESS");
      expect(json.error.message).toBe(
        "Pencarian AI sebelumnya masih diproses. Tunggu sebentar lalu coba lagi.",
      );
      expect(acquireInFlightLockMock).toHaveBeenCalledWith(`lock:ai-search:${TEST_USER_ID}`, 30);
      expect(reserveCreditsForAiActionMock).not.toHaveBeenCalled();
      expect(hybridSearchJobsMock).not.toHaveBeenCalled();
      expect(releaseInFlightLockMock).not.toHaveBeenCalled();
    });

    it("returns 402 INSUFFICIENT_CREDITS when wallet balance is below 5 credits", async () => {
      reserveCreditsForAiActionMock.mockResolvedValueOnce({
        ok: false,
        balance: 2,
        required: 5,
      });

      const res = await POST(makePostRequest({ query: "magang backend golang remote" }));
      expect(res.status).toBe(402);

      const json = await res.json();
      expect(json.error.code).toBe("INSUFFICIENT_CREDITS");
      expect(json.error.details).toEqual({
        required: 5,
        balance: 2,
      });
      expect(hybridSearchJobsMock).not.toHaveBeenCalled();
      expect(recordAiUsageLogMock).not.toHaveBeenCalled();
      expect(releaseInFlightLockMock).toHaveBeenCalledWith(
        `lock:ai-search:${TEST_USER_ID}`,
        "lock-token-1",
      );
    });

    it("executes hybrid search on verified success, charges 5 credits, opens 2h free session, logs usage, and sets Server-Timing", async () => {
      reserveCreditsForAiActionMock.mockResolvedValueOnce({
        ok: true,
        balance: 15,
        required: 5,
        alreadyProcessed: false,
      });

      const res = await POST(
        makePostRequest({ query: "  magang backend golang remote di Jakarta  " }),
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(res.headers.get("X-RateLimit-Limit")).toBe("6");
      expect(res.headers.get("X-RateLimit-Remaining")).toBe("5");
      expect(Number(res.headers.get("X-RateLimit-Reset"))).toBeGreaterThan(0);

      const serverTiming = res.headers.get("Server-Timing") ?? "";
      expect(serverTiming).toContain("embed");
      expect(serverTiming).toContain("db_hybrid");

      const json = await res.json();
      expect(json.data.query).toBe("magang backend golang remote di Jakarta");
      expect(json.data.detectedChips).toEqual(DEFAULT_PARSED_FILTERS.detectedChips);
      expect(json.data.items).toHaveLength(1);
      expect(json.data.items[0].id).toBe(TEST_JOB_ID);
      expect(json.data.items[0].relevanceScore).toBe(92);
      expect(json.data.usedVectorSearch).toBe(true);
      expect(json.data.degradedMode).toBe(false);
      expect(json.data.degradedNotice).toBeNull();
      expect(json.data.creditsCharged).toBe(5);
      expect(json.data.creditsRefunded).toBe(0);
      expect(json.data.creditBalance).toBe(15);
      expect(json.data.isFreeSessionAction).toBe(false);

      expect(reserveCreditsForAiActionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: TEST_USER_ID,
          amount: 5,
          actionType: "nl_search",
          assumeVerified: true,
        }),
      );
      expect(setSessionBucketMock).toHaveBeenCalledWith(
        expect.stringMatching(new RegExp(`^paid:ai-search:${TEST_USER_ID}:[a-f0-9]{24}$`)),
        7200,
      );

      expect(hybridSearchJobsMock).toHaveBeenCalledWith({
        query: "magang backend golang remote di Jakarta",
        normalizedQuery: "backend golang",
        roleTerms: ["backend", "golang", "postgresql"],
        filters: {
          cluster: "software-it",
          workMode: "remote",
          employmentType: "internship",
          experienceLevel: "intern",
          city: "Jakarta",
          salaryMin: 4_000_000,
          skills: ["Golang", "PostgreSQL"],
        },
        queryEmbedding: [0.1, 0.2, 0.3],
        limit: 24,
        activeUnlockedCvId: TEST_CV_ID,
        activeCvUserId: TEST_USER_ID,
        supportsIterativeScan: true,
      });

      expect(recordAiUsageLogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: TEST_USER_ID,
          actionType: "nl_search",
          status: "success",
          metadataJson: {
            usedVectorSearch: true,
            cacheHit: false,
            relaxed: false,
            resultCount: 1,
            creditsCharged: 5,
          },
        }),
      );
      expect(releaseInFlightLockMock).toHaveBeenCalledWith(
        `lock:ai-search:${TEST_USER_ID}`,
        "lock-token-1",
      );
    });

    it("returns 500 and releases lock when reserveCreditsForAiAction throws", async () => {
      reserveCreditsForAiActionMock.mockRejectedValueOnce(new Error("db wallet failed"));

      const res = await POST(makePostRequest({ query: "magang backend golang" }));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error.code).toBe("INTERNAL_ERROR");
      expect(releaseInFlightLockMock).toHaveBeenCalledWith(
        `lock:ai-search:${TEST_USER_ID}`,
        "lock-token-1",
      );
    });

    it("includes active CV for match scoring even before social share when shareUnlockedAt is null", async () => {
      getActiveCvRefForUserMock.mockResolvedValue({
        id: TEST_CV_ID,
        shareUnlockedAt: null,
        targetRole: "Backend Engineer",
      } satisfies ActiveUnlockedCvRef);

      const res = await POST(makePostRequest({ query: "magang backend golang" }));
      expect(res.status).toBe(200);
      expect(hybridSearchJobsMock).toHaveBeenCalledWith(
        expect.objectContaining({
          activeUnlockedCvId: TEST_CV_ID,
        }),
      );
    });

    it("applies filter overrides cleanly so removed chips disappear from detectedFilters, detectedChips, and roleTerms", async () => {
      const res = await POST(
        makePostRequest({
          query: "magang backend golang remote di Jakarta",
          overrides: {
            city: null,
            workMode: null,
            skills: ["Golang"],
          },
          limit: 12,
        }),
      );

      expect(res.status).toBe(200);
      const json = await res.json();

      expect(json.data.detectedFilters).toEqual({
        cluster: "software-it",
        workMode: null,
        employmentType: "internship",
        experienceLevel: "intern",
        city: null,
        salaryMin: 4_000_000,
        skills: ["Golang"],
      });

      expect(json.data.detectedChips).toEqual([
        { key: "employmentType", value: "internship", label: "Magang / Intern" },
        { key: "cluster", value: "software-it", label: "Software & IT" },
        { key: "skill", value: "Golang", label: "Golang" },
      ]);

      expect(hybridSearchJobsMock).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 12,
          roleTerms: ["backend", "golang"],
          filters: json.data.detectedFilters,
        }),
      );
    });

    it("degrades gracefully when embedding fails, logs status: 'fallback', and auto-refunds reserved credits", async () => {
      embedSearchQueryWithCacheMock.mockResolvedValue({
        embedding: null,
        cacheHit: false,
        usedVectorSearch: false,
        degradedReason: "gemini_timeout",
      } satisfies EmbedSearchQueryResult);

      hybridSearchJobsMock.mockResolvedValue({
        items: [{ ...DEFAULT_JOB_ITEM, vectorSimilarity: null, relevanceScore: 76 }],
        totalCandidates: 1,
        relaxed: true,
        relaxedFilters: ["salaryMin"],
        relaxationMessage:
          "Filter gaji minimum dilonggarkan agar menampilkan lebih banyak lowongan relevan.",
        usedVectorSearch: false,
        iterativeScanApplied: false,
      } satisfies HybridSearchResult);

      const res = await POST(makePostRequest({ query: "magang backend golang remote" }));
      expect(res.status).toBe(200);
      expect(res.headers.get("X-RateLimit-Remaining")).toBe("5");

      const json = await res.json();
      expect(json.data.degradedMode).toBe(true);
      expect(json.data.degradedNotice).toBe(
        "Pencarian semantik sedang dalam mode cadangan — 5 kredit dikembalikan otomatis dan hasil tetap diurutkan berdasarkan keahlian & kata kunci relevan.",
      );
      expect(json.data.usedVectorSearch).toBe(false);
      expect(json.data.relaxed).toBe(true);
      expect(json.data.relaxedFilters).toEqual(["salaryMin"]);
      expect(json.data.items).toHaveLength(1);
      expect(json.data.creditsCharged).toBe(0);
      expect(json.data.creditsRefunded).toBe(5);
      expect(json.data.creditBalance).toBe(20);
      expect(refundCreditsForAiActionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: TEST_USER_ID,
          amount: 5,
          actionType: "nl_search",
        }),
      );
      expect(setSessionBucketMock).not.toHaveBeenCalled();

      expect(hybridSearchJobsMock).toHaveBeenCalledWith(
        expect.objectContaining({
          queryEmbedding: null,
        }),
      );
      expect(embedSearchQueryWithCacheMock).toHaveBeenCalledWith(
        expect.objectContaining({
          sharedCache: expect.objectContaining({
            get: expect.any(Function),
            set: expect.any(Function),
          }),
        }),
      );
      expect(recordAiUsageLogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "fallback",
          metadataJson: {
            usedVectorSearch: false,
            cacheHit: false,
            relaxed: true,
            resultCount: 1,
            degradedReason: "gemini_timeout",
            creditsRefunded: 5,
          },
        }),
      );
    });

    it("also degrades gracefully and auto-refunds if embedSearchQueryWithCache rejects unexpectedly", async () => {
      embedSearchQueryWithCacheMock.mockRejectedValue(new Error("network down"));
      hybridSearchJobsMock.mockResolvedValue({
        items: [{ ...DEFAULT_JOB_ITEM, vectorSimilarity: null, relevanceScore: 74 }],
        totalCandidates: 1,
        relaxed: false,
        relaxedFilters: [],
        relaxationMessage: null,
        usedVectorSearch: false,
        iterativeScanApplied: false,
      } satisfies HybridSearchResult);

      const res = await POST(makePostRequest({ query: "magang backend golang" }));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.degradedMode).toBe(true);
      expect(json.data.items).toHaveLength(1);
      expect(json.data.creditsCharged).toBe(0);
      expect(json.data.creditsRefunded).toBe(5);
      expect(json.data.creditBalance).toBe(20);
      expect(refundCreditsForAiActionMock).toHaveBeenCalledTimes(1);
      expect(recordAiUsageLogMock).toHaveBeenCalledWith(
        expect.objectContaining({ status: "fallback" }),
      );
    });

    it("does NOT charge credits for chip adjustments (overrides) within an active 2h paid session", async () => {
      hasActiveRateLimitBucketMock.mockResolvedValueOnce(true);
      getCreditBalanceForUserMock.mockResolvedValueOnce(15);
      embedSearchQueryWithCacheMock.mockResolvedValue({
        embedding: [0.1, 0.2, 0.3],
        cacheHit: true,
        usedVectorSearch: true,
        degradedReason: null,
      } satisfies EmbedSearchQueryResult);

      const res = await POST(
        makePostRequest({
          query: "magang backend golang remote di Jakarta",
          overrides: { city: null },
        }),
      );

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.usedVectorSearch).toBe(true);
      expect(json.data.degradedMode).toBe(false);
      expect(json.data.creditsCharged).toBe(0);
      expect(json.data.creditBalance).toBe(15);
      expect(json.data.isFreeSessionAction).toBe(true);
      expect(reserveCreditsForAiActionMock).not.toHaveBeenCalled();
      expect(recordAiUsageLogMock).not.toHaveBeenCalled();
    });

    it("rejects NUL/control characters in query, overrides.city, and overrides.skills before embedding", async () => {
      for (const payload of [
        { query: "backend\u0000golang" },
        { query: "backend golang", overrides: { city: "Jakarta\u0000" } },
        { query: "backend golang", overrides: { skills: ["Golang\u0007"] } },
      ]) {
        const res = await POST(makePostRequest(payload));
        expect(res.status).toBe(400);
        const json = await res.json();
        expect(json.error.code).toBe("VALIDATION_ERROR");
      }
      expect(embedSearchQueryWithCacheMock).not.toHaveBeenCalled();
      expect(hybridSearchJobsMock).not.toHaveBeenCalled();
    });

    it("auto-refunds reserved credits when hybridSearchJobs throws on a paid query and surfaces details.refunded", async () => {
      embedSearchQueryWithCacheMock.mockResolvedValue({
        embedding: [0.1, 0.2, 0.3],
        cacheHit: false,
        usedVectorSearch: true,
        degradedReason: null,
      } satisfies EmbedSearchQueryResult);
      hybridSearchJobsMock.mockRejectedValueOnce(new Error("db query failed"));

      const res = await POST(makePostRequest({ query: "magang backend golang" }));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error.details).toEqual({
        refunded: true,
        creditBalance: 20,
      });
      expect(refundCreditsForAiActionMock).toHaveBeenCalledTimes(1);
      expect(recordAiUsageLogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: TEST_USER_ID,
          actionType: "nl_search",
          status: "error",
          metadataJson: expect.objectContaining({
            usedVectorSearch: true,
            cacheHit: false,
            postEmbedError: true,
          }),
        }),
      );
      expect(releaseInFlightLockMock).toHaveBeenCalledTimes(1);
    });

    it("does NOT refund or charge when hybridSearchJobs throws during a free 2h session continuation", async () => {
      hasActiveRateLimitBucketMock.mockResolvedValueOnce(true);
      embedSearchQueryWithCacheMock.mockResolvedValue({
        embedding: [0.1, 0.2, 0.3],
        cacheHit: true,
        usedVectorSearch: true,
        degradedReason: null,
      } satisfies EmbedSearchQueryResult);
      hybridSearchJobsMock.mockRejectedValueOnce(new Error("db query failed"));

      const res = await POST(
        makePostRequest({
          query: "magang backend golang",
          offset: 24,
        }),
      );
      expect(res.status).toBe(500);
      expect(reserveCreditsForAiActionMock).not.toHaveBeenCalled();
      expect(refundCreditsForAiActionMock).not.toHaveBeenCalled();
      expect(recordAiUsageLogMock).not.toHaveBeenCalled();
    });

    it("supports incremental offset pagination up to 60 results for free within active 2h session and caps totalAvailable at 60", async () => {
      hasActiveRateLimitBucketMock.mockResolvedValue(true);
      getCreditBalanceForUserMock.mockResolvedValue(15);
      embedSearchQueryWithCacheMock.mockResolvedValue({
        embedding: [0.1, 0.2, 0.3],
        cacheHit: true,
        usedVectorSearch: true,
        degradedReason: null,
      } satisfies EmbedSearchQueryResult);

      const page2Items = Array.from({ length: 12 }, (_, idx) => ({
        ...DEFAULT_JOB_ITEM,
        id: `44444444-4444-4444-8444-${String(idx).padStart(12, "0")}`,
      }));

      hybridSearchJobsMock.mockResolvedValueOnce({
        items: page2Items,
        totalCandidates: 120,
        relaxed: false,
        relaxedFilters: [],
        relaxationMessage: null,
        usedVectorSearch: true,
        iterativeScanApplied: true,
      } satisfies HybridSearchResult);

      const res = await POST(
        makePostRequest({
          query: "magang backend golang remote di Jakarta",
          limit: 12,
          offset: 24,
        }),
      );

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.items).toHaveLength(12);
      expect(json.data.offset).toBe(24);
      expect(json.data.limit).toBe(12);
      expect(json.data.totalAvailable).toBe(60);
      expect(json.data.hasMore).toBe(true);
      expect(json.data.creditsCharged).toBe(0);
      expect(json.data.isFreeSessionAction).toBe(true);
      expect(reserveCreditsForAiActionMock).not.toHaveBeenCalled();
      expect(hybridSearchJobsMock).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 12,
          offset: 24,
        }),
      );

      for (const badPayload of [
        { query: "magang backend golang", offset: -1 },
        { query: "magang backend golang", offset: 60 },
        { query: "magang backend golang", limit: 61 },
      ]) {
        const invalidRes = await POST(makePostRequest(badPayload));
        expect(invalidRes.status).toBe(400);
        const invalidJson = await invalidRes.json();
        expect(invalidJson.error.code).toBe("VALIDATION_ERROR");
      }
    });

    it("allows free pagination within active 2h session even when wallet balance is 0, while requiring 5 credits if session is inactive", async () => {
      hasActiveRateLimitBucketMock.mockResolvedValueOnce(true);
      getCreditBalanceForUserMock.mockResolvedValueOnce(0);
      embedSearchQueryWithCacheMock.mockResolvedValueOnce({
        embedding: [0.1, 0.2, 0.3],
        cacheHit: true,
        usedVectorSearch: true,
        degradedReason: null,
      } satisfies EmbedSearchQueryResult);
      hybridSearchJobsMock.mockResolvedValueOnce({
        items: [DEFAULT_JOB_ITEM],
        totalCandidates: 25,
        relaxed: false,
        relaxedFilters: [],
        relaxationMessage: null,
        usedVectorSearch: true,
        iterativeScanApplied: true,
      } satisfies HybridSearchResult);

      const res = await POST(
        makePostRequest({
          query: "magang backend golang remote di Jakarta",
          limit: 12,
          offset: 24,
        }),
      );

      expect(res.status).toBe(200);
      expect(reserveCreditsForAiActionMock).not.toHaveBeenCalled();
      expect(recordAiUsageLogMock).not.toHaveBeenCalled();
      const json = await res.json();
      expect(json.data.hasMore).toBe(false);
      expect(json.data.creditBalance).toBe(0);
      expect(json.data.creditsCharged).toBe(0);

      // Without an active paid session, offset > 0 still enforces credit balance check
      hasActiveRateLimitBucketMock.mockResolvedValueOnce(false);
      reserveCreditsForAiActionMock.mockResolvedValueOnce({
        ok: false,
        balance: 0,
        required: 5,
      });
      const expiredSessionRes = await POST(
        makePostRequest({
          query: "magang backend golang remote di Jakarta",
          limit: 12,
          offset: 24,
        }),
      );
      expect(expiredSessionRes.status).toBe(402);
    });

    it("honors dynamic AI Control Center runtime config (maintenance 503 and custom creditCost)", async () => {
      getAiFeatureRuntimeConfigMock.mockResolvedValueOnce({
        featureKey: "nl_search",
        isEnabled: false,
        creditCost: 8,
        geminiModel: null,
        temperature: null,
        maxOutputTokens: null,
        burstLimitPerMin: 4,
        dailyQuotaLimit: null,
        maintenanceMessage: "AI Search sedang dioptimasi indeks vektornya.",
        customGuidance: null,
        updatedByUserId: TEST_USER_ID,
        updatedAt: new Date("2026-12-08T10:00:00.000Z"),
      });

      const getMaintenance = await GET();
      expect(getMaintenance.status).toBe(200);
      expect((await getMaintenance.json()).data).toEqual({
        creditBalance: 20,
        costPerQuery: 8,
        isEnabled: false,
        maintenanceMessage: "AI Search sedang dioptimasi indeks vektornya.",
      });

      getAiFeatureRuntimeConfigMock.mockResolvedValueOnce({
        featureKey: "nl_search",
        isEnabled: false,
        creditCost: 8,
        geminiModel: null,
        temperature: null,
        maxOutputTokens: null,
        burstLimitPerMin: 4,
        dailyQuotaLimit: null,
        maintenanceMessage: "AI Search sedang dioptimasi indeks vektornya.",
        customGuidance: null,
        updatedByUserId: TEST_USER_ID,
        updatedAt: new Date("2026-12-08T10:00:00.000Z"),
      });
      const postMaintenance = await POST(
        makePostRequest({
          query: "magang backend golang remote di Jakarta",
        }),
      );
      expect(postMaintenance.status).toBe(503);
      const maintJson = await postMaintenance.json();
      expect(maintJson.error.code).toBe("AI_UNAVAILABLE");
      expect(maintJson.error.message).toBe("AI Search sedang dioptimasi indeks vektornya.");
      expect(reserveCreditsForAiActionMock).not.toHaveBeenCalled();

      getAiFeatureRuntimeConfigMock.mockResolvedValueOnce({
        featureKey: "nl_search",
        isEnabled: true,
        creditCost: 2,
        geminiModel: null,
        temperature: null,
        maxOutputTokens: null,
        burstLimitPerMin: 10,
        dailyQuotaLimit: null,
        maintenanceMessage: null,
        customGuidance: null,
        updatedByUserId: TEST_USER_ID,
        updatedAt: new Date("2026-12-08T10:00:00.000Z"),
      });
      reserveCreditsForAiActionMock.mockResolvedValueOnce({
        ok: true,
        balance: 18,
        required: 2,
        alreadyProcessed: false,
      });
      const dynamicCostRes = await POST(
        makePostRequest({
          query: "magang backend golang remote di Jakarta",
        }),
      );
      expect(dynamicCostRes.status).toBe(200);
      expect(reserveCreditsForAiActionMock).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 2, actionType: "nl_search" }),
      );
      expect(checkRateLimitMock).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }));
    });
  });
});

describe("AI search chip override helpers", () => {
  it("handles Object.prototype property names in skills without throwing", () => {
    const merged = mergeNlFiltersWithOverrides(
      {
        ...DEFAULT_PARSED_FILTERS,
        skills: ["constructor", "Golang"],
        roleTerms: ["backend", "constructor"],
      },
      {
        skills: ["__proto__"],
      },
    );
    expect(merged.filters.skills).toEqual(["__proto__"]);
    expect(merged.roleTerms).toEqual(["backend"]);
  });
  it("removes scalar and skill chips cleanly, strips removed skill aliases from roleTerms, and rebuilds detectedChips", () => {
    const afterCityRemoved = buildOverridesAfterChipRemoval(
      {
        cluster: "software-it",
        workMode: "remote",
        employmentType: "internship",
        experienceLevel: "intern",
        city: "Jakarta",
        salaryMin: 4_000_000,
        skills: ["Golang", "PostgreSQL"],
      },
      undefined,
      { key: "city", value: "Jakarta", label: "Kota: Jakarta" },
    );
    expect(afterCityRemoved).toEqual({ city: null });

    const afterSkillRemoved = buildOverridesAfterChipRemoval(
      {
        cluster: "software-it",
        workMode: "remote",
        employmentType: "internship",
        experienceLevel: "intern",
        city: null,
        salaryMin: 4_000_000,
        skills: ["Golang", "PostgreSQL"],
      },
      afterCityRemoved,
      { key: "skill", value: "PostgreSQL", label: "PostgreSQL" },
    );
    expect(afterSkillRemoved).toEqual({ city: null, skills: ["Golang"] });

    const merged = mergeNlFiltersWithOverrides(DEFAULT_PARSED_FILTERS, afterSkillRemoved);
    expect(merged.filters.city).toBeNull();
    expect(merged.filters.skills).toEqual(["Golang"]);
    expect(merged.roleTerms).toEqual(["backend", "golang"]);
    expect(merged.detectedChips.map((c) => `${c.key}:${c.value}`)).toEqual([
      "employmentType:internship",
      "cluster:software-it",
      "workMode:remote",
      "skill:Golang",
    ]);

    const aliasParsed: ParsedNlFilters = {
      ...DEFAULT_PARSED_FILTERS,
      roleTerms: ["backend", "go", "pg", "spring", "boot", "developer"],
      skills: ["Golang", "PostgreSQL", "Spring Boot"],
    };
    const strippedAliases = mergeNlFiltersWithOverrides(aliasParsed, {
      skills: [],
    });
    expect(strippedAliases.roleTerms).toEqual(["backend", "developer"]);

    const mergedExplicit = mergeNlFiltersWithOverrides(
      {
        ...DEFAULT_PARSED_FILTERS,
        detectedChips: [],
      },
      {
        employmentType: "internship",
        experienceLevel: "junior",
        city: "Bandung",
        salaryMin: 6_000_000,
      },
    );
    expect(mergedExplicit.detectedChips).toContainEqual({
      key: "employmentType",
      value: "internship",
      label: "Magang",
    });
    expect(mergedExplicit.detectedChips).toContainEqual({
      key: "experienceLevel",
      value: "junior",
      label: "Junior",
    });
    expect(mergedExplicit.detectedChips).toContainEqual({
      key: "city",
      value: "Bandung",
      label: "Bandung",
    });
    expect(mergedExplicit.detectedChips).toContainEqual({
      key: "salaryMin",
      value: "6000000",
      label: "Min. Rp 6 jt",
    });

    const cleared = buildClearAllFiltersOverrides();
    const mergedCleared = mergeNlFiltersWithOverrides(DEFAULT_PARSED_FILTERS, cleared);
    expect(mergedCleared.detectedChips).toEqual([]);
    expect(mergedCleared.filters).toEqual({
      cluster: null,
      workMode: null,
      employmentType: null,
      experienceLevel: null,
      city: null,
      salaryMin: null,
      skills: [],
    });

    const accountingCleared = mergeNlFiltersWithOverrides(
      {
        ...DEFAULT_PARSED_FILTERS,
        cluster: "finance-admin",
        employmentType: "internship",
        city: "Surabaya",
        skills: ["Accounting"],
        roleTerms: ["akuntansi"],
      },
      cleared,
    );
    expect(accountingCleared.filters.skills).toEqual([]);
    expect(accountingCleared.roleTerms).toEqual(["akuntansi"]);

    const hrCleared = mergeNlFiltersWithOverrides(
      {
        ...DEFAULT_PARSED_FILTERS,
        cluster: "finance-admin",
        city: "Jakarta Selatan",
        skills: ["HR"],
        roleTerms: ["hr", "recruitment"],
      },
      cleared,
    );
    expect(hrCleared.roleTerms).toEqual(["hr", "recruitment"]);

    const mixedTechCleared = mergeNlFiltersWithOverrides(
      {
        ...DEFAULT_PARSED_FILTERS,
        skills: ["Golang", "Python"],
        roleTerms: ["golang"],
      },
      cleared,
    );
    expect(mixedTechCleared.roleTerms).toEqual(["golang"]);

    const multiModeParsed: ParsedNlFilters = {
      ...DEFAULT_PARSED_FILTERS,
      cluster: "software-it",
      workMode: null,
      workModes: ["remote", "hybrid"],
      employmentType: null,
      employmentTypes: [],
      experienceLevel: null,
      city: null,
      salaryMin: null,
      skills: [],
      roleTerms: ["software", "engineer"],
      detectedChips: [
        { key: "cluster", value: "software-it", label: "Software & IT" },
        { key: "workMode", value: "remote", label: "Remote" },
        { key: "workMode", value: "hybrid", label: "Hybrid" },
      ],
    };

    const initialMulti = mergeNlFiltersWithOverrides(multiModeParsed);
    expect(initialMulti.filters.workMode).toBeNull();
    expect(initialMulti.filters.workModes).toEqual(["remote", "hybrid"]);

    const removeHybridOverride = buildOverridesAfterChipRemoval(initialMulti.filters, undefined, {
      key: "workMode",
      value: "hybrid",
      label: "Hybrid",
    });
    expect(removeHybridOverride).toEqual({
      workMode: "remote",
      workModes: ["remote"],
    });

    const afterHybridRemoved = mergeNlFiltersWithOverrides(multiModeParsed, removeHybridOverride);
    expect(afterHybridRemoved.filters.workMode).toBe("remote");
    expect(afterHybridRemoved.filters.workModes).toBeUndefined();
    expect(afterHybridRemoved.detectedChips).toEqual([
      { key: "cluster", value: "software-it", label: "Software & IT" },
      { key: "workMode", value: "remote", label: "Remote" },
    ]);
  });
});
