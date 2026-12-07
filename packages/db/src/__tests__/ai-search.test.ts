import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JOB_CARD_COLUMNS } from "../projections/index";
import { DEFAULT_EMBEDDING_MODEL, EMBEDDING_DIMENSIONS } from "../schema/index";

interface CapturedSelectCall {
  projectionKeys: string[];
  whereExpr: SQL | undefined;
  leftJoins: Array<{ table: unknown; on: SQL | undefined }>;
  limitRequested: number;
  offsetRequested: number;
}

const mockState = vi.hoisted(() => ({
  selectQueue: [] as Array<Array<Record<string, unknown>>>,
  selectCalls: [] as CapturedSelectCall[],
  insertValues: [] as Array<Record<string, unknown>>,
  txExecutedQueries: [] as Array<{ sql: string; params: unknown[] }>,
  txExecuteResponses: [] as unknown[],
  txCount: 0,
  checkDbHealthResponse: {
    ok: true,
    pgvectorVersion: "0.8.0",
    supportsIterativeScan: true,
    latencyMs: 2,
  },
  checkDbHealthCalls: 0,
}));

vi.mock("../client", () => {
  const makeSelectChain = (projectionKeys: string[]) => {
    let whereExpr: SQL | undefined;
    const leftJoins: Array<{ table: unknown; on: SQL | undefined }> = [];
    let limitRequested = 0;
    let offsetRequested = 0;
    let orderByCalled = false;

    const resolveRows = () => {
      mockState.selectCalls.push({
        projectionKeys,
        whereExpr,
        leftJoins,
        limitRequested,
        offsetRequested,
      });
      return Promise.resolve(mockState.selectQueue.shift() ?? []);
    };

    const chain = {
      from: vi.fn(() => chain),
      leftJoin: vi.fn((table: unknown, on?: SQL) => {
        leftJoins.push({ table, on });
        return chain;
      }),
      where: vi.fn((expr?: SQL) => {
        whereExpr = expr;
        const wherePromise = Promise.resolve().then(() => (orderByCalled ? [] : resolveRows()));
        return Object.assign(wherePromise, {
          orderBy: vi.fn(() => {
            orderByCalled = true;
            return {
              limit: vi.fn((n: number) => {
                limitRequested = n;
                let offsetCalled = false;
                const limitPromise = Promise.resolve().then(() =>
                  offsetCalled ? [] : resolveRows(),
                );
                return Object.assign(limitPromise, {
                  offset: vi.fn((off: number) => {
                    offsetCalled = true;
                    offsetRequested = off;
                    return resolveRows();
                  }),
                });
              }),
            };
          }),
        });
      }),
    };
    return chain;
  };

  const dialect = new PgDialect();

  const tx = {
    execute: vi.fn(async (query: SQL) => {
      const compiled = dialect.sqlToQuery(query);
      mockState.txExecutedQueries.push({
        sql: compiled.sql,
        params: compiled.params,
      });
      return mockState.txExecuteResponses.shift() ?? [];
    }),
  };

  const db = {
    select: vi.fn((projection: Record<string, unknown>) => {
      const projectionKeys = Object.keys(projection);
      return makeSelectChain(projectionKeys);
    }),
    insert: vi.fn(() => ({
      values: vi.fn(async (values: Record<string, unknown>) => {
        mockState.insertValues.push(values);
        return [];
      }),
    })),
    transaction: vi.fn(async <T>(callback: (txArg: typeof tx) => Promise<T>): Promise<T> => {
      mockState.txCount += 1;
      return callback(tx);
    }),
  };

  return {
    db,
    getDb: vi.fn(() => db),
    checkDbHealth: vi.fn(async () => {
      mockState.checkDbHealthCalls += 1;
      return mockState.checkDbHealthResponse;
    }),
  };
});

import {
  AI_SEARCH_HOURLY_LIMIT,
  buildRelaxationMessage,
  buildRelaxationPlan,
  computeMatchedTerms,
  DEFAULT_AI_SEARCH_LIMIT,
  formatPgVectorLiteral,
  getAiUsageQuotaStatus,
  hybridSearchJobs,
  InvalidSearchVectorError,
  MAX_AI_SEARCH_LIMIT,
  recordAiUsageLog,
  resetIterativeScanSupportCache,
} from "../repositories/ai-search";

const dialect = new PgDialect();

function makeUnitVector(seed = 0.01): number[] {
  return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, index) => (index === 0 ? 0.5 : seed));
}

function makeRawJobRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = new Date("2026-12-03T01:00:00.000Z");
  return {
    id: "11111111-1111-4111-8111-111111111111",
    sourcePortal: "glints",
    sourceUrl: "https://glints.com/id/opportunities/jobs/backend-go/1",
    title: "Backend Engineer (Golang)",
    companyName: "PT Nusantara Cloud",
    companyLogoUrl: null,
    locationRaw: "Jakarta Selatan, DKI Jakarta",
    city: "Jakarta",
    workMode: "remote",
    employmentType: "full_time",
    categoryCluster: "software-it",
    experienceLevel: "junior",
    salaryMin: 9000000,
    salaryMax: 14000000,
    salaryCurrency: "IDR",
    summaryShort: "Membangun layanan API Golang dan PostgreSQL.",
    requiredSkills: ["Golang", "PostgreSQL", "Docker"],
    preferredSkills: ["Kubernetes"],
    isFeatured: true,
    status: "active",
    postedAt: now,
    lastSeenAt: now,
    vectorSimilarity: 0.86,
    keywordScore: 0.7,
    relevanceScore: 84,
    totalCandidates: 1,
    ...overrides,
  };
}

describe("ai-search repository", () => {
  beforeEach(() => {
    mockState.selectQueue = [];
    mockState.selectCalls = [];
    mockState.insertValues = [];
    mockState.txExecutedQueries = [];
    mockState.txExecuteResponses = [];
    mockState.txCount = 0;
    mockState.checkDbHealthResponse = {
      ok: true,
      pgvectorVersion: "0.8.0",
      supportsIterativeScan: true,
      latencyMs: 2,
    };
    mockState.checkDbHealthCalls = 0;
    resetIterativeScanSupportCache();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("constants & vector formatting", () => {
    it("exports expected search limits", () => {
      expect(AI_SEARCH_HOURLY_LIMIT).toBe(30);
      expect(DEFAULT_AI_SEARCH_LIMIT).toBe(24);
      expect(MAX_AI_SEARCH_LIMIT).toBe(60);
    });

    it("formats valid 768-dim vectors cleanly and normalizes -0", () => {
      const vec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
      vec[0] = -0;
      vec[1] = 0.25;
      vec[767] = -0.125;

      const literal = formatPgVectorLiteral(vec);
      expect(literal.startsWith("[0,0.25,")).toBe(true);
      expect(literal.endsWith(",-0.125]")).toBe(true);
      expect(literal).not.toContain("-0,");
    });

    it("rejects invalid vector dimensions and non-finite numbers", async () => {
      expect(() => formatPgVectorLiteral(new Array(512).fill(0.1))).toThrow(
        InvalidSearchVectorError,
      );

      const withNaN = makeUnitVector();
      withNaN[10] = Number.NaN;
      expect(() => formatPgVectorLiteral(withNaN)).toThrow(InvalidSearchVectorError);

      const withInfinity = makeUnitVector();
      withInfinity[5] = Number.POSITIVE_INFINITY;
      expect(() => formatPgVectorLiteral(withInfinity)).toThrow(InvalidSearchVectorError);

      await expect(
        hybridSearchJobs({
          query: "backend",
          normalizedQuery: "backend",
          filters: {},
          queryEmbedding: new Array(512).fill(0.1),
        }),
      ).rejects.toThrow(InvalidSearchVectorError);

      expect(mockState.txCount).toBe(0);
    });
  });

  describe("buildRelaxationPlan & buildRelaxationMessage", () => {
    it("uses non-remote priority order (preserving city until after salaryMin, experienceLevel, cluster, and workMode) and pure-remote order with local fallback", () => {
      // 1) Non-remote (e.g. workMode: null or hybrid): city stays protected until Tier 5
      const nonRemotePlan = buildRelaxationPlan({
        cluster: "software-it",
        employmentType: "full_time",
        experienceLevel: "junior",
        workMode: "hybrid",
        city: "Bandung",
        salaryMin: 10_000_000,
        skills: ["Golang", "PostgreSQL"],
      });

      expect(nonRemotePlan.map((step) => step.relaxedFilters)).toEqual([
        ["salaryMin"],
        ["salaryMin", "experienceLevel"],
        ["salaryMin", "experienceLevel", "cluster"],
        ["salaryMin", "experienceLevel", "cluster", "workMode"],
        ["salaryMin", "experienceLevel", "cluster", "workMode", "city"],
        ["salaryMin", "experienceLevel", "cluster", "workMode", "city", "employmentType"],
      ]);
      expect(nonRemotePlan[0]?.filters.city).toBe("Bandung");
      expect(nonRemotePlan[1]?.filters.city).toBe("Bandung");
      expect(nonRemotePlan[2]?.filters.city).toBe("Bandung");
      expect(nonRemotePlan[3]?.filters.city).toBe("Bandung");
      expect(nonRemotePlan[3]?.filters.workMode).toBeNull();
      expect(nonRemotePlan[4]?.filters.city).toBeNull();
      expect(nonRemotePlan[4]?.filters.employmentType).toBe("full_time");
      expect(nonRemotePlan[5]?.filters.skills).toEqual(["Golang", "PostgreSQL"]);

      // 2) Pure-remote without city: relaxes salaryMin -> experienceLevel -> cluster -> workMode -> employmentType
      const remoteNoCityPlan = buildRelaxationPlan({
        workMode: "remote",
        cluster: "software-it",
      });
      expect(remoteNoCityPlan).toEqual([
        {
          relaxedFilters: ["cluster"],
          filters: {
            cluster: null,
            workMode: "remote",
            employmentType: null,
            experienceLevel: null,
            city: null,
            skills: [],
            salaryMin: null,
          },
        },
        {
          relaxedFilters: ["cluster", "workMode"],
          filters: {
            cluster: null,
            workMode: null,
            employmentType: null,
            experienceLevel: null,
            city: null,
            skills: [],
            salaryMin: null,
          },
        },
      ]);

      // 3) Pure-remote WITH city: widens city nationwide first while preserving remote,
      // then restores city if workMode itself must drop (counterfactual local fallback).
      const remoteWithCityPlan = buildRelaxationPlan({
        cluster: "data-analytics",
        workMode: "remote",
        city: "Surabaya",
        salaryMin: 10_000_000,
      });
      expect(remoteWithCityPlan.map((step) => step.relaxedFilters)).toEqual([
        ["salaryMin"],
        ["salaryMin", "city"],
        ["salaryMin", "city", "cluster"],
        ["salaryMin", "workMode"],
        ["salaryMin", "workMode", "cluster"],
        ["salaryMin", "workMode", "cluster", "city"],
      ]);
      expect(remoteWithCityPlan[1]?.filters.workMode).toBe("remote");
      expect(remoteWithCityPlan[1]?.filters.city).toBeNull();
      expect(remoteWithCityPlan[3]?.filters.workMode).toBeNull();
      expect(remoteWithCityPlan[3]?.filters.city).toBe("Surabaya");
      expect(remoteWithCityPlan[3]?.filters.cluster).toBe("data-analytics");
    });

    it("skips inactive filters and returns empty plan when only skills are active", () => {
      const plan = buildRelaxationPlan({
        city: "   ",
        salaryMin: 0,
        skills: ["React"],
      });
      expect(plan).toEqual([]);

      const partialNonRemotePlan = buildRelaxationPlan({
        city: "Bandung",
        workMode: "hybrid",
      });
      expect(partialNonRemotePlan).toEqual([
        {
          relaxedFilters: ["workMode"],
          filters: {
            cluster: null,
            workMode: null,
            employmentType: null,
            experienceLevel: null,
            city: "Bandung",
            skills: [],
            salaryMin: null,
          },
        },
        {
          relaxedFilters: ["workMode", "city"],
          filters: {
            cluster: null,
            workMode: null,
            employmentType: null,
            experienceLevel: null,
            city: null,
            skills: [],
            salaryMin: null,
          },
        },
      ]);
    });

    it("builds natural Indonesian messages for single, double, and multi-filter relaxation", () => {
      expect(buildRelaxationMessage([], 0)).toBeNull();

      const singleEmpty = buildRelaxationMessage(["city"], 0);
      expect(singleEmpty).toBe(
        "Hasil persis kosong — filter lokasi diperluas agar lowongan tetap relevan.",
      );

      const singleNarrow = buildRelaxationMessage(["salaryMin"], 2);
      expect(singleNarrow).toBe(
        "Hasil terlalu sempit — filter estimasi gaji diperluas agar lowongan tetap relevan.",
      );

      const twoFilters = buildRelaxationMessage(["city", "workMode"], 1);
      expect(twoFilters).toBe(
        "Hasil terlalu sempit — filter lokasi & sistem kerja diperluas agar lowongan tetap relevan.",
      );

      const threeFilters = buildRelaxationMessage(["salaryMin", "city", "experienceLevel"], 0);
      expect(threeFilters).toBe(
        "Hasil persis kosong — filter estimasi gaji, lokasi & level pengalaman diperluas agar lowongan tetap relevan.",
      );

      for (const msg of [singleEmpty, singleNarrow, twoFilters, threeFilters]) {
        expect(msg).not.toMatch(/pgvector|HNSW|kanonis|M3|->/i);
      }
    });
  });

  describe("getAiUsageQuotaStatus & recordAiUsageLog", () => {
    it("computes remaining = limit and resetAt = now + windowSeconds when used is 0", async () => {
      const serverNow = new Date("2026-12-03T01:00:00.000Z");
      mockState.selectQueue.push([
        {
          count: 0,
          oldestInWindow: null,
          serverNow,
        },
      ]);

      const status = await getAiUsageQuotaStatus({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        actionType: "nl_search",
        limit: 30,
        windowSeconds: 3600,
      });

      expect(status).toEqual({
        used: 0,
        limit: 30,
        remaining: 30,
        resetAt: "2026-12-03T02:00:00.000Z",
      });

      const whereExpr = mockState.selectCalls[0]?.whereExpr;
      expect(whereExpr).toBeDefined();
      if (whereExpr) {
        const compiled = dialect.sqlToQuery(whereExpr);
        expect(compiled.sql).toContain("make_interval");
        expect(compiled.sql).toContain("'success'");
        expect(compiled.sql).toContain("cacheHit");
        expect(compiled.params).toEqual([
          "550e8400-e29b-41d4-a716-446655440000",
          "nl_search",
          3600,
        ]);
      }
    });

    it("computes resetAt from oldest_in_window + windowSeconds for partial and exhausted usage", async () => {
      const serverNow = new Date("2026-12-03T01:45:00.000Z");
      const oldest = new Date("2026-12-03T01:12:30.000Z");

      mockState.selectQueue.push([
        {
          count: 11,
          oldestInWindow: oldest,
          serverNow,
        },
      ]);

      const partial = await getAiUsageQuotaStatus({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        actionType: "nl_search",
        limit: 30,
        windowSeconds: 3600,
      });

      expect(partial).toEqual({
        used: 11,
        limit: 30,
        remaining: 19,
        resetAt: "2026-12-03T02:12:30.000Z",
      });

      mockState.selectQueue.push([
        {
          count: 34,
          oldestInWindow: oldest,
          serverNow,
        },
      ]);

      const exhausted = await getAiUsageQuotaStatus({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        actionType: "nl_search",
        limit: 30,
        windowSeconds: 3600,
      });

      expect(exhausted).toEqual({
        used: 34,
        limit: 30,
        remaining: 0,
        resetAt: "2026-12-03T02:12:30.000Z",
      });
    });

    it("supports optional includeStatuses filter while keeping default behavior unchanged", async () => {
      const serverNow = new Date("2026-12-03T01:00:00.000Z");
      const oldest = new Date("2026-12-03T00:40:00.000Z");
      mockState.selectQueue.push([
        {
          count: 4,
          oldestInWindow: oldest,
          serverNow,
        },
      ]);

      const billableStatus = await getAiUsageQuotaStatus({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        actionType: "nl_search",
        limit: 30,
        windowSeconds: 3600,
        includeStatuses: ["success", "fallback"],
      });

      expect(billableStatus).toEqual({
        used: 4,
        limit: 30,
        remaining: 26,
        resetAt: "2026-12-03T01:40:00.000Z",
      });

      const whereExpr = mockState.selectCalls[0]?.whereExpr;
      expect(whereExpr).toBeDefined();
      if (whereExpr) {
        const compiled = dialect.sqlToQuery(whereExpr);
        expect(compiled.sql).toContain("status");
        expect(compiled.params).toContain("success");
        expect(compiled.params).toContain("fallback");
      }

      mockState.selectQueue.push([
        {
          count: 0,
          oldestInWindow: null,
          serverNow,
        },
      ]);
      const emptyStatus = await getAiUsageQuotaStatus({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        actionType: "nl_search",
        limit: 30,
        windowSeconds: 3600,
        includeStatuses: [],
      });
      expect(emptyStatus.used).toBe(0);
      const emptyWhere = mockState.selectCalls[1]?.whereExpr;
      expect(emptyWhere ? dialect.sqlToQuery(emptyWhere).sql : "").toContain("false");

      await expect(
        getAiUsageQuotaStatus({
          userId: "550e8400-e29b-41d4-a716-446655440000",
          actionType: "nl_search",
          limit: 30,
          windowSeconds: 3600,
          includeStatuses: ["bogus" as never],
        }),
      ).rejects.toThrow("Invalid AI usage quota parameters");
    });

    it("records usage logs cleanly via insert", async () => {
      await recordAiUsageLog({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        actionType: "nl_search",
        status: "success",
        latencyMs: 142.6,
        metadataJson: { cacheHit: true, relaxed: false },
      });

      expect(mockState.insertValues).toEqual([
        {
          userId: "550e8400-e29b-41d4-a716-446655440000",
          actionType: "nl_search",
          status: "success",
          latencyMs: 143,
          metadataJson: { cacheHit: true, relaxed: false },
        },
      ]);
    });

    it("excludes cv_reembed logs from default quota and scopes accurately when operation is specified", async () => {
      const serverNow = new Date("2026-12-03T01:00:00.000Z");
      mockState.selectQueue.push(
        [{ count: 2, oldestInWindow: serverNow, serverNow }],
        [{ count: 5, oldestInWindow: serverNow, serverNow }],
      );

      await getAiUsageQuotaStatus({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        actionType: "cv_review",
        limit: 10,
        windowSeconds: 86_400,
      });

      const defaultWhere = mockState.selectCalls[0]?.whereExpr;
      expect(defaultWhere).toBeDefined();
      if (defaultWhere) {
        const compiled = dialect.sqlToQuery(defaultWhere);
        expect(compiled.sql).toContain("<> 'cv_reembed'");
      }

      const reembedStatus = await getAiUsageQuotaStatus({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        actionType: "cv_review",
        operation: "cv_reembed",
        limit: 15,
        windowSeconds: 3600,
        includeStatuses: ["success", "error"],
      });

      expect(reembedStatus.used).toBe(5);
      expect(reembedStatus.remaining).toBe(10);
      const reembedWhere = mockState.selectCalls[1]?.whereExpr;
      expect(reembedWhere).toBeDefined();
      if (reembedWhere) {
        const compiled = dialect.sqlToQuery(reembedWhere);
        expect(compiled.params).toContain("cv_reembed");
      }
    });
  });

  describe("hybridSearchJobs vector transaction path", () => {
    it("sets HNSW tuning GUCs (iterative_scan, max_scan_tuples=20000, ef_search=100), filters embedding_model, and computes inline CV matchSummary", async () => {
      const vec = makeUnitVector();
      const cvId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            title: "Backend Engineer (Golang)",
            requiredSkills: ["Golang", "PostgreSQL"],
            vectorSimilarity: 0.91234,
            keywordScore: 0.7,
            relevanceScore: 89,
            totalCandidates: 12,
            matchOverallScore: 93,
            matchMatchedSkills: ["Golang"],
            matchMissingSkills: ["Redis"],
          }),
          makeRawJobRow({
            id: "22222222-2222-4222-8222-222222222222",
            title: "Platform Engineer",
            requiredSkills: ["Golang", "Docker"],
            preferredSkills: ["Kubernetes"],
            categoryCluster: "software-it",
            city: "Jakarta",
            workMode: "remote",
            experienceLevel: "junior",
            vectorSimilarity: 0.84,
            keywordScore: 0.3,
            relevanceScore: 80,
            totalCandidates: 12,
            matchOverallScore: null,
            matchMatchedSkills: null,
            matchMissingSkills: null,
            cvVectorSimilarity: 0.8,
            cvHasEmbedding: true,
            cvParsedJson: {
              skills: ["Go", "Kubernetes"],
              inferred_clusters: ["software-it"],
              years_of_experience: 2,
              preferred_city: "Jakarta",
            },
          }),
          makeRawJobRow({
            id: "33333333-3333-4333-8333-333333333333",
            title: "API Developer",
            requiredSkills: ["Node.js"],
            vectorSimilarity: 0.75,
            keywordScore: 0.2,
            relevanceScore: 71,
            totalCandidates: 12,
            matchOverallScore: null,
            matchMatchedSkills: null,
            matchMissingSkills: null,
            cvVectorSimilarity: null,
            cvHasEmbedding: false,
            cvParsedJson: {
              skills: ["Node.js"],
            },
          }),
        ],
      ];

      const result = await hybridSearchJobs({
        query: "backend golang jakarta",
        normalizedQuery: "backend golang",
        roleTerms: ["backend"],
        filters: {
          city: "Jakarta",
          skills: ["Golang"],
        },
        queryEmbedding: vec,
        limit: 80,
        activeUnlockedCvId: cvId,
        supportsIterativeScan: true,
      });

      expect(mockState.txCount).toBe(1);
      expect(mockState.txExecutedQueries).toHaveLength(4);
      expect(mockState.txExecutedQueries[0]?.sql).toBe(
        "SET LOCAL hnsw.iterative_scan = relaxed_order",
      );
      expect(mockState.txExecutedQueries[1]?.sql).toBe("SET LOCAL hnsw.max_scan_tuples = 20000");
      expect(mockState.txExecutedQueries[2]?.sql).toBe("SET LOCAL hnsw.ef_search = 100");

      const mainSql = mockState.txExecutedQueries[3]?.sql ?? "";
      const mainParams = mockState.txExecutedQueries[3]?.params ?? [];
      expect(mainSql).toContain("WITH vector_candidates AS MATERIALIZED");
      expect(mainSql).toContain("j.status = 'active' AND j.embedding IS NOT NULL");
      expect(mainSql).toContain("j.embedding_model =");
      expect(mainSql).toContain("j.embedding <=>");
      expect(mainSql).toContain("LEFT JOIN public.cv_profiles cp");
      expect(mainSql).toContain("job_match_reviews");
      expect(mainSql).toContain("preferredSkills");
      expect(mainSql).not.toContain("description_raw");
      expect(mainSql).not.toContain("requirements_json");
      expect(mainSql).not.toMatch(/\bj\.embedding\b(?!\s*(?:<=>|IS\s+NOT\s+NULL))/i);
      // limit clamped to MAX_AI_SEARCH_LIMIT (60) -> candidate pool max(60*3, 180) = 180
      expect(mainParams).toContain(DEFAULT_EMBEDDING_MODEL);
      expect(mainParams).toContain(180);
      expect(mainParams).toContain(60);
      expect(mainParams).toContain(cvId);
      expect(mainParams).toContain("go");

      expect(result.usedVectorSearch).toBe(true);
      expect(result.iterativeScanApplied).toBe(true);
      expect(result.relaxed).toBe(false);
      expect(result.relaxedFilters).toEqual([]);
      expect(result.relaxationMessage).toBeNull();
      expect(result.totalCandidates).toBe(12);
      expect(result.items).toHaveLength(3);

      const first = result.items[0];
      expect(first?.vectorSimilarity).toBe(0.9123);
      expect(first?.relevanceScore).toBe(89);
      expect(first?.matchedTerms).toEqual(["Golang", "backend"]);
      expect(first?.matchSummary).toEqual({
        overallScore: 93,
        matchedSkills: ["Golang"],
        missingSkills: ["Redis"],
      });
      expect(first).not.toHaveProperty("totalCandidates");
      expect(first).not.toHaveProperty("embedding");
      expect(first).not.toHaveProperty("descriptionRaw");

      // Row 2 has jmr.id IS NULL but cvVectorSimilarity + cvParsedJson -> inline 45/35/20 summary!
      // vectorScore = calibrate(0.80) = 90; skillScore = round((0.8*0.5 + 0.2*1.0)*100) = 60;
      // fitScore = 45 + 30 + 25 = 100 -> overall = round(0.45*90 + 0.35*60 + 0.20*100) = 82
      const second = result.items[1];
      expect(second?.matchSummary).toEqual({
        overallScore: 82,
        matchedSkills: ["Golang", "Kubernetes"],
        missingSkills: ["Docker"],
      });

      // Row 3 has cvHasEmbedding === false -> matchSummary stays null cleanly
      const third = result.items[2];
      expect(third?.matchSummary).toBeNull();
    });

    it("auto-checks iterative scan support once via cached checkDbHealth() and sets ef_search = 200 on pgvector < 0.8.0", async () => {
      mockState.checkDbHealthResponse = {
        ok: true,
        pgvectorVersion: "0.7.4",
        supportsIterativeScan: false,
        latencyMs: 3,
      };
      const vec = makeUnitVector();
      const threeRows = [
        makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111" }),
        makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222" }),
        makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333" }),
      ];

      mockState.txExecuteResponses = [undefined, threeRows, undefined, threeRows];

      const res1 = await hybridSearchJobs({
        query: "backend",
        normalizedQuery: "backend",
        filters: {},
        queryEmbedding: vec,
      });

      const res2 = await hybridSearchJobs({
        query: "backend",
        normalizedQuery: "backend",
        filters: {},
        queryEmbedding: vec,
      });

      expect(mockState.checkDbHealthCalls).toBe(1);
      expect(res1.iterativeScanApplied).toBe(false);
      expect(res2.iterativeScanApplied).toBe(false);
      expect(mockState.txExecutedQueries.map((q) => q.sql)).toContain(
        "SET LOCAL hnsw.ef_search = 200",
      );
      expect(mockState.txExecutedQueries.map((q) => q.sql)).not.toContain(
        "SET LOCAL hnsw.iterative_scan = relaxed_order",
      );
    });

    it("expands Jakarta sub-cities and Jabodetabek in SQL filter with exact location ranking boost", async () => {
      const vec = makeUnitVector();
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            locationRaw: "Jakarta Selatan, DKI Jakarta",
            city: "Jakarta",
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "22222222-2222-4222-8222-222222222222",
            locationRaw: "Jakarta Pusat",
            city: "Jakarta",
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "33333333-3333-4333-8333-333333333333",
            locationRaw: "Sudirman, Jakarta",
            city: "Jakarta",
            totalCandidates: 3,
          }),
        ],
      ];

      const jakselResult = await hybridSearchJobs({
        query: "backend jakarta selatan",
        normalizedQuery: "backend",
        roleTerms: ["backend"],
        filters: { city: "Jakarta Selatan" },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      expect(jakselResult.items).toHaveLength(3);
      const jakselSql = mockState.txExecutedQueries[3]?.sql ?? "";
      expect(jakselSql).toContain("j.city = 'Jakarta'");
      expect(jakselSql).toContain("j.location_raw ILIKE");
      expect(jakselSql).toContain("CASE WHEN");

      mockState.txExecutedQueries = [];
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 3 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 3 }),
          makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 3 }),
        ],
      ];

      await hybridSearchJobs({
        query: "backend jabodetabek",
        normalizedQuery: "backend",
        roleTerms: ["backend"],
        filters: { city: "Jabodetabek" },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      const jabodetabekSql = mockState.txExecutedQueries[3]?.sql ?? "";
      expect(jabodetabekSql).toContain(
        "j.city IN ('Jakarta', 'Bogor', 'Depok', 'Tangerang', 'Bekasi')",
      );
      expect(jabodetabekSql).toContain("j.location_raw ILIKE");
    });

    it("enforces activeCvUserId ownership in vector and deterministic CV joins and skips join when invalid or null", async () => {
      const vec = makeUnitVector();
      const cvId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

      // 1. Vector path with valid activeCvUserId -> includes cp.user_id = $param::uuid
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 3 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 3 }),
          makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 3 }),
        ],
      ];

      await hybridSearchJobs({
        query: "backend",
        normalizedQuery: "backend",
        filters: {},
        queryEmbedding: vec,
        activeUnlockedCvId: cvId,
        activeCvUserId: userId,
        supportsIterativeScan: true,
      });

      const scopedVectorSql = mockState.txExecutedQueries[3]?.sql ?? "";
      const scopedVectorParams = mockState.txExecutedQueries[3]?.params ?? [];
      expect(scopedVectorSql).toContain("cp.user_id =");
      expect(scopedVectorParams).toContain(cvId);
      expect(scopedVectorParams).toContain(userId);

      // 2. Vector path with invalid activeCvUserId -> skips CV join completely
      mockState.txExecutedQueries = [];
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 3 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 3 }),
          makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 3 }),
        ],
      ];

      await hybridSearchJobs({
        query: "backend",
        normalizedQuery: "backend",
        filters: {},
        queryEmbedding: vec,
        activeUnlockedCvId: cvId,
        activeCvUserId: "not-a-uuid",
        supportsIterativeScan: true,
      });

      const unscopedVectorSql = mockState.txExecutedQueries[3]?.sql ?? "";
      expect(unscopedVectorSql).not.toContain("cv_profiles");
      expect(unscopedVectorSql).not.toContain("job_match_reviews");

      // 3. Deterministic path with valid activeCvUserId -> includes cv_profiles.user_id in join
      mockState.selectCalls = [];
      mockState.selectQueue.push([
        makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 3 }),
        makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 3 }),
        makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 3 }),
      ]);

      await hybridSearchJobs({
        query: "backend",
        normalizedQuery: "backend",
        filters: {},
        queryEmbedding: null,
        activeUnlockedCvId: cvId,
        activeCvUserId: userId,
      });

      const detCall = mockState.selectCalls[0];
      expect(detCall?.leftJoins).toHaveLength(2);
      const detCvJoin = detCall?.leftJoins[0]?.on
        ? dialect.sqlToQuery(detCall.leftJoins[0].on)
        : null;
      expect(detCvJoin?.sql).toContain("user_id");
      expect(detCvJoin?.params).toEqual([cvId, userId]);

      // 4. Deterministic path with null activeCvUserId -> skips CV join completely
      mockState.selectCalls = [];
      mockState.selectQueue.push([
        makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 3 }),
        makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 3 }),
        makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 3 }),
      ]);

      await hybridSearchJobs({
        query: "backend",
        normalizedQuery: "backend",
        filters: {},
        queryEmbedding: null,
        activeUnlockedCvId: cvId,
        activeCvUserId: null,
      });

      expect(mockState.selectCalls[0]?.leftJoins).toHaveLength(0);
    });
  });

  describe("deterministic fallback & smart relaxation", () => {
    it("uses deterministic projection mode when queryEmbedding is null and computes inline CV matchSummary", async () => {
      const cvId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      mockState.selectQueue.push([
        makeRawJobRow({
          id: "11111111-1111-4111-8111-111111111111",
          vectorSimilarity: undefined,
          keywordScore: 0.85,
          relevanceScore: 91,
          totalCandidates: 3,
          requiredSkills: ["Golang", "PostgreSQL", "Docker"],
          preferredSkills: ["Kubernetes"],
          categoryCluster: "software-it",
          city: "Jakarta",
          workMode: "remote",
          experienceLevel: "junior",
          matchOverallScore: null,
          cvVectorSimilarity: null,
          cvHasEmbedding: true,
          cvParsedJson: {
            skills: ["Golang", "PostgreSQL"],
            inferred_clusters: ["software-it"],
            years_of_experience: 2,
          },
        }),
        makeRawJobRow({
          id: "22222222-2222-4222-8222-222222222222",
          title: "Go Backend Developer",
          vectorSimilarity: undefined,
          keywordScore: 0.72,
          relevanceScore: 84,
          totalCandidates: 3,
        }),
        makeRawJobRow({
          id: "33333333-3333-4333-8333-333333333333",
          title: "Backend API Engineer",
          vectorSimilarity: undefined,
          keywordScore: 0.65,
          relevanceScore: 76,
          totalCandidates: 3,
        }),
      ]);

      const result = await hybridSearchJobs({
        query: "backend golang",
        normalizedQuery: "backend golang",
        roleTerms: ["backend"],
        filters: { skills: ["Golang"] },
        queryEmbedding: null,
        activeUnlockedCvId: cvId,
      });

      expect(mockState.txCount).toBe(0);
      expect(mockState.selectCalls).toHaveLength(1);
      expect(mockState.selectCalls[0]?.limitRequested).toBe(DEFAULT_AI_SEARCH_LIMIT);

      const projectionKeys = mockState.selectCalls[0]?.projectionKeys ?? [];
      for (const colKey of Object.keys(JOB_CARD_COLUMNS)) {
        expect(projectionKeys).toContain(colKey);
      }
      expect(projectionKeys).not.toContain("embedding");
      expect(projectionKeys).not.toContain("descriptionRaw");
      expect(projectionKeys).not.toContain("requirementsJson");

      const whereExpr = mockState.selectCalls[0]?.whereExpr;
      expect(whereExpr).toBeDefined();
      if (whereExpr) {
        const compiled = dialect.sqlToQuery(whereExpr);
        expect(compiled.sql).toContain("similarity(");
        expect(compiled.sql).toContain("required_skills");
        expect(compiled.sql).toContain("preferred_skills");
      }

      expect(result.usedVectorSearch).toBe(false);
      expect(result.iterativeScanApplied).toBe(false);
      expect(result.relaxed).toBe(false);
      expect(result.items).toHaveLength(3);
      expect(result.items[0]?.vectorSimilarity).toBeNull();
      expect(result.items[0]?.matchedTerms).toEqual(["Golang", "backend"]);
      expect(result.items[0]?.matchSummary).not.toBeNull();
      expect(result.items[0]?.matchSummary?.matchedSkills).toEqual(["Golang", "PostgreSQL"]);
      expect(result.items[0]?.matchSummary?.missingSkills).toEqual(["Docker"]);
    });

    it("expands aliases and preferred_skills in deterministic skill scoring and sub-city filters", async () => {
      mockState.selectQueue.push([
        makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 3 }),
        makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 3 }),
        makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 3 }),
      ]);

      await hybridSearchJobs({
        query: "backend go jakarta selatan",
        normalizedQuery: "backend go",
        roleTerms: ["backend"],
        filters: { city: "Jakarta Selatan", skills: ["Go"] },
        queryEmbedding: null,
      });

      const whereExpr = mockState.selectCalls[0]?.whereExpr;
      expect(whereExpr).toBeDefined();
      if (whereExpr) {
        const compiled = dialect.sqlToQuery(whereExpr);
        expect(compiled.sql).toContain("= 'Jakarta'");
        expect(compiled.sql).toContain("preferred_skills");
        expect(compiled.params).toContain("Golang");
      }
    });

    it("keeps vector search active across relaxation steps when strict filter returns 0 rows and returns usedVectorSearch: true", async () => {
      const vec = makeUnitVector();

      // 1) Strict vector pass with city: "Sabang" returns 0 rows
      // 2) Relaxed vector pass (city relaxed, workMode preserved) returns 3 rows -> stays vector!
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 3 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 3 }),
          makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 3 }),
        ],
      ];

      const result = await hybridSearchJobs({
        query: "backend golang remote di sabang",
        normalizedQuery: "backend golang",
        roleTerms: ["backend"],
        filters: {
          city: "Sabang",
          workMode: "remote",
          skills: ["Golang"],
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      expect(mockState.txCount).toBe(2);
      expect(mockState.selectCalls).toHaveLength(0);

      const strictSql = mockState.txExecutedQueries[3]?.sql ?? "";
      const relaxedSql = mockState.txExecutedQueries[7]?.sql ?? "";
      expect(strictSql).toContain("j.city ~*");
      expect(relaxedSql).not.toContain("j.city ~*");
      expect(relaxedSql).toContain("j.work_mode =");

      expect(result.usedVectorSearch).toBe(true);
      expect(result.iterativeScanApplied).toBe(true);
      expect(result.relaxed).toBe(true);
      expect(result.relaxedFilters).toEqual(["city"]);
      expect(result.relaxationMessage).toBe(
        "Hasil persis kosong — filter lokasi diperluas agar lowongan tetap relevan.",
      );
      expect(result.items).toHaveLength(3);
      expect(result.totalCandidates).toBe(3);
    });

    it("falls back to deterministic mode only when all vector passes (including relaxed) return 0 rows", async () => {
      const vec = makeUnitVector();

      // 1) All 5 vector passes (strict + 4 remote-with-city steps) return 0 rows
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        [],
      ];

      // 2) Deterministic fallback: strict returns 1 row (< 3), Step 1 (salaryMin) returns 1 row (< 3), Step 2 (salaryMin + city) returns 4 rows (>= 3)
      mockState.selectQueue.push(
        [
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            totalCandidates: 1,
          }),
        ],
        [
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            totalCandidates: 1,
          }),
        ],
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 4 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 4 }),
          makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 4 }),
          makeRawJobRow({ id: "44444444-4444-4444-8444-444444444444", totalCandidates: 4 }),
        ],
      );

      const result = await hybridSearchJobs({
        query: "backend golang remote di jakarta gaji 12jt",
        normalizedQuery: "backend golang",
        roleTerms: ["backend"],
        filters: {
          salaryMin: 12_000_000,
          city: "Jakarta",
          workMode: "remote",
          skills: ["Golang"],
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      expect(mockState.txCount).toBe(5);
      expect(mockState.selectCalls).toHaveLength(3);

      expect(result.usedVectorSearch).toBe(false);
      expect(result.iterativeScanApplied).toBe(false);
      expect(result.relaxed).toBe(true);
      expect(result.relaxedFilters).toEqual(["salaryMin", "city"]);
      expect(result.relaxationMessage).toBe(
        "Hasil terlalu sempit — filter estimasi gaji & lokasi diperluas agar lowongan tetap relevan.",
      );
      expect(result.items).toHaveLength(4);
      expect(result.totalCandidates).toBe(4);
    });

    it("stops non-remote cascade before dropping city while preserving city, employmentType, and cluster", async () => {
      mockState.selectQueue.push(
        // Strict: 0 rows
        [],
        // Tier 1 (salaryMin relaxed, city preserved): 1 row (< 3)
        [makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 1 })],
        // Tier 2 (salaryMin + experienceLevel relaxed, city + employmentType + cluster preserved): 3 rows!
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 3 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 3 }),
          makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 3 }),
        ],
      );

      const result = await hybridSearchJobs({
        query: "magang backend golang fresh grad jakarta gaji 10jt",
        normalizedQuery: "backend golang",
        roleTerms: ["backend"],
        filters: {
          cluster: "software-it",
          employmentType: "internship",
          experienceLevel: "fresh_grad",
          city: "Jakarta",
          salaryMin: 10_000_000,
          skills: ["Golang"],
        },
        queryEmbedding: null,
      });

      expect(mockState.selectCalls).toHaveLength(3);
      expect(result.relaxed).toBe(true);
      expect(result.relaxedFilters).toEqual(["salaryMin", "experienceLevel"]);

      const tier2Where = mockState.selectCalls[2]?.whereExpr;
      expect(tier2Where).toBeDefined();
      if (tier2Where) {
        const compiled = dialect.sqlToQuery(tier2Where);
        expect(compiled.sql).toContain("category_cluster");
        expect(compiled.sql).toContain("employment_type");
        expect(compiled.sql).toContain("city");
        expect(compiled.params).toContain("software-it");
        expect(compiled.params).toContain("internship");
      }
    });

    it("uses 0.80/0.20 weighting without skills and relaxes vector queries when strict returns < 3", async () => {
      const vec = makeUnitVector();

      // Strict vector query returns 1 row, relaxed returns 3 rows
      mockState.txExecuteResponses = [
        undefined,
        [makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 1 })],
        undefined,
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 3 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 3 }),
          makeRawJobRow({ id: "33333333-3333-4333-8333-333333333333", totalCandidates: 3 }),
        ],
      ];

      const result = await hybridSearchJobs({
        query: "product designer bandung",
        normalizedQuery: "product designer",
        roleTerms: ["product", "designer"],
        filters: { city: "Bandung" },
        queryEmbedding: vec,
        supportsIterativeScan: false,
      });

      expect(mockState.txCount).toBe(2);
      const vectorSql = mockState.txExecutedQueries[3]?.sql ?? "";
      expect(vectorSql).toContain("0.80");
      expect(vectorSql).toContain("0.20");
      expect(vectorSql).not.toContain("job_match_reviews");

      expect(result.usedVectorSearch).toBe(true);
      expect(result.iterativeScanApplied).toBe(false);
      expect(result.relaxed).toBe(true);
      expect(result.relaxedFilters).toEqual(["city"]);
      expect(result.relaxationMessage).toBe(
        "Hasil terlalu sempit — filter lokasi diperluas agar lowongan tetap relevan.",
      );
    });

    it("reports 'Hasil persis kosong' when strict returns 0 rows and relaxation unlocks results", async () => {
      mockState.selectQueue.push(
        [],
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 2 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 2 }),
        ],
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 2 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 2 }),
        ],
      );

      const result = await hybridSearchJobs({
        query: "backend di sabang remote",
        normalizedQuery: "backend",
        roleTerms: ["backend"],
        filters: { city: "Sabang", workMode: "remote" },
        queryEmbedding: null,
      });

      expect(result.items).toHaveLength(2);
      expect(result.relaxed).toBe(true);
      expect(result.relaxedFilters).toEqual(["city"]);
      expect(result.relaxationMessage).toBe(
        "Hasil persis kosong — filter lokasi diperluas agar lowongan tetap relevan.",
      );
    });

    it("does not report relaxation if relaxing filters yields no additional rows beyond strict results", async () => {
      mockState.selectQueue.push(
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 2 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 2 }),
        ],
        [
          makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 2 }),
          makeRawJobRow({ id: "22222222-2222-4222-8222-222222222222", totalCandidates: 2 }),
        ],
      );

      const result = await hybridSearchJobs({
        query: "backend di bandung",
        normalizedQuery: "backend",
        roleTerms: ["backend"],
        filters: { city: "Bandung" },
        queryEmbedding: null,
      });

      expect(result.items).toHaveLength(2);
      expect(result.relaxed).toBe(false);
      expect(result.relaxedFilters).toEqual([]);
      expect(result.relaxationMessage).toBeNull();
    });

    it("matches computeMatchedTerms cleanly across requiredSkills, preferredSkills, and boundary terms", () => {
      expect(
        computeMatchedTerms(
          "Backend Developer",
          ["Golang", "PostgreSQL", "Docker"],
          ["Go", "PostgreSQL", "Kubernetes"],
          ["backend", "developer"],
          ["Kubernetes"],
        ),
      ).toEqual(["Golang", "PostgreSQL", "Kubernetes", "backend", "developer"]);

      // Ensure "go" does not false-match "Django"
      expect(computeMatchedTerms("Django Engineer", ["Python"], ["Go"], ["engineer"])).toEqual([
        "engineer",
      ]);
    });

    it("handles Object.prototype keys in city and skills filters without throwing TypeError", async () => {
      mockState.selectQueue.push(
        [makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 1 })],
        [makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 1 })],
        [makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", totalCandidates: 1 })],
      );

      const result = await hybridSearchJobs({
        query: "constructor __proto__",
        normalizedQuery: "constructor",
        roleTerms: ["constructor"],
        filters: {
          city: "constructor",
          skills: ["constructor", "__proto__"],
        },
        queryEmbedding: null,
      });

      expect(result.items).toHaveLength(1);
    });

    it("applies soft-boost to original city in SQL when city filter is relaxed on vector search", async () => {
      const vec = makeUnitVector();
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        // Pass 1 (strict Bandung): returns only 1 row (< MIN_RESULTS_BEFORE_RELAXATION = 3)
        [makeRawJobRow({ id: "11111111-1111-4111-8111-111111111111", city: "Bandung" })],
        undefined,
        undefined,
        undefined,
        // Pass 2 (relaxed city): returns 3 rows across Bandung & Jakarta
        [
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            city: "Bandung",
            locationRaw: "Bandung, Jawa Barat",
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "22222222-2222-4222-8222-222222222222",
            city: "Jakarta",
            locationRaw: "Jakarta",
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "33333333-3333-4333-8333-333333333333",
            city: "Jakarta",
            locationRaw: "Jakarta",
            totalCandidates: 3,
          }),
        ],
      ];

      const result = await hybridSearchJobs({
        query: "ui ux intern bandung",
        normalizedQuery: "ui ux",
        roleTerms: ["ui", "ux"],
        filters: { city: "Bandung", employmentType: "internship" },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      expect(result.relaxed).toBe(true);
      expect(result.relaxedFilters).toEqual(["city"]);

      const relaxedVectorQuery = mockState.txExecutedQueries[7];
      expect(relaxedVectorQuery?.sql).toContain("0.03::float8");
      expect(relaxedVectorQuery?.params).toContain("(?:^|[^[:alnum:]])Bandung(?:$|[^[:alnum:]])");
    });

    it("supports offset pagination on vector & deterministic paths without triggering false relaxation", async () => {
      const vec = makeUnitVector();
      // Vector search page 2 (offset=24, limit=24 -> clamped to 24, totalCandidates=25 -> returns 1 strict row, must NOT relax!)
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "44444444-4444-4444-8444-444444444444",
            totalCandidates: 25,
          }),
        ],
      ];

      const vecPage2 = await hybridSearchJobs({
        query: "data analyst jakarta",
        normalizedQuery: "data analyst",
        roleTerms: ["data", "analyst"],
        filters: { city: "Jakarta" },
        queryEmbedding: vec,
        limit: 24,
        offset: 48,
        supportsIterativeScan: true,
      });

      expect(mockState.txCount).toBe(1);
      expect(vecPage2.relaxed).toBe(false);
      expect(vecPage2.totalCandidates).toBe(25);
      const vectorPageSql = mockState.txExecutedQueries[3]?.sql ?? "";
      const vectorPageParams = mockState.txExecutedQueries[3]?.params ?? [];
      expect(vectorPageSql).toContain("OFFSET");
      // offset=48 leaves remaining budget 60 - 48 = 12
      expect(vectorPageParams).toContain(12);
      expect(vectorPageParams).toContain(48);
      expect(vectorPageParams).toContain(180);

      // Deterministic path with offset=24, limit=12
      mockState.selectCalls = [];
      mockState.selectQueue.push([
        makeRawJobRow({ id: "55555555-5555-4555-8555-555555555555", totalCandidates: 26 }),
        makeRawJobRow({ id: "66666666-6666-4666-8666-666666666666", totalCandidates: 26 }),
      ]);

      const detPage2 = await hybridSearchJobs({
        query: "data analyst jakarta",
        normalizedQuery: "data analyst",
        roleTerms: ["data", "analyst"],
        filters: { city: "Jakarta" },
        queryEmbedding: null,
        limit: 12,
        offset: 24,
      });

      expect(detPage2.relaxed).toBe(false);
      expect(detPage2.items).toHaveLength(2);
      expect(mockState.selectCalls[0]?.limitRequested).toBe(12);
      expect(mockState.selectCalls[0]?.offsetRequested).toBe(24);
    });

    it("emits IDR currency guard with undisclosed fallback, non-punitive skill bonus, Jakarta sub-city aliases, and bilingual synonyms in SQL & computeMatchedTerms", async () => {
      expect(
        computeMatchedTerms("Accounting Internship", [], ["Accounting"], ["akuntansi"]),
      ).toEqual(["Accounting", "akuntansi"]);
      expect(computeMatchedTerms("Akuntansi Staff", ["Taxation"], [], ["accounting"])).toEqual([
        "accounting",
      ]);
      expect(computeMatchedTerms("HR & Talent Acquisition", [], ["HR"], ["hrd"])).toEqual([
        "HR",
        "hrd",
      ]);

      const vec = makeUnitVector();
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "77777777-7777-4777-8777-777777777777",
            title: "Backend Developer Python",
            requiredSkills: ["Python"],
            keywordScore: 0.85,
            totalCandidates: 5,
          }),
          makeRawJobRow({
            id: "88888888-8888-4888-8888-888888888888",
            title: "Software Engineer",
            requiredSkills: ["Python"],
            keywordScore: 0.7,
            totalCandidates: 5,
          }),
          makeRawJobRow({
            id: "99999999-9999-4999-8999-999999999999",
            title: "Backend Developer",
            requiredSkills: ["Python"],
            keywordScore: 0.7,
            totalCandidates: 5,
          }),
        ],
      ];

      await hybridSearchJobs({
        query: "backend developer python jakarta selatan gaji 8 juta",
        normalizedQuery: "backend developer python",
        roleTerms: ["backend", "akuntansi", "hr"],
        filters: {
          city: "Jakarta Selatan",
          salaryMin: 8_000_000,
          skills: ["Python"],
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      const techSql = mockState.txExecutedQueries[3]?.sql ?? "";
      const techParams = mockState.txExecutedQueries[3]?.params ?? [];
      expect(techSql).toContain("j.salary_currency = 'IDR'");
      expect(techSql).toContain("j.salary_min IS NULL AND j.salary_max IS NULL");
      expect(techSql).toContain("0.90::float8");
      expect(techSql).toContain("0.62::float8");
      expect(techSql).toContain("0.35::float8");
      expect(techSql).toContain('0.11::float8 * s."skillScore"');
      expect(techSql).toContain("0.05::float8");
      expect(techSql).not.toContain("-0.12::float8");
      expect(techSql).not.toContain("-0.07::float8");
      expect(techSql).toContain("~*");
      expect(techParams).toContain("%South Jakarta%");
      expect(techParams).toContain("%Jaksel%");
      expect(techParams.some((p) => typeof p === "string" && p.includes("accountings?"))).toBe(
        true,
      );

      mockState.txExecutedQueries = [];
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            title: "Accounting Intern",
            requiredSkills: ["Accounting"],
            keywordScore: 0.95,
            totalCandidates: 4,
          }),
          makeRawJobRow({
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            title: "Accounting Staff",
            requiredSkills: [],
            keywordScore: 0.95,
            totalCandidates: 4,
          }),
          makeRawJobRow({
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            title: "Finance Accounting Intern",
            requiredSkills: [],
            keywordScore: 0.95,
            totalCandidates: 4,
          }),
        ],
      ];

      await hybridSearchJobs({
        query: "akuntansi magang",
        normalizedQuery: "akuntansi magang",
        roleTerms: ["akuntansi"],
        filters: {
          skills: ["Accounting"],
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      const roleOnlySql = mockState.txExecutedQueries[3]?.sql ?? "";
      expect(roleOnlySql).toContain('0.08::float8 * s."skillScore"');
      expect(roleOnlySql).not.toContain("-0.12::float8");
    });

    it("bridges internship+fresh_grad and non-internship+intern filters in SQL and prunes low-relevance tail", async () => {
      const vec = makeUnitVector();
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            title: "Backend Developer Intern",
            employmentType: "internship",
            experienceLevel: "intern",
            relevanceScore: 89,
            totalCandidates: 15,
          }),
          makeRawJobRow({
            id: "22222222-2222-4222-8222-222222222222",
            title: "Backend Engineer Intern",
            employmentType: "internship",
            experienceLevel: "intern",
            relevanceScore: 86,
            totalCandidates: 15,
          }),
          makeRawJobRow({
            id: "33333333-3333-4333-8333-333333333333",
            title: "Golang Backend Intern",
            employmentType: "internship",
            experienceLevel: "intern",
            relevanceScore: 84,
            totalCandidates: 15,
          }),
          makeRawJobRow({
            id: "44444444-4444-4444-8444-444444444444",
            title: "Frontend Support Intern",
            requiredSkills: ["Canva"],
            preferredSkills: [],
            summaryShort: "Support konten sosial media.",
            keywordScore: 0.05,
            relevanceScore: 54,
            totalCandidates: 15,
          }),
        ],
      ];

      const res = await hybridSearchJobs({
        query: "magang backend fresh graduate",
        normalizedQuery: "magang backend",
        roleTerms: ["backend"],
        filters: {
          employmentType: "internship",
          experienceLevel: "fresh_grad",
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      const bridgeSql = mockState.txExecutedQueries[3]?.sql ?? "";
      expect(bridgeSql).toContain("j.experience_level IN ('intern', 'fresh_grad')");
      expect(res.relaxed).toBe(false);
      expect(res.items.map((i) => i.title)).toEqual([
        "Backend Developer Intern",
        "Backend Engineer Intern",
        "Golang Backend Intern",
      ]);
      expect(res.totalCandidates).toBe(3);
    });

    it("triggers quality relaxation on offset=0 when strict pass returns >=12 rows with zero strong topic matches", async () => {
      const vec = makeUnitVector();
      const unrelatedRows = Array.from({ length: 14 }, (_, idx) =>
        makeRawJobRow({
          id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
          title: `Sales Representative #${idx}`,
          requiredSkills: ["CRM"],
          preferredSkills: [],
          summaryShort: "Role penjualan lapangan.",
          keywordScore: 0.05,
          relevanceScore: 68,
          totalCandidates: 14,
        }),
      );

      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        unrelatedRows,
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            title: "Backend Developer Python",
            requiredSkills: ["Python"],
            keywordScore: 0.9,
            relevanceScore: 91,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            title: "Python Software Engineer",
            requiredSkills: ["Python", "Django"],
            keywordScore: 0.8,
            relevanceScore: 88,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
            title: "Junior Backend Python",
            requiredSkills: ["Python"],
            keywordScore: 0.85,
            relevanceScore: 86,
            totalCandidates: 3,
          }),
        ],
      ];

      const res = await hybridSearchJobs({
        query: "backend python jakarta gaji 8 juta",
        normalizedQuery: "backend python",
        roleTerms: ["backend"],
        filters: {
          city: "Jakarta",
          salaryMin: 8_000_000,
          skills: ["Python"],
        },
        queryEmbedding: vec,
        limit: 24,
        offset: 0,
        supportsIterativeScan: true,
      });

      expect(mockState.txCount).toBe(2);
      expect(res.relaxed).toBe(true);
      expect(res.relaxedFilters).toEqual(["salaryMin"]);
      expect(res.items[0]?.title).toBe("Backend Developer Python");
      const relaxedSalarySql = mockState.txExecutedQueries[7]?.sql ?? "";
      expect(relaxedSalarySql).toContain("-0.10::float8");
      expect(relaxedSalarySql).toContain("LEAST(0.88::float8");
    });

    it("does not falsely relax city when relaxed pass yields no extra topic matches and prunes off-topic tail on partial-role queries", async () => {
      const vec = makeUnitVector();
      const strictRows = [
        makeRawJobRow({
          id: "11111111-1111-4111-8111-111111111111",
          title: "Content Writer & Client Support",
          keywordScore: 0.95,
          relevanceScore: 80,
          totalCandidates: 5,
        }),
        makeRawJobRow({
          id: "22222222-2222-4222-8222-222222222222",
          title: "Freelance Copywriter",
          keywordScore: 0.425,
          relevanceScore: 71,
          totalCandidates: 5,
        }),
        makeRawJobRow({
          id: "33333333-3333-4333-8333-333333333333",
          title: "Content Creator",
          keywordScore: 0.425,
          relevanceScore: 65,
          totalCandidates: 5,
        }),
        makeRawJobRow({
          id: "44444444-4444-4444-8444-444444444444",
          title: "Teller Bank",
          requiredSkills: [],
          preferredSkills: [],
          summaryShort: "Melayani transaksi nasabah.",
          keywordScore: 0.02,
          relevanceScore: 52,
          totalCandidates: 5,
        }),
        makeRawJobRow({
          id: "55555555-5555-4555-8555-555555555555",
          title: "Agen Property",
          requiredSkills: [],
          preferredSkills: [],
          summaryShort: "Penjualan properti residensial.",
          keywordScore: 0,
          relevanceScore: 50,
          totalCandidates: 5,
        }),
      ];

      // Strict returns 5 rows with 1 strong match (< 3), Tier 1 (relaxed city) finds no more strong matches
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        strictRows,
        undefined,
        undefined,
        undefined,
        strictRows,
      ];

      const res = await hybridSearchJobs({
        query: "content writer freelance jakarta",
        normalizedQuery: "content writer",
        roleTerms: ["content", "writer"],
        filters: {
          cluster: "digital-marketing",
          city: "Jakarta",
          employmentType: "freelance",
        },
        queryEmbedding: vec,
        limit: 24,
        offset: 0,
        supportsIterativeScan: true,
      });

      expect(res.relaxed).toBe(false);
      expect(res.relaxedFilters).toEqual([]);
      expect(res.items.map((i) => i.title)).toEqual([
        "Content Writer & Client Support",
        "Freelance Copywriter",
        "Content Creator",
      ]);
      expect(res.totalCandidates).toBe(3);
    });

    it("supports multi-value workModes/employmentTypes, caps relaxed mismatches below 88%, preserves explicit workMode/employmentType when >=2 exact matches exist, and protects non-remote city", async () => {
      const vec = makeUnitVector();

      // 1) Multi-value workModes emits work_mode = ANY(...) in vector SQL
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            title: "Software Engineer",
            workMode: "remote",
            relevanceScore: 86,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "22222222-2222-4222-8222-222222222222",
            title: "Software Engineer",
            workMode: "hybrid",
            relevanceScore: 85,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "33333333-3333-4333-8333-333333333333",
            title: "Software Developer",
            workMode: "remote",
            relevanceScore: 82,
            totalCandidates: 3,
          }),
        ],
      ];

      const multiModeRes = await hybridSearchJobs({
        query: "software engineer remote atau hybrid",
        normalizedQuery: "software engineer",
        roleTerms: ["software", "engineer"],
        filters: {
          cluster: "software-it",
          workModes: ["remote", "hybrid"],
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      const multiModeSql = mockState.txExecutedQueries[3]?.sql ?? "";
      expect(multiModeSql).toContain("j.work_mode = ANY(");
      expect(multiModeRes.relaxed).toBe(false);
      expect(multiModeRes.items).toHaveLength(3);

      // 2) Pure-remote query with city ("Backend developer remote Bandung"):
      // relaxes city first while keeping workMode='remote', checks Step 2 (cluster) when <3 rows,
      // then stops BEFORE dropping workMode='remote' (2 exact matches >= 2) and caps non-Bandung scores <= 88%!
      mockState.txCount = 0;
      mockState.txExecutedQueries = [];
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "44444444-4444-4444-8444-444444444444",
            title: "Backend Developer (TypeScript / Node.js)",
            city: "Tangerang",
            locationRaw: "Tangerang",
            workMode: "remote",
            keywordScore: 0.95,
            relevanceScore: 77,
            totalCandidates: 14,
          }),
          makeRawJobRow({
            id: "55555555-5555-4555-8555-555555555555",
            title: "Backend Engineer Python",
            city: "Yogyakarta",
            locationRaw: "Yogyakarta",
            workMode: "remote",
            keywordScore: 0.85,
            relevanceScore: 69,
            totalCandidates: 14,
          }),
        ],
        undefined,
        undefined,
        undefined,
        [],
      ];

      const remoteBandungRes = await hybridSearchJobs({
        query: "Backend developer remote Bandung",
        normalizedQuery: "backend developer",
        roleTerms: ["backend", "developer"],
        filters: {
          cluster: "software-it",
          workMode: "remote",
          city: "Bandung",
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      expect(mockState.txCount).toBe(3);
      expect(remoteBandungRes.relaxed).toBe(true);
      expect(remoteBandungRes.relaxedFilters).toEqual(["city"]);
      const relaxedCitySql = mockState.txExecutedQueries[7]?.sql ?? "";
      expect(relaxedCitySql).toContain("LEAST(0.88::float8");

      // 3) Sparse remote query with 2 exact topic matches checks cluster (still remote)
      // and stops BEFORE dropping workMode='remote'
      mockState.txCount = 0;
      mockState.txExecutedQueries = [];
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "66666666-6666-4666-8666-666666666666",
            title: "Data Analyst Remote",
            workMode: "remote",
            keywordScore: 0.95,
            relevanceScore: 85,
            totalCandidates: 2,
          }),
          makeRawJobRow({
            id: "77777777-7777-4777-8777-777777777777",
            title: "Junior Data Analyst",
            workMode: "remote",
            keywordScore: 0.75,
            relevanceScore: 80,
            totalCandidates: 2,
          }),
        ],
        undefined,
        undefined,
        undefined,
        [],
      ];

      const sparseRemoteRes = await hybridSearchJobs({
        query: "data analyst remote",
        normalizedQuery: "data analyst",
        roleTerms: ["data", "analyst"],
        filters: {
          cluster: "data-analytics",
          workMode: "remote",
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      expect(mockState.txCount).toBe(2);
      expect(sparseRemoteRes.relaxed).toBe(false);
      expect(sparseRemoteRes.items).toHaveLength(2);
    });

    it("protects non-remote city after experienceLevel relaxation, uses boundary regex for Bali/Malang, skips off-topic floor passes, and tightens redundant earlier relaxations", async () => {
      const vec = makeUnitVector();

      // 1) "Backend developer junior di Bandung":
      // Strict has 3 partial matches (Fullstack / Junior .NET), Tier 1 (experienceLevel relaxed) finds
      // Backend Developer (Python) in Bandung at 79% -> stops BEFORE relaxing cluster or city!
      mockState.txCount = 0;
      mockState.txExecutedQueries = [];
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            title: "Fullstack Developer",
            city: "Bandung",
            experienceLevel: "junior",
            keywordScore: 0.425,
            relevanceScore: 76,
            totalCandidates: 5,
          }),
          makeRawJobRow({
            id: "22222222-2222-4222-8222-222222222222",
            title: "Junior .NET Developer",
            city: "Bandung",
            experienceLevel: "junior",
            keywordScore: 0.425,
            relevanceScore: 76,
            totalCandidates: 5,
          }),
          makeRawJobRow({
            id: "33333333-3333-4333-8333-333333333333",
            title: "Web Developer Full Stack",
            city: "Bandung",
            experienceLevel: "junior",
            keywordScore: 0.425,
            relevanceScore: 75,
            totalCandidates: 5,
          }),
        ],
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "44444444-4444-4444-8444-444444444444",
            title: "Backend Developer (Python)",
            city: "Bandung",
            experienceLevel: "mid",
            keywordScore: 0.95,
            relevanceScore: 79,
            totalCandidates: 6,
          }),
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            title: "Fullstack Developer",
            city: "Bandung",
            experienceLevel: "junior",
            keywordScore: 0.425,
            relevanceScore: 76,
            totalCandidates: 6,
          }),
          makeRawJobRow({
            id: "22222222-2222-4222-8222-222222222222",
            title: "Junior .NET Developer",
            city: "Bandung",
            experienceLevel: "junior",
            keywordScore: 0.425,
            relevanceScore: 76,
            totalCandidates: 6,
          }),
        ],
        // Tier 2 (experienceLevel + cluster relaxed): same 1 topic match -> must NOT advance to city!
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "44444444-4444-4444-8444-444444444444",
            title: "Backend Developer (Python)",
            city: "Bandung",
            experienceLevel: "mid",
            keywordScore: 0.95,
            relevanceScore: 79,
            totalCandidates: 6,
          }),
          makeRawJobRow({
            id: "11111111-1111-4111-8111-111111111111",
            title: "Fullstack Developer",
            city: "Bandung",
            experienceLevel: "junior",
            keywordScore: 0.425,
            relevanceScore: 76,
            totalCandidates: 6,
          }),
          makeRawJobRow({
            id: "22222222-2222-4222-8222-222222222222",
            title: "Junior .NET Developer",
            city: "Bandung",
            experienceLevel: "junior",
            keywordScore: 0.425,
            relevanceScore: 76,
            totalCandidates: 6,
          }),
        ],
      ];

      const bandungJuniorRes = await hybridSearchJobs({
        query: "Backend developer junior di Bandung",
        normalizedQuery: "backend developer",
        roleTerms: ["backend", "developer"],
        filters: {
          cluster: "software-it",
          experienceLevel: "junior",
          city: "Bandung",
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      expect(mockState.txCount).toBe(3);
      expect(bandungJuniorRes.relaxed).toBe(true);
      expect(bandungJuniorRes.relaxedFilters).toEqual(["experienceLevel"]);
      expect(bandungJuniorRes.items[0]?.city).toBe("Bandung");

      // 2) Word-boundary city regex for "Bali" excludes Balikpapan/Purbalingga while including Bali area aliases
      mockState.txCount = 0;
      mockState.txExecutedQueries = [];
      mockState.txExecuteResponses = [
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "55555555-5555-4555-8555-555555555555",
            title: "Digital Marketing Manager",
            city: "Bali",
            categoryCluster: "digital-marketing",
            relevanceScore: 82,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "66666666-6666-4666-8666-666666666666",
            title: "Digital Marketing Specialist",
            city: "Gianyar",
            categoryCluster: "digital-marketing",
            relevanceScore: 81,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "77777777-7777-4777-8777-777777777777",
            title: "Tim Digital Marketing",
            city: "Bali",
            categoryCluster: "digital-marketing",
            relevanceScore: 80,
            totalCandidates: 3,
          }),
        ],
      ];

      await hybridSearchJobs({
        query: "Digital marketing Bali",
        normalizedQuery: "digital marketing",
        roleTerms: ["digital", "marketing"],
        filters: {
          cluster: "digital-marketing",
          city: "Bali",
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      const baliSql = mockState.txExecutedQueries[3]?.sql ?? "";
      const baliParams = mockState.txExecutedQueries[3]?.params ?? [];
      expect(baliSql).toContain("j.city ~*");
      expect(baliSql).not.toContain("j.city ILIKE");
      expect(
        baliParams.some((p) => typeof p === "string" && p.includes("Bali|Denpasar|Badung|Gianyar")),
      ).toBe(true);

      // 3) Off-topic floor pass (0 topic matches, < 72% top score) does not block finding real Data Analyst in next tier,
      // and minimal-relaxation tighten restores redundant "cluster" when all 3 matches belong to data-analytics!
      mockState.txCount = 0;
      mockState.txExecutedQueries = [];
      mockState.txExecuteResponses = [
        // Strict (hybrid + Semarang + data-analytics): 0 rows
        undefined,
        undefined,
        undefined,
        [],
        // Tier 1 (cluster relaxed -> hybrid + Semarang): 3 off-topic Sales rows (0 topic matches, score 55%)
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "88888888-8888-4888-8888-888888888888",
            title: "Sales Executive Semarang",
            city: "Semarang",
            workMode: "hybrid",
            categoryCluster: "product-ops",
            keywordScore: 0,
            relevanceScore: 55,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "99999999-9999-4999-8999-999999999999",
            title: "Sales Marketing",
            city: "Semarang",
            workMode: "hybrid",
            categoryCluster: "digital-marketing",
            keywordScore: 0,
            relevanceScore: 54,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
            title: "Business Development",
            city: "Semarang",
            workMode: "hybrid",
            categoryCluster: "product-ops",
            keywordScore: 0,
            relevanceScore: 52,
            totalCandidates: 3,
          }),
        ],
        // Tier 2 (cluster + workMode relaxed -> Semarang onsite): finds Data Analyst in data-analytics!
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
            title: "Data Analyst",
            city: "Semarang",
            workMode: "onsite",
            categoryCluster: "data-analytics",
            keywordScore: 0.95,
            relevanceScore: 73,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
            title: "Estimator Interior",
            city: "Semarang",
            workMode: "onsite",
            categoryCluster: "data-analytics",
            keywordScore: 0.05,
            relevanceScore: 51,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
            title: "Staff Sistem Informasi",
            city: "Semarang",
            workMode: "onsite",
            categoryCluster: "data-analytics",
            keywordScore: 0.05,
            relevanceScore: 47,
            totalCandidates: 3,
          }),
        ],
        // Tighten confirmation pass with cluster='data-analytics' restored: returns same 3 items!
        undefined,
        undefined,
        undefined,
        [
          makeRawJobRow({
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
            title: "Data Analyst",
            city: "Semarang",
            workMode: "onsite",
            categoryCluster: "data-analytics",
            keywordScore: 0.95,
            relevanceScore: 73,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
            title: "Estimator Interior",
            city: "Semarang",
            workMode: "onsite",
            categoryCluster: "data-analytics",
            keywordScore: 0.05,
            relevanceScore: 51,
            totalCandidates: 3,
          }),
          makeRawJobRow({
            id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
            title: "Staff Sistem Informasi",
            city: "Semarang",
            workMode: "onsite",
            categoryCluster: "data-analytics",
            keywordScore: 0.05,
            relevanceScore: 47,
            totalCandidates: 3,
          }),
        ],
      ];

      const semarangHybridRes = await hybridSearchJobs({
        query: "Data analyst hybrid Semarang",
        normalizedQuery: "data analyst",
        roleTerms: ["data", "analyst"],
        filters: {
          cluster: "data-analytics",
          workMode: "hybrid",
          city: "Semarang",
        },
        queryEmbedding: vec,
        supportsIterativeScan: true,
      });

      expect(mockState.txCount).toBe(4);
      expect(semarangHybridRes.relaxed).toBe(true);
      expect(semarangHybridRes.relaxedFilters).toEqual(["workMode"]);
      expect(semarangHybridRes.items[0]?.title).toBe("Data Analyst");
      expect(semarangHybridRes.items[0]?.city).toBe("Semarang");
    });
  });
});
