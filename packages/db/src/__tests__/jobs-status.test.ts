import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decodeCursorOrThrow,
  encodeCursor,
  InvalidCursorError,
  jobsKeysetCursorSchema,
} from "../pagination/cursor";
import {
  JOB_CARD_COLUMNS,
  JOB_DETAIL_COLUMNS,
  PUBLIC_SCRAPE_RUN_COLUMNS,
} from "../projections/index";

interface CapturedSelectCall {
  projectionKeys: string[];
  whereExpr: SQL | undefined;
  orderByExprs: SQL[];
  leftJoins: Array<{ table: unknown; on: SQL | undefined }>;
  limitRequested: number;
}

const mockState = vi.hoisted(() => ({
  selectProjectionKeys: [] as string[],
  selectRows: [] as Array<Record<string, unknown>>,
  selectCalls: [] as CapturedSelectCall[],
  executeCalls: [] as SQL[],
  executeRows: [] as Array<Record<string, unknown>>,
  limitRequested: 0,
  pgCalls: 0,
  pgQueries: [] as Array<{ sql: string; values: unknown[] }>,
  pgResponses: [] as unknown[][],
}));

vi.mock("../client", () => {
  const makeSelectChain = (projectionKeys: string[]) => {
    let whereExpr: SQL | undefined;
    let orderByExprs: SQL[] = [];
    const leftJoins: Array<{ table: unknown; on: SQL | undefined }> = [];

    const chain = {
      from: vi.fn(() => chain),
      leftJoin: vi.fn((table: unknown, on?: SQL) => {
        leftJoins.push({ table, on });
        return chain;
      }),
      where: vi.fn((expr?: SQL) => {
        whereExpr = expr;
        return chain;
      }),
      orderBy: vi.fn((...exprs: SQL[]) => {
        orderByExprs = exprs;
        return chain;
      }),
      limit: vi.fn((n: number) => {
        let isSubquery = false;
        const resultPromise = Promise.resolve().then(() => {
          if (isSubquery) {
            return [];
          }
          mockState.limitRequested = n;
          mockState.selectProjectionKeys = projectionKeys;
          mockState.selectCalls.push({
            projectionKeys,
            whereExpr,
            orderByExprs,
            leftJoins,
            limitRequested: n,
          });
          return mockState.selectRows;
        });

        return Object.assign(resultPromise, {
          as: vi.fn((alias: string) => {
            isSubquery = true;
            return new Proxy(
              {},
              {
                get(_target, prop) {
                  return { alias, column: String(prop) };
                },
              },
            );
          }),
        });
      }),
    };
    return chain;
  };

  const db = {
    select: vi.fn((projection: Record<string, unknown>) => {
      const projectionKeys = Object.keys(projection);
      mockState.selectProjectionKeys = projectionKeys;
      return makeSelectChain(projectionKeys);
    }),
    execute: vi.fn(async (query: SQL) => {
      mockState.executeCalls.push(query);
      return mockState.executeRows;
    }),
  };

  const pgClient = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const idx = mockState.pgCalls;
    mockState.pgCalls += 1;
    mockState.pgQueries.push({
      sql: strings.join("?"),
      values,
    });
    return mockState.pgResponses[idx] ?? [];
  });

  return {
    db,
    getPgClient: vi.fn(() => pgClient),
  };
});

import {
  buildRolesFilterCondition,
  buildSkillSearchCandidates,
  CATALOG_SORT_OPTIONS,
  DEFAULT_CATALOG_PAGE_SIZE,
  escapeLikePattern,
  getCatalogFacets,
  getJobDetailById,
  isRoleLikeSearchQuery,
  isValidUuid,
  listActiveJobs,
  listSimilarJobs,
  normalizeRoleFilterList,
} from "../repositories/jobs";
import {
  CANONICAL_PORTALS,
  getPortalStatusSummary,
  getPublicPortalStatusSummary,
  type PortalStatusSummaryDto,
  sanitizePortalStatusForPublic,
} from "../repositories/status";

const dialect = new PgDialect();

function buildSampleJobRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const t1 = new Date("2026-12-02T10:00:00.000Z");
  return {
    id: "11111111-1111-4111-8111-111111111111",
    sourcePortal: "dealls",
    sourceUrl: "https://dealls.com/loker/backend-go-1",
    title: "Backend Engineer Intern (Golang)",
    companyName: "PT Nusantara Cloud",
    companyLogoUrl: null,
    locationRaw: "Jakarta",
    city: "Jakarta",
    workMode: "remote",
    employmentType: "internship",
    categoryCluster: "software-it",
    experienceLevel: "intern",
    salaryMin: 4000000,
    salaryMax: 5500000,
    salaryCurrency: "IDR",
    summaryShort: "Membangun API Golang.",
    requiredSkills: ["Golang", "PostgreSQL"],
    preferredSkills: ["Docker"],
    isFeatured: true,
    status: "active",
    postedAt: t1,
    lastSeenAt: t1,
    lastSeenAtExact: "2026-12-02T10:00:00.000000Z",
    ...overrides,
  };
}

describe("jobs & status repositories", () => {
  beforeEach(() => {
    mockState.selectProjectionKeys = [];
    mockState.selectRows = [];
    mockState.selectCalls = [];
    mockState.executeCalls = [];
    mockState.executeRows = [];
    mockState.limitRequested = 0;
    mockState.pgCalls = 0;
    mockState.pgQueries = [];
    mockState.pgResponses = [];
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("validates UUIDs and escapes LIKE wildcards safely", () => {
    expect(isValidUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(isValidUuid("")).toBe(false);
    expect(escapeLikePattern("100%_node\\go")).toBe("100\\%\\_node\\\\go");
  });

  it("uses JOB_CARD_COLUMNS plus internal lastSeenAtExact (stripped from DTO) and fetches limit + 1", async () => {
    const t2 = new Date("2026-12-01T10:00:00.000Z");
    mockState.selectRows = [
      buildSampleJobRow(),
      buildSampleJobRow({
        id: "22222222-2222-4222-8222-222222222222",
        sourcePortal: "kalibrr",
        sourceUrl: "https://www.kalibrr.com/jobs/2",
        title: "Frontend Engineer Intern",
        companyName: "PT FinPay",
        city: "Bandung",
        workMode: "hybrid",
        salaryMin: null,
        salaryMax: null,
        summaryShort: "Membangun UI React.",
        requiredSkills: ["React", "TypeScript"],
        preferredSkills: [],
        isFeatured: false,
        postedAt: t2,
        lastSeenAt: t2,
        lastSeenAtExact: "2026-12-01T10:00:00.000000Z",
      }),
    ];

    const res = await listActiveJobs({ limit: 1, sort: "featured_recent" });

    expect(mockState.limitRequested).toBe(2);
    expect(mockState.selectProjectionKeys).toEqual([
      ...Object.keys(JOB_CARD_COLUMNS),
      "lastSeenAtExact",
    ]);
    expect(mockState.selectProjectionKeys).not.toContain("embedding");
    expect(mockState.selectProjectionKeys).not.toContain("descriptionRaw");
    expect(res.hasNextPage).toBe(true);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).not.toHaveProperty("lastSeenAtExact");
    expect(Object.keys(res.items[0] ?? {})).not.toContain("lastSeenAtExact");
    expect(res.items[0]?.matchSummary).toBeNull();
    expect(res.nextCursor).toBeTruthy();

    mockState.limitRequested = 0;
    await listActiveJobs({ sort: "featured_recent" });
    expect(DEFAULT_CATALOG_PAGE_SIZE).toBe(12);
    expect(mockState.limitRequested).toBe(13);
  });

  it("round-trips microsecond precision losslessly in featured_recent and salary_desc cursors", async () => {
    const jsTruncatedDate = new Date("2026-12-02T10:15:30.123Z");
    const pgMicrosecondIso = "2026-12-02T10:15:30.123789Z";

    mockState.selectRows = [
      buildSampleJobRow({
        lastSeenAt: jsTruncatedDate,
        lastSeenAtExact: pgMicrosecondIso,
      }),
      buildSampleJobRow({
        id: "22222222-2222-4222-8222-222222222222",
      }),
    ];

    const featuredPage = await listActiveJobs({ limit: 1, sort: "featured_recent" });
    expect(featuredPage.items[0]).not.toHaveProperty("lastSeenAtExact");
    const featuredDecoded = decodeCursorOrThrow(
      featuredPage.nextCursor ?? "",
      jobsKeysetCursorSchema,
    );
    expect(featuredDecoded).toEqual({
      sort: "featured_recent",
      isFeatured: true,
      lastSeenAt: pgMicrosecondIso,
      id: "11111111-1111-4111-8111-111111111111",
    });

    mockState.selectCalls = [];
    await listActiveJobs({ limit: 1, sort: "featured_recent", cursor: featuredPage.nextCursor });
    const featuredWhere = mockState.selectCalls[0]?.whereExpr;
    expect(featuredWhere).toBeDefined();
    if (featuredWhere) {
      const compiled = dialect.sqlToQuery(featuredWhere);
      expect(compiled.sql).toContain("::timestamptz");
      expect(compiled.params).toContain(pgMicrosecondIso);
      expect(compiled.params).not.toContain(jsTruncatedDate.toISOString());
    }

    const salaryPage = await listActiveJobs({ limit: 1, sort: "salary_desc" });
    const salaryDecoded = decodeCursorOrThrow(salaryPage.nextCursor ?? "", jobsKeysetCursorSchema);
    expect(salaryDecoded).toEqual({
      sort: "salary_desc",
      salaryRank: 5500000,
      lastSeenAt: pgMicrosecondIso,
      id: "11111111-1111-4111-8111-111111111111",
    });

    mockState.selectCalls = [];
    await listActiveJobs({ limit: 1, sort: "salary_desc", cursor: salaryPage.nextCursor });
    const salaryWhere = mockState.selectCalls[0]?.whereExpr;
    expect(salaryWhere).toBeDefined();
    if (salaryWhere) {
      const compiled = dialect.sqlToQuery(salaryWhere);
      expect(compiled.sql).toContain("::timestamptz");
      expect(compiled.params).toContain(pgMicrosecondIso);
      expect(compiled.params).not.toContain(jsTruncatedDate.toISOString());
    }
  });

  it("uses GIN array overlap instead of unnest/ILIKE when filtering q across required_skills", async () => {
    expect(buildSkillSearchCandidates("go")).toEqual(
      expect.arrayContaining(["Golang", "go", "Go"]),
    );
    expect(buildSkillSearchCandidates("postgres")).toEqual(expect.arrayContaining(["PostgreSQL"]));
    expect(buildSkillSearchCandidates("react typescript")).toEqual(
      expect.arrayContaining(["React", "TypeScript"]),
    );
    expect(() => buildSkillSearchCandidates("constructor __proto__ a/constructor")).not.toThrow();
    expect(buildSkillSearchCandidates("constructor")).toEqual(
      expect.arrayContaining(["constructor"]),
    );

    await listActiveJobs({ q: "golang" });
    const whereExpr = mockState.selectCalls[0]?.whereExpr;
    expect(whereExpr).toBeDefined();
    if (whereExpr) {
      const compiled = dialect.sqlToQuery(whereExpr);
      expect(compiled.sql).not.toMatch(/unnest/i);
      expect(compiled.sql).toContain("&& ARRAY[");
      expect(compiled.sql).toContain("::text[]");
      expect(compiled.sql).toContain(`"jobs"."title" || ' ' || "jobs"."company_name"`);
      expect(compiled.params).toContain("Golang");
    }
  });

  it("matches preferred roles cleanly via jobs.title regex variants without required_skills false positives", async () => {
    expect(
      normalizeRoleFilterList([
        " Backend Engineer ",
        "backend engineer",
        "Frontend Developer",
        "Fullstack Developer",
        "QA Engineer",
        "UI/UX Designer",
        "Extra Role Ignored",
      ]),
    ).toEqual([
      "Backend Engineer",
      "Frontend Developer",
      "Fullstack Developer",
      "QA Engineer",
      "UI/UX Designer",
    ]);

    expect(isRoleLikeSearchQuery("UI/UX Designer")).toBe(true);
    expect(isRoleLikeSearchQuery("QA Engineer")).toBe(true);
    expect(isRoleLikeSearchQuery("Golang Developer")).toBe(true);
    expect(isRoleLikeSearchQuery("golang")).toBe(false);

    mockState.selectCalls = [];
    await listActiveJobs({
      roles: ["Backend Engineer", "Fullstack Developer", "Golang Developer"],
    });
    const rolesWhere = mockState.selectCalls[0]?.whereExpr;
    expect(rolesWhere).toBeDefined();
    if (rolesWhere) {
      const compiled = dialect.sqlToQuery(rolesWhere);
      expect(compiled.sql).toContain('"jobs"."title" ~*');
      expect(compiled.sql).toContain(" OR ");
      expect(compiled.sql).not.toContain("required_skills");
      expect(compiled.sql).not.toContain("company_name");
      expect(compiled.params).toEqual(
        expect.arrayContaining([
          expect.stringContaining("backend"),
          expect.stringContaining("fullstack"),
          expect.stringContaining("golang|go"),
        ]),
      );
    }

    mockState.selectCalls = [];
    await listActiveJobs({ q: "UI/UX Designer" });
    const roleQWhere = mockState.selectCalls[0]?.whereExpr;
    expect(roleQWhere).toBeDefined();
    if (roleQWhere) {
      const compiled = dialect.sqlToQuery(roleQWhere);
      expect(compiled.sql).toContain('"jobs"."title" ~*');
      expect(compiled.sql).not.toContain("required_skills");
    }

    const regexCond = buildRolesFilterCondition(["C++ Developer"]);
    expect(regexCond).not.toBeNull();
    if (regexCond) {
      const compiled = dialect.sqlToQuery(regexCond);
      expect(compiled.params[0]).toContain("c\\+\\+");
    }
  });

  it("enforces activeCvId and optional activeCvUserId ownership on cv_profiles join in listActiveJobs", async () => {
    const cvId = "44444444-4444-4444-8444-444444444444";
    const userId = "55555555-5555-4555-8555-555555555555";
    await listActiveJobs({ activeCvId: cvId, activeCvUserId: userId, sort: "match_desc" });

    const call = mockState.selectCalls[0];
    expect(call?.leftJoins).toHaveLength(2);
    const cvJoinSql = call?.leftJoins[0]?.on ? dialect.sqlToQuery(call.leftJoins[0].on) : null;
    expect(cvJoinSql?.sql).toContain("user_id");
    expect(cvJoinSql?.params).toEqual([cvId, userId]);

    mockState.selectCalls = [];
    await listActiveJobs({
      activeCvId: cvId,
      activeCvUserId: "invalid-user-id",
      sort: "match_desc",
    });
    expect(mockState.selectCalls[0]?.leftJoins).toHaveLength(0);

    mockState.selectCalls = [];
    await listActiveJobs({
      activeCvId: cvId,
      activeCvUserId: null,
      sort: "match_desc",
    });
    expect(mockState.selectCalls[0]?.leftJoins).toHaveLength(0);
  });

  it("applies experienceLevels, hasSalaryOnly, and postedWithinDays filters in listActiveJobs", async () => {
    mockState.selectRows = [];
    await listActiveJobs({
      experienceLevels: ["intern", "fresh_grad"],
      hasSalaryOnly: true,
      postedWithinDays: 7,
    });

    const whereExpr = mockState.selectCalls[0]?.whereExpr;
    expect(whereExpr).toBeDefined();
    if (whereExpr) {
      const compiled = dialect.sqlToQuery(whereExpr);
      expect(compiled.sql).toContain("experience_level");
      expect(compiled.sql).toContain("salary_min");
      expect(compiled.sql).toContain("salary_currency");
      expect(compiled.sql).toContain("make_interval(days =>");
      expect(compiled.params).toContain("intern");
      expect(compiled.params).toContain("fresh_grad");
      expect(compiled.params).toContain(7);
    }

    mockState.selectCalls = [];
    await listActiveJobs({
      employmentTypes: ["internship", "full_time"],
      experienceLevels: ["fresh_grad"],
    });

    const bridgedWhere = mockState.selectCalls[0]?.whereExpr;
    expect(bridgedWhere).toBeDefined();
    if (bridgedWhere) {
      const compiled = dialect.sqlToQuery(bridgedWhere);
      expect(compiled.sql).toContain("employment_type");
      expect(compiled.sql).toContain("experience_level");
      expect(compiled.sql).toContain(" OR ");
      expect(compiled.params).toEqual(
        expect.arrayContaining(["active", "internship", "full_time", "fresh_grad"]),
      );
    }

    mockState.selectCalls = [];
    await listActiveJobs({
      employmentTypes: ["internship"],
      experienceLevels: ["fresh_grad"],
    });
    const internOnlyWhere = mockState.selectCalls[0]?.whereExpr;
    expect(internOnlyWhere).toBeDefined();
    if (internOnlyWhere) {
      const compiled = dialect.sqlToQuery(internOnlyWhere);
      expect(compiled.params).toEqual(["active", "internship"]);
    }
  });

  it("rejects mismatched cursor sort mode and falls back match_desc to featured_recent without activeCvId", async () => {
    const salaryCursor = encodeCursor(
      {
        sort: "salary_desc",
        salaryRank: 5000000,
        lastSeenAt: "2026-12-01T00:00:00.000Z",
        id: "11111111-1111-4111-8111-111111111111",
      },
      jobsKeysetCursorSchema,
    );

    await expect(listActiveJobs({ sort: "featured_recent", cursor: salaryCursor })).rejects.toThrow(
      InvalidCursorError,
    );

    const res = await listActiveJobs({ sort: "match_desc", activeCvId: null });
    expect(res.items).toEqual([]);
    expect(res.hasNextPage).toBe(false);
  });

  it("returns null immediately for invalid job UUID in getJobDetailById", async () => {
    const detail = await getJobDetailById("not-valid-uuid");
    expect(detail).toBeNull();
    expect(mockState.selectCalls).toHaveLength(0);
  });

  it("collapses verified user detail fetch into a single SQL query with user_id ownership guard", async () => {
    const now = new Date("2026-12-03T01:00:00.000Z");
    const jobId = "11111111-1111-4111-8111-111111111111";
    const userId = "22222222-2222-4222-8222-222222222222";
    const cvId = "33333333-3333-4333-8333-333333333333";

    mockState.selectRows = [
      {
        ...buildSampleJobRow({ id: jobId }),
        externalId: "dealls-1",
        descriptionRaw: "Full job description",
        requirementsJson: { minYears: 0 },
        scrapedAt: now,
        createdAt: now,
        updatedAt: now,
        savedId: "44444444-4444-4444-8444-444444444444",
        savedStatus: "saved",
        savedNotes: "Siap daftar",
        savedAppliedAt: null,
        savedUpdatedAt: now,
        coverId: "55555555-5555-4555-8555-555555555555",
        coverTone: "semi-formal",
        coverLanguage: "id",
        coverContent: "Halo tim rekrutmen...",
        coverUpdatedAt: now,
        matchOverallScore: 91,
        matchVectorScore: 88,
        matchSkillScore: 95,
        matchFitScore: 90,
        matchMatchedSkills: ["Golang", "PostgreSQL"],
        matchMissingSkills: ["Docker"],
        matchDeepAdviceJson: null,
      },
    ];

    const detail = await getJobDetailById(jobId, {
      userId,
      activeCvId: cvId,
      isCvShareUnlocked: false,
    });

    expect(mockState.selectCalls).toHaveLength(1);
    expect(mockState.selectCalls[0]?.leftJoins).toHaveLength(4);
    const cvJoinOn = mockState.selectCalls[0]?.leftJoins[2]?.on;
    if (cvJoinOn) {
      const compiled = dialect.sqlToQuery(cvJoinOn);
      expect(compiled.sql).toContain("user_id");
      expect(compiled.params).toEqual([cvId, userId]);
    }

    expect(detail).not.toBeNull();
    expect(detail?.userContext).toEqual({
      matchReview: {
        overallScore: 91,
        vectorScore: 88,
        skillScore: 95,
        fitScore: 90,
        matchedSkills: ["Golang", "PostgreSQL"],
        missingSkills: ["Docker"],
        deepAdviceJson: null,
      },
      savedApplication: {
        id: "44444444-4444-4444-8444-444444444444",
        status: "saved",
        notes: "Siap daftar",
        appliedAt: null,
        updatedAt: now,
      },
      latestCoverLetter: {
        id: "55555555-5555-4555-8555-555555555555",
        tone: "semi-formal",
        language: "id",
        content: "Halo tim rekrutmen...",
        updatedAt: now,
      },
    });
    expect(Object.keys(detail ?? {}).sort()).toEqual(
      [...Object.keys(JOB_DETAIL_COLUMNS), "userContext"].sort(),
    );

    mockState.selectCalls = [];
    const noCvDetail = await getJobDetailById(jobId, {
      userId,
      activeCvId: null,
      isCvShareUnlocked: false,
    });
    expect(mockState.selectCalls).toHaveLength(1);
    expect(mockState.selectCalls[0]?.leftJoins).toHaveLength(2);
    expect(noCvDetail?.userContext?.matchReview).toBeNull();
    expect(noCvDetail?.userContext?.savedApplication?.id).toBe(
      "44444444-4444-4444-8444-444444444444",
    );
  });

  it("parses single-pass facet aggregates and topCities cleanly", async () => {
    mockState.pgResponses = [
      [
        {
          totalActive: 42,
          softwareIt: 18,
          dataAnalytics: 8,
          uiuxDesign: 6,
          digitalMarketing: 4,
          productOps: 3,
          financeAdmin: 3,
          internship: 15,
          fullTime: 22,
          partTime: 2,
          contract: 2,
          freelance: 1,
          remote: 14,
          hybrid: 10,
          onsite: 18,
          glints: 10,
          karirhub: 12,
          techinasia: 0,
          kalibrr: 8,
          dealls: 7,
          remotive: 5,
          topCitiesJson: JSON.stringify([{ city: "Jakarta", count: 20 }]),
        },
      ],
    ];

    const facets = await getCatalogFacets();
    expect(facets.totalActive).toBe(42);
    expect(facets.clusters["software-it"]).toBe(18);
    expect(facets.workModes.remote).toBe(14);
    expect(facets.topCities).toEqual([{ city: "Jakarta", count: 20 }]);
    expect(mockState.pgQueries[0]?.sql).toContain("lower(trim(city)) NOT IN ('indonesia'");
    expect(mockState.pgQueries[0]?.sql).toContain("'remote global'");
  });

  it("returns all 6 canonical portals in getPortalStatusSummary with a single scan of public.jobs", async () => {
    mockState.pgResponses = [
      [
        {
          totalActiveJobs: 25,
          totalVectorReadyJobs: 25,
          lastGlobalSyncAt: new Date("2026-12-03T00:01:00.000Z"),
          portalsJson: [
            {
              sourcePortal: "remotive",
              activeJobsCount: 25,
              lastJobSeenAt: "2026-12-03T00:00:00.000Z",
              runId: "33333333-3333-4333-8333-333333333333",
              runStatus: "success",
              triggeredBy: "cron",
              jobsFound: 25,
              jobsInserted: 25,
              jobsUpdated: 0,
              jobsArchived: 0,
              vectorIndexedCount: 25,
              errorSummary: null,
              startedAt: "2026-12-03T00:00:00.000Z",
              finishedAt: "2026-12-03T00:01:00.000Z",
            },
          ],
          clustersJson: JSON.stringify([{ cluster: "software-it", count: 25 }]),
        },
      ],
    ];
    mockState.selectRows = [];

    const summary = await getPortalStatusSummary();
    expect(mockState.pgCalls).toBe(1);
    const jobsTableMatches = mockState.pgQueries[0]?.sql.match(/FROM\s+public\.jobs\b/gi) ?? [];
    expect(jobsTableMatches).toHaveLength(1);
    expect(mockState.pgQueries[0]?.sql).toContain("WHERE status = 'active'");

    expect(summary.totalActiveJobs).toBe(25);
    expect(summary.totalVectorReadyJobs).toBe(25);
    expect(summary.portals).toHaveLength(CANONICAL_PORTALS.length);
    const remotive = summary.portals.find((p) => p.portal === "remotive");
    const techinasia = summary.portals.find((p) => p.portal === "techinasia");
    expect(remotive?.activeJobsCount).toBe(25);
    expect(remotive?.latestRun?.status).toBe("success");
    expect(techinasia?.activeJobsCount).toBe(0);
    expect(techinasia?.latestRun).toBeNull();
    expect(summary.clusters.find((c) => c.cluster === "software-it")?.count).toBe(25);
  });

  it("getPublicPortalStatusSummary omits internal columns and projects boolean hasError", async () => {
    mockState.pgResponses = [
      [
        {
          totalActiveJobs: 30,
          totalVectorReadyJobs: 28,
          lastGlobalSyncAt: new Date("2026-12-03T02:00:00.000Z"),
          portalsJson: [
            {
              sourcePortal: "glints",
              activeJobsCount: 20,
              lastJobSeenAt: "2026-12-03T01:55:00.000Z",
              runId: "33333333-3333-4333-8333-333333333333",
              runStatus: "partial",
              triggeredBy: "manual",
              jobsFound: 22,
              jobsInserted: 10,
              jobsUpdated: 10,
              jobsArchived: 1,
              vectorIndexedCount: 19,
              hasError: true,
              startedAt: "2026-12-03T01:50:00.000Z",
              finishedAt: "2026-12-03T02:00:00.000Z",
            },
            {
              sourcePortal: "remotive",
              activeJobsCount: 10,
              lastJobSeenAt: "2026-12-03T01:40:00.000Z",
              runId: "44444444-4444-4444-8444-444444444444",
              runStatus: "success",
              triggeredBy: "cron",
              jobsFound: 10,
              jobsInserted: 5,
              jobsUpdated: 5,
              jobsArchived: 0,
              vectorIndexedCount: 9,
              hasError: false,
              startedAt: "2026-12-03T01:35:00.000Z",
              finishedAt: "2026-12-03T01:40:00.000Z",
            },
          ],
          clustersJson: [{ cluster: "software-it", count: 30 }],
        },
      ],
    ];

    const startedAt = new Date("2026-12-03T01:50:00.000Z");
    const finishedAt = new Date("2026-12-03T02:00:00.000Z");
    mockState.selectRows = [
      {
        id: "33333333-3333-4333-8333-333333333333",
        triggeredBy: "manual",
        sourcePortal: "glints",
        status: "partial",
        jobsFound: 22,
        jobsInserted: 10,
        jobsUpdated: 10,
        jobsArchived: 1,
        vectorIndexedCount: 19,
        hasError: true,
        startedAt,
        finishedAt,
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        triggeredBy: "cron",
        sourcePortal: "remotive",
        status: "success",
        jobsFound: 10,
        jobsInserted: 5,
        jobsUpdated: 5,
        jobsArchived: 0,
        vectorIndexedCount: 9,
        hasError: false,
        startedAt,
        finishedAt,
      },
    ];

    const publicSummary = await getPublicPortalStatusSummary();

    const pgSql = mockState.pgQueries[0]?.sql ?? "";
    expect(pgSql).toContain("has_error");
    expect(pgSql).not.toContain("triggered_by_user_id");
    expect(pgSql).not.toContain("github_run_id");
    expect(pgSql).not.toContain("logs_json");
    expect(pgSql).not.toContain("'errorSummary'");

    const recentProjection = mockState.selectCalls[0]?.projectionKeys ?? [];
    expect(recentProjection).toEqual([...Object.keys(PUBLIC_SCRAPE_RUN_COLUMNS), "hasError"]);
    expect(recentProjection).not.toContain("triggeredByUserId");
    expect(recentProjection).not.toContain("githubRunId");
    expect(recentProjection).not.toContain("errorSummary");
    expect(recentProjection).not.toContain("logsJson");

    const glints = publicSummary.portals.find((p) => p.portal === "glints");
    const remotive = publicSummary.portals.find((p) => p.portal === "remotive");
    expect(glints?.latestRun?.hasError).toBe(true);
    expect(remotive?.latestRun?.hasError).toBe(false);
    expect("errorSummary" in (glints?.latestRun ?? {})).toBe(false);

    expect(publicSummary.recentRuns).toHaveLength(2);
    expect(publicSummary.recentRuns[0]?.hasError).toBe(true);
    expect(publicSummary.recentRuns[1]?.hasError).toBe(false);
    for (const run of publicSummary.recentRuns) {
      expect("triggeredByUserId" in run).toBe(false);
      expect("githubRunId" in run).toBe(false);
      expect("errorSummary" in run).toBe(false);
    }
  });

  it("sanitizePortalStatusForPublic strips admin identifiers and error strings while preserving boolean hasError", () => {
    const adminSummary: PortalStatusSummaryDto = {
      totalActiveJobs: 10,
      totalVectorReadyJobs: 10,
      lastGlobalSyncAt: "2026-12-03T02:00:00.000Z",
      portals: [
        {
          portal: "glints",
          displayName: "Glints",
          activeJobsCount: 10,
          lastJobSeenAt: "2026-12-03T02:00:00.000Z",
          latestRun: {
            id: "11111111-1111-4111-8111-111111111111",
            status: "failed",
            triggeredBy: "manual",
            jobsFound: 0,
            jobsInserted: 0,
            jobsUpdated: 0,
            jobsArchived: 0,
            vectorIndexedCount: 0,
            errorSummary: "HTTP 403 Internal Gateway Error",
            startedAt: "2026-12-03T01:55:00.000Z",
            finishedAt: "2026-12-03T02:00:00.000Z",
          },
        },
        {
          portal: "remotive",
          displayName: "Remotive",
          activeJobsCount: 0,
          lastJobSeenAt: null,
          latestRun: null,
        },
      ],
      clusters: [{ cluster: "software-it", count: 10 }],
      recentRuns: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          triggeredBy: "manual",
          triggeredByUserId: "99999999-9999-4999-8999-999999999999",
          githubRunId: "gh-run-98765",
          sourcePortal: "glints",
          status: "failed",
          jobsFound: 0,
          jobsInserted: 0,
          jobsUpdated: 0,
          jobsArchived: 0,
          vectorIndexedCount: 0,
          errorSummary: "HTTP 403 Internal Gateway Error",
          startedAt: "2026-12-03T01:55:00.000Z",
          finishedAt: "2026-12-03T02:00:00.000Z",
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          triggeredBy: "cron",
          triggeredByUserId: null,
          githubRunId: "gh-run-98764",
          sourcePortal: "remotive",
          status: "success",
          jobsFound: 10,
          jobsInserted: 10,
          jobsUpdated: 0,
          jobsArchived: 0,
          vectorIndexedCount: 10,
          errorSummary: "   ",
          startedAt: "2026-12-03T01:00:00.000Z",
          finishedAt: "2026-12-03T01:02:00.000Z",
        },
      ],
    };

    const sanitized = sanitizePortalStatusForPublic(adminSummary);
    expect(sanitized.portals[0]?.latestRun?.hasError).toBe(true);
    expect("errorSummary" in (sanitized.portals[0]?.latestRun ?? {})).toBe(false);
    expect(sanitized.portals[1]?.latestRun).toBeNull();
    expect(sanitized.recentRuns[0]?.hasError).toBe(true);
    expect(sanitized.recentRuns[1]?.hasError).toBe(false);
    expect("triggeredByUserId" in (sanitized.recentRuns[0] ?? {})).toBe(false);
    expect("githubRunId" in (sanitized.recentRuns[0] ?? {})).toBe(false);
    expect("errorSummary" in (sanitized.recentRuns[0] ?? {})).toBe(false);
    expect(JSON.stringify(sanitized)).not.toContain("gh-run-98765");
    expect(JSON.stringify(sanitized)).not.toContain("99999999-9999-4999-8999-999999999999");
    expect(JSON.stringify(sanitized)).not.toContain("HTTP 403 Internal Gateway Error");
  });

  it("encodes scopeTier and companyRank in cursor when diversifyCompanies is enabled", async () => {
    const t1 = new Date("2026-12-04T09:00:00.000Z");
    const t2 = new Date("2026-12-04T08:00:00.000Z");
    mockState.executeRows = [
      {
        ...buildSampleJobRow({
          id: "11111111-1111-4111-8111-111111111111",
          companyName: "PT Alpha",
          lastSeenAt: t1,
        }),
        scopeTier: 0,
        companyRank: 1,
      },
      {
        ...buildSampleJobRow({
          id: "22222222-2222-4222-8222-222222222222",
          companyName: "PT Beta",
          lastSeenAt: t2,
        }),
        scopeTier: 0,
        companyRank: 1,
      },
    ];

    const page1 = await listActiveJobs({ limit: 1, diversifyCompanies: true });
    expect(mockState.executeCalls).toHaveLength(1);
    expect(page1.items).toHaveLength(1);
    expect(page1.hasNextPage).toBe(true);
    expect(page1.nextCursor).toBeTruthy();

    if (!page1.nextCursor) {
      throw new Error("Expected nextCursor on diversified page 1");
    }
    const decoded = decodeCursorOrThrow(page1.nextCursor, jobsKeysetCursorSchema);
    expect(decoded.sort).toBe("featured_recent");
    if (decoded.sort === "featured_recent") {
      expect(decoded.scopeTier).toBe(0);
      expect(decoded.companyRank).toBe(1);
    }

    const firstExecuteCall = mockState.executeCalls[0];
    if (!firstExecuteCall) {
      throw new Error("Expected captured execute SQL call");
    }
    const compiledSql = dialect.sqlToQuery(firstExecuteCall);
    expect(compiledSql.sql).toContain("WITH base AS");
    expect(compiledSql.sql).toContain("ROW_NUMBER() OVER");
    expect(compiledSql.sql).toContain('r."scopeTier"');
    expect(compiledSql.sql).toContain('r."companyRank"');
    // Scope regex should be evaluated once in `base` CTE rather than repeated in window ORDER BY
    const scopeOutMatches = compiledSql.params.filter(
      (param) => typeof param === "string" && param.includes("cleaning\\s+service"),
    );
    expect(scopeOutMatches).toHaveLength(1);
    // Page 1 bounds candidate pool via keyset LIMIT, while page 2 with cursor scans full pool
    expect(compiledSql.params).toContain(1000);

    mockState.executeCalls = [];
    await listActiveJobs({ limit: 1, diversifyCompanies: true, cursor: page1.nextCursor });
    const page2ExecuteCall = mockState.executeCalls[0];
    expect(page2ExecuteCall).toBeDefined();
    if (page2ExecuteCall) {
      const page2Sql = dialect.sqlToQuery(page2ExecuteCall);
      expect(page2Sql.params).not.toContain(1000);
    }
  });

  it("listSimilarJobs prioritizes distinct companies before repeating the same employer", async () => {
    mockState.selectRows = [
      buildSampleJobRow({
        id: "11111111-1111-4111-8111-111111111111",
        companyName: "PT Alpha",
      }),
      buildSampleJobRow({
        id: "22222222-2222-4222-8222-222222222222",
        companyName: "pt alpha",
      }),
      buildSampleJobRow({
        id: "33333333-3333-4333-8333-333333333333",
        companyName: "PT Beta",
      }),
      buildSampleJobRow({
        id: "44444444-4444-4444-8444-444444444444",
        companyName: "PT Gamma",
      }),
    ];

    const similar = await listSimilarJobs({
      jobId: "99999999-9999-4999-8999-999999999999",
      categoryCluster: "software-it",
      limit: 3,
    });

    expect(similar.map((item) => item.id)).toEqual([
      "11111111-1111-4111-8111-111111111111",
      "33333333-3333-4333-8333-333333333333",
      "44444444-4444-4444-8444-444444444444",
    ]);
  });

  it("supports all 12 catalog sort modes with deterministic keyset cursors and clean DTO projection", async () => {
    const pgMicrosecondPostedAt = "2026-12-02T08:30:00.654321Z";
    const pgMicrosecondLastSeenAt = "2026-12-03T10:15:30.123789Z";

    expect(CATALOG_SORT_OPTIONS).toHaveLength(12);

    for (const sort of CATALOG_SORT_OPTIONS) {
      mockState.selectCalls = [];
      mockState.selectRows = [
        buildSampleJobRow({
          id: "11111111-1111-4111-8111-111111111111",
          title: "Backend Engineer Intern (Golang)",
          companyName: "PT Alpha Cloud",
          city: "Jakarta",
          workMode: "remote",
          employmentType: "internship",
          experienceLevel: "intern",
          salaryMin: 4_000_000,
          salaryMax: 5_500_000,
          salaryCurrency: "IDR",
          requiredSkills: ["Golang", "PostgreSQL", "Docker"],
          lastSeenAtExact: pgMicrosecondLastSeenAt,
          sortEffectivePostedAtExact: pgMicrosecondPostedAt,
          sortSalaryRank: sort === "salary_asc" ? "4000000" : "5500000",
          sortHasSalaryTier: 0,
          sortCompletenessScore: 8,
          sortSkillsCount: 3,
          sortHasCityTier: 0,
          sortKey:
            sort === "title_asc"
              ? "backend engineer intern (golang)"
              : sort === "company_asc"
                ? "pt alpha cloud"
                : "jakarta",
        }),
        buildSampleJobRow({
          id: "22222222-2222-4222-8222-222222222222",
        }),
      ];

      const page1 = await listActiveJobs({
        limit: 1,
        sort,
        activeCvId: sort === "match_desc" ? "44444444-4444-4444-8444-444444444444" : undefined,
        activeCvUserId: sort === "match_desc" ? "55555555-5555-4555-8555-555555555555" : undefined,
      });

      expect(page1.items).toHaveLength(1);
      expect(page1.hasNextPage).toBe(true);
      expect(page1.nextCursor).toBeTruthy();

      const item = page1.items[0];
      expect(item).toBeDefined();
      if (item) {
        for (const key of Object.keys(item)) {
          expect(key).not.toMatch(/^sort/);
          expect(key).not.toBe("lastSeenAtExact");
        }
      }

      const decoded = decodeCursorOrThrow(page1.nextCursor ?? "", jobsKeysetCursorSchema);
      expect(decoded.sort).toBe(sort);

      if (decoded.sort === "newest" || decoded.sort === "oldest") {
        expect(decoded.effectivePostedAt).toBe(pgMicrosecondPostedAt);
        expect(decoded.lastSeenAt).toBe(pgMicrosecondLastSeenAt);
      } else if (decoded.sort === "salary_asc") {
        expect(decoded.hasSalaryTier).toBe(0);
        expect(decoded.salaryRank).toBe(4_000_000);
      } else if (decoded.sort === "salary_desc") {
        expect(decoded.salaryRank).toBe(5_500_000);
      } else if (decoded.sort === "info_richest") {
        expect(decoded.completenessScore).toBe(8);
      } else if (decoded.sort === "skills_most") {
        expect(decoded.skillsCount).toBe(3);
      } else if (decoded.sort === "company_asc") {
        expect(decoded.companyKey).toBe("pt alpha cloud");
      } else if (decoded.sort === "title_asc") {
        expect(decoded.titleKey).toBe("backend engineer intern (golang)");
      } else if (decoded.sort === "city_asc") {
        expect(decoded.hasCityTier).toBe(0);
        expect(decoded.cityKey).toBe("jakarta");
      }

      // Page 2 with cursor compiles valid WHERE and ORDER BY SQL
      mockState.selectCalls = [];
      await listActiveJobs({
        limit: 1,
        sort,
        cursor: page1.nextCursor,
        activeCvId: sort === "match_desc" ? "44444444-4444-4444-8444-444444444444" : undefined,
        activeCvUserId: sort === "match_desc" ? "55555555-5555-4555-8555-555555555555" : undefined,
      });

      const call2 = mockState.selectCalls[0];
      expect(call2?.whereExpr).toBeDefined();
      expect(call2?.orderByExprs.length).toBeGreaterThanOrEqual(2);
      if (call2?.whereExpr) {
        const compiledWhere = dialect.sqlToQuery(call2.whereExpr);
        expect(compiledWhere.sql).toContain("status");
      }
    }

    // Verify currency multiplier and untrusted Kalibrr PHP guard in salary_desc/salary_asc SQL
    mockState.selectCalls = [];
    await listActiveJobs({ sort: "salary_desc" });
    const salaryDescOrderSql = mockState.selectCalls[0]?.orderByExprs
      .map((expr) => dialect.sqlToQuery(expr).sql)
      .join(" ");
    expect(salaryDescOrderSql).toContain("16000");
    expect(salaryDescOrderSql).toContain("'kalibrr'");
    expect(salaryDescOrderSql).toContain("'PHP'");
  });
});
