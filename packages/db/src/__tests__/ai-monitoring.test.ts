import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_EMBEDDING_MODEL, EMBEDDING_DIMENSIONS } from "../schema/index";

const mockState = vi.hoisted(() => ({
  pgQueries: [] as Array<{ sql: string; values: unknown[] }>,
  pgResponses: [] as unknown[],
  insertValues: [] as Array<Record<string, unknown>>,
}));

vi.mock("../client", () => {
  const db = {
    insert: vi.fn(() => ({
      values: vi.fn(async (values: Record<string, unknown>) => {
        mockState.insertValues.push(values);
        return [];
      }),
    })),
  };

  const pgClient = Object.assign(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    mockState.pgQueries.push({
      sql: strings.join("?").replace(/\s+/g, " ").trim(),
      values,
    });
    return mockState.pgResponses.shift() ?? [];
  }, {});

  return {
    db,
    getDb: vi.fn(() => db),
    getPgClient: vi.fn(() => pgClient),
  };
});

import {
  cleanupOldGeminiKeyEvents,
  cleanupQueryEmbeddingCache,
  getAdminAiUsageSummary,
  getCachedQueryEmbedding,
  parsePgVectorText,
  recordGeminiKeyEvent,
  upsertCachedQueryEmbedding,
} from "../repositories/ai-monitoring";

function makeVector(fill = 0.25): number[] {
  return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 0.5 : fill));
}

describe("ai-monitoring repository", () => {
  beforeEach(() => {
    mockState.pgQueries.length = 0;
    mockState.pgResponses.length = 0;
    mockState.insertValues.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("parsePgVectorText", () => {
    it("parses valid 768-dim pgvector literal strings and rejects malformed or mismatched lengths", () => {
      const vec = makeVector(0.125);
      expect(parsePgVectorText(`[${vec.join(",")}]`)).toEqual(vec);
      expect(parsePgVectorText("[0.1,0.2]")).toBeNull();
      expect(parsePgVectorText("not-a-vector")).toBeNull();
      expect(parsePgVectorText(null)).toBeNull();
    });
  });

  describe("getCachedQueryEmbedding & upsertCachedQueryEmbedding", () => {
    it("performs atomic UPDATE...RETURNING with hit_count increment on lookup", async () => {
      const expected = makeVector(0.1);
      mockState.pgResponses.push([{ embeddingText: `[${expected.join(",")}]` }]);

      const hash = "a".repeat(64);
      const hit = await getCachedQueryEmbedding({
        cacheKey: hash.toUpperCase(),
        embeddingModel: "GEMINI-EMBEDDING-001:768:V1",
      });

      expect(hit).toEqual(expected);
      expect(mockState.pgQueries[0]?.sql).toContain("UPDATE public.query_embedding_cache");
      expect(mockState.pgQueries[0]?.sql).toContain("hit_count = hit_count + 1");
      expect(mockState.pgQueries[0]?.sql).toContain("RETURNING embedding::text");
      expect(mockState.pgQueries[0]?.values).toEqual([hash, DEFAULT_EMBEDDING_MODEL]);

      expect(await getCachedQueryEmbedding({ cacheKey: "   " })).toBeNull();
    });

    it("upserts valid 768-dim vectors and rejects wrong vector dimensions", async () => {
      const vec = makeVector(0.3);
      await upsertCachedQueryEmbedding({
        cacheKey: "b".repeat(64),
        embedding: vec,
        ttlSeconds: 3600,
      });

      expect(mockState.pgQueries[0]?.sql).toContain("INSERT INTO public.query_embedding_cache");
      expect(mockState.pgQueries[0]?.sql).toContain("ON CONFLICT (cache_key) DO UPDATE");
      expect(mockState.pgQueries[0]?.values[0]).toBe("b".repeat(64));
      expect(mockState.pgQueries[0]?.values[2]).toBe(DEFAULT_EMBEDDING_MODEL);
      expect(mockState.pgQueries[0]?.values[3]).toBe(3600);

      await expect(
        upsertCachedQueryEmbedding({
          cacheKey: "c".repeat(64),
          embedding: [0.1, 0.2],
        }),
      ).rejects.toThrow();
    });
  });

  describe("cleanupQueryEmbeddingCache & cleanupOldGeminiKeyEvents", () => {
    it("deletes expired cache entries, enforces LRU cap, and prunes old key events", async () => {
      mockState.pgResponses.push(Object.assign([], { count: 4 }));
      mockState.pgResponses.push(Object.assign([], { count: 2 }));
      mockState.pgResponses.push(Object.assign([], { count: 9 }));

      const cacheRes = await cleanupQueryEmbeddingCache({ maxEntries: 100 });
      expect(cacheRes).toEqual({ expiredDeleted: 4, lruEvicted: 2 });
      expect(mockState.pgQueries[0]?.sql).toContain("DELETE FROM public.query_embedding_cache");
      expect(mockState.pgQueries[1]?.sql).toContain("OFFSET ?");
      expect(mockState.pgQueries[1]?.values).toEqual([100]);

      const keyRes = await cleanupOldGeminiKeyEvents(14);
      expect(keyRes).toBe(9);
      expect(mockState.pgQueries[2]?.sql).toContain("DELETE FROM public.gemini_key_events");
      expect(mockState.pgQueries[2]?.values).toEqual([14]);
    });
  });

  describe("recordGeminiKeyEvent", () => {
    it("enforces 8-char sha8 fingerprint and valid event type before inserting", async () => {
      await expect(
        recordGeminiKeyEvent({
          keySha8: "AQ.Ab8NotAFingerprint",
          eventType: "ok",
          model: "gemini-embedding-001",
        }),
      ).rejects.toThrow(/keySha8/);

      await expect(
        recordGeminiKeyEvent({
          keySha8: "1918bf3f",
          eventType: "bogus" as never,
          model: "gemini-embedding-001",
        }),
      ).rejects.toThrow(/event type/);

      await recordGeminiKeyEvent({
        keySha8: "1918BF3F",
        eventType: "429_daily",
        model: "gemini-embedding-001",
        operation: "embed",
        httpStatus: 429,
      });

      expect(mockState.insertValues).toEqual([
        {
          keySha8: "1918bf3f",
          eventType: "429_daily",
          model: "gemini-embedding-001",
          operation: "embed",
          httpStatus: 429,
        },
      ]);
    });
  });

  describe("getAdminAiUsageSummary", () => {
    it("aggregates action stats, L2 cache stats, vector coverage, and key pool health", async () => {
      const nowIso = new Date().toISOString();
      mockState.pgResponses.push(
        // actionRows
        [
          {
            actionType: "nl_search",
            total24h: 20,
            success24h: 18,
            fallback24h: 2,
            rateLimited24h: 0,
            error24h: 0,
            p50Latency24h: 210.4,
            p95Latency24h: 490.8,
            total7d: 100,
            success7d: 90,
            fallback7d: 8,
            rateLimited7d: 1,
            error7d: 1,
            p50Latency7d: 195.2,
            p95Latency7d: 520.1,
          },
        ],
        // reasonRows
        [{ reason: "429_rate_limit", status: "fallback", count7d: 5 }],
        // cacheRows
        [{ activeEntries: 42, expiredEntries: 3, totalHits: 30, activeLast24h: 15 }],
        // vectorRows
        [{ activeJobs: 11088, vectorReadyJobs: 11088 }],
        // keyAggRows
        [
          {
            keySha8: "1918bf3f",
            ok24h: 12,
            daily429_24h: 0,
            rate429_24h: 0,
            authError24h: 0,
            error24h: 0,
            ok7d: 40,
            daily429_7d: 0,
            rate429_7d: 0,
            authError7d: 0,
            error7d: 0,
            lastEventType: "ok",
            lastEventAt: nowIso,
            lastOkAt: nowIso,
            last429At: null,
            lastModel: "gemini-embedding-001",
          },
          {
            keySha8: "ef82970c",
            ok24h: 1,
            daily429_24h: 3,
            rate429_24h: 0,
            authError24h: 0,
            error24h: 0,
            ok7d: 5,
            daily429_7d: 3,
            rate429_7d: 0,
            authError7d: 0,
            error7d: 0,
            lastEventType: "429_daily",
            lastEventAt: nowIso,
            lastOkAt: "2026-12-05T00:00:00.000Z",
            last429At: nowIso,
            lastModel: "gemini-embedding-001",
          },
        ],
        // recentIssueRows
        [
          {
            id: "evt-1",
            keySha8: "ef82970c",
            eventType: "429_daily",
            model: "gemini-embedding-001",
            operation: "embed",
            httpStatus: 429,
            errorMessage: "429 RESOURCE_EXHAUSTED: free_tier_requests per day exceeded",
            createdAt: nowIso,
          },
        ],
      );

      const summary = await getAdminAiUsageSummary({
        poolKeySha8s: ["1918bf3f", "ef82970c", "aaaaaaaa"],
      });

      expect(summary.poolSize).toBe(3);
      expect(summary.vectorIndex).toEqual({
        activeJobs: 11088,
        vectorReadyJobs: 11088,
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
      });
      expect(summary.queryCache).toEqual({
        activeEntries: 42,
        expiredEntries: 3,
        totalHits: 30,
        activeLast24h: 15,
        uncachedNlSearch24h: 18,
        uncachedNlSearch7d: 90,
        l2SharePercent: 25,
      });

      const nlAction = summary.actions.find((a) => a.actionType === "nl_search");
      expect(nlAction).toMatchObject({
        total24h: 20,
        fallbackOrErrorRate24h: 10,
        p50LatencyMs24h: 210,
        p95LatencyMs24h: 491,
      });
      expect(summary.actions.map((a) => a.actionType)).toEqual([
        "nl_search",
        "cv_review",
        "cv_builder",
        "deep_match",
      ]);

      expect(summary.topFailureReasons7d).toEqual([
        { reason: "429_rate_limit", status: "fallback", count7d: 5 },
      ]);
      expect(summary.keyPool.map((k) => [k.keySha8, k.poolPosition, k.status])).toEqual([
        ["1918bf3f", 1, "healthy"],
        ["ef82970c", 2, "daily_quota"],
        ["aaaaaaaa", 3, "idle"],
      ]);
      expect(summary.recentKeyIssues).toHaveLength(1);
      expect(summary.recentKeyIssues[0]?.errorMessage).toBe(
        "429 RESOURCE_EXHAUSTED: free_tier_requests per day exceeded",
      );
    });

    it("sanitizes errorMessage on recordGeminiKeyEvent and ignores errorMessage on ok events", async () => {
      await recordGeminiKeyEvent({
        keySha8: "1918bf3f",
        eventType: "error",
        model: "gemini-3.5-flash-lite",
        operation: "generate",
        httpStatus: 503,
        errorMessage: "503 UNAVAILABLE for ?key=AIzaFakeSecretKey1234567890",
      });

      await recordGeminiKeyEvent({
        keySha8: "1918bf3f",
        eventType: "ok",
        model: "gemini-3.5-flash-lite",
        operation: "generate",
        httpStatus: 200,
        errorMessage: "should be ignored",
      });

      expect(mockState.insertValues).toEqual([
        {
          keySha8: "1918bf3f",
          eventType: "error",
          model: "gemini-3.5-flash-lite",
          operation: "generate",
          httpStatus: 503,
          errorMessage: "503 UNAVAILABLE for ?key=[REDACTED]",
        },
        {
          keySha8: "1918bf3f",
          eventType: "ok",
          model: "gemini-3.5-flash-lite",
          operation: "generate",
          httpStatus: 200,
        },
      ]);
    });
  });
});
