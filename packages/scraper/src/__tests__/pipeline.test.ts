import { createHmac, timingSafeEqual } from "node:crypto";
import type * as DbModule from "@lamarin/db";
import { DEFAULT_EMBEDDING_MODEL, EMBEDDING_DIMENSIONS } from "@lamarin/db";
import { describe, expect, it, vi } from "vitest";
import { normalizeJob } from "../normalizer/index";
import {
  cleanupOrphanCvFiles,
  cleanupOrphanMissionProofs,
  computeArchiveThreshold,
  createPgPipelineStore,
  createRevalidateSignatureHeaders,
  DEFAULT_ARCHIVE_STALE_DAYS,
  deduplicateNormalizedJobs,
  type ExistingJobState,
  type PipelineStore,
  planLegacyActiveJobCleanups,
  type ReembedJobRow,
  redactScraperErrorMessage,
  reembedJobs,
  runHousekeeping,
  runScraperPipeline,
  shouldArchivePortal,
  triggerRevalidation,
} from "../pipeline";
import type { JobScraperAdapter, PortalKey, RawScrapedJob } from "../types";

const mockPgState = vi.hoisted(() => ({
  queries: [] as string[],
  customHandler: null as null | ((sqlText: string) => unknown[]),
}));

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  const mockSql = (strings: TemplateStringsArray) => {
    const queryText = strings.join(" ").replace(/\s+/g, " ").trim();
    mockPgState.queries.push(queryText);
    if (mockPgState.customHandler) {
      return Promise.resolve(mockPgState.customHandler(queryText));
    }
    return Promise.resolve([]);
  };
  return {
    ...actual,
    getPgClient: vi.fn(() => mockSql),
  };
});

const NOOP_LOGGER = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function makeVector(seed = 1): number[] {
  const vec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  vec[0] = seed;
  return vec;
}

function makeRawJob(index: number, overrides: Partial<RawScrapedJob> = {}): RawScrapedJob {
  const portal = overrides.sourcePortal ?? "dealls";
  const externalId = overrides.externalId ?? `job-${index}`;
  return {
    sourcePortal: portal,
    externalId,
    sourceUrl: overrides.sourceUrl ?? `https://dealls.com/loker/${externalId}`,
    title: overrides.title ?? `Software Engineer TypeScript #${index}`,
    companyName: overrides.companyName ?? `PT Teknologi ${index}`,
    locationRaw: overrides.locationRaw ?? "Jakarta Selatan",
    descriptionRaw:
      overrides.descriptionRaw ??
      "Mengembangkan aplikasi web menggunakan TypeScript, React, Next.js, dan PostgreSQL.",
    rawSkills: overrides.rawSkills ?? ["typescript", "react", "pg"],
    ...overrides,
  };
}

function createMockStore(overrides: Partial<PipelineStore> = {}): PipelineStore {
  let runSeq = 0;
  return {
    createScrapeRun: vi.fn(async () => {
      runSeq += 1;
      return `run-${runSeq}`;
    }),
    finishScrapeRun: vi.fn(async () => undefined),
    findExistingJobs: vi.fn(async () => []),
    upsertJobs: vi.fn(async (records) => ({
      insertedCount: records.length,
      updatedCount: 0,
    })),
    countActiveJobs: vi.fn(async () => 20),
    archiveStaleJobs: vi.fn(async () => 0),
    cleanupExpiredRateLimits: vi.fn(async () => 0),
    listReferencedCvPaths: vi.fn(async () => []),
    queryJobsToReembed: vi.fn(async () => []),
    updateJobEmbeddings: vi.fn(async (updates) => updates.length),
    ...overrides,
  };
}

function makeAdapter(
  portal: PortalKey,
  handler: JobScraperAdapter["fetchJobs"],
): JobScraperAdapter {
  return {
    portal,
    displayName: portal,
    allowedHosts: ["dealls.com"],
    fetchJobs: handler,
  };
}

function verifyHmacLikeServer(
  rawBody: string,
  signatureHeader: string,
  timestampHeader: string,
  secret: string,
): boolean {
  const ts = timestampHeader.trim();
  const sig = signatureHeader
    .trim()
    .replace(/^sha256=/i, "")
    .toLowerCase();
  const expected = createHmac("sha256", secret).update(ts).update(".").update(rawBody).digest();
  const actual = Buffer.from(sig, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

describe("scraper pipeline & deduplication", () => {
  it("deduplicates batch records in memory by both externalId and sourceUrl", () => {
    const jobA = normalizeJob(
      makeRawJob(1, {
        externalId: "ext-1",
        sourceUrl: "https://dealls.com/loker/role-a",
      }),
    );
    const dupExternalId = normalizeJob(
      makeRawJob(2, {
        externalId: "ext-1",
        sourceUrl: "https://dealls.com/loker/role-b",
      }),
    );
    const dupSourceUrl = normalizeJob(
      makeRawJob(3, {
        externalId: "ext-3",
        sourceUrl: "https://dealls.com/loker/role-a",
      }),
    );
    const jobUnique = normalizeJob(
      makeRawJob(4, {
        externalId: "ext-4",
        sourceUrl: "https://dealls.com/loker/role-c",
      }),
    );

    const result = deduplicateNormalizedJobs([jobA, dupExternalId, dupSourceUrl, jobUnique]);

    expect(result.unique.map((j) => j.externalId)).toEqual(["ext-1", "ext-4"]);
    expect(result.deduplicatedCount).toBe(2);
    expect(result.logs).toHaveLength(2);
  });

  it("deduplicates same-batch reposts by canonicalKey and keeps richest description & salary", () => {
    const basicRepost = normalizeJob(
      makeRawJob(1, {
        externalId: "glints-1",
        sourceUrl: "https://glints.com/id/opportunities/jobs/1",
        title: "Accounting & Tax",
        companyName: "PT Nanina Indonesia",
        locationRaw: "Jakarta Barat",
        salaryMin: null,
        salaryMax: null,
        descriptionRaw: "Ringkas: kelola pajak bulanan dan jurnal.",
      }),
    );
    const richerRepost = normalizeJob(
      makeRawJob(2, {
        externalId: "glints-2",
        sourceUrl: "https://glints.com/id/opportunities/jobs/2",
        title: "  accounting &   tax ",
        companyName: "Nanina Indonesia",
        locationRaw: "Jakarta Barat",
        salaryMin: 6000000,
        salaryMax: 8500000,
        descriptionRaw:
          "Tanggung jawab lengkap: menyusun laporan keuangan bulanan, rekonsiliasi fiskal, SPT Masa PPh 21/23/25 dan PPN, audit internal, serta koordinasi konsultan pajak eksternal.",
      }),
    );

    const result = deduplicateNormalizedJobs([basicRepost, richerRepost]);

    expect(result.unique).toHaveLength(1);
    expect(result.unique[0]?.externalId).toBe("glints-2");
    expect(result.unique[0]?.salaryMin).toBe(6000000);
    expect(result.deduplicatedCount).toBe(1);
    expect(result.logs[0]?.message).toContain("duplicate canonicalKey=");
  });

  it("skips cross-owner sourceUrl collisions from existing DB state during pipeline upsert", async () => {
    const store = createMockStore({
      findExistingJobs: vi.fn(
        async (): Promise<ExistingJobState[]> => [
          {
            id: "db-1",
            sourcePortal: "kalibrr",
            externalId: "other-ext",
            sourceUrl: "https://dealls.com/loker/shared-url",
            contentHash: "hash-other",
            embeddingModel: DEFAULT_EMBEDDING_MODEL,
            hasEmbedding: true,
          },
        ],
      ),
    });
    const embedFn = vi.fn(
      async (
        texts: readonly string[],
        _opts: { taskType: "RETRIEVAL_DOCUMENT"; batchSize?: number },
      ) => texts.map((_, idx) => makeVector(idx + 1)),
    );

    const summary = await runScraperPipeline(
      {
        portals: ["dealls"],
        limit: 10,
        logger: NOOP_LOGGER,
        requestDelayMs: 0,
      },
      {
        store,
        embedFn,
        adapters: {
          dealls: makeAdapter("dealls", async () => ({
            status: "success",
            warnings: [],
            jobs: [
              makeRawJob(1, {
                externalId: "dealls-1",
                sourceUrl: "https://dealls.com/loker/shared-url",
              }),
              makeRawJob(2, {
                externalId: "dealls-2",
                sourceUrl: "https://dealls.com/loker/clean-url",
              }),
            ],
          })),
        },
      },
    );

    expect(summary.portals[0]?.deduplicatedCount).toBe(1);
    expect(embedFn).toHaveBeenCalledTimes(1);
    expect(embedFn.mock.calls[0]?.[0]).toHaveLength(1);
    expect(store.upsertJobs).toHaveBeenCalledTimes(1);
    const upsertedRecords = vi.mocked(store.upsertJobs).mock.calls[0]?.[0] ?? [];
    expect(upsertedRecords.map((r) => r.externalId)).toEqual(["dealls-2"]);
  });

  it("skips embedding when contentHash, embeddingModel, and vector already exist, and embeds only changed/missing jobs", async () => {
    const unchangedRaw = makeRawJob(1, { externalId: "unchanged-1" });
    const unchangedNorm = normalizeJob(unchangedRaw);
    const changedRaw = makeRawJob(2, { externalId: "changed-2" });
    const missingVecRaw = makeRawJob(3, { externalId: "missing-vec-3" });
    const missingVecNorm = normalizeJob(missingVecRaw);

    const store = createMockStore({
      findExistingJobs: vi.fn(
        async (): Promise<ExistingJobState[]> => [
          {
            id: "id-1",
            sourcePortal: "dealls",
            externalId: "unchanged-1",
            sourceUrl: unchangedNorm.sourceUrl,
            contentHash: unchangedNorm.contentHash,
            embeddingModel: DEFAULT_EMBEDDING_MODEL,
            hasEmbedding: true,
          },
          {
            id: "id-2",
            sourcePortal: "dealls",
            externalId: "changed-2",
            sourceUrl: "https://dealls.com/loker/changed-2",
            contentHash: "stale-hash-from-yesterday",
            embeddingModel: DEFAULT_EMBEDDING_MODEL,
            hasEmbedding: true,
          },
          {
            id: "id-3",
            sourcePortal: "dealls",
            externalId: "missing-vec-3",
            sourceUrl: missingVecNorm.sourceUrl,
            contentHash: missingVecNorm.contentHash,
            embeddingModel: DEFAULT_EMBEDDING_MODEL,
            hasEmbedding: false,
          },
        ],
      ),
      upsertJobs: vi.fn(async () => ({ insertedCount: 0, updatedCount: 3 })),
    });

    const embedFn = vi.fn(
      async (
        texts: readonly string[],
        _opts: { taskType: "RETRIEVAL_DOCUMENT"; batchSize?: number },
      ) => texts.map((_, idx) => makeVector(idx + 1)),
    );

    const summary = await runScraperPipeline(
      {
        portals: ["dealls"],
        limit: 10,
        logger: NOOP_LOGGER,
        requestDelayMs: 0,
      },
      {
        store,
        embedFn,
        adapters: {
          dealls: makeAdapter("dealls", async () => ({
            status: "success",
            warnings: [],
            jobs: [unchangedRaw, changedRaw, missingVecRaw],
          })),
        },
      },
    );

    const portalSummary = summary.portals[0];
    expect(portalSummary?.skippedUnchangedCount).toBe(1);
    expect(portalSummary?.vectorIndexedCount).toBe(2);
    expect(embedFn).toHaveBeenCalledTimes(1);
    expect(embedFn.mock.calls[0]?.[0]).toHaveLength(2);
    expect(embedFn.mock.calls[0]?.[1]).toMatchObject({ taskType: "RETRIEVAL_DOCUMENT" });

    const upsertedRecords = vi.mocked(store.upsertJobs).mock.calls[0]?.[0] ?? [];
    expect(upsertedRecords).toHaveLength(3);
    expect(upsertedRecords[0]?.embedding).toBeUndefined();
    expect(upsertedRecords[1]?.embedding).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(upsertedRecords[2]?.embedding).toHaveLength(EMBEDDING_DIMENSIONS);
  });

  it("makes zero embedFn calls when all fetched jobs are unchanged", async () => {
    const raw = makeRawJob(1, { externalId: "same-1" });
    const norm = normalizeJob(raw);

    const store = createMockStore({
      findExistingJobs: vi.fn(
        async (): Promise<ExistingJobState[]> => [
          {
            id: "id-1",
            sourcePortal: "dealls",
            externalId: "same-1",
            sourceUrl: norm.sourceUrl,
            contentHash: norm.contentHash,
            embeddingModel: DEFAULT_EMBEDDING_MODEL,
            hasEmbedding: true,
          },
        ],
      ),
      upsertJobs: vi.fn(async () => ({ insertedCount: 0, updatedCount: 1 })),
    });
    const embedFn = vi.fn(async () => []);

    const summary = await runScraperPipeline(
      { portals: ["dealls"], limit: 10, logger: NOOP_LOGGER, requestDelayMs: 0 },
      {
        store,
        embedFn,
        adapters: {
          dealls: makeAdapter("dealls", async () => ({
            status: "success",
            warnings: [],
            jobs: [raw],
          })),
        },
      },
    );

    expect(embedFn).not.toHaveBeenCalled();
    expect(summary.portals[0]?.skippedUnchangedCount).toBe(1);
    expect(summary.portals[0]?.vectorIndexedCount).toBe(0);
  });

  it("enforces Snapshot-Guarded auto-archive across failed, empty, partial, activeCount=0, and healthy runs", async () => {
    expect(computeArchiveThreshold(30, 100)).toBe(9);
    expect(computeArchiveThreshold(30, 20)).toBe(6);
    expect(computeArchiveThreshold(10, 50)).toBe(5);
    expect(
      shouldArchivePortal({ status: "failed", jobsFound: 25, limit: 30, activeCount: 100 }),
    ).toBe(false);
    expect(
      shouldArchivePortal({ status: "partial", jobsFound: 25, limit: 30, activeCount: 100 }),
    ).toBe(false);
    expect(
      shouldArchivePortal({ status: "success", jobsFound: 0, limit: 30, activeCount: 100 }),
    ).toBe(false);
    expect(
      shouldArchivePortal({ status: "success", jobsFound: 10, limit: 30, activeCount: 0 }),
    ).toBe(false);
    expect(
      shouldArchivePortal({ status: "success", jobsFound: 8, limit: 30, activeCount: 100 }),
    ).toBe(false);
    expect(
      shouldArchivePortal({ status: "success", jobsFound: 9, limit: 30, activeCount: 100 }),
    ).toBe(true);
    expect(
      shouldArchivePortal({ status: "success", jobsFound: 6, limit: 30, activeCount: 20 }),
    ).toBe(true);

    const archiveCalls: Array<{ portal: PortalKey; days: number }> = [];
    const activeCountByPortal: Record<PortalKey, number> = {
      karirhub: 50,
      kalibrr: 50,
      glints: 0,
      techinasia: 100,
      dealls: 20,
      foundit: 0,
      pintarnya: 0,
      kitalulus: 0,
      jobstreet: 0,
    };
    const store = createMockStore({
      countActiveJobs: vi.fn(async (portal: PortalKey) => activeCountByPortal[portal]),
      archiveStaleJobs: vi.fn(async (portal: PortalKey, days: number) => {
        archiveCalls.push({ portal, days });
        return 4;
      }),
    });

    const summary = await runScraperPipeline(
      {
        portals: ["karirhub", "kalibrr", "glints", "techinasia", "dealls"],
        limit: 20,
        skipEmbedding: true,
        logger: NOOP_LOGGER,
        requestDelayMs: 0,
      },
      {
        store,
        adapters: {
          // 1. Empty success -> MUST NOT archive
          karirhub: makeAdapter("karirhub", async () => ({
            status: "success",
            warnings: [],
            jobs: [],
          })),
          // 2. Partial -> MUST NOT archive
          kalibrr: makeAdapter("kalibrr", async () => ({
            status: "partial",
            warnings: ["Only partial page"],
            jobs: Array.from({ length: 8 }, (_, idx) =>
              makeRawJob(idx + 1, {
                sourcePortal: "kalibrr",
                sourceUrl: `https://www.kalibrr.com/jobs/${idx + 1}`,
              }),
            ),
          })),
          // 3. activeCount === 0 -> MUST NOT archive (nothing active in DB yet)
          glints: makeAdapter("glints", async () => ({
            status: "success",
            warnings: [],
            jobs: Array.from({ length: 10 }, (_, idx) =>
              makeRawJob(idx + 1, {
                sourcePortal: "glints",
                sourceUrl: `https://glints.com/id/opportunities/jobs/role/${idx + 1}`,
              }),
            ),
          })),
          // 4. Healthy success below ceil(min(20, 100) * 0.3) = 6 -> MUST NOT archive
          techinasia: makeAdapter("techinasia", async () => ({
            status: "success",
            warnings: [],
            jobs: Array.from({ length: 5 }, (_, idx) =>
              makeRawJob(idx + 1, {
                sourcePortal: "techinasia",
                sourceUrl: `https://www.techinasia.com/jobs/${idx + 1}`,
              }),
            ),
          })),
          // 5. Healthy success meeting threshold (6 >= ceil(min(20, 20) * 0.3) = 6) -> MUST archive
          dealls: makeAdapter("dealls", async () => ({
            status: "success",
            warnings: [],
            jobs: Array.from({ length: 6 }, (_, idx) =>
              makeRawJob(idx + 1, { sourcePortal: "dealls" }),
            ),
          })),
        },
      },
    );

    expect(archiveCalls).toEqual([{ portal: "dealls", days: DEFAULT_ARCHIVE_STALE_DAYS }]);
    expect(summary.totalArchived).toBe(4);
  });

  it("clears stale embedding when contentHash changes and embedFn throws so --reembed picks it up", async () => {
    const oldRaw = makeRawJob(1, {
      externalId: "changed-job-1",
      descriptionRaw: "Initial description for Software Engineer.",
    });
    const oldNorm = normalizeJob(oldRaw);

    const updatedRaw = makeRawJob(1, {
      externalId: "changed-job-1",
      descriptionRaw: "Completely revised Staff Backend Golang and Kubernetes architecture role.",
    });
    const updatedNorm = normalizeJob(updatedRaw);
    expect(updatedNorm.contentHash).not.toBe(oldNorm.contentHash);

    const dbRow = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      sourcePortal: "dealls" as const,
      externalId: "changed-job-1",
      sourceUrl: oldNorm.sourceUrl,
      contentHash: oldNorm.contentHash,
      embeddingModel: DEFAULT_EMBEDDING_MODEL,
      embedding: makeVector(9) as number[] | null,
      title: oldNorm.title,
      categoryCluster: oldNorm.categoryCluster,
      experienceLevel: oldNorm.experienceLevel,
      employmentType: oldNorm.employmentType,
      workMode: oldNorm.workMode,
      city: oldNorm.city,
      requiredSkills: oldNorm.requiredSkills,
      preferredSkills: oldNorm.preferredSkills,
      summaryShort: oldNorm.summaryShort,
      descriptionRaw: oldNorm.descriptionRaw,
    };

    const store = createMockStore({
      findExistingJobs: vi.fn(
        async (): Promise<ExistingJobState[]> => [
          {
            id: dbRow.id,
            sourcePortal: dbRow.sourcePortal,
            externalId: dbRow.externalId,
            sourceUrl: dbRow.sourceUrl,
            contentHash: dbRow.contentHash,
            embeddingModel: dbRow.embeddingModel,
            hasEmbedding: dbRow.embedding !== null,
          },
        ],
      ),
      upsertJobs: vi.fn(async (records) => {
        for (const rec of records) {
          // Mirrors ON CONFLICT ... DO UPDATE CASE logic in createPgPipelineStore().upsertJobs
          const sameContentAndModel =
            dbRow.contentHash === rec.contentHash && dbRow.embeddingModel === rec.embeddingModel;
          dbRow.embedding = rec.embedding ?? (sameContentAndModel ? dbRow.embedding : null);
          if (rec.embedding) {
            dbRow.embeddingModel = rec.embeddingModel;
          }
          dbRow.contentHash = rec.contentHash;
          dbRow.descriptionRaw = rec.descriptionRaw;
          dbRow.summaryShort = rec.summaryShort;
        }
        return { insertedCount: 0, updatedCount: records.length };
      }),
      queryJobsToReembed: vi.fn(async () =>
        dbRow.embedding === null
          ? [
              {
                id: dbRow.id,
                title: dbRow.title,
                categoryCluster: dbRow.categoryCluster,
                experienceLevel: dbRow.experienceLevel,
                employmentType: dbRow.employmentType,
                workMode: dbRow.workMode,
                city: dbRow.city,
                requiredSkills: dbRow.requiredSkills,
                preferredSkills: dbRow.preferredSkills,
                summaryShort: dbRow.summaryShort,
                descriptionRaw: dbRow.descriptionRaw,
              },
            ]
          : [],
      ),
      updateJobEmbeddings: vi.fn(async (updates) => {
        for (const upd of updates) {
          if (upd.id === dbRow.id) {
            dbRow.embedding = upd.embedding;
            dbRow.embeddingModel = upd.embeddingModel;
          }
        }
        return updates.length;
      }),
    });

    const failingEmbedFn = vi.fn(async () => {
      throw new Error("Gemini 429 rate limited");
    });

    const scrapeSummary = await runScraperPipeline(
      { portals: ["dealls"], limit: 10, logger: NOOP_LOGGER, requestDelayMs: 0 },
      {
        store,
        embedFn: failingEmbedFn,
        adapters: {
          dealls: makeAdapter("dealls", async () => ({
            status: "success",
            warnings: [],
            jobs: [updatedRaw],
          })),
        },
      },
    );

    expect(scrapeSummary.portals[0]?.status).toBe("partial");
    expect(scrapeSummary.portals[0]?.jobsUpdated).toBe(1);
    expect(scrapeSummary.portals[0]?.vectorIndexedCount).toBe(0);
    expect(dbRow.contentHash).toBe(updatedNorm.contentHash);
    expect(dbRow.embedding).toBeNull();

    const recoveryEmbedFn = vi.fn(async () => [makeVector(42)]);
    const reembedRes = await reembedJobs(
      { limit: 50, force: false, logger: NOOP_LOGGER },
      { store, embedFn: recoveryEmbedFn },
    );

    expect(reembedRes).toEqual({ scanned: 1, updated: 1, failed: 0 });
    expect(dbRow.embedding).toEqual(makeVector(42));
  });

  it("emits safe canonical ON CONFLICT SQL, portal_links sync, and listing-based countActiveJobs in createPgPipelineStore", async () => {
    const norm = normalizeJob(makeRawJob(1, { externalId: "sql-check-1" }));
    const { computeJobCanonicalKey } = await import("@lamarin/db");
    const expectedCanonical = computeJobCanonicalKey({
      sourcePortal: norm.sourcePortal,
      externalId: norm.externalId,
      title: norm.title,
      companyName: norm.companyName,
      city: norm.city,
      workMode: norm.workMode,
    });

    mockPgState.queries = [];
    mockPgState.customHandler = (sqlText) => {
      if (
        sqlText.includes("FROM public.job_portal_listings") &&
        sqlText.includes("count(DISTINCT job_id)")
      ) {
        return [{ count: 14 }];
      }
      if (sqlText.includes("ON CONFLICT (canonical_key) DO UPDATE")) {
        return [
          {
            id: "11111111-1111-4111-8111-111111111111",
            canonicalKey: expectedCanonical,
            inserted: false,
          },
        ];
      }
      return [];
    };

    try {
      const pgStore = createPgPipelineStore();
      const activeCount = await pgStore.countActiveJobs("dealls");
      expect(activeCount).toBe(14);

      const upsertRes = await pgStore.upsertJobs([norm]);
      expect(upsertRes).toEqual({ insertedCount: 0, updatedCount: 1 });

      const upsertSql = mockPgState.queries.find((q) =>
        q.includes("ON CONFLICT (canonical_key) DO UPDATE"),
      );
      expect(upsertSql).toBeDefined();
      expect(upsertSql).toContain("ON CONFLICT (canonical_key) DO UPDATE");
      expect(upsertSql).toContain("WHEN NOT (");
      expect(upsertSql).toContain("THEN public.jobs.embedding");
      expect(upsertSql).not.toContain("COALESCE(EXCLUDED.embedding, public.jobs.embedding)");

      const listingsSql = mockPgState.queries.find((q) =>
        q.includes("INSERT INTO public.job_portal_listings"),
      );
      expect(listingsSql).toBeDefined();

      const syncSql = mockPgState.queries.find((q) =>
        q.includes("source_portals = COALESCE(a.source_portals"),
      );
      expect(syncSql).toBeDefined();
    } finally {
      mockPgState.customHandler = null;
    }
  });

  it("isolates failing adapters without aborting healthy portals", async () => {
    const store = createMockStore();

    const summary = await runScraperPipeline(
      {
        portals: ["glints", "dealls"],
        limit: 10,
        skipEmbedding: true,
        logger: NOOP_LOGGER,
        requestDelayMs: 0,
      },
      {
        store,
        adapters: {
          glints: makeAdapter("glints", async () => {
            throw new Error("Network exploded");
          }),
          dealls: makeAdapter("dealls", async () => ({
            status: "success",
            warnings: [],
            jobs: [
              makeRawJob(1, {
                sourcePortal: "dealls",
                sourceUrl: "https://dealls.com/loker/dev-1~co",
              }),
            ],
          })),
        },
      },
    );

    expect(summary.portals[0]?.portal).toBe("glints");
    expect(summary.portals[0]?.status).toBe("failed");
    expect(summary.portals[0]?.errorSummary).toContain("Network exploded");
    expect(summary.portals[1]?.portal).toBe("dealls");
    expect(summary.portals[1]?.status).toBe("success");
    expect(summary.totalInserted).toBe(1);
    expect(store.finishScrapeRun).toHaveBeenCalledTimes(2);
  });

  it("supports dryRun without mutating DB or triggering housekeeping", async () => {
    const store = createMockStore();
    const embedFn = vi.fn(async () => [makeVector(1)]);

    const summary = await runScraperPipeline(
      {
        portals: ["dealls"],
        limit: 10,
        dryRun: true,
        logger: NOOP_LOGGER,
        requestDelayMs: 0,
      },
      {
        store,
        embedFn,
        adapters: {
          dealls: makeAdapter("dealls", async () => ({
            status: "success",
            warnings: [],
            jobs: [makeRawJob(1)],
          })),
        },
      },
    );

    expect(summary.dryRun).toBe(true);
    expect(summary.totalFound).toBe(1);
    expect(store.createScrapeRun).not.toHaveBeenCalled();
    expect(store.upsertJobs).not.toHaveBeenCalled();
    expect(store.archiveStaleJobs).not.toHaveBeenCalled();
    expect(store.cleanupExpiredRateLimits).not.toHaveBeenCalled();
    expect(embedFn).not.toHaveBeenCalled();
  });

  it("reembeds active jobs missing embeddings or with outdated embedding models", async () => {
    const rows: ReembedJobRow[] = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        title: "Backend Engineer Golang",
        categoryCluster: "software-it",
        experienceLevel: "junior",
        employmentType: "full_time",
        workMode: "hybrid",
        city: "Jakarta",
        requiredSkills: ["Golang", "PostgreSQL"],
        preferredSkills: ["Docker"],
        summaryShort: "Membangun API backend Golang.",
        descriptionRaw: "Mengembangkan microservices Golang dan PostgreSQL.",
      },
    ];

    const store = createMockStore({
      queryJobsToReembed: vi.fn(async () => rows),
      updateJobEmbeddings: vi.fn(async (updates) => updates.length),
    });
    const embedFn = vi.fn(
      async (
        texts: readonly string[],
        _opts: { taskType: "RETRIEVAL_DOCUMENT"; batchSize?: number },
      ) => texts.map((_, idx) => makeVector(idx + 2)),
    );

    const res = await reembedJobs(
      { limit: 50, force: false, portal: "dealls", logger: NOOP_LOGGER },
      { store, embedFn },
    );

    expect(res).toEqual({ scanned: 1, updated: 1, failed: 0 });
    expect(embedFn).toHaveBeenCalledTimes(1);
    expect(embedFn.mock.calls[0]?.[1]).toMatchObject({ taskType: "RETRIEVAL_DOCUMENT" });
    expect(store.updateJobEmbeddings).toHaveBeenCalledWith([
      {
        id: "11111111-1111-4111-8111-111111111111",
        embedding: makeVector(2),
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
      },
    ]);
  });

  it("supports dryRun in reembedJobs without calling embedFn or mutating DB", async () => {
    const store = createMockStore({
      queryJobsToReembed: vi.fn(
        async (): Promise<ReembedJobRow[]> => [
          {
            id: "22222222-2222-4222-8222-222222222222",
            title: "Frontend React Engineer",
            categoryCluster: "software-it",
            experienceLevel: "junior",
            employmentType: "full_time",
            workMode: "remote",
            city: null,
            requiredSkills: ["React"],
            preferredSkills: [],
            summaryShort: "React engineer.",
            descriptionRaw: "Build React UI.",
          },
        ],
      ),
    });
    const embedFn = vi.fn(async () => [makeVector(3)]);

    const res = await reembedJobs(
      { limit: 10, dryRun: true, logger: NOOP_LOGGER },
      { store, embedFn },
    );

    expect(res).toEqual({ scanned: 1, updated: 0, failed: 0 });
    expect(store.queryJobsToReembed).toHaveBeenCalledTimes(1);
    expect(embedFn).not.toHaveBeenCalled();
    expect(store.updateJobEmbeddings).not.toHaveBeenCalled();
  });

  it("runs standalone housekeeping (cleanupExpiredRateLimits + cleanupOrphanCvFiles) without scraping", async () => {
    const store = createMockStore({
      cleanupExpiredRateLimits: vi.fn(async () => 7),
      listReferencedCvPaths: vi.fn(async () => []),
    });
    const dryRes = await runHousekeeping({ dryRun: true, logger: NOOP_LOGGER }, { store });
    expect(dryRes).toEqual({ rateLimitsCleaned: 0, orphanCvsDeleted: 0, dryRun: true });
    expect(store.cleanupExpiredRateLimits).not.toHaveBeenCalled();

    const realRes = await runHousekeeping({ logger: NOOP_LOGGER }, { store });
    expect(realRes).toEqual({ rateLimitsCleaned: 7, orphanCvsDeleted: 0, dryRun: false });
    expect(store.cleanupExpiredRateLimits).toHaveBeenCalledTimes(1);
  });

  it("cleans up orphan cv-files older than 24h while keeping referenced and recent files", async () => {
    const nowMs = Date.parse("2026-12-03T12:00:00.000Z");
    const store = createMockStore({
      listReferencedCvPaths: vi.fn(async () => ["user-1/keep-referenced.pdf"]),
    });

    const deletedBodies: unknown[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      if (target.endsWith("/object/list/cv-files")) {
        const parsed = JSON.parse(String(init?.body)) as { prefix: string };
        if (parsed.prefix === "") {
          return new Response(JSON.stringify([{ name: "user-1", id: null }]), { status: 200 });
        }
        return new Response(
          JSON.stringify([
            {
              name: "keep-referenced.pdf",
              id: "obj-1",
              created_at: "2026-12-01T00:00:00.000Z",
            },
            {
              name: "keep-recent.pdf",
              id: "obj-2",
              created_at: "2026-12-03T06:00:00.000Z",
            },
            {
              name: "delete-orphan.pdf",
              id: "obj-3",
              created_at: "2026-12-01T00:00:00.000Z",
            },
          ]),
          { status: 200 },
        );
      }
      if (target.endsWith("/object/cv-files") && init?.method === "DELETE") {
        deletedBodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ deleted: 1 }), { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    });

    const deletedCount = await cleanupOrphanCvFiles({
      store,
      supabaseUrl: "https://abcxyz.supabase.co",
      serviceRoleKey: "service-role-test-key",
      fetchImpl: fetchMock,
      nowMs,
      logger: NOOP_LOGGER,
    });

    expect(deletedCount).toBe(1);
    expect(deletedBodies).toEqual([{ prefixes: ["user-1/delete-orphan.pdf"] }]);
  });

  it("cleans up orphan mission-proofs older than 24h via runHousekeeping", async () => {
    const nowMs = Date.parse("2026-12-03T12:00:00.000Z");
    const cleanupAiCacheAndTelemetryMock = vi.fn(async () => ({
      expiredCacheDeleted: 2,
      lruCacheEvicted: 0,
      keyEventsDeleted: 4,
      aiUsageLogsDeleted: 9,
    }));
    const store = createMockStore({
      cleanupExpiredRateLimits: vi.fn(async () => 3),
      listReferencedCvPaths: vi.fn(async () => []),
      listReferencedMissionProofPaths: vi.fn(async () => ["user-1/valid-proof.png"]),
      cleanupAiCacheAndTelemetry: cleanupAiCacheAndTelemetryMock,
    });

    const deletedProofBodies: unknown[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      if (target.endsWith("/object/list/cv-files")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (target.endsWith("/object/list/mission-proofs")) {
        const parsed = JSON.parse(String(init?.body)) as { prefix: string };
        if (parsed.prefix === "") {
          return new Response(JSON.stringify([{ name: "user-1", id: null }]), { status: 200 });
        }
        return new Response(
          JSON.stringify([
            {
              name: "valid-proof.png",
              id: "proof-1",
              created_at: "2026-12-01T00:00:00.000Z",
            },
            {
              name: "orphan-proof.png",
              id: "proof-2",
              created_at: "2026-12-01T00:00:00.000Z",
            },
          ]),
          { status: 200 },
        );
      }
      if (target.endsWith("/object/mission-proofs") && init?.method === "DELETE") {
        deletedProofBodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ deleted: 1 }), { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    });

    const proofDeleted = await cleanupOrphanMissionProofs({
      store,
      supabaseUrl: "https://abcxyz.supabase.co",
      serviceRoleKey: "service-role-test-key",
      fetchImpl: fetchMock,
      nowMs,
      logger: NOOP_LOGGER,
    });
    expect(proofDeleted).toBe(1);
    expect(deletedProofBodies).toEqual([{ prefixes: ["user-1/orphan-proof.png"] }]);

    const res = await runHousekeeping(
      { logger: NOOP_LOGGER },
      { store, fetchImpl: fetchMock, now: () => new Date(nowMs) },
    );
    expect(res).toEqual({ rateLimitsCleaned: 3, orphanCvsDeleted: 0, dryRun: false });
    expect(cleanupAiCacheAndTelemetryMock).toHaveBeenCalledTimes(1);
  });

  it("generates HMAC headers compatible with verifyHmacSignature and dispatches revalidate POST", async () => {
    const secret = "test-webhook-secret-64-chars-example";
    const nowMs = 1_796_256_000_123;
    const rawBody = JSON.stringify({ tags: ["jobs-catalog", "portal-status"] });
    const sigHeaders = createRevalidateSignatureHeaders(rawBody, secret, nowMs);

    expect(sigHeaders["x-lamarin-timestamp"]).toBe("1796256000");
    expect(sigHeaders["x-lamarin-signature"]).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(
      verifyHmacLikeServer(
        rawBody,
        sigHeaders["x-lamarin-signature"],
        sigHeaders["x-lamarin-timestamp"],
        secret,
      ),
    ).toBe(true);
    expect(
      verifyHmacLikeServer(
        rawBody,
        sigHeaders["x-lamarin-signature"],
        sigHeaders["x-lamarin-timestamp"],
        "wrong-secret",
      ),
    ).toBe(false);

    const capturedRequests: Array<{ url: string; headers: Headers; body: string }> = [];
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      capturedRequests.push({
        url: String(url),
        headers: new Headers(init?.headers),
        body: String(init?.body ?? ""),
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const ok = await triggerRevalidation({
      url: "https://lamarin.id/api/internal/revalidate",
      secret,
      fetchImpl: fetchMock,
      nowMs,
      logger: NOOP_LOGGER,
    });

    const capturedRequest = capturedRequests[0];
    expect(ok).toBe(true);
    expect(capturedRequest).toBeDefined();
    expect(capturedRequest?.url).toBe("https://lamarin.id/api/internal/revalidate");
    expect(capturedRequest?.body).toBe(rawBody);
    expect(
      verifyHmacLikeServer(
        capturedRequest?.body ?? "",
        capturedRequest?.headers.get("x-lamarin-signature") ?? "",
        capturedRequest?.headers.get("x-lamarin-timestamp") ?? "",
        secret,
      ),
    ).toBe(true);
  });

  it("triggerRevalidation uses redirect: manual and rejects private/non-loopback HTTPS IPs", async () => {
    const secret = "test-webhook-secret-64-chars-example";
    const capturedInits: Array<RequestInit | undefined> = [];
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      capturedInits.push(init);
      return new Response(null, {
        status: 307,
        headers: { location: "https://attacker.example.com/steal" },
      });
    });

    const redirectResult = await triggerRevalidation({
      url: "https://lamarin.id/api/internal/revalidate",
      secret,
      fetchImpl: fetchMock,
      logger: NOOP_LOGGER,
    });
    expect(redirectResult).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedInits[0]?.redirect).toBe("manual");

    const blockedUrls = [
      "https://10.0.0.1/api/internal/revalidate",
      "https://172.16.0.1/api/internal/revalidate",
      "https://192.168.1.1/api/internal/revalidate",
      "https://169.254.169.254/latest/meta-data",
      "https://100.64.0.1/api/internal/revalidate",
      "https://[fd00::1]/api/internal/revalidate",
      "https://internal.local/api/internal/revalidate",
      "http://lamarin.id/api/internal/revalidate",
      "https://user:pass@lamarin.id/api/internal/revalidate",
    ];

    for (const blockedUrl of blockedUrls) {
      const ok = await triggerRevalidation({
        url: blockedUrl,
        secret,
        fetchImpl: fetchMock,
        logger: NOOP_LOGGER,
      });
      expect(ok, `Expected ${blockedUrl} to be blocked`).toBe(false);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("redactScraperErrorMessage strips Postgres URLs, Gemini keys, Bearer tokens, and key query params", () => {
    const dirty =
      "Failed postgres://admin:superSecretPass@db.internal:5432/prod?sslmode=require " +
      "with Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig and ?key=AIzaSyDummySecretKey1234567890&foo=1 " +
      "plus x-goog-api-key: AIzaSyHeaderSecretValue12345678";

    const clean = redactScraperErrorMessage(new Error(dirty));
    expect(clean).not.toContain("superSecretPass");
    expect(clean).not.toContain("postgres://");
    expect(clean).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(clean).not.toContain("AIzaSyDummySecretKey1234567890");
    expect(clean).not.toContain("AIzaSyHeaderSecretValue12345678");
    expect(clean).toContain("[redacted-db-url]");
    expect(clean).toContain("Bearer [redacted]");
    expect(clean).toContain("?key=[redacted]&foo=1");
    expect(clean).toContain("x-goog-api-key=[redacted]");
  });

  it("redacts secrets from adapter and embedding errors before persisting or logging", async () => {
    const store = createMockStore();
    const loggerErrors: unknown[] = [];
    const testLogger = {
      info: () => undefined,
      warn: () => undefined,
      error: (msg: string, meta?: Record<string, unknown>) => loggerErrors.push({ msg, meta }),
    };

    const summary = await runScraperPipeline(
      {
        portals: ["glints"],
        limit: 5,
        skipEmbedding: true,
        logger: testLogger,
        requestDelayMs: 0,
      },
      {
        store,
        adapters: {
          glints: makeAdapter("glints", async () => {
            throw new Error(
              "DB connect postgresql://user:topsecret@host:5432/db failed for ?key=AIzaSyFakeKey9999999999999999",
            );
          }),
        },
      },
    );

    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain("topsecret");
    expect(serialized).not.toContain("AIzaSyFakeKey9999999999999999");
    expect(summary.portals[0]?.errorSummary).toContain("[redacted-db-url]");
    expect(summary.portals[0]?.errorSummary).toContain("?key=[redacted]");
  });

  it("reembedJobs stops early when embedding quota is exhausted across chunks", async () => {
    const rows: ReembedJobRow[] = Array.from({ length: 250 }, (_, idx) => ({
      id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      title: `Junior Engineer ${idx}`,
      categoryCluster: "software-it",
      experienceLevel: "junior",
      employmentType: "full_time",
      workMode: "onsite",
      city: "Jakarta",
      requiredSkills: ["TypeScript"],
      preferredSkills: [],
      summaryShort: "Role summary.",
      descriptionRaw: "Build TypeScript apps.",
    }));

    const store = createMockStore({
      queryJobsToReembed: vi.fn(async () => rows),
      updateJobEmbeddings: vi.fn(async (updates) => updates.length),
    });

    const embedFn = vi.fn(async (texts: readonly string[]) => {
      if (embedFn.mock.calls.length === 2) {
        throw new Error("429 RESOURCE_EXHAUSTED: Embed content requests per day limit exceeded");
      }
      return texts.map((_, idx) => makeVector(idx + 1));
    });

    const res = await reembedJobs({ limit: 300, logger: NOOP_LOGGER }, { store, embedFn });

    expect(embedFn).toHaveBeenCalledTimes(2);
    expect(res).toEqual({ scanned: 250, updated: 100, failed: 150 });
  });

  it("runScraperPipeline skips foreign-location listings before normalizing or upserting", async () => {
    const upsertedTitles: string[] = [];
    const store = createMockStore({
      upsertJobs: vi.fn(async (records) => {
        for (const rec of records) {
          upsertedTitles.push(rec.title);
        }
        return { insertedCount: records.length, updatedCount: 0 };
      }),
    });

    const summary = await runScraperPipeline(
      {
        portals: ["kalibrr"],
        limit: 10,
        skipEmbedding: true,
        logger: NOOP_LOGGER,
        requestDelayMs: 0,
      },
      {
        store,
        adapters: {
          kalibrr: makeAdapter("kalibrr", async () => ({
            portal: "kalibrr",
            status: "success",
            jobs: [
              {
                sourcePortal: "kalibrr",
                externalId: "ph-1",
                sourceUrl: "https://www.kalibrr.com/c/co/jobs/1/seo-makati",
                title: "Digital Marketing SEO",
                companyName: "Manila Digital",
                locationRaw: "Makati, Metro Manila, Philippines",
                descriptionRaw: "Manage SEO and WFH.",
              },
              {
                sourcePortal: "kalibrr",
                externalId: "id-1",
                sourceUrl: "https://www.kalibrr.com/c/co/jobs/2/seo-jakarta",
                title: "Digital Marketing SEO",
                companyName: "Jakarta Digital",
                locationRaw: "Jakarta, Indonesia",
                descriptionRaw: "Manage SEO in Jakarta.",
              },
            ],
            warnings: [],
          })),
        },
      },
    );

    expect(summary.portals[0]?.status).toBe("success");
    expect(upsertedTitles).toEqual(["Digital Marketing SEO"]);
    expect(summary.portals[0]?.jobsInserted).toBe(1);
  });

  it("planLegacyActiveJobCleanups archives foreign jobs and refreshes clusters, experience, skills, and Sukabumi city", () => {
    const plan = planLegacyActiveJobCleanups([
      {
        id: "00000000-0000-4000-8000-000000000001",
        sourcePortal: "kalibrr",
        sourceUrl: "https://www.kalibrr.com/c/co/jobs/1/seo-makati",
        title: "Digital Marketing SEO",
        companyName: "Manila Corp",
        locationRaw: "Makati, Philippines",
        city: "Makati",
        workMode: "remote",
        employmentType: "full_time",
        categoryCluster: "digital-marketing",
        experienceLevel: "mid",
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: "PHP",
        requiredSkills: ["SEO"],
        preferredSkills: [],
        summaryShort: "Role summary.",
        requirementsJson: {},
        descriptionRaw: "SEO role in Makati.",
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        sourcePortal: "dealls",
        sourceUrl: "https://dealls.com/loker/tax-staff~go-mandor",
        title: "Tax Staff - Go-Mandor",
        companyName: "Go-Mandor",
        locationRaw: "Sukabumi Regency",
        city: "Sukabumi Regency",
        workMode: "onsite",
        employmentType: "full_time",
        categoryCluster: "product-ops",
        experienceLevel: "fresh_grad",
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: "IDR",
        requiredSkills: ["Golang"],
        preferredSkills: [],
        summaryShort: "Tax staff di Go-Mandor.",
        requirementsJson: { rawSkills: [] },
        descriptionRaw: "Tax Staff di Go-Mandor menangani PPh dan PPN.",
      },
      {
        id: "00000000-0000-4000-8000-000000000003",
        sourcePortal: "karirhub",
        sourceUrl: "https://karirhub.kemnaker.go.id/detail/abc",
        title: "Operation Supervisor",
        companyName: "Logistik Maju",
        locationRaw: "Jakarta Selatan",
        city: "Jakarta",
        workMode: "onsite",
        employmentType: "full_time",
        categoryCluster: "product-ops",
        experienceLevel: "fresh_grad",
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: "IDR",
        requiredSkills: [],
        preferredSkills: [],
        summaryShort: "Mengawasi operasional gudang.",
        requirementsJson: { rawSkills: [] },
        descriptionRaw: "Mengawasi tim operasional harian di Jakarta Selatan.",
      },
    ]);

    expect(plan.archiveIds).toEqual(["00000000-0000-4000-8000-000000000001"]);
    expect(plan.metadataUpdates).toHaveLength(2);

    const taxUpdate = plan.metadataUpdates.find(
      (u) => u.id === "00000000-0000-4000-8000-000000000002",
    );
    expect(taxUpdate?.city).toBe("Sukabumi");
    expect(taxUpdate?.categoryCluster).toBe("finance-admin");
    expect(taxUpdate?.requiredSkills).not.toContain("Golang");
    expect(taxUpdate?.requiredSkills).toContain("Taxation");

    const supUpdate = plan.metadataUpdates.find(
      (u) => u.id === "00000000-0000-4000-8000-000000000003",
    );
    expect(supUpdate?.experienceLevel).toBe("mid");
  });

  it("planLegacyActiveJobCleanups strips multi-card Glints skill leaks while keeping clean single-card Glints tags", () => {
    const plan = planLegacyActiveJobCleanups([
      {
        id: "00000000-0000-4000-8000-000000000010",
        sourcePortal: "glints",
        sourceUrl: "https://glints.com/id/opportunities/jobs/backend-nodejs/10",
        title: "Back-End Developer (NodeJS)",
        companyName: "PT Mitreka",
        locationRaw: "Jakarta",
        city: "Jakarta",
        workMode: "hybrid",
        employmentType: "contract",
        categoryCluster: "software-it",
        experienceLevel: "fresh_grad",
        salaryMin: 8_000_000,
        salaryMax: 12_000_000,
        salaryCurrency: "IDR",
        requiredSkills: [
          "Power BI",
          "Statistics",
          ".NET",
          "Python",
          "Node.js",
          "SQL",
          "React",
          "PostgreSQL",
        ],
        preferredSkills: [],
        summaryShort: "Old polluted summary.",
        requirementsJson: {
          rawSkills: [
            "Perusahaan PremiumKontrak1–3 tahunMinimal Sarjana (S1)SQL+2",
            "Power BI",
            "Python",
            "Node.js",
          ],
        },
        descriptionRaw:
          "Lowongan Back-End Developer (NodeJS) di PT Mitreka, penempatan Jakarta.\n- Tipe Pekerjaan: Kontrak, Penuh Waktu\n- Pengalaman: 1–3 tahun, 3–5 tahun\n- Keahlian & Kategori: Power BI, Python, Node.js",
      },
      {
        id: "00000000-0000-4000-8000-000000000011",
        sourcePortal: "glints",
        sourceUrl: "https://glints.com/id/opportunities/jobs/devops/11",
        title: "DevOps",
        companyName: "PT Awan",
        locationRaw: "Jakarta Selatan",
        city: "Jakarta",
        workMode: "onsite",
        employmentType: "full_time",
        categoryCluster: "software-it",
        experienceLevel: "junior",
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: "IDR",
        requiredSkills: ["Kubernetes"],
        preferredSkills: [],
        summaryShort: "DevOps role.",
        requirementsJson: {
          rawSkills: ["Penuh Waktu1–3 tahunMinimal Sarjana (S1)Kubernetes+2", "Kubernetes"],
        },
        descriptionRaw:
          "Lowongan DevOps di PT Awan, penempatan Jakarta Selatan.\n- Tipe Pekerjaan: Penuh Waktu\n- Pengalaman: 1–3 tahun\n- Keahlian & Kategori: Penuh Waktu1–3 tahunMinimal Sarjana (S1)Kubernetes+2, Kubernetes",
      },
    ]);

    expect(plan.archiveIds).toEqual([]);
    const leakedFix = plan.metadataUpdates.find(
      (u) => u.id === "00000000-0000-4000-8000-000000000010",
    );
    expect(leakedFix?.requiredSkills).toEqual(["Node.js"]);

    const cleanDevOps = plan.metadataUpdates.find(
      (u) => u.id === "00000000-0000-4000-8000-000000000011",
    );
    expect(cleanDevOps).toBeUndefined();
  });

  it("runScraperPipeline and runHousekeeping call archiveExpiredJobs and include expired count in totalArchived", async () => {
    const archiveExpiredJobs = vi.fn(async () => 4);
    const store = createMockStore({
      archiveExpiredJobs,
    });

    const summary = await runScraperPipeline(
      {
        portals: ["techinasia"],
        limit: 5,
        skipEmbedding: true,
        logger: NOOP_LOGGER,
        requestDelayMs: 0,
      },
      {
        store,
        adapters: {
          techinasia: makeAdapter("techinasia", async () => ({
            portal: "techinasia",
            status: "success",
            jobs: [
              {
                sourcePortal: "techinasia",
                externalId: "tia-exp-1",
                sourceUrl: "https://www.techinasia.com/jobs/test-exp-1",
                title: "Junior Backend Engineer",
                companyName: "Remote Co",
                locationRaw: "Worldwide",
                descriptionRaw: "Build APIs.",
                expiresAt: "2027-03-01T00:00:00.000Z",
              },
            ],
            warnings: [],
          })),
        },
      },
    );

    expect(archiveExpiredJobs).toHaveBeenCalledTimes(1);
    expect(summary.totalArchived).toBe(4);
    const upsertedRecord = (store.upsertJobs as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]?.[0];
    expect(upsertedRecord?.expiresAt).toBeInstanceOf(Date);
    expect(upsertedRecord?.expiresAt?.toISOString()).toBe("2027-03-01T00:00:00.000Z");

    await runHousekeeping({ logger: NOOP_LOGGER }, { store });
    expect(archiveExpiredJobs).toHaveBeenCalledTimes(2);
  });

  it("fetches portals in parallel when concurrency > 1 while serializing embeddings and DB writes", async () => {
    let activeFetches = 0;
    let maxConcurrentFetches = 0;
    let activePersists = 0;
    let maxConcurrentPersists = 0;
    const seenUserAgents: string[] = [];

    const store = createMockStore({
      upsertJobs: vi.fn(async (records) => {
        activePersists += 1;
        maxConcurrentPersists = Math.max(maxConcurrentPersists, activePersists);
        await new Promise((resolve) => setTimeout(resolve, 10));
        activePersists -= 1;
        return { insertedCount: records.length, updatedCount: 0 };
      }),
    });

    const embedFn = vi.fn(async (texts: readonly string[]) => {
      activePersists += 1;
      maxConcurrentPersists = Math.max(maxConcurrentPersists, activePersists);
      await new Promise((resolve) => setTimeout(resolve, 10));
      activePersists -= 1;
      return texts.map(() => makeVector(1));
    });

    const makeConcurrentAdapter = (portal: PortalKey): JobScraperAdapter =>
      makeAdapter(portal, async (opts) => {
        if (opts.userAgent) {
          seenUserAgents.push(opts.userAgent);
        }
        activeFetches += 1;
        maxConcurrentFetches = Math.max(maxConcurrentFetches, activeFetches);
        await new Promise((resolve) => setTimeout(resolve, 25));
        activeFetches -= 1;

        if (portal === "glints") {
          throw new Error("Simulated transient portal failure");
        }

        return {
          portal,
          status: "success",
          jobs: [
            makeRawJob(1, {
              sourcePortal: portal,
              externalId: `${portal}-1`,
              sourceUrl: `https://dealls.com/loker/${portal}-1`,
            }),
          ],
          warnings: [],
        };
      });

    const summary = await runScraperPipeline(
      {
        portals: ["karirhub", "kalibrr", "glints", "dealls"],
        limit: 5,
        concurrency: 4,
        shufflePortals: true,
        staggerStartMs: 0,
        logger: NOOP_LOGGER,
        requestDelayMs: 0,
      },
      {
        store,
        embedFn,
        adapters: {
          karirhub: makeConcurrentAdapter("karirhub"),
          kalibrr: makeConcurrentAdapter("kalibrr"),
          glints: makeConcurrentAdapter("glints"),
          dealls: makeConcurrentAdapter("dealls"),
        },
      },
    );

    expect(maxConcurrentFetches).toBeGreaterThan(1);
    expect(maxConcurrentPersists).toBe(1);
    expect(summary.portals.map((p) => p.portal)).toEqual([
      "karirhub",
      "kalibrr",
      "glints",
      "dealls",
    ]);
    expect(summary.portals.find((p) => p.portal === "glints")?.status).toBe("failed");
    expect(summary.totalInserted).toBe(3);
    expect(seenUserAgents.length).toBe(4);
    for (const ua of seenUserAgents) {
      expect(ua).toContain("Mozilla/5.0");
      expect(ua).not.toContain("LamarInBot");
    }
  });
});
