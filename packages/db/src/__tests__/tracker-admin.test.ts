import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  adminFeedbackCursorSchema,
  adminJobsCursorSchema,
  decodeCursorOrThrow,
  InvalidCursorError,
  scrapeRunsCursorSchema,
  trackerCursorSchema,
} from "../pagination/cursor";
import { SCRAPE_RUN_SUMMARY_COLUMNS } from "../projections/index";

interface CapturedSelectCall {
  projectionKeys: string[];
  whereSql: string;
  whereParams: unknown[];
  joins: Array<{ type: string; sql: string; params: unknown[] }>;
  limitRequested: number;
}

const mockState = vi.hoisted(() => ({
  selectQueue: [] as Array<Array<Record<string, unknown>>>,
  selectCalls: [] as CapturedSelectCall[],
  insertValues: [] as unknown[],
  insertConflictSets: [] as Array<Record<string, unknown> | undefined>,
  insertQueue: [] as Array<Array<Record<string, unknown>>>,
  updateCalls: [] as Array<{
    set: Record<string, unknown>;
    whereSql: string;
    whereParams: unknown[];
  }>,
  updateQueue: [] as Array<Array<Record<string, unknown>>>,
  deleteCalls: [] as Array<{ whereSql: string; whereParams: unknown[] }>,
  deleteQueue: [] as Array<Array<Record<string, unknown>>>,
  pgQueries: [] as Array<{ sql: string; values: unknown[] }>,
  pgResponses: [] as unknown[][],
}));

const dialect = new PgDialect();

function compileExpr(expr: SQL | undefined): { sql: string; params: unknown[] } {
  if (!expr) {
    return { sql: "", params: [] };
  }
  return dialect.sqlToQuery(expr);
}

vi.mock("../client", () => {
  const makeSelectChain = (projectionKeys: string[]) => {
    let whereExpr: SQL | undefined;
    const joins: Array<{ type: string; sql: string; params: unknown[] }> = [];
    let limitRequested = 0;

    const resolveRows = () => {
      const compiled = compileExpr(whereExpr);
      mockState.selectCalls.push({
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
      orderBy: vi.fn(() => chain),
      limit: vi.fn((n: number) => {
        limitRequested = n;
        return resolveRows();
      }),
    };
    return chain;
  };

  const db = {
    select: vi.fn((projection: Record<string, unknown>) =>
      makeSelectChain(Object.keys(projection)),
    ),
    insert: vi.fn(() => {
      let conflictSet: Record<string, unknown> | undefined;
      const chain = {
        values: vi.fn((values: unknown) => {
          mockState.insertValues.push(values);
          return chain;
        }),
        onConflictDoUpdate: vi.fn((opts: { set: Record<string, unknown> }) => {
          conflictSet = opts.set;
          mockState.insertConflictSets.push(conflictSet);
          return chain;
        }),
        returning: vi.fn(async () => mockState.insertQueue.shift() ?? []),
      };
      return chain;
    }),
    update: vi.fn(() => {
      let setValues: Record<string, unknown> = {};
      const chain = {
        set: vi.fn((values: Record<string, unknown>) => {
          setValues = values;
          return chain;
        }),
        where: vi.fn((expr?: SQL) => {
          const compiled = compileExpr(expr);
          mockState.updateCalls.push({
            set: setValues,
            whereSql: compiled.sql,
            whereParams: compiled.params,
          });
          return {
            returning: vi.fn(async () => mockState.updateQueue.shift() ?? []),
          };
        }),
      };
      return chain;
    }),
    delete: vi.fn(() => ({
      where: vi.fn((expr?: SQL) => {
        const compiled = compileExpr(expr);
        mockState.deleteCalls.push({
          whereSql: compiled.sql,
          whereParams: compiled.params,
        });
        return {
          returning: vi.fn(async () => mockState.deleteQueue.shift() ?? []),
        };
      }),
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
  getAdminFeedbackSummary,
  listAdminFeedback,
  listAdminJobsForCuration,
  listAdminScrapeRuns,
  updateAdminJobCuration,
} from "../repositories/admin";
import {
  DEFAULT_TRACKER_PAGE_SIZE,
  deleteSavedApplicationForUser,
  listCoverLettersForJob,
  listSavedApplicationsForUser,
  saveCoverLetterForUser,
  updateSavedApplicationForUser,
  upsertSavedApplication,
} from "../repositories/tracker";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const JOB_ID = "22222222-2222-4222-8222-222222222222";
const APP_ID = "33333333-3333-4333-8333-333333333333";
const CV_ID = "44444444-4444-4444-8444-444444444444";

describe("tracker & admin repositories", () => {
  beforeEach(() => {
    mockState.selectQueue = [];
    mockState.selectCalls = [];
    mockState.insertValues = [];
    mockState.insertConflictSets = [];
    mockState.insertQueue = [];
    mockState.updateCalls = [];
    mockState.updateQueue = [];
    mockState.deleteCalls = [];
    mockState.deleteQueue = [];
    mockState.pgQueries = [];
    mockState.pgResponses = [];
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("tracker repository (single-query Kanban & ownership)", () => {
    it("executes strictly 1 SQL CTE query in listSavedApplicationsForUser with statusCounts and trimmed heavy fields", async () => {
      const t1 = "2026-12-03T01:00:00.123456Z";
      const t2 = "2026-12-03T00:30:00.000000Z";

      expect(DEFAULT_TRACKER_PAGE_SIZE).toBe(60);

      mockState.pgResponses.push([
        {
          totalAll: 7,
          countSaved: 2,
          countApplied: 3,
          countInterview: 1,
          countOffer: 1,
          countRejected: 0,
          itemsJson: [
            {
              id: APP_ID,
              userId: USER_ID,
              jobId: JOB_ID,
              status: "applied",
              notes: "Sudah kirim CV",
              appliedAt: t1,
              createdAt: t2,
              updatedAt: t1,
              jobTitle: "Backend Engineer",
              companyName: "PT Nusantara",
              companyLogoUrl: null,
              sourcePortal: "glints",
              sourceUrl: "https://glints.com/jobs/1",
              locationRaw: "Jakarta",
              city: "Jakarta",
              workMode: "remote",
              employmentType: "full_time",
              categoryCluster: "software-it",
              jobStatus: "active",
              matchOverallScore: 89,
              hasCoverLetter: true,
              updatedAtExact: t1,
            },
            {
              id: "55555555-5555-4555-8555-555555555555",
              userId: USER_ID,
              jobId: "66666666-6666-4666-8666-666666666666",
              status: "saved",
              notes: "",
              appliedAt: null,
              createdAt: t2,
              updatedAt: t2,
              jobTitle: "Frontend Engineer",
              companyName: "PT Karya",
              companyLogoUrl: null,
              sourcePortal: "dealls",
              sourceUrl: "https://dealls.com/jobs/2",
              locationRaw: "Bandung",
              city: "Bandung",
              workMode: "hybrid",
              employmentType: "full_time",
              categoryCluster: "software-it",
              jobStatus: "active",
              matchOverallScore: null,
              hasCoverLetter: false,
              updatedAtExact: t2,
            },
          ],
        },
      ]);

      const result = await listSavedApplicationsForUser({
        userId: USER_ID,
        status: "applied",
        limit: 1,
      });

      expect(mockState.pgQueries).toHaveLength(1);
      expect(mockState.selectCalls).toHaveLength(0);

      const query = mockState.pgQueries[0];
      expect(query?.values).toEqual([USER_ID, "applied", "applied", null, null, null, 2]);
      expect(query?.sql).toContain("WITH user_apps");
      expect(query?.sql).toContain("count(*)");
      expect(query?.sql).not.toContain("embedding");
      expect(query?.sql).not.toContain("description_raw");
      expect(query?.sql).not.toContain("requirements_json");
      expect(query?.sql).not.toContain("summary_short");
      expect(query?.sql).not.toContain("required_skills");
      expect(query?.sql).not.toContain("preferred_skills");
      expect(query?.sql).not.toContain("salary_min");
      expect(query?.sql).not.toContain("posted_at");
      expect(query?.sql).not.toContain("last_seen_at");

      expect(result.hasNextPage).toBe(true);
      expect(result.items).toHaveLength(1);
      expect(result.statusCounts).toEqual({
        saved: 2,
        applied: 3,
        interview: 1,
        offer: 1,
        rejected: 0,
      });
      expect(result.totalAll).toBe(7);
      expect(result.items[0]?.matchOverallScore).toBe(89);
      expect(result.items[0]?.hasCoverLetter).toBe(true);
      expect(result.items[0]?.updatedAt).toBeInstanceOf(Date);
      expect("updatedAtExact" in (result.items[0] ?? {})).toBe(false);
      expect("summaryShort" in (result.items[0] ?? {})).toBe(false);
      expect("salaryMin" in (result.items[0] ?? {})).toBe(false);

      expect(result.nextCursor).not.toBeNull();
      const decoded = decodeCursorOrThrow(result.nextCursor ?? "", trackerCursorSchema);
      expect(decoded).toEqual({
        updatedAt: t1,
        id: APP_ID,
      });
    });

    it("returns empty statusCounts for invalid userId and preserves statusCounts when filtered page is empty", async () => {
      const invalidResult = await listSavedApplicationsForUser({ userId: "invalid-uuid" });
      expect(invalidResult).toEqual({
        items: [],
        nextCursor: null,
        hasNextPage: false,
        statusCounts: { saved: 0, applied: 0, interview: 0, offer: 0, rejected: 0 },
        totalAll: 0,
      });
      expect(mockState.pgQueries).toHaveLength(0);

      mockState.pgResponses.push([
        {
          totalAll: 4,
          countSaved: 3,
          countApplied: 1,
          countInterview: 0,
          countOffer: 0,
          countRejected: 0,
          itemsJson: [],
        },
      ]);
      const emptyOfferPage = await listSavedApplicationsForUser({
        userId: USER_ID,
        status: "offer",
      });
      expect(mockState.pgQueries).toHaveLength(1);
      expect(emptyOfferPage.items).toEqual([]);
      expect(emptyOfferPage.hasNextPage).toBe(false);
      expect(emptyOfferPage.nextCursor).toBeNull();
      expect(emptyOfferPage.totalAll).toBe(4);
      expect(emptyOfferPage.statusCounts).toEqual({
        saved: 3,
        applied: 1,
        interview: 0,
        offer: 0,
        rejected: 0,
      });
    });

    it("rejects invalid tracker cursor, prevents duplicate status downgrade, and sets appliedAt for applied/interview/offer", async () => {
      await expect(
        listSavedApplicationsForUser({ userId: USER_ID, cursor: "bad-cursor" }),
      ).rejects.toThrow(InvalidCursorError);

      const now = new Date("2026-12-03T01:30:00.000Z");

      // Duplicate save with status="saved" and undefined notes must preserve advanced status and notes
      mockState.insertQueue.push([
        {
          id: APP_ID,
          userId: USER_ID,
          jobId: JOB_ID,
          status: "interview",
          notes: "Catatan wawancara tetap aman",
          appliedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      const duplicateSave = await upsertSavedApplication({
        userId: USER_ID,
        jobId: JOB_ID,
        status: "saved",
      });
      expect(duplicateSave.status).toBe("interview");
      expect(duplicateSave.notes).toBe("Catatan wawancara tetap aman");
      expect(mockState.insertConflictSets[0]?.notes).toBeUndefined();
      expect(mockState.insertConflictSets[0]?.appliedAt).toBeUndefined();
      const statusConflictSql = compileExpr(
        mockState.insertConflictSets[0]?.status as SQL | undefined,
      ).sql;
      expect(statusConflictSql).toContain("CASE WHEN EXCLUDED.status = 'saved' THEN");
      expect(statusConflictSql).toContain("status");

      // applied, interview, offer all set appliedAt = COALESCE(applied_at, now()) on upsert and update
      for (const stage of ["applied", "interview", "offer"] as const) {
        mockState.insertQueue.push([
          {
            id: APP_ID,
            userId: USER_ID,
            jobId: JOB_ID,
            status: stage,
            notes: "",
            appliedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        ]);
        const upserted = await upsertSavedApplication({
          userId: USER_ID,
          jobId: JOB_ID,
          status: stage,
        });
        expect(upserted.status).toBe(stage);
        const latestConflictSet =
          mockState.insertConflictSets[mockState.insertConflictSets.length - 1];
        expect(latestConflictSet?.appliedAt).toBeDefined();
        expect(compileExpr(latestConflictSet?.appliedAt as SQL | undefined).sql).toContain(
          "COALESCE(",
        );

        mockState.updateQueue.push([
          {
            id: APP_ID,
            userId: USER_ID,
            jobId: JOB_ID,
            status: stage,
            notes: "",
            appliedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        ]);
        await updateSavedApplicationForUser({
          userId: USER_ID,
          applicationId: APP_ID,
          status: stage,
        });
        const latestUpdateCall = mockState.updateCalls[mockState.updateCalls.length - 1];
        expect(latestUpdateCall?.set.appliedAt).toBeDefined();
        expect(compileExpr(latestUpdateCall?.set.appliedAt as SQL | undefined).sql).toContain(
          "COALESCE(",
        );
      }

      mockState.updateQueue.push([]);
      const unauthorizedUpdate = await updateSavedApplicationForUser({
        userId: USER_ID,
        applicationId: APP_ID,
        status: "rejected",
        notes: "Update catatan",
      });
      expect(unauthorizedUpdate).toBeNull();
      const rejectedUpdateCall = mockState.updateCalls[mockState.updateCalls.length - 1];
      expect(rejectedUpdateCall?.whereParams).toEqual([APP_ID, USER_ID]);
      expect(rejectedUpdateCall?.set.appliedAt).toBeUndefined();

      mockState.deleteQueue.push([]);
      const unauthorizedDelete = await deleteSavedApplicationForUser({
        userId: USER_ID,
        applicationId: APP_ID,
      });
      expect(unauthorizedDelete).toBeNull();
      expect(mockState.deleteCalls[0]?.whereParams).toEqual([APP_ID, USER_ID]);
    });

    it("validates cvProfileId ownership when saving cover letter and lists scoped cover letters", async () => {
      mockState.selectQueue.push([]);
      await expect(
        saveCoverLetterForUser({
          userId: USER_ID,
          jobId: JOB_ID,
          cvProfileId: CV_ID,
          tone: "semi-formal",
          language: "id",
          content: "Yth. Tim HR",
        }),
      ).rejects.toThrow("Referenced CV profile not found");

      const now = new Date("2026-12-03T02:00:00.000Z");
      mockState.selectQueue.push([{ id: CV_ID }]);
      mockState.insertQueue.push([
        {
          id: "77777777-7777-4777-8777-777777777777",
          userId: USER_ID,
          cvProfileId: CV_ID,
          jobId: JOB_ID,
          tone: "formal",
          language: "id",
          content: "Dengan hormat,",
          createdAt: now,
          updatedAt: now,
        },
      ]);

      const created = await saveCoverLetterForUser({
        userId: USER_ID,
        jobId: JOB_ID,
        cvProfileId: CV_ID,
        tone: "formal",
        language: "id",
        content: "Dengan hormat,",
      });
      expect(created.cvProfileId).toBe(CV_ID);

      mockState.selectQueue.push([{ ...created }]);
      const letters = await listCoverLettersForJob({ userId: USER_ID, jobId: JOB_ID });
      expect(letters).toHaveLength(1);
      expect(mockState.selectCalls[2]?.whereParams).toEqual([USER_ID, JOB_ID]);
    });
  });

  describe("admin repository (scrape runs, job curation, feedback summary)", () => {
    it("listAdminScrapeRuns uses SCRAPE_RUN_SUMMARY_COLUMNS (no logsJson) and scrapeRunsCursorSchema", async () => {
      const t1 = new Date("2026-12-03T01:00:00.000Z");
      const t2 = new Date("2026-12-03T00:00:00.000Z");

      mockState.selectQueue.push([
        {
          id: APP_ID,
          triggeredBy: "manual",
          triggeredByUserId: USER_ID,
          githubRunId: "gh-123",
          sourcePortal: "glints",
          status: "success",
          jobsFound: 42,
          jobsInserted: 10,
          jobsUpdated: 32,
          jobsArchived: 2,
          vectorIndexedCount: 42,
          errorSummary: null,
          startedAt: t1,
          finishedAt: t1,
          startedAtExact: "2026-12-03T01:00:00.654321Z",
        },
        {
          id: JOB_ID,
          triggeredBy: "cron",
          triggeredByUserId: null,
          githubRunId: "gh-122",
          sourcePortal: "glints",
          status: "partial",
          jobsFound: 15,
          jobsInserted: 3,
          jobsUpdated: 12,
          jobsArchived: 0,
          vectorIndexedCount: 15,
          errorSummary: "Timeout 1 halaman",
          startedAt: t2,
          finishedAt: t2,
          startedAtExact: "2026-12-03T00:00:00.000000Z",
        },
      ]);

      const page = await listAdminScrapeRuns({
        portal: "glints",
        status: "success",
        limit: 1,
      });

      const call = mockState.selectCalls[0];
      expect(call?.projectionKeys).not.toContain("logsJson");
      for (const key of Object.keys(SCRAPE_RUN_SUMMARY_COLUMNS)) {
        expect(call?.projectionKeys).toContain(key);
      }
      expect(call?.limitRequested).toBe(2);
      expect(page.hasNextPage).toBe(true);
      expect(page.items).toHaveLength(1);
      expect("startedAtExact" in (page.items[0] ?? {})).toBe(false);

      const decoded = decodeCursorOrThrow(page.nextCursor ?? "", scrapeRunsCursorSchema);
      expect(decoded).toEqual({
        startedAt: "2026-12-03T01:00:00.654321Z",
        id: APP_ID,
      });
    });

    it("listAdminJobsForCuration and updateAdminJobCuration use lightweight columns and explicit fields", async () => {
      const now = new Date("2026-12-03T01:00:00.000Z");
      mockState.selectQueue.push([
        {
          id: JOB_ID,
          title: "Data Analyst",
          companyName: "PT Data",
          sourcePortal: "kalibrr",
          categoryCluster: "data-analytics",
          status: "active",
          isFeatured: true,
          lastSeenAt: now,
          createdAt: now,
          lastSeenAtExact: "2026-12-03T01:00:00.111222Z",
        },
        {
          id: APP_ID,
          title: "QA Engineer",
          companyName: "PT Uji",
          sourcePortal: "kalibrr",
          categoryCluster: "software-it",
          status: "active",
          isFeatured: false,
          lastSeenAt: now,
          createdAt: now,
          lastSeenAtExact: "2026-12-03T00:00:00.000000Z",
        },
      ]);

      const jobsPage = await listAdminJobsForCuration({
        q: "data",
        portal: "kalibrr",
        isFeatured: true,
        limit: 1,
      });

      const call = mockState.selectCalls[0];
      expect(call?.projectionKeys).not.toContain("embedding");
      expect(call?.projectionKeys).not.toContain("descriptionRaw");
      expect(call?.projectionKeys).not.toContain("requirementsJson");
      expect(jobsPage.hasNextPage).toBe(true);

      const decodedJobCursor = decodeCursorOrThrow(
        jobsPage.nextCursor ?? "",
        adminJobsCursorSchema,
      );
      expect(decodedJobCursor).toEqual({
        lastSeenAt: "2026-12-03T01:00:00.111222Z",
        id: JOB_ID,
      });

      mockState.updateQueue.push([
        {
          id: JOB_ID,
          title: "Data Analyst",
          companyName: "PT Data",
          sourcePortal: "kalibrr",
          categoryCluster: "data-analytics",
          status: "archived",
          isFeatured: false,
          lastSeenAt: now,
          createdAt: now,
        },
      ]);

      const updated = await updateAdminJobCuration({
        jobId: JOB_ID,
        isFeatured: false,
        status: "archived",
      });
      expect(updated?.status).toBe("archived");
      expect(updated?.isFeatured).toBe(false);
      expect(Object.keys(mockState.updateCalls[0]?.set ?? {})).toEqual([
        "updatedAt",
        "isFeatured",
        "status",
      ]);
    });

    it("listAdminFeedback paginates with cursor and getAdminFeedbackSummary aggregates in 1 SQL query", async () => {
      const now = new Date("2026-12-03T02:00:00.000Z");
      mockState.selectQueue.push([
        {
          id: APP_ID,
          userId: null,
          visitorName: "Rina",
          visitorRole: "Mahasiswa",
          ratingUsability: 5,
          ratingUi: 5,
          ratingBusinessValue: 4,
          comment: "Sangat membantu!",
          createdAt: now,
          createdAtExact: "2026-12-03T02:00:00.999999Z",
        },
        {
          id: JOB_ID,
          userId: USER_ID,
          visitorName: "Dodi",
          visitorRole: "Dosen",
          ratingUsability: 4,
          ratingUi: 5,
          ratingBusinessValue: 5,
          comment: null,
          createdAt: now,
          createdAtExact: "2026-12-03T01:00:00.000000Z",
        },
      ]);

      const feedbackPage = await listAdminFeedback({ limit: 1 });
      expect(feedbackPage.hasNextPage).toBe(true);
      expect(feedbackPage.items).toHaveLength(1);
      const decodedFeedbackCursor = decodeCursorOrThrow(
        feedbackPage.nextCursor ?? "",
        adminFeedbackCursorSchema,
      );
      expect(decodedFeedbackCursor).toEqual({
        createdAt: "2026-12-03T02:00:00.999999Z",
        id: APP_ID,
      });

      mockState.pgResponses.push([
        {
          totalCount: 12,
          avgUsability: 4.75,
          avgUi: 4.83,
          avgBusinessValue: 4.67,
          roleBreakdownJson: [
            {
              role: "Mahasiswa",
              count: 8,
              avgUsability: 4.88,
              avgUi: 4.88,
              avgBusinessValue: 4.75,
            },
            {
              role: "Dosen",
              count: 4,
              avgUsability: 4.5,
              avgUi: 4.75,
              avgBusinessValue: 4.5,
            },
          ],
        },
      ]);

      const summary = await getAdminFeedbackSummary();
      expect(mockState.pgQueries).toHaveLength(1);
      expect(summary).toEqual({
        totalCount: 12,
        avgUsability: 4.75,
        avgUi: 4.83,
        avgBusinessValue: 4.67,
        roleBreakdown: [
          {
            role: "Mahasiswa",
            count: 8,
            avgUsability: 4.88,
            avgUi: 4.88,
            avgBusinessValue: 4.75,
          },
          {
            role: "Dosen",
            count: 4,
            avgUsability: 4.5,
            avgUi: 4.75,
            avgBusinessValue: 4.5,
          },
        ],
      });

      mockState.pgResponses.push([]);
      const emptySummary = await getAdminFeedbackSummary();
      expect(emptySummary).toEqual({
        totalCount: 0,
        avgUsability: 0,
        avgUi: 0,
        avgBusinessValue: 0,
        roleBreakdown: [],
      });
    });
  });
});
