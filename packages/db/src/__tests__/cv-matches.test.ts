import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMBEDDING_DIMENSIONS } from "../schema/index";

interface CapturedQuery {
  kind: "select" | "insert" | "update" | "delete" | "txExecute";
  projectionKeys?: string[];
  whereSql?: string;
  whereParams?: unknown[];
  joins?: Array<{ type: string; sql: string; params: unknown[] }>;
  values?: unknown;
  set?: Record<string, unknown>;
  conflictTarget?: unknown;
  conflictSet?: Record<string, unknown>;
  returningKeys?: string[];
  limitRequested?: number;
  rawSql?: string;
  rawParams?: unknown[];
}

const mockState = vi.hoisted(() => ({
  selectQueue: [] as Array<Array<Record<string, unknown>>>,
  insertQueue: [] as Array<Array<Record<string, unknown>>>,
  updateQueue: [] as Array<Array<Record<string, unknown>>>,
  deleteQueue: [] as Array<Array<Record<string, unknown>>>,
  txExecuteQueue: [] as unknown[],
  queries: [] as CapturedQuery[],
  txCount: 0,
  checkDbHealthResponse: {
    ok: true,
    pgvectorVersion: "0.8.0",
    supportsIterativeScan: true,
    latencyMs: 2,
  },
}));

const dialect = new PgDialect();

function compileExpr(expr: SQL | undefined): { sql: string; params: unknown[] } {
  if (!expr) {
    return { sql: "", params: [] };
  }
  return dialect.sqlToQuery(expr);
}

vi.mock("../client", () => {
  const makeSelectChain = (projectionKeys: string[], isTx = false) => {
    let whereExpr: SQL | undefined;
    const joins: Array<{ type: string; sql: string; params: unknown[] }> = [];
    let limitRequested = 0;

    const resolveRows = () => {
      const compiled = compileExpr(whereExpr);
      mockState.queries.push({
        kind: "select",
        projectionKeys,
        whereSql: compiled.sql,
        whereParams: compiled.params,
        joins,
        limitRequested,
      });
      return Promise.resolve(mockState.selectQueue.shift() ?? []);
    };

    const chain = {
      from: vi.fn(() => chain),
      innerJoin: vi.fn((_table: unknown, on?: SQL) => {
        const compiled = compileExpr(on);
        joins.push({ type: "inner", sql: compiled.sql, params: compiled.params });
        return chain;
      }),
      leftJoin: vi.fn((_table: unknown, on?: SQL) => {
        const compiled = compileExpr(on);
        joins.push({ type: "left", sql: compiled.sql, params: compiled.params });
        return chain;
      }),
      where: vi.fn((expr?: SQL) => {
        whereExpr = expr;
        return chain;
      }),
      orderBy: vi.fn(() => {
        let limitCalled = false;
        const promise = Promise.resolve().then(() => (limitCalled ? [] : resolveRows()));
        return Object.assign(promise, {
          limit: vi.fn((n: number) => {
            limitCalled = true;
            limitRequested = n;
            return resolveRows();
          }),
        });
      }),
      limit: vi.fn((n: number) => {
        limitRequested = n;
        return resolveRows();
      }),
    };
    void isTx;
    return chain;
  };

  const makeInsertChain = () => {
    let insertedValues: unknown;
    let conflictTarget: unknown;
    let conflictSet: Record<string, unknown> | undefined;
    let returningKeys: string[] = [];

    const executeInsert = () => {
      mockState.queries.push({
        kind: "insert",
        values: insertedValues,
        conflictTarget,
        conflictSet,
        returningKeys,
      });
      return Promise.resolve(mockState.insertQueue.shift() ?? []);
    };

    const chain = {
      values: vi.fn((values: unknown) => {
        insertedValues = values;
        return chain;
      }),
      onConflictDoUpdate: vi.fn((opts: { target: unknown; set: Record<string, unknown> }) => {
        conflictTarget = opts.target;
        conflictSet = opts.set;
        return chain;
      }),
      returning: vi.fn((projection?: Record<string, unknown>) => {
        returningKeys = projection ? Object.keys(projection) : [];
        return executeInsert();
      }),
    };
    return chain;
  };

  const makeUpdateChain = () => {
    let setValues: Record<string, unknown> = {};
    let whereExpr: SQL | undefined;
    let returningKeys: string[] = [];

    const executeUpdate = () => {
      const compiled = compileExpr(whereExpr);
      mockState.queries.push({
        kind: "update",
        set: setValues,
        whereSql: compiled.sql,
        whereParams: compiled.params,
        returningKeys,
      });
      return Promise.resolve(mockState.updateQueue.shift() ?? []);
    };

    const chain = {
      set: vi.fn((values: Record<string, unknown>) => {
        setValues = values;
        return chain;
      }),
      where: vi.fn((expr?: SQL) => {
        whereExpr = expr;
        const promise = Promise.resolve().then(() =>
          returningKeys.length > 0 ? [] : executeUpdate(),
        );
        return Object.assign(promise, {
          returning: vi.fn((projection?: Record<string, unknown>) => {
            returningKeys = projection ? Object.keys(projection) : [];
            return executeUpdate();
          }),
        });
      }),
    };
    return chain;
  };

  const makeDeleteChain = () => {
    let whereExpr: SQL | undefined;
    let returningKeys: string[] = [];
    let hasReturning = false;

    const executeDelete = () => {
      const compiled = compileExpr(whereExpr);
      mockState.queries.push({
        kind: "delete",
        whereSql: compiled.sql,
        whereParams: compiled.params,
        returningKeys,
      });
      return Promise.resolve(mockState.deleteQueue.shift() ?? []);
    };

    const chain = {
      where: vi.fn((expr?: SQL) => {
        whereExpr = expr;
        const promise = Promise.resolve().then(() => (hasReturning ? [] : executeDelete()));
        return Object.assign(promise, {
          returning: vi.fn((projection?: Record<string, unknown>) => {
            hasReturning = true;
            returningKeys = projection ? Object.keys(projection) : [];
            return executeDelete();
          }),
        });
      }),
    };
    return chain;
  };

  const tx = {
    select: vi.fn((projection: Record<string, unknown>) =>
      makeSelectChain(Object.keys(projection), true),
    ),
    insert: vi.fn(() => makeInsertChain()),
    update: vi.fn(() => makeUpdateChain()),
    delete: vi.fn(() => makeDeleteChain()),
    execute: vi.fn(async (query: SQL) => {
      const compiled = compileExpr(query);
      mockState.queries.push({
        kind: "txExecute",
        rawSql: compiled.sql,
        rawParams: compiled.params,
      });
      return mockState.txExecuteQueue.shift() ?? [];
    }),
  };

  const db = {
    select: vi.fn((projection: Record<string, unknown>) =>
      makeSelectChain(Object.keys(projection)),
    ),
    insert: vi.fn(() => makeInsertChain()),
    update: vi.fn(() => makeUpdateChain()),
    delete: vi.fn(() => makeDeleteChain()),
    transaction: vi.fn(async <T>(callback: (txArg: typeof tx) => Promise<T>): Promise<T> => {
      mockState.txCount += 1;
      return callback(tx);
    }),
  };

  return {
    db,
    getDb: vi.fn(() => db),
    checkDbHealth: vi.fn(async () => mockState.checkDbHealthResponse),
  };
});

import {
  type CvProfileRecord,
  deleteAllUserCvData,
  deleteCvProfileForUser,
  findCvBySha256ForUser,
  getActiveCvProfileForUser,
  getCvProfileByIdForUser,
  getCvStoragePathByIdForUser,
  InvalidCvVectorError,
  listUserCvStoragePaths,
  projectCvProfileForClient,
  saveAnalyzedCvProfile,
  saveBuilderCvProfile,
  unlockCvShareForUser,
  updateBuilderCvProfileForUser,
  updateCvParsedProfileForUser,
} from "../repositories/cv";
import {
  batchUpsertJobMatchReviews,
  findTopVectorJobCandidatesForCv,
  getJobMatchReviewForUser,
  getJobVectorSimilarityForCv,
  listSavedMatchesForCv,
  resetMatchesIterativeScanCache,
  saveDeepMatchAdvice,
} from "../repositories/matches";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CV_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID_1 = "33333333-3333-4333-8333-333333333333";
const JOB_ID_2 = "44444444-4444-4444-8444-444444444444";

function makeEmbedding(seed = 1): number[] {
  return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? seed : 0.01));
}

function makeSampleCvRecord(overrides: Partial<CvProfileRecord> = {}): CvProfileRecord {
  const now = new Date("2026-12-03T01:00:00.000Z");
  return {
    id: CV_ID,
    userId: USER_ID,
    label: "CV Utama",
    targetRole: "Backend Engineer",
    targetRoleSource: "user",
    sourceType: "pdf",
    presetKey: null,
    storagePath: "11111111/cv-main.pdf",
    fileName: "cv-main.pdf",
    fileSizeBytes: 120_000,
    fileSha256: "a".repeat(64),
    shareUnlockedAt: null,
    shareChannel: null,
    rawText: "Budi Santoso - Backend Engineer Golang & PostgreSQL",
    parsedJson: {
      target_role_used: "Backend Engineer",
      target_role_source: "user",
      identity: {
        full_name: "Budi Santoso",
        email: "budi@example.com",
        phone: "08123456789",
        location: "Jakarta",
      },
      years_of_experience: 1.5,
      primary_industry: "Technology",
      work_experiences: [
        {
          company: "PT Nusantara",
          role: "Backend Intern",
          industry: "SaaS",
          start_date: "2025-01",
          end_date: "2025-07",
          skills: ["Golang", "PostgreSQL"],
          description: "Membangun REST API.",
        },
      ],
      educations: [
        {
          institution: "Universitas Indonesia",
          degree_major: "S1 Ilmu Komputer",
          start_year: "2021",
          end_year: "2025",
          achievements: "Cumlaude",
        },
      ],
      skills: ["Golang", "PostgreSQL", "Docker"],
      headline: "Junior Backend Engineer",
      summary: "Berpengalaman membangun layanan backend.",
      inferred_level: "junior",
      inferred_clusters: ["software-it"],
      preferred_city: "Jakarta",
    },
    reviewJson: {
      overall_score: 78,
      readiness_label: "Perlu Poles",
      general_review: ["Struktur CV rapi dan mudah dipindai."],
      top_priorities: [
        "TEASER_PRIORITY_1: Tambahkan link GitHub di header kontak",
        "SECRET_PRIORITY_2: Kuantifikasi latency API pada pengalaman kerja",
        "SECRET_PRIORITY_3: Tonjolkan skill Docker di ringkasan profil",
      ],
      sections: {
        profile_contact: {
          score: 82,
          positives: ["Email profesional dan lokasi jelas"],
          improvements: ["Tambahkan tautan portofolio GitHub"],
        },
        work_experience: {
          score: 74,
          positives: ["SECRET_WORK_POS: Menggunakan kata kerja aktif"],
          improvements: [
            "SECRET_WORK_IMP_1: Sertakan angka metrik throughput",
            "SECRET_WORK_IMP_2",
          ],
        },
        education_achievements: {
          score: 80,
          positives: ["SECRET_EDU_POS: IPK dan predikat jelas"],
          improvements: ["SECRET_EDU_IMP: Cantumkan proyek skripsi relevan"],
        },
        skills_target_fit: {
          score: 76,
          positives: ["SECRET_SKILLS_POS: Stack Golang dan PostgreSQL cocok"],
          improvements: ["SECRET_SKILLS_IMP: Tambahkan Redis atau CI/CD"],
        },
      },
      rewrite_suggestions: [
        {
          section: "work_experience",
          before: "SECRET_REWRITE_BEFORE: Membangun REST API.",
          after: "SECRET_REWRITE_AFTER: Merancang 12 endpoint REST API Golang dengan p95 <45ms.",
          rationale: "Lebih terukur bagi recruiter.",
        },
      ],
    },
    embeddingModel: "gemini-embedding-001:768:v1",
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("cv & matches repositories", () => {
  beforeEach(() => {
    mockState.selectQueue = [];
    mockState.insertQueue = [];
    mockState.updateQueue = [];
    mockState.deleteQueue = [];
    mockState.txExecuteQueue = [];
    mockState.queries = [];
    mockState.txCount = 0;
    resetMatchesIterativeScanCache();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("projectCvProfileForClient (Immediate access + sensitive field exclusion)", () => {
    it("excludes embedding, storagePath, and fileSha256 while exposing full 4 sections and rewrites even before sharing", () => {
      const row = makeSampleCvRecord({
        embedding: makeEmbedding(),
        shareUnlockedAt: null,
        shareChannel: null,
      });

      const dto = projectCvProfileForClient(row);

      expect("embedding" in dto).toBe(false);
      expect("storagePath" in dto).toBe(false);
      expect("fileSha256" in dto).toBe(false);
      expect(dto.hasStoredFile).toBe(true);

      const dtoWithoutStorage = projectCvProfileForClient(
        makeSampleCvRecord({ storagePath: null }),
      );
      expect(dtoWithoutStorage.hasStoredFile).toBe(false);

      expect(dto.id).toBe(CV_ID);
      expect(dto.isShareUnlocked).toBe(false);
      expect(dto.shareUnlockedAt).toBeNull();
      expect(dto.rawText).toContain("Backend Engineer");
      expect(dto.overallScore).toBe(78);
      expect(dto.readinessLabel).toBe("Perlu Poles");
      expect(dto.sectionScores).toEqual({
        profile_contact: 82,
        work_experience: 74,
        education_achievements: 80,
        skills_target_fit: 76,
      });
      expect(dto.profileContactSection).toEqual({
        score: 82,
        positives: ["Email profesional dan lokasi jelas"],
        strengths: ["Email profesional dan lokasi jelas"],
        improvements: ["Tambahkan tautan portofolio GitHub"],
      });

      expect(dto.lockedSectionsSummary).toBeNull();
      expect(dto.topPriorities).toHaveLength(3);
      expect(dto.rewrites).toHaveLength(1);
      expect(dto.sections?.work_experience.strengths).toEqual([
        "SECRET_WORK_POS: Menggunakan kata kerja aktif",
      ]);
      expect(dto.sections?.skills_target_fit.improvements).toEqual([
        "SECRET_SKILLS_IMP: Tambahkan Redis atau CI/CD",
      ]);
    });

    it("combines improvements across all 4 sections into topPriorities when reviewJson omits top_priorities", () => {
      const row = makeSampleCvRecord({ shareUnlockedAt: null });
      row.reviewJson = {
        ...row.reviewJson,
        top_priorities: undefined,
        sections: {
          ...row.reviewJson.sections,
          profile_contact: {
            score: 90,
            positives: ["Lengkap"],
            improvements: ["UNLOCKED_CONTACT_IMPROVEMENT"],
          },
        },
      };

      const dto = projectCvProfileForClient(row);
      expect(dto.topPriorities).toContain("UNLOCKED_CONTACT_IMPROVEMENT");
      expect(dto.topPriorities.length).toBeGreaterThan(1);
    });

    it("returns full 4 sections, rewrites, and all topPriorities when shareUnlockedAt is set, while still excluding embedding", () => {
      const unlockedAt = new Date("2026-12-03T02:00:00.000Z");
      const row = makeSampleCvRecord({
        embedding: makeEmbedding(),
        shareUnlockedAt: unlockedAt,
        shareChannel: "linkedin",
      });

      const dto = projectCvProfileForClient(row);

      expect("embedding" in dto).toBe(false);
      expect(dto.isShareUnlocked).toBe(true);
      expect(dto.shareUnlockedAt).toEqual(unlockedAt);
      expect(dto.shareChannel).toBe("linkedin");
      expect(dto.lockedSectionsSummary).toBeNull();
      expect(dto.topPriorities).toHaveLength(3);
      expect(dto.rewrites).toHaveLength(1);
      expect(dto.sections?.work_experience.strengths).toEqual([
        "SECRET_WORK_POS: Menggunakan kata kerja aktif",
      ]);
      expect(dto.sections?.skills_target_fit.improvements).toEqual([
        "SECRET_SKILLS_IMP: Tambahkan Redis atau CI/CD",
      ]);
    });
  });

  describe("CV repository CRUD & deduplication", () => {
    it("getActiveCvProfileForUser excludes embedding column and scopes by userId", async () => {
      mockState.selectQueue.push([makeSampleCvRecord()]);
      const active = await getActiveCvProfileForUser(USER_ID);

      expect(active).not.toBeNull();
      expect(active?.isShareUnlocked).toBe(false);
      const selectCall = mockState.queries.find((q) => q.kind === "select");
      expect(selectCall?.projectionKeys).not.toContain("embedding");
      expect(selectCall?.whereSql).toContain("user_id");
      expect(selectCall?.whereSql).toContain("is_active");
      expect(selectCall?.whereParams).toContain(USER_ID);
    });

    it("getCvProfileByIdForUser and listUserCvStoragePaths scope strictly by userId and omit embedding", async () => {
      mockState.selectQueue.push([makeSampleCvRecord({ isActive: false })]);
      const byId = await getCvProfileByIdForUser(USER_ID, CV_ID);

      expect(byId?.id).toBe(CV_ID);
      expect(byId?.isActive).toBe(false);
      const byIdSelect = mockState.queries[0];
      expect(byIdSelect?.projectionKeys).not.toContain("embedding");
      expect(byIdSelect?.whereParams).toEqual([CV_ID, USER_ID]);

      mockState.selectQueue.push([
        { id: CV_ID, storagePath: `${USER_ID}/cv-main.pdf`, fileName: "cv-main.pdf" },
      ]);
      const storageMeta = await getCvStoragePathByIdForUser(USER_ID, CV_ID);
      expect(storageMeta).toEqual({
        id: CV_ID,
        storagePath: `${USER_ID}/cv-main.pdf`,
        fileName: "cv-main.pdf",
      });
      const storageSelect = mockState.queries[1];
      expect(storageSelect?.projectionKeys).toEqual(["id", "storagePath", "fileName"]);
      expect(storageSelect?.whereParams).toEqual([CV_ID, USER_ID]);

      mockState.selectQueue.push([
        { storagePath: "11111111/a.pdf" },
        { storagePath: "11111111/a.pdf" },
        { storagePath: "11111111/b.pdf" },
      ]);
      const paths = await listUserCvStoragePaths(USER_ID);
      expect(paths).toEqual(["11111111/a.pdf", "11111111/b.pdf"]);
      expect(mockState.queries[2]?.limitRequested).toBe(0);

      const overHundredRows = Array.from({ length: 125 }, (_, i) => ({
        storagePath: `11111111/cv-${i + 1}.pdf`,
      }));
      mockState.selectQueue.push(overHundredRows);
      const allPaths = await listUserCvStoragePaths(USER_ID);
      expect(allPaths).toHaveLength(125);
      expect(allPaths[0]).toBe("11111111/cv-1.pdf");
      expect(allPaths[124]).toBe("11111111/cv-125.pdf");
      expect(mockState.queries[3]?.limitRequested).toBe(0);
    });

    it("findCvBySha256ForUser matches same PDF + same target role, reactivates inactive CV, and rejects mismatched target role", async () => {
      const sha = "b".repeat(64);
      mockState.selectQueue.push([
        makeSampleCvRecord({ fileSha256: sha, targetRole: "Backend Engineer" }),
      ]);

      const hit = await findCvBySha256ForUser(USER_ID, sha, " backend engineer ");
      expect(hit?.id).toBe(CV_ID);
      expect(mockState.txCount).toBe(0);

      // Inactive SHA-256 cache hit reactivates inside transaction cleanly
      mockState.selectQueue.push([
        makeSampleCvRecord({ fileSha256: sha, targetRole: "Backend Engineer", isActive: false }),
      ]);
      mockState.updateQueue.push(
        [],
        [makeSampleCvRecord({ fileSha256: sha, targetRole: "Backend Engineer", isActive: true })],
      );

      const reactivatedHit = await findCvBySha256ForUser(USER_ID, sha, "backend engineer");
      expect(reactivatedHit?.id).toBe(CV_ID);
      expect(reactivatedHit?.isActive).toBe(true);
      expect(mockState.txCount).toBe(1);
      const updateQueries = mockState.queries.filter((q) => q.kind === "update");
      expect(updateQueries).toHaveLength(2);
      expect(updateQueries[0]?.set?.isActive).toBe(false);
      expect(updateQueries[1]?.set?.isActive).toBe(true);

      mockState.selectQueue.push([
        makeSampleCvRecord({
          fileSha256: sha,
          targetRole: "Backend Engineer",
          targetRoleSource: "user",
        }),
      ]);
      const miss = await findCvBySha256ForUser(USER_ID, sha, "Data Analyst");
      expect(miss).toBeNull();
    });

    it("saveAnalyzedCvProfile validates & L2-normalizes 768-dim vector inside a transaction", async () => {
      await expect(
        saveAnalyzedCvProfile({
          userId: USER_ID,
          rawText: "CV",
          parsedJson: { skills: [] },
          reviewJson: makeSampleCvRecord().reviewJson,
          embedding: [0.1, 0.2],
        }),
      ).rejects.toThrow(InvalidCvVectorError);

      await expect(
        saveAnalyzedCvProfile({
          userId: USER_ID,
          rawText: "CV",
          parsedJson: { skills: [] },
          reviewJson: makeSampleCvRecord().reviewJson,
          embedding: new Array<number>(EMBEDDING_DIMENSIONS).fill(0),
        }),
      ).rejects.toThrow(InvalidCvVectorError);

      mockState.insertQueue.push([makeSampleCvRecord()]);

      const rawVec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
      rawVec[0] = 3;
      rawVec[1] = 4;

      const saved = await saveAnalyzedCvProfile({
        userId: USER_ID,
        targetRole: "Backend Engineer\u0000",
        fileSha256: `${"ABCDEF".repeat(10)}abcd`,
        storagePath: "11111111/cv.pdf",
        rawText: "CV\u0000 text",
        parsedJson: {
          target_role_used: "Backend\u0000 Engineer",
          skills: ["Golang\u0000"],
        },
        reviewJson: makeSampleCvRecord().reviewJson,
        embedding: rawVec,
      });

      expect(mockState.txCount).toBe(1);
      expect(saved.isShareUnlocked).toBe(false);
      const insertedRow = mockState.queries.find((q) => q.kind === "insert")?.values as
        | {
            sourceType?: string;
            presetKey?: string | null;
            targetRole?: string | null;
            rawText?: string;
            parsedJson?: { target_role_used?: string | null; skills?: string[] };
          }
        | undefined;
      expect(insertedRow?.sourceType).toBe("pdf");
      expect(insertedRow?.presetKey).toBeNull();
      expect(insertedRow?.targetRole).toBe("Backend Engineer");
      expect(insertedRow?.rawText).toBe("CV text");
      expect(insertedRow?.parsedJson?.target_role_used).toBe("Backend Engineer");
      expect(insertedRow?.parsedJson?.skills).toEqual(["Golang"]);

      await expect(
        saveAnalyzedCvProfile({
          userId: USER_ID,
          sourceType: "preset" as "pdf",
          rawText: "Preset CV text",
          parsedJson: { skills: [] },
          reviewJson: makeSampleCvRecord().reviewJson,
          embedding: rawVec,
        }),
      ).rejects.toThrow("Only PDF CV sourceType is supported");

      const updateCall = mockState.queries.find((q) => q.kind === "update");
      expect(updateCall?.set?.isActive).toBe(false);
      expect(updateCall?.whereParams).toContain(USER_ID);

      const insertCall = mockState.queries.find((q) => q.kind === "insert");
      const inserted = insertCall?.values as Record<string, unknown>;
      const storedVec = inserted.embedding as number[];
      expect(storedVec).toHaveLength(EMBEDDING_DIMENSIONS);
      expect(storedVec[0]).toBeCloseTo(0.6, 5);
      expect(storedVec[1]).toBeCloseTo(0.8, 5);
      expect(insertCall?.returningKeys).not.toContain("embedding");
    });

    it("updateCvParsedProfileForUser scopes by userId and invalidates stale job_match_reviews in transaction", async () => {
      mockState.updateQueue.push([makeSampleCvRecord({ targetRole: "Platform Engineer" })]);

      const updated = await updateCvParsedProfileForUser({
        userId: USER_ID,
        cvId: CV_ID,
        parsedProfile: { skills: ["Golang", "Kubernetes"] },
        targetRole: "Platform Engineer",
        embedding: makeEmbedding(2),
      });

      expect(mockState.txCount).toBe(1);
      expect(updated?.targetRole).toBe("Platform Engineer");

      const updateCall = mockState.queries.find((q) => q.kind === "update");
      expect(updateCall?.whereParams).toEqual([CV_ID, USER_ID]);

      const deleteCall = mockState.queries.find((q) => q.kind === "delete");
      expect(deleteCall?.whereSql).toContain("cv_profile_id");
      expect(deleteCall?.whereParams).toEqual([CV_ID, USER_ID]);
    });

    it("saveBuilderCvProfile and updateBuilderCvProfileForUser store sourceType=builder, project builderJson, and selectively invalidate matches", async () => {
      const sampleBuilderDoc = {
        version: 1 as const,
        language: "id" as const,
        templateKey: "fresh-grad-project" as const,
        density: "comfortable" as const,
        targetRole: "Backend Engineer",
        sectionOrder: ["summary", "education", "experience", "projects", "skills"] as const,
        identity: {
          fullName: "Budi Santoso",
          email: "budi@example.com",
          phone: "08123456789",
          city: "Jakarta",
        },
        summary: {
          text: "Lulusan Informatika dengan fokus API Golang dan PostgreSQL.",
          provenance: "ai_grounded" as const,
          visible: true,
        },
        experiences: [],
        projects: [],
        educations: [],
        certifications: [],
        skills: {
          technical: ["Golang", "PostgreSQL"],
          tools: ["Docker"],
          softOrDomain: [],
          languages: ["Indonesia"],
          suggestedFromAi: [],
        },
        lastAiGeneratedAt: "2026-12-12T00:00:00.000Z",
      };

      mockState.insertQueue.push([
        makeSampleCvRecord({
          sourceType: "builder",
          storagePath: null,
          fileName: null,
          fileSizeBytes: null,
          fileSha256: null,
          builderJson: {
            ...sampleBuilderDoc,
            sectionOrder: [...sampleBuilderDoc.sectionOrder],
          },
        }),
      ]);

      const rawVec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
      rawVec[0] = 3;
      rawVec[1] = 4;

      const created = await saveBuilderCvProfile({
        userId: USER_ID,
        targetRole: "Backend Engineer",
        targetRoleSource: "user",
        rawText: "Budi Santoso Backend Engineer",
        parsedJson: { skills: ["Golang", "PostgreSQL"] },
        reviewJson: makeSampleCvRecord().reviewJson,
        builderJson: {
          ...sampleBuilderDoc,
          sectionOrder: [...sampleBuilderDoc.sectionOrder],
        },
        embedding: rawVec,
      });

      expect(created.sourceType).toBe("builder");
      expect(created.hasStoredFile).toBe(false);
      expect(created.builderJson?.templateKey).toBe("fresh-grad-project");

      // Update template only without embedding or match invalidation
      mockState.queries.length = 0;
      mockState.updateQueue.push([
        makeSampleCvRecord({
          sourceType: "builder",
          storagePath: null,
          builderJson: {
            ...sampleBuilderDoc,
            templateKey: "modern-minimal",
            sectionOrder: [...sampleBuilderDoc.sectionOrder],
          },
        }),
      ]);

      const templateUpdated = await updateBuilderCvProfileForUser({
        userId: USER_ID,
        cvId: CV_ID,
        targetRole: "Backend Engineer",
        targetRoleSource: "user",
        rawText: "Budi Santoso Backend Engineer",
        parsedJson: { skills: ["Golang", "PostgreSQL"] },
        reviewJson: makeSampleCvRecord().reviewJson,
        builderJson: {
          ...sampleBuilderDoc,
          templateKey: "modern-minimal",
          sectionOrder: [...sampleBuilderDoc.sectionOrder],
        },
        invalidateMatches: false,
      });

      expect(templateUpdated?.builderJson?.templateKey).toBe("modern-minimal");
      expect(mockState.queries.some((q) => q.kind === "delete")).toBe(false);
    });

    it("unlockCvShareForUser atomically sets shareUnlockedAt and returns full unlocked DTO", async () => {
      mockState.updateQueue.push([
        makeSampleCvRecord({
          shareUnlockedAt: new Date("2026-12-03T02:15:00.000Z"),
          shareChannel: "png_download",
        }),
      ]);

      const unlocked = await unlockCvShareForUser({
        userId: USER_ID,
        cvId: CV_ID,
        channel: "png_download",
      });

      expect(unlocked?.isShareUnlocked).toBe(true);
      expect(unlocked?.sections).not.toBeNull();
      expect(unlocked?.rewrites).toHaveLength(1);
      const updateCall = mockState.queries.find((q) => q.kind === "update");
      expect(updateCall?.whereParams).toEqual([CV_ID, USER_ID]);
    });

    it("deleteCvProfileForUser and deleteAllUserCvData scope by userId and collect storage paths", async () => {
      mockState.deleteQueue.push([{ id: CV_ID, storagePath: "11111111/cv-1.pdf" }]);
      const deletedOne = await deleteCvProfileForUser({ userId: USER_ID, cvId: CV_ID });
      expect(deletedOne).toEqual({ id: CV_ID, storagePath: "11111111/cv-1.pdf" });

      mockState.deleteQueue.push([
        { id: CV_ID, storagePath: "11111111/cv-1.pdf" },
        { id: "99999999-9999-4999-8999-999999999999", storagePath: null },
      ]);
      mockState.deleteQueue.push([]);

      const wiped = await deleteAllUserCvData(USER_ID);
      expect(wiped).toEqual({
        deletedCvCount: 2,
        deletedStoragePaths: ["11111111/cv-1.pdf"],
      });

      const bulkDeletedRows = Array.from({ length: 115 }, (_, i) => ({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        storagePath: `11111111/bulk-${i + 1}.pdf`,
      }));
      mockState.deleteQueue.push(bulkDeletedRows);
      mockState.deleteQueue.push([]);

      const bulkWiped = await deleteAllUserCvData(USER_ID);
      expect(bulkWiped.deletedCvCount).toBe(115);
      expect(bulkWiped.deletedStoragePaths).toHaveLength(115);
      expect(bulkWiped.deletedStoragePaths[114]).toBe("11111111/bulk-115.pdf");
    });
  });

  describe("matches repository (HNSW Top-60, batch upsert, deep advice cache)", () => {
    it("allows vector candidate lookup immediately when CV exists for user even if shareUnlockedAt is null", async () => {
      mockState.selectQueue.push(
        [
          {
            id: CV_ID,
            targetRole: "Backend Engineer",
            targetRoleSource: "user",
            parsedJson: { skills: ["Golang"] },
            shareUnlockedAt: null,
            embeddingModel: "gemini-embedding-001:768:v1",
          },
        ],
        [
          {
            embedding: makeEmbedding(),
          },
        ],
      );
      mockState.txExecuteQueue.push([], [], [], []);

      const result = await findTopVectorJobCandidatesForCv({
        cvId: CV_ID,
        userId: USER_ID,
        supportsIterativeScan: true,
      });

      expect(result.locked).toBe(false);
      expect(result.cvFound).toBe(true);
      expect(result.cv?.id).toBe(CV_ID);
      expect(result.cv?.shareUnlockedAt).toBeNull();
    });

    it("runs HNSW iterative_scan + max_scan_tuples=20000 + ef_search=100 (and ef_search=200 fallback on < 0.8.0) and filters embedding_model", async () => {
      const now = new Date("2026-12-03T01:00:00.000Z");
      mockState.selectQueue.push(
        [
          {
            id: CV_ID,
            targetRole: "Backend Engineer",
            targetRoleSource: "user",
            parsedJson: { skills: ["Golang"] },
            shareUnlockedAt: now,
            embeddingModel: "gemini-embedding-001:768:v1",
          },
        ],
        [
          {
            embedding: makeEmbedding(),
          },
        ],
      );

      // SET LOCAL iterative_scan, max_scan_tuples, ef_search=100, vector query (0 rows), fallback query (1 row)
      mockState.txExecuteQueue.push(
        [],
        [],
        [],
        [],
        [
          {
            id: JOB_ID_1,
            sourcePortal: "glints",
            sourceUrl: "https://glints.com/jobs/1",
            title: "Backend Engineer",
            companyName: "PT Awan",
            companyLogoUrl: null,
            locationRaw: "Jakarta",
            city: "Jakarta",
            workMode: "remote",
            employmentType: "full_time",
            categoryCluster: "software-it",
            experienceLevel: "junior",
            salaryMin: 8000000,
            salaryMax: 12000000,
            salaryCurrency: "IDR",
            summaryShort: "Ringkasan",
            requiredSkills: ["Golang"],
            preferredSkills: ["Docker"],
            isFeatured: true,
            status: "active",
            postedAt: now,
            lastSeenAt: now,
            vectorDistance: null,
          },
        ],
      );

      const result = await findTopVectorJobCandidatesForCv({
        cvId: CV_ID,
        userId: USER_ID,
        limit: 60,
        supportsIterativeScan: true,
      });

      expect(result.locked).toBe(false);
      expect(result.usedVectorSearch).toBe(false);
      expect(result.cv).not.toBeNull();
      expect("embedding" in (result.cv ?? {})).toBe(false);
      expect(result.candidates).toHaveLength(1);
      expect(result.candidates[0]?.vectorDistance).toBeNull();

      const txExecs = mockState.queries.filter((q) => q.kind === "txExecute");
      expect(txExecs[0]?.rawSql).toContain("SET LOCAL hnsw.iterative_scan = relaxed_order");
      expect(txExecs[1]?.rawSql).toContain("SET LOCAL hnsw.max_scan_tuples = 20000");
      expect(txExecs[2]?.rawSql).toContain("SET LOCAL hnsw.ef_search = 100");
      expect(txExecs[3]?.rawSql).toContain("<=>");
      expect(txExecs[3]?.rawSql).toContain("j.embedding_model =");
      expect(txExecs[3]?.rawParams).toContain("gemini-embedding-001:768:v1");
      expect(txExecs[3]?.rawSql).not.toContain("description_raw");
      expect(txExecs[3]?.rawSql).not.toContain("j.embedding AS");

      // Also verify < 0.8.0 fallback sets ef_search=200 without iterative_scan
      mockState.queries = [];
      mockState.selectQueue.push(
        [
          {
            id: CV_ID,
            targetRole: "Backend Engineer",
            targetRoleSource: "user",
            parsedJson: { skills: ["Golang"] },
            shareUnlockedAt: now,
            embeddingModel: "gemini-embedding-001:768:v1",
          },
        ],
        [
          {
            embedding: makeEmbedding(),
          },
        ],
      );
      mockState.txExecuteQueue.push([], [], []);

      await findTopVectorJobCandidatesForCv({
        cvId: CV_ID,
        userId: USER_ID,
        limit: 60,
        supportsIterativeScan: false,
      });

      const legacyTxExecs = mockState.queries.filter((q) => q.kind === "txExecute");
      expect(legacyTxExecs[0]?.rawSql).toContain("SET LOCAL hnsw.ef_search = 200");
      expect(legacyTxExecs.some((q) => q.rawSql?.includes("hnsw.iterative_scan"))).toBe(false);
    });

    it("returns usedVectorSearch=true with vectorDistance when HNSW candidates exist", async () => {
      const now = new Date("2026-12-03T01:00:00.000Z");
      mockState.selectQueue.push(
        [
          {
            id: CV_ID,
            targetRole: "Backend Engineer",
            targetRoleSource: "user",
            parsedJson: { skills: ["Golang"] },
            shareUnlockedAt: now,
            embeddingModel: "gemini-embedding-001:768:v1",
          },
        ],
        [
          {
            embedding: makeEmbedding(),
          },
        ],
      );

      mockState.txExecuteQueue.push(
        [],
        [],
        [],
        [
          {
            id: JOB_ID_1,
            sourcePortal: "glints",
            sourceUrl: "https://glints.com/jobs/1",
            title: "Backend Engineer",
            companyName: "PT Awan",
            companyLogoUrl: null,
            locationRaw: "Jakarta",
            city: "Jakarta",
            workMode: "remote",
            employmentType: "full_time",
            categoryCluster: "software-it",
            experienceLevel: "junior",
            salaryMin: 8000000,
            salaryMax: 12000000,
            salaryCurrency: "IDR",
            summaryShort: "Ringkasan",
            requiredSkills: ["Golang"],
            preferredSkills: ["Docker"],
            isFeatured: true,
            status: "active",
            postedAt: now,
            lastSeenAt: now,
            vectorDistance: 0.14,
          },
        ],
      );

      const result = await findTopVectorJobCandidatesForCv({
        cvId: CV_ID,
        userId: USER_ID,
        supportsIterativeScan: true,
      });

      expect(result.usedVectorSearch).toBe(true);
      expect(result.candidates).toHaveLength(1);
      expect(result.candidates[0]?.vectorDistance).toBeCloseTo(0.14, 5);
    });

    it("getJobVectorSimilarityForCv computes bounded cosine similarity scoped by userId & cvProfileId", async () => {
      mockState.selectQueue.push([{ similarity: 0.842 }]);
      const similarity = await getJobVectorSimilarityForCv({
        userId: USER_ID,
        cvProfileId: CV_ID,
        jobId: JOB_ID_1,
      });
      expect(similarity).toBeCloseTo(0.842, 4);
      const selectCall = mockState.queries[0];
      expect(selectCall?.whereParams).toContain(USER_ID);
      expect(selectCall?.whereParams).toContain(CV_ID);
      expect(selectCall?.joins?.[0]?.params).toContain(JOB_ID_1);

      mockState.selectQueue.push([{ similarity: null }]);
      const missingSim = await getJobVectorSimilarityForCv({
        userId: USER_ID,
        cvProfileId: CV_ID,
        jobId: JOB_ID_2,
      });
      expect(missingSim).toBeNull();
    });

    it("executes 1 single multi-row batch upsert in batchUpsertJobMatchReviews and preserves deep_advice_json", async () => {
      mockState.insertQueue.push([
        {
          id: "55555555-5555-4555-8555-555555555555",
          userId: USER_ID,
          cvProfileId: CV_ID,
          jobId: JOB_ID_1,
          overallScore: 88,
          vectorScore: 85,
          skillScore: 92,
          fitScore: 90,
          matchedSkills: ["Golang"],
          missingSkills: ["Kubernetes"],
          deepAdviceJson: {
            why_fit: ["Cached advice"],
            biggest_gap: "Kubernetes",
            cv_highlights: ["Golang API"],
            interview_questions: ["Explain goroutines"],
          },
          createdAt: new Date("2026-12-03T01:00:00.000Z"),
        },
      ]);

      const saved = await batchUpsertJobMatchReviews([
        {
          userId: USER_ID,
          cvProfileId: CV_ID,
          jobId: JOB_ID_1,
          overallScore: 88.4,
          vectorScore: 85,
          skillScore: 92,
          fitScore: 90,
          matchedSkills: ["Golang"],
          missingSkills: ["Kubernetes"],
        },
        {
          userId: USER_ID,
          cvProfileId: CV_ID,
          jobId: JOB_ID_2,
          overallScore: 105,
          vectorScore: 75,
          skillScore: 80,
          fitScore: 70,
          matchedSkills: ["PostgreSQL"],
          missingSkills: ["Redis"],
        },
      ]);

      expect(saved).toHaveLength(1);
      const insertCalls = mockState.queries.filter((q) => q.kind === "insert");
      expect(insertCalls).toHaveLength(1);

      const batchValues = insertCalls[0]?.values as Array<Record<string, unknown>>;
      expect(batchValues).toHaveLength(2);
      expect(batchValues[0]?.overallScore).toBe(88);
      expect(batchValues[1]?.overallScore).toBe(100);

      const conflictSet = insertCalls[0]?.conflictSet ?? {};
      expect(Object.keys(conflictSet)).not.toContain("deepAdviceJson");
      expect(Object.keys(conflictSet)).not.toContain("updatedAt");
      expect(Object.keys(conflictSet)).toEqual([
        "overallScore",
        "vectorScore",
        "skillScore",
        "fitScore",
        "matchedSkills",
        "missingSkills",
      ]);
    });

    it("scopes listSavedMatchesForCv, getJobMatchReviewForUser, and saveDeepMatchAdvice by userId & cvProfileId", async () => {
      mockState.selectQueue.push([]);
      await listSavedMatchesForCv({ userId: USER_ID, cvId: CV_ID, cluster: "software-it" });

      const matchListQuery = mockState.queries[0];
      expect(matchListQuery?.joins?.[0]?.sql).toContain("user_id");
      expect(matchListQuery?.joins?.[0]?.params).toContain(USER_ID);
      expect(matchListQuery?.projectionKeys).not.toContain("embedding");
      expect(matchListQuery?.projectionKeys).not.toContain("descriptionRaw");

      const cachedAdvice = {
        why_fit: ["Cocok untuk backend Golang"],
        biggest_gap: "Belum ada Kubernetes",
        cv_highlights: ["REST API latency <45ms"],
        interview_questions: ["Bagaimana menangani concurrency di Go?"],
      };
      mockState.selectQueue.push([
        {
          id: "66666666-6666-4666-8666-666666666666",
          userId: USER_ID,
          cvProfileId: CV_ID,
          jobId: JOB_ID_1,
          overallScore: 88,
          vectorScore: 85,
          skillScore: 92,
          fitScore: 90,
          matchedSkills: ["Golang"],
          missingSkills: ["Kubernetes"],
          deepAdviceJson: cachedAdvice,
          createdAt: new Date("2026-12-03T01:00:00.000Z"),
        },
      ]);

      const fetched = await getJobMatchReviewForUser({
        userId: USER_ID,
        cvId: CV_ID,
        jobId: JOB_ID_1,
      });
      expect(fetched?.deepAdviceJson).toEqual(cachedAdvice);

      mockState.updateQueue.push([
        {
          id: "66666666-6666-4666-8666-666666666666",
          userId: USER_ID,
          cvProfileId: CV_ID,
          jobId: JOB_ID_1,
          overallScore: 88,
          vectorScore: 85,
          skillScore: 92,
          fitScore: 90,
          matchedSkills: ["Golang"],
          missingSkills: ["Kubernetes"],
          deepAdviceJson: cachedAdvice,
          createdAt: new Date("2026-12-03T01:00:00.000Z"),
        },
      ]);

      const updated = await saveDeepMatchAdvice({
        userId: USER_ID,
        cvId: CV_ID,
        jobId: JOB_ID_1,
        advice: cachedAdvice,
      });
      expect(updated?.deepAdviceJson).toEqual(cachedAdvice);
      const updateCall = mockState.queries.find((q) => q.kind === "update");
      expect(updateCall?.whereSql).toContain("user_id =");
      expect(updateCall?.whereParams).toContain(USER_ID);
    });
  });
});
