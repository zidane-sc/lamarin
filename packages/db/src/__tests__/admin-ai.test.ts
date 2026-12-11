import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockState = vi.hoisted(() => ({
  selectQueue: [] as Array<Array<Record<string, unknown>>>,
  selectError: null as unknown,
  insertQueue: [] as Array<Array<Record<string, unknown>>>,
  insertError: null as unknown,
  insertValues: [] as unknown[],
  updateQueue: [] as Array<Array<Record<string, unknown>>>,
  updateCalls: [] as Array<{ set: Record<string, unknown> }>,
  deleteQueue: [] as Array<Array<Record<string, unknown>>>,
  pgQueries: [] as Array<{ sql: string; values: unknown[] }>,
  pgResponses: [] as Array<unknown[] | { count: number }>,
}));

vi.mock("../client", () => {
  const makeSelectChain = () => {
    const rowsPromise = () =>
      mockState.selectError
        ? Promise.reject(mockState.selectError)
        : Promise.resolve(mockState.selectQueue.shift() ?? []);

    const chain: Record<string, unknown> = {
      from: vi.fn(() => chain),
      innerJoin: vi.fn(() => chain),
      leftJoin: vi.fn(() => chain),
      where: vi.fn(() => chain),
      orderBy: vi.fn(() => chain),
      limit: vi.fn(() => rowsPromise()),
      // Allow await db.select().from(table) without .where()/.limit()
      // biome-ignore lint/suspicious/noThenProperty: intentional thenable Drizzle mock
      then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
        rowsPromise().then(resolve, reject),
    };
    return chain;
  };

  const db = {
    select: vi.fn(() => makeSelectChain()),
    insert: vi.fn(() => {
      const chain = {
        values: vi.fn((vals: unknown) => {
          mockState.insertValues.push(vals);
          return chain;
        }),
        onConflictDoUpdate: vi.fn(() => chain),
        returning: vi.fn(async () => {
          if (mockState.insertError) {
            throw mockState.insertError;
          }
          return mockState.insertQueue.shift() ?? [];
        }),
      };
      return chain;
    }),
    update: vi.fn(() => {
      let setVal: Record<string, unknown> = {};
      const chain = {
        set: vi.fn((vals: Record<string, unknown>) => {
          setVal = vals;
          return chain;
        }),
        where: vi.fn(() => {
          mockState.updateCalls.push({ set: setVal });
          return {
            returning: vi.fn(async () => mockState.updateQueue.shift() ?? []),
          };
        }),
      };
      return chain;
    }),
    delete: vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(async () => mockState.deleteQueue.shift() ?? []),
      })),
    })),
  };

  const pgClient = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    mockState.pgQueries.push({
      sql: strings.join("?"),
      values,
    });
    return mockState.pgResponses.shift() ?? [];
  });

  return {
    db,
    getPgClient: vi.fn(() => pgClient),
  };
});

import {
  cleanupOldAiUsageLogs,
  DEFAULT_AI_FEATURE_CONFIGS,
  deleteAdminCvProfile,
  deleteAdminQueryCacheEntry,
  getAiFeatureRuntimeConfig,
  getEffectiveAiCreditCosts,
  listAdminAiUsageLogs,
  listAdminCvReviews,
  listAdminDeepMatchReviews,
  listAdminQueryEmbeddingCache,
  listAiFeatureConfigs,
  purgeAdminQueryCache,
  resetAdminDeepMatchAdvice,
  resetAiFeatureConfigCacheForTests,
  unlockAdminCvShare,
  updateAdminCvEmbedding,
  updateAiFeatureConfig,
} from "../repositories/admin-ai";
import { EMBEDDING_DIMENSIONS } from "../schema/index";

const TEST_CV_ID = "11111111-1111-4111-8111-111111111111";
const TEST_JOB_ID = "22222222-2222-4222-8222-222222222222";
const TEST_REVIEW_ID = "33333333-3333-4333-8333-333333333333";
const TEST_USER_ID = "44444444-4444-4444-8444-444444444444";

describe("admin-ai repository", () => {
  beforeEach(() => {
    mockState.selectQueue = [];
    mockState.selectError = null;
    mockState.insertQueue = [];
    mockState.insertError = null;
    mockState.insertValues = [];
    mockState.updateQueue = [];
    mockState.updateCalls = [];
    mockState.deleteQueue = [];
    mockState.pgQueries = [];
    mockState.pgResponses = [];
    resetAiFeatureConfigCacheForTests();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("falls back to DEFAULT_AI_FEATURE_CONFIGS gracefully when ai_feature_configs returns 42P01", async () => {
    mockState.selectError = { code: "42P01", message: 'relation "ai_feature_configs" missing' };

    const res = await listAiFeatureConfigs();
    expect(res.tableMissing).toBe(true);
    expect(res.items).toHaveLength(4);
    expect(res.items[0]?.featureKey).toBe("cv_review");
    expect(res.items[0]?.creditCost).toBe(DEFAULT_AI_FEATURE_CONFIGS.cv_review.creditCost);
    expect(res.items[1]?.featureKey).toBe("cv_builder");
    expect(res.items[1]?.creditCost).toBe(DEFAULT_AI_FEATURE_CONFIGS.cv_builder.creditCost);

    const runtime = await getAiFeatureRuntimeConfig("deep_match");
    expect(runtime.isEnabled).toBe(true);
    expect(runtime.creditCost).toBe(3);
  });

  it("merges stored ai_feature_configs rows and computes effective credit costs", async () => {
    mockState.selectQueue.push([
      {
        featureKey: "cv_review",
        isEnabled: false,
        creditCost: 15,
        geminiModel: "gemini-2.5-flash",
        temperature: 0.2,
        maxOutputTokens: 3000,
        burstLimitPerMin: 8,
        dailyQuotaLimit: 20,
        maintenanceMessage: "Sedang upgrade model CV.",
        customGuidance: "Fokus pada metrik pencapaian.",
        updatedByUserId: TEST_USER_ID,
        updatedAt: new Date("2026-12-08T10:00:00.000Z"),
      },
    ]);

    const costs = await getEffectiveAiCreditCosts();
    expect(costs.CV_REVIEW).toBe(15);
    expect(costs.DEEP_MATCH).toBe(3);
    expect(costs.NL_SEARCH).toBe(5);
    expect(costs.availability.cv_review).toEqual({
      isEnabled: false,
      maintenanceMessage: "Sedang upgrade model CV.",
    });
  });

  it("handles TABLE_MISSING in updateAiFeatureConfig and persists normalized values when table exists", async () => {
    mockState.insertError = { cause: { code: "42P01" } };
    const missingRes = await updateAiFeatureConfig({
      featureKey: "cv_review",
      isEnabled: true,
      creditCost: 20,
      burstLimitPerMin: 5,
    });
    expect(missingRes.ok).toBe(false);
    if (!missingRes.ok) {
      expect(missingRes.reason).toBe("TABLE_MISSING");
    }

    mockState.insertError = null;
    mockState.insertQueue.push([
      {
        featureKey: "nl_search",
        isEnabled: true,
        creditCost: 4,
        geminiModel: null,
        temperature: null,
        maxOutputTokens: null,
        burstLimitPerMin: 10,
        dailyQuotaLimit: null,
        maintenanceMessage: null,
        customGuidance: null,
        updatedByUserId: TEST_USER_ID,
        updatedAt: new Date("2026-12-08T10:00:00.000Z"),
      },
    ]);

    const savedRes = await updateAiFeatureConfig({
      featureKey: "nl_search",
      isEnabled: true,
      creditCost: 4,
      burstLimitPerMin: 10,
      temperature: 0.7, // should be stripped for nl_search
      updatedByUserId: TEST_USER_ID,
    });
    expect(savedRes.ok).toBe(true);
    if (savedRes.ok) {
      expect(savedRes.config.creditCost).toBe(4);
      expect(savedRes.config.temperature).toBeNull();
    }
  });

  it("lists CV reviews, unlocks share, validates L2 embedding on re-embed, and deletes CV", async () => {
    mockState.pgResponses.push(
      [
        {
          totalCvs: 12,
          activeCvs: 10,
          shareUnlockedCvs: 8,
          avgOverallScore: 76,
          missingVectorCvs: 1,
        },
      ],
      [{ count: 1 }],
      [
        {
          id: TEST_CV_ID,
          userId: TEST_USER_ID,
          userEmail: "budi@example.com",
          userFullName: "Budi",
          label: "CV Utama",
          targetRole: "Backend Engineer",
          targetRoleSource: "user",
          fileName: "cv-budi.pdf",
          fileSizeBytes: 120_000,
          isActive: true,
          shareUnlockedAt: null,
          shareChannel: null,
          overallScore: 82,
          readinessLabel: "Siap Melamar",
          skillsCount: 8,
          matchCount: 25,
          hasEmbedding: true,
          embeddingModel: "gemini-embedding-001:768:v1",
          createdAt: new Date("2026-12-08T08:00:00.000Z"),
          updatedAt: new Date("2026-12-08T08:00:00.000Z"),
        },
      ],
    );

    const listRes = await listAdminCvReviews({ q: "budi", shareStatus: "locked" });
    expect(listRes.summary.totalCvs).toBe(12);
    expect(listRes.items[0]?.overallScore).toBe(82);
    expect(listRes.items[0]?.isShareUnlocked).toBe(false);

    mockState.updateQueue.push([
      {
        id: TEST_CV_ID,
        userId: TEST_USER_ID,
        label: "CV Utama",
        fileName: "cv-budi.pdf",
        shareUnlockedAt: new Date("2026-12-08T11:00:00.000Z"),
        shareChannel: "copy_text",
      },
    ]);
    const unlocked = await unlockAdminCvShare(TEST_CV_ID);
    expect(unlocked?.shareChannel).toBe("copy_text");
    const unlockSet = mockState.updateCalls.at(-1)?.set as
      | { shareUnlockedAt?: { queryChunks?: unknown[] } }
      | undefined;
    const chunks = unlockSet?.shareUnlockedAt?.queryChunks ?? [];
    expect(chunks.some((chunk) => chunk instanceof Date)).toBe(false);

    await expect(
      updateAdminCvEmbedding({
        cvId: TEST_CV_ID,
        embedding: [1, 2, 3],
      }),
    ).rejects.toThrow(/768/);

    const validVector = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 1);
    mockState.updateQueue.push([{ id: TEST_CV_ID }]);
    const reembedded = await updateAdminCvEmbedding({
      cvId: TEST_CV_ID,
      embedding: validVector,
    });
    expect(reembedded).toBe(true);

    mockState.deleteQueue.push([
      {
        id: TEST_CV_ID,
        userId: TEST_USER_ID,
        label: "CV Utama",
        fileName: "cv-budi.pdf",
        storagePath: "users/budi/cv.pdf",
        isActive: true,
      },
    ]);
    const deleted = await deleteAdminCvProfile(TEST_CV_ID);
    expect(deleted?.storagePath).toBe("users/budi/cv.pdf");
  });

  it("lists and resets Deep Match Advice caches cleanly", async () => {
    mockState.pgResponses.push(
      [{ totalMatchRows: 50, withDeepAdviceCount: 14, avgOverallScore: 71 }],
      [{ count: 1 }],
      [
        {
          id: TEST_REVIEW_ID,
          userId: TEST_USER_ID,
          userEmail: "budi@example.com",
          userFullName: "Budi",
          cvProfileId: TEST_CV_ID,
          cvLabel: "CV Utama",
          jobId: TEST_JOB_ID,
          jobTitle: "Backend Engineer",
          companyName: "PT Awan",
          sourcePortal: "glints",
          overallScore: 86,
          vectorScore: 84,
          skillScore: 90,
          fitScore: 85,
          matchedSkillsCount: 4,
          missingSkillsCount: 1,
          hasDeepAdvice: true,
          createdAt: new Date("2026-12-08T09:00:00.000Z"),
        },
      ],
    );

    const listRes = await listAdminDeepMatchReviews({ q: "Awan", onlyWithAdvice: true });
    expect(listRes.summary.withDeepAdviceCount).toBe(14);
    expect(listRes.items[0]?.hasDeepAdvice).toBe(true);

    mockState.updateQueue.push([{ id: TEST_REVIEW_ID }]);
    const resetSingle = await resetAdminDeepMatchAdvice({ reviewId: TEST_REVIEW_ID });
    expect(resetSingle.affectedCount).toBe(1);
    expect(mockState.updateCalls[0]?.set).toEqual({ deepAdviceJson: null });

    mockState.updateQueue.push([
      { id: TEST_REVIEW_ID },
      { id: "55555555-5555-4555-8555-555555555555" },
    ]);
    const resetJob = await resetAdminDeepMatchAdvice({ jobId: TEST_JOB_ID });
    expect(resetJob.affectedCount).toBe(2);
    expect(resetJob.scope).toBe("job");
  });

  it("lists/deletes/purges Search L2 cache entries and lists AI usage logs", async () => {
    mockState.pgResponses.push(
      [{ totalEntries: 20, activeEntries: 16, expiredEntries: 4, totalHits: 125 }],
      [{ count: 1 }],
      [
        {
          cacheKey: "backend golang jakarta",
          embeddingModel: "gemini-embedding-001:768:v1",
          hitCount: 18,
          lastHitAt: new Date("2026-12-08T10:00:00.000Z"),
          createdAt: new Date("2026-12-05T10:00:00.000Z"),
          expiresAt: new Date("2026-12-12T10:00:00.000Z"),
          isExpired: false,
        },
      ],
    );

    const cacheList = await listAdminQueryEmbeddingCache({ q: "golang", status: "active" });
    expect(cacheList.summary.totalHits).toBe(125);
    expect(cacheList.items[0]?.hitCount).toBe(18);

    mockState.pgResponses.push({ count: 1 });
    const delEntry = await deleteAdminQueryCacheEntry("  Backend Golang Jakarta ");
    expect(delEntry.deleted).toBe(true);
    expect(delEntry.cacheKey).toBe("backend golang jakarta");

    mockState.pgResponses.push({ count: 4 });
    const purged = await purgeAdminQueryCache("expired");
    expect(purged.deletedCount).toBe(4);

    mockState.pgResponses.push(
      [{ count: 1 }],
      [
        {
          id: "log-1",
          userId: TEST_USER_ID,
          userEmail: "budi@example.com",
          userFullName: "Budi",
          actionType: "cv_review",
          status: "success",
          latencyMs: 1420,
          metadataJson: { overallScore: 82 },
          createdAt: new Date("2026-12-08T10:05:00.000Z"),
        },
      ],
    );

    const logsRes = await listAdminAiUsageLogs({ actionType: "cv_review", status: "success" });
    expect(logsRes.totalCount).toBe(1);
    expect(logsRes.items[0]?.latencyMs).toBe(1420);

    mockState.pgResponses.push({ count: 14 });
    const prunedCount = await cleanupOldAiUsageLogs(90);
    expect(prunedCount).toBe(14);
    expect(mockState.pgQueries.at(-1)?.sql).toContain("DELETE FROM public.ai_usage_logs");
    expect(mockState.pgQueries.at(-1)?.values).toEqual([90]);
  });
});
