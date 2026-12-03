import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import {
  adminFeedbackCursorSchema,
  adminJobsCursorSchema,
  decodeCursorOrThrow,
  encodeCursor,
  scrapeRunsCursorSchema,
} from "../pagination/cursor";
import { SCRAPE_RUN_SUMMARY_COLUMNS } from "../projections/index";
import {
  type CategoryCluster,
  exhibitionFeedback,
  type JobStatus,
  jobs,
  type ScrapeRunStatus,
  scrapeRuns,
} from "../schema/index";
import { escapeLikePattern, isValidUuid } from "./jobs";
import type { ScrapeRunSummaryDto } from "./status";

export const DEFAULT_ADMIN_RUNS_LIMIT = 25 as const;
export const MAX_ADMIN_RUNS_LIMIT = 100 as const;
export const DEFAULT_ADMIN_JOBS_LIMIT = 25 as const;
export const MAX_ADMIN_JOBS_LIMIT = 100 as const;
export const DEFAULT_ADMIN_FEEDBACK_LIMIT = 50 as const;
export const MAX_ADMIN_FEEDBACK_LIMIT = 200 as const;

export interface ListAdminScrapeRunsInput {
  portal?: string | null;
  status?: ScrapeRunStatus | "all" | null;
  cursor?: string | null;
  limit?: number;
}

export interface ListAdminScrapeRunsResult {
  items: ScrapeRunSummaryDto[];
  nextCursor: string | null;
  hasNextPage: boolean;
}

export interface ListAdminJobsForCurationInput {
  q?: string | null;
  portal?: string | null;
  status?: JobStatus | "all" | null;
  isFeatured?: boolean | null;
  cursor?: string | null;
  limit?: number;
}

export interface AdminJobCurationItemDto {
  id: string;
  title: string;
  companyName: string;
  sourcePortal: string;
  categoryCluster: CategoryCluster;
  status: JobStatus;
  isFeatured: boolean;
  lastSeenAt: Date;
  createdAt: Date;
}

export interface ListAdminJobsForCurationResult {
  items: AdminJobCurationItemDto[];
  nextCursor: string | null;
  hasNextPage: boolean;
}

export interface UpdateAdminJobCurationInput {
  jobId: string;
  isFeatured?: boolean;
  status?: JobStatus;
}

export interface ListAdminFeedbackInput {
  cursor?: string | null;
  limit?: number;
}

export interface AdminFeedbackItemDto {
  id: string;
  userId: string | null;
  visitorName: string;
  visitorRole: string;
  ratingUsability: number;
  ratingUi: number;
  ratingBusinessValue: number;
  comment: string | null;
  createdAt: Date;
}

export interface ListAdminFeedbackResult {
  items: AdminFeedbackItemDto[];
  nextCursor: string | null;
  hasNextPage: boolean;
}

export interface FeedbackRoleBreakdownDto {
  role: string;
  count: number;
  avgUsability: number;
  avgUi: number;
  avgBusinessValue: number;
}

export interface AdminFeedbackSummaryDto {
  totalCount: number;
  avgUsability: number;
  avgUi: number;
  avgBusinessValue: number;
  roleBreakdown: FeedbackRoleBreakdownDto[];
}

const ADMIN_JOB_CURATION_COLUMNS = {
  id: jobs.id,
  title: jobs.title,
  companyName: jobs.companyName,
  sourcePortal: jobs.sourcePortal,
  categoryCluster: jobs.categoryCluster,
  status: jobs.status,
  isFeatured: jobs.isFeatured,
  lastSeenAt: jobs.lastSeenAt,
  createdAt: jobs.createdAt,
} as const;

const ADMIN_FEEDBACK_COLUMNS = {
  id: exhibitionFeedback.id,
  userId: exhibitionFeedback.userId,
  visitorName: exhibitionFeedback.visitorName,
  visitorRole: exhibitionFeedback.visitorRole,
  ratingUsability: exhibitionFeedback.ratingUsability,
  ratingUi: exhibitionFeedback.ratingUi,
  ratingBusinessValue: exhibitionFeedback.ratingBusinessValue,
  comment: exhibitionFeedback.comment,
  createdAt: exhibitionFeedback.createdAt,
} as const;

function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(1, Math.min(max, Math.trunc(limit)));
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

function toRoundMetric(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return Math.round(num * 100) / 100;
}

export async function listAdminScrapeRuns(
  input: ListAdminScrapeRunsInput = {},
): Promise<ListAdminScrapeRunsResult> {
  const pageSize = clampLimit(input.limit, DEFAULT_ADMIN_RUNS_LIMIT, MAX_ADMIN_RUNS_LIMIT);
  const decodedCursor = input.cursor
    ? decodeCursorOrThrow(input.cursor, scrapeRunsCursorSchema)
    : null;

  const conditions: SQL[] = [];

  const normalizedPortal = input.portal?.trim();
  if (normalizedPortal && normalizedPortal !== "all") {
    conditions.push(eq(scrapeRuns.sourcePortal, normalizedPortal));
  }

  if (input.status && input.status !== "all") {
    conditions.push(eq(scrapeRuns.status, input.status));
  }

  if (decodedCursor) {
    conditions.push(
      sql`(${scrapeRuns.startedAt}, ${scrapeRuns.id}) < (${decodedCursor.startedAt}::timestamptz, ${decodedCursor.id}::uuid)`,
    );
  }

  const startedAtExactExpr = sql<string>`to_char(${scrapeRuns.startedAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

  const baseQuery = db
    .select({
      ...SCRAPE_RUN_SUMMARY_COLUMNS,
      startedAtExact: startedAtExactExpr,
    })
    .from(scrapeRuns);

  const filteredQuery = conditions.length > 0 ? baseQuery.where(and(...conditions)) : baseQuery;

  const rows = await filteredQuery
    .orderBy(desc(scrapeRuns.startedAt), desc(scrapeRuns.id))
    .limit(pageSize + 1);

  const hasNextPage = rows.length > pageSize;
  const sliced = hasNextPage ? rows.slice(0, pageSize) : rows;

  const items: ScrapeRunSummaryDto[] = sliced.map((run) => ({
    id: run.id,
    triggeredBy: run.triggeredBy,
    triggeredByUserId: run.triggeredByUserId,
    githubRunId: run.githubRunId,
    sourcePortal: run.sourcePortal,
    status: run.status,
    jobsFound: run.jobsFound,
    jobsInserted: run.jobsInserted,
    jobsUpdated: run.jobsUpdated,
    jobsArchived: run.jobsArchived,
    vectorIndexedCount: run.vectorIndexedCount,
    errorSummary: run.errorSummary,
    startedAt: toIsoOrNull(run.startedAt) ?? new Date(0).toISOString(),
    finishedAt: toIsoOrNull(run.finishedAt),
  }));

  const lastRow = sliced[sliced.length - 1];
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasNextPage && lastItem
      ? encodeCursor(
          {
            startedAt:
              typeof lastRow?.startedAtExact === "string" && lastRow.startedAtExact.length > 0
                ? lastRow.startedAtExact
                : lastItem.startedAt,
            id: lastItem.id,
          },
          scrapeRunsCursorSchema,
        )
      : null;

  return {
    items,
    nextCursor,
    hasNextPage,
  };
}

export async function listAdminJobsForCuration(
  input: ListAdminJobsForCurationInput = {},
): Promise<ListAdminJobsForCurationResult> {
  const pageSize = clampLimit(input.limit, DEFAULT_ADMIN_JOBS_LIMIT, MAX_ADMIN_JOBS_LIMIT);
  const decodedCursor = input.cursor
    ? decodeCursorOrThrow(input.cursor, adminJobsCursorSchema)
    : null;

  const conditions: SQL[] = [];

  const normalizedQuery = input.q?.trim();
  if (normalizedQuery && normalizedQuery.length > 0) {
    const qPattern = `%${escapeLikePattern(normalizedQuery)}%`;
    conditions.push(
      sql`(${jobs.title} || ' ' || ${jobs.companyName}) ILIKE ${qPattern} ESCAPE '\\'`,
    );
  }

  const normalizedPortal = input.portal?.trim();
  if (normalizedPortal && normalizedPortal !== "all") {
    conditions.push(eq(jobs.sourcePortal, normalizedPortal));
  }

  if (input.status && input.status !== "all") {
    conditions.push(eq(jobs.status, input.status));
  }

  if (typeof input.isFeatured === "boolean") {
    conditions.push(eq(jobs.isFeatured, input.isFeatured));
  }

  if (decodedCursor) {
    conditions.push(
      sql`(${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)`,
    );
  }

  const lastSeenAtExactExpr = sql<string>`to_char(${jobs.lastSeenAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

  const baseQuery = db
    .select({
      ...ADMIN_JOB_CURATION_COLUMNS,
      lastSeenAtExact: lastSeenAtExactExpr,
    })
    .from(jobs);

  const filteredQuery = conditions.length > 0 ? baseQuery.where(and(...conditions)) : baseQuery;

  const rows = await filteredQuery
    .orderBy(desc(jobs.lastSeenAt), desc(jobs.id))
    .limit(pageSize + 1);

  const hasNextPage = rows.length > pageSize;
  const sliced = hasNextPage ? rows.slice(0, pageSize) : rows;

  const items: AdminJobCurationItemDto[] = sliced.map((row) => ({
    id: row.id,
    title: row.title,
    companyName: row.companyName,
    sourcePortal: row.sourcePortal,
    categoryCluster: row.categoryCluster,
    status: row.status,
    isFeatured: row.isFeatured,
    lastSeenAt: row.lastSeenAt,
    createdAt: row.createdAt,
  }));

  const lastRow = sliced[sliced.length - 1];
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasNextPage && lastItem
      ? encodeCursor(
          {
            lastSeenAt:
              typeof lastRow?.lastSeenAtExact === "string" && lastRow.lastSeenAtExact.length > 0
                ? lastRow.lastSeenAtExact
                : lastItem.lastSeenAt.toISOString(),
            id: lastItem.id,
          },
          adminJobsCursorSchema,
        )
      : null;

  return {
    items,
    nextCursor,
    hasNextPage,
  };
}

export async function updateAdminJobCuration(
  input: UpdateAdminJobCurationInput,
): Promise<AdminJobCurationItemDto | null> {
  if (!isValidUuid(input.jobId)) {
    return null;
  }

  if (typeof input.isFeatured !== "boolean" && input.status === undefined) {
    throw new Error("At least one of isFeatured or status must be provided");
  }

  const updateSet: {
    isFeatured?: boolean;
    status?: JobStatus;
    updatedAt: Date;
  } = {
    updatedAt: new Date(),
  };

  if (typeof input.isFeatured === "boolean") {
    updateSet.isFeatured = input.isFeatured;
  }

  if (input.status !== undefined) {
    updateSet.status = input.status;
  }

  const rows = await db
    .update(jobs)
    .set(updateSet)
    .where(eq(jobs.id, input.jobId.trim()))
    .returning(ADMIN_JOB_CURATION_COLUMNS);

  return rows[0] ?? null;
}

export async function listAdminFeedback(
  input: ListAdminFeedbackInput = {},
): Promise<ListAdminFeedbackResult> {
  const pageSize = clampLimit(input.limit, DEFAULT_ADMIN_FEEDBACK_LIMIT, MAX_ADMIN_FEEDBACK_LIMIT);
  const decodedCursor = input.cursor
    ? decodeCursorOrThrow(input.cursor, adminFeedbackCursorSchema)
    : null;

  const createdAtExactExpr = sql<string>`to_char(${exhibitionFeedback.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

  const baseQuery = db
    .select({
      ...ADMIN_FEEDBACK_COLUMNS,
      createdAtExact: createdAtExactExpr,
    })
    .from(exhibitionFeedback);

  const filteredQuery = decodedCursor
    ? baseQuery.where(
        sql`(${exhibitionFeedback.createdAt}, ${exhibitionFeedback.id}) < (${decodedCursor.createdAt}::timestamptz, ${decodedCursor.id}::uuid)`,
      )
    : baseQuery;

  const rows = await filteredQuery
    .orderBy(desc(exhibitionFeedback.createdAt), desc(exhibitionFeedback.id))
    .limit(pageSize + 1);

  const hasNextPage = rows.length > pageSize;
  const sliced = hasNextPage ? rows.slice(0, pageSize) : rows;

  const items: AdminFeedbackItemDto[] = sliced.map((row) => ({
    id: row.id,
    userId: row.userId,
    visitorName: row.visitorName,
    visitorRole: row.visitorRole,
    ratingUsability: row.ratingUsability,
    ratingUi: row.ratingUi,
    ratingBusinessValue: row.ratingBusinessValue,
    comment: row.comment,
    createdAt: row.createdAt,
  }));

  const lastRow = sliced[sliced.length - 1];
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasNextPage && lastItem
      ? encodeCursor(
          {
            createdAt:
              typeof lastRow?.createdAtExact === "string" && lastRow.createdAtExact.length > 0
                ? lastRow.createdAtExact
                : lastItem.createdAt.toISOString(),
            id: lastItem.id,
          },
          adminFeedbackCursorSchema,
        )
      : null;

  return {
    items,
    nextCursor,
    hasNextPage,
  };
}

interface RawFeedbackSummaryRow {
  totalCount: number;
  avgUsability: number;
  avgUi: number;
  avgBusinessValue: number;
  roleBreakdownJson: FeedbackRoleBreakdownDto[] | string;
}

export interface RecordManualQueuedScrapeRunInput {
  portal: string;
  triggeredByUserId: string;
}

export async function recordManualQueuedScrapeRun(
  input: RecordManualQueuedScrapeRunInput,
): Promise<string | null> {
  const portal = input.portal.trim();
  const triggeredByUserId = input.triggeredByUserId.trim();
  if (!portal || !isValidUuid(triggeredByUserId)) {
    return null;
  }

  const rows = await db
    .insert(scrapeRuns)
    .values({
      triggeredBy: "manual",
      triggeredByUserId,
      sourcePortal: portal,
      status: "queued",
      logsJson: [],
    })
    .returning({ id: scrapeRuns.id });

  return rows[0]?.id ?? null;
}

export async function getAdminFeedbackSummary(): Promise<AdminFeedbackSummaryDto> {
  const client = getPgClient("pooler");
  const rows = await client<RawFeedbackSummaryRow[]>`
    WITH role_agg AS (
      SELECT
        visitor_role AS "role",
        count(*)::int AS "count",
        ROUND(AVG(rating_usability)::numeric, 2)::float8 AS "avgUsability",
        ROUND(AVG(rating_ui)::numeric, 2)::float8 AS "avgUi",
        ROUND(AVG(rating_business_value)::numeric, 2)::float8 AS "avgBusinessValue"
      FROM public.exhibition_feedback
      GROUP BY visitor_role
    ),
    overall AS (
      SELECT
        count(*)::int AS "totalCount",
        COALESCE(ROUND(AVG(rating_usability)::numeric, 2)::float8, 0) AS "avgUsability",
        COALESCE(ROUND(AVG(rating_ui)::numeric, 2)::float8, 0) AS "avgUi",
        COALESCE(ROUND(AVG(rating_business_value)::numeric, 2)::float8, 0) AS "avgBusinessValue"
      FROM public.exhibition_feedback
    )
    SELECT
      o."totalCount",
      o."avgUsability",
      o."avgUi",
      o."avgBusinessValue",
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'role', r."role",
              'count', r."count",
              'avgUsability', r."avgUsability",
              'avgUi', r."avgUi",
              'avgBusinessValue', r."avgBusinessValue"
            )
            ORDER BY r."count" DESC, r."role" ASC
          )
          FROM role_agg r
        ),
        '[]'::jsonb
      ) AS "roleBreakdownJson"
    FROM overall o
  `;

  const row = rows[0];
  if (!row) {
    return {
      totalCount: 0,
      avgUsability: 0,
      avgUi: 0,
      avgBusinessValue: 0,
      roleBreakdown: [],
    };
  }

  let parsedRoleBreakdown: FeedbackRoleBreakdownDto[] = [];
  if (Array.isArray(row.roleBreakdownJson)) {
    parsedRoleBreakdown = row.roleBreakdownJson;
  } else if (typeof row.roleBreakdownJson === "string") {
    try {
      const parsed: unknown = JSON.parse(row.roleBreakdownJson);
      if (Array.isArray(parsed)) {
        parsedRoleBreakdown = parsed as FeedbackRoleBreakdownDto[];
      }
    } catch {
      parsedRoleBreakdown = [];
    }
  }

  return {
    totalCount: Math.max(0, Math.trunc(Number(row.totalCount) || 0)),
    avgUsability: toRoundMetric(row.avgUsability),
    avgUi: toRoundMetric(row.avgUi),
    avgBusinessValue: toRoundMetric(row.avgBusinessValue),
    roleBreakdown: parsedRoleBreakdown.map((item) => ({
      role: String(item.role ?? ""),
      count: Math.max(0, Math.trunc(Number(item.count) || 0)),
      avgUsability: toRoundMetric(item.avgUsability),
      avgUi: toRoundMetric(item.avgUi),
      avgBusinessValue: toRoundMetric(item.avgBusinessValue),
    })),
  };
}
