import { and, asc, desc, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import { computeJobCanonicalKey, type JobPortalLink } from "../jobs/canonical";
import {
  adminAuditLogsCursorSchema,
  adminFeedbackCursorSchema,
  adminJobsCursorSchema,
  decodeCursorOrThrow,
  encodeCursor,
  scrapeRunsCursorSchema,
} from "../pagination/cursor";
import { SCRAPE_RUN_SUMMARY_COLUMNS } from "../projections/index";
import {
  type AdminAuditAction,
  type AdminAuditTargetType,
  adminAuditLogs,
  type CategoryCluster,
  coverLetters,
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  type EmploymentType,
  type ExperienceLevel,
  exhibitionFeedback,
  type JobStatus,
  jobMatchReviews,
  jobPortalListings,
  jobs,
  type ScrapeRunStatus,
  savedApplications,
  scrapeRuns,
  type WorkMode,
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

  const normalizedPortal = input.portal?.trim().toLowerCase();
  if (normalizedPortal && normalizedPortal !== "all") {
    conditions.push(
      sql`(${normalizedPortal} = ANY(${jobs.sourcePortals}) OR ${jobs.sourcePortal} = ${normalizedPortal})`,
    );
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
                : (toIsoOrNull(lastItem.lastSeenAt) ?? ""),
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
                : (toIsoOrNull(lastItem.createdAt) ?? ""),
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

// ==============================================================================
// Full Admin Jobs CRUD, Bulk Actions, Embedding Maintenance, Feedback & Audit Logs
// ==============================================================================

export type AdminJobsVectorFilter = "all" | "ready" | "missing";
export type AdminJobsSortOption = "last_seen_desc" | "created_desc" | "title_asc" | "company_asc";
export type AdminBulkJobAction = "archive" | "activate" | "feature" | "unfeature";

export interface AdminJobManageItemDto {
  id: string;
  sourcePortal: string;
  externalId: string;
  sourceUrl: string;
  title: string;
  companyName: string;
  companyLogoUrl: string | null;
  locationRaw: string | null;
  city: string | null;
  workMode: WorkMode;
  employmentType: EmploymentType;
  categoryCluster: CategoryCluster;
  experienceLevel: ExperienceLevel;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  summaryShort: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  isFeatured: boolean;
  status: JobStatus;
  hasEmbedding: boolean;
  embeddingModel: string;
  savedCount: number;
  matchCount: number;
  postedAt: Date | null;
  lastSeenAt: Date;
  scrapedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminJobFullDetailDto extends AdminJobManageItemDto {
  descriptionRaw: string;
  contentHash: string;
  coverLetterCount: number;
  applicationStatusBreakdown: {
    saved: number;
    applied: number;
    interview: number;
    offer: number;
    rejected: number;
  };
}

export interface AdminJobsManageSummaryDto {
  totalJobs: number;
  activeJobs: number;
  archivedJobs: number;
  featuredJobs: number;
  vectorReadyJobs: number;
  manualJobs: number;
}

export interface ListAdminJobsFullInput {
  q?: string | null;
  portal?: string | null;
  cluster?: CategoryCluster | "all" | null;
  workMode?: WorkMode | "all" | null;
  employmentType?: EmploymentType | "all" | null;
  experienceLevel?: ExperienceLevel | "all" | null;
  status?: JobStatus | "all" | null;
  isFeatured?: boolean | null;
  vectorStatus?: AdminJobsVectorFilter | null;
  sort?: AdminJobsSortOption | null;
  page?: number;
  limit?: number;
  includeSummary?: boolean;
}

export interface ListAdminJobsFullResult {
  summary: AdminJobsManageSummaryDto;
  items: AdminJobManageItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CreateAdminManualJobInput {
  sourcePortal?: string;
  externalId: string;
  sourceUrl: string;
  contentHash: string;
  title: string;
  companyName: string;
  companyLogoUrl?: string | null;
  locationRaw?: string | null;
  city?: string | null;
  workMode: WorkMode;
  employmentType: EmploymentType;
  categoryCluster: CategoryCluster;
  experienceLevel: ExperienceLevel;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string;
  descriptionRaw: string;
  summaryShort?: string | null;
  requiredSkills?: string[];
  preferredSkills?: string[];
  isFeatured?: boolean;
  status?: JobStatus;
  embedding?: number[] | null;
  embeddingModel?: string;
}

export interface UpdateAdminJobFullInput {
  jobId: string;
  sourcePortal?: string;
  sourceUrl?: string;
  contentHash?: string;
  title?: string;
  companyName?: string;
  companyLogoUrl?: string | null;
  locationRaw?: string | null;
  city?: string | null;
  workMode?: WorkMode;
  employmentType?: EmploymentType;
  categoryCluster?: CategoryCluster;
  experienceLevel?: ExperienceLevel;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string;
  descriptionRaw?: string;
  summaryShort?: string | null;
  requiredSkills?: string[];
  preferredSkills?: string[];
  isFeatured?: boolean;
  status?: JobStatus;
  embedding?: number[] | null;
  embeddingModel?: string;
}

export interface AdminAuditLogItemDto {
  id: string;
  adminUserId: string | null;
  adminEmail: string;
  action: AdminAuditAction;
  targetType: AdminAuditTargetType;
  targetId: string;
  targetLabel: string;
  summary: string;
  metadataJson: Record<string, unknown>;
  createdAt: Date;
}

export interface RecordAdminAuditLogInput {
  adminUserId?: string | null;
  adminEmail: string;
  action: AdminAuditAction;
  targetType: AdminAuditTargetType;
  targetId: string;
  targetLabel: string;
  summary: string;
  metadataJson?: Record<string, unknown>;
}

export interface ListAdminAuditLogsInput {
  action?: AdminAuditAction | "all" | null;
  targetType?: AdminAuditTargetType | "all" | null;
  q?: string | null;
  cursor?: string | null;
  limit?: number;
}

export interface ListAdminAuditLogsResult {
  items: AdminAuditLogItemDto[];
  nextCursor: string | null;
  hasNextPage: boolean;
  tableMissing?: boolean;
}

const ADMIN_JOB_MANAGE_SELECT = {
  id: jobs.id,
  sourcePortal: jobs.sourcePortal,
  externalId: jobs.externalId,
  sourceUrl: jobs.sourceUrl,
  title: jobs.title,
  companyName: jobs.companyName,
  companyLogoUrl: jobs.companyLogoUrl,
  locationRaw: jobs.locationRaw,
  city: jobs.city,
  workMode: jobs.workMode,
  employmentType: jobs.employmentType,
  categoryCluster: jobs.categoryCluster,
  experienceLevel: jobs.experienceLevel,
  salaryMin: jobs.salaryMin,
  salaryMax: jobs.salaryMax,
  salaryCurrency: jobs.salaryCurrency,
  summaryShort: jobs.summaryShort,
  requiredSkills: jobs.requiredSkills,
  preferredSkills: jobs.preferredSkills,
  isFeatured: jobs.isFeatured,
  status: jobs.status,
  hasEmbedding: sql<boolean>`(${jobs.embedding} IS NOT NULL)`,
  embeddingModel: jobs.embeddingModel,
  postedAt: jobs.postedAt,
  lastSeenAt: jobs.lastSeenAt,
  scrapedAt: jobs.scrapedAt,
  createdAt: jobs.createdAt,
  updatedAt: jobs.updatedAt,
} as const;

function isUndefinedTableError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return false;
  }
  return error.code === "42P01";
}

function normalizeSkillArray(skills: readonly string[] | undefined): string[] {
  if (!Array.isArray(skills)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of skills) {
    if (typeof raw !== "string") {
      continue;
    }
    const clean = raw.trim().slice(0, 60);
    if (!clean) {
      continue;
    }
    const key = clean.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(clean);
    if (result.length >= 24) {
      break;
    }
  }
  return result;
}

function normalizeEmbeddingVectorForJob(vector: readonly number[]): number[] {
  if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Job embedding must contain exactly ${EMBEDDING_DIMENSIONS} dimensions`);
  }
  let sumSq = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const val = vector[i];
    if (typeof val !== "number" || !Number.isFinite(val)) {
      throw new Error(`Invalid job embedding value at index ${i}`);
    }
    sumSq += val * val;
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-8) {
    throw new Error("Job embedding vector norm is too close to zero");
  }
  return vector.map((val) => val / norm);
}

export async function listAdminJobsFull(
  input: ListAdminJobsFullInput = {},
): Promise<ListAdminJobsFullResult> {
  const pageSize = clampLimit(input.limit, DEFAULT_ADMIN_JOBS_LIMIT, MAX_ADMIN_JOBS_LIMIT);
  const page =
    typeof input.page === "number" && Number.isFinite(input.page)
      ? Math.max(1, Math.trunc(input.page))
      : 1;
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [];

  const normalizedQuery = input.q?.trim();
  if (normalizedQuery && normalizedQuery.length > 0) {
    const qPattern = `%${escapeLikePattern(normalizedQuery)}%`;
    conditions.push(
      sql`(${jobs.title} || ' ' || ${jobs.companyName} || ' ' || COALESCE(${jobs.city}, '')) ILIKE ${qPattern} ESCAPE '\\'`,
    );
  }

  const normalizedPortal = input.portal?.trim().toLowerCase();
  if (normalizedPortal && normalizedPortal !== "all") {
    conditions.push(
      sql`(${normalizedPortal} = ANY(${jobs.sourcePortals}) OR ${jobs.sourcePortal} = ${normalizedPortal})`,
    );
  }

  if (input.cluster && input.cluster !== "all") {
    conditions.push(eq(jobs.categoryCluster, input.cluster));
  }

  if (input.workMode && input.workMode !== "all") {
    conditions.push(eq(jobs.workMode, input.workMode));
  }

  if (input.employmentType && input.employmentType !== "all") {
    conditions.push(eq(jobs.employmentType, input.employmentType));
  }

  if (input.experienceLevel && input.experienceLevel !== "all") {
    conditions.push(eq(jobs.experienceLevel, input.experienceLevel));
  }

  if (input.status && input.status !== "all") {
    conditions.push(eq(jobs.status, input.status));
  }

  if (typeof input.isFeatured === "boolean") {
    conditions.push(eq(jobs.isFeatured, input.isFeatured));
  }

  if (input.vectorStatus === "ready") {
    conditions.push(sql`${jobs.embedding} IS NOT NULL`);
  } else if (input.vectorStatus === "missing") {
    conditions.push(isNull(jobs.embedding));
  }

  const whereExpr = conditions.length > 0 ? and(...conditions) : undefined;

  const orderByClause =
    input.sort === "created_desc"
      ? [desc(jobs.createdAt), desc(jobs.id)]
      : input.sort === "title_asc"
        ? [asc(jobs.title), desc(jobs.lastSeenAt), desc(jobs.id)]
        : input.sort === "company_asc"
          ? [asc(jobs.companyName), desc(jobs.lastSeenAt), desc(jobs.id)]
          : [desc(jobs.lastSeenAt), desc(jobs.id)];

  const client = getPgClient("pooler");
  const shouldRunSummary = input.includeSummary !== false;

  const summaryPromise = shouldRunSummary
    ? client<
        Array<{
          totalJobs: number;
          activeJobs: number;
          archivedJobs: number;
          featuredJobs: number;
          vectorReadyJobs: number;
          manualJobs: number;
        }>
      >`
        SELECT
          count(*)::int AS "totalJobs",
          count(*) FILTER (WHERE status = 'active')::int AS "activeJobs",
          count(*) FILTER (WHERE status = 'archived')::int AS "archivedJobs",
          count(*) FILTER (WHERE is_featured = true AND status = 'active')::int AS "featuredJobs",
          count(*) FILTER (WHERE status = 'active' AND embedding IS NOT NULL)::int AS "vectorReadyJobs",
          count(*) FILTER (WHERE source_portal IN ('manual', 'partner'))::int AS "manualJobs"
        FROM public.jobs
      `
    : Promise.resolve(null);

  const countQuery =
    whereExpr || !shouldRunSummary
      ? whereExpr
        ? db.select({ count: sql<number>`count(*)::int` }).from(jobs).where(whereExpr)
        : db.select({ count: sql<number>`count(*)::int` }).from(jobs)
      : Promise.resolve(null);

  const baseListQuery = db.select(ADMIN_JOB_MANAGE_SELECT).from(jobs);
  const filteredListQuery = whereExpr ? baseListQuery.where(whereExpr) : baseListQuery;

  const [summaryRows, countRows, itemRows] = await Promise.all([
    summaryPromise,
    countQuery,
    filteredListQuery
      .orderBy(...orderByClause)
      .limit(pageSize)
      .offset(offset),
  ]);

  const summaryRow = summaryRows?.[0];
  const rawTotalCount = countRows ? countRows[0]?.count : summaryRow?.totalJobs;
  const totalCount = Math.max(0, Math.trunc(Number(rawTotalCount ?? 0) || 0));
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const pageJobIds = itemRows.map((row) => row.id);
  const savedMap = new Map<string, number>();
  const matchMap = new Map<string, number>();

  if (pageJobIds.length > 0) {
    const [savedCounts, matchCounts] = await Promise.all([
      db
        .select({
          jobId: savedApplications.jobId,
          count: sql<number>`count(*)::int`,
        })
        .from(savedApplications)
        .where(inArray(savedApplications.jobId, pageJobIds))
        .groupBy(savedApplications.jobId),
      db
        .select({
          jobId: jobMatchReviews.jobId,
          count: sql<number>`count(*)::int`,
        })
        .from(jobMatchReviews)
        .where(inArray(jobMatchReviews.jobId, pageJobIds))
        .groupBy(jobMatchReviews.jobId),
    ]);

    for (const row of savedCounts) {
      savedMap.set(row.jobId, Math.max(0, Math.trunc(Number(row.count) || 0)));
    }
    for (const row of matchCounts) {
      matchMap.set(row.jobId, Math.max(0, Math.trunc(Number(row.count) || 0)));
    }
  }

  return {
    summary: {
      totalJobs: Math.max(0, Math.trunc(Number(summaryRow?.totalJobs ?? 0) || 0)),
      activeJobs: Math.max(0, Math.trunc(Number(summaryRow?.activeJobs ?? 0) || 0)),
      archivedJobs: Math.max(0, Math.trunc(Number(summaryRow?.archivedJobs ?? 0) || 0)),
      featuredJobs: Math.max(0, Math.trunc(Number(summaryRow?.featuredJobs ?? 0) || 0)),
      vectorReadyJobs: Math.max(0, Math.trunc(Number(summaryRow?.vectorReadyJobs ?? 0) || 0)),
      manualJobs: Math.max(0, Math.trunc(Number(summaryRow?.manualJobs ?? 0) || 0)),
    },
    items: itemRows.map((row) => ({
      ...row,
      requiredSkills: Array.isArray(row.requiredSkills) ? row.requiredSkills : [],
      preferredSkills: Array.isArray(row.preferredSkills) ? row.preferredSkills : [],
      hasEmbedding: Boolean(row.hasEmbedding),
      savedCount: savedMap.get(row.id) ?? 0,
      matchCount: matchMap.get(row.id) ?? 0,
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function getAdminJobDetailById(jobId: string): Promise<AdminJobFullDetailDto | null> {
  if (!isValidUuid(jobId)) {
    return null;
  }

  const normalizedId = jobId.trim();
  const [jobRows, appStatusRows, matchCountRows, coverLetterCountRows] = await Promise.all([
    db
      .select({
        ...ADMIN_JOB_MANAGE_SELECT,
        descriptionRaw: jobs.descriptionRaw,
        contentHash: jobs.contentHash,
      })
      .from(jobs)
      .where(eq(jobs.id, normalizedId))
      .limit(1),
    db
      .select({
        status: savedApplications.status,
        count: sql<number>`count(*)::int`,
      })
      .from(savedApplications)
      .where(eq(savedApplications.jobId, normalizedId))
      .groupBy(savedApplications.status),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(jobMatchReviews)
      .where(eq(jobMatchReviews.jobId, normalizedId)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(coverLetters)
      .where(eq(coverLetters.jobId, normalizedId)),
  ]);

  const row = jobRows[0];
  if (!row) {
    return null;
  }

  const breakdown = {
    saved: 0,
    applied: 0,
    interview: 0,
    offer: 0,
    rejected: 0,
  };
  let savedCount = 0;

  for (const sRow of appStatusRows) {
    const cnt = Math.max(0, Math.trunc(Number(sRow.count) || 0));
    savedCount += cnt;
    if (sRow.status in breakdown) {
      breakdown[sRow.status] = cnt;
    }
  }

  return {
    ...row,
    requiredSkills: Array.isArray(row.requiredSkills) ? row.requiredSkills : [],
    preferredSkills: Array.isArray(row.preferredSkills) ? row.preferredSkills : [],
    hasEmbedding: Boolean(row.hasEmbedding),
    savedCount,
    matchCount: Math.max(0, Math.trunc(Number(matchCountRows[0]?.count ?? 0) || 0)),
    coverLetterCount: Math.max(0, Math.trunc(Number(coverLetterCountRows[0]?.count ?? 0) || 0)),
    applicationStatusBreakdown: breakdown,
  };
}

export async function createAdminManualJob(
  input: CreateAdminManualJobInput,
): Promise<AdminJobManageItemDto> {
  const now = new Date();
  const normalizedEmbedding =
    input.embedding && input.embedding.length > 0
      ? normalizeEmbeddingVectorForJob(input.embedding)
      : null;

  const portal = (input.sourcePortal?.trim() || "manual").toLowerCase();
  const externalId = input.externalId.trim();
  const sourceUrl = input.sourceUrl.trim();
  const title = input.title.trim();
  const companyName = input.companyName.trim();
  const city = input.city?.trim() || null;
  const canonicalKey = computeJobCanonicalKey({
    sourcePortal: portal,
    externalId,
    title,
    companyName,
    city,
    workMode: input.workMode,
  });
  const nowIso = now.toISOString();
  const portalLinks: JobPortalLink[] = sourceUrl
    ? [{ portal, url: sourceUrl, lastSeenAt: nowIso, postedAt: nowIso }]
    : [];

  const rows = await db
    .insert(jobs)
    .values({
      canonicalKey,
      sourcePortal: portal,
      externalId,
      sourceUrl,
      sourcePortals: [portal],
      portalLinks,
      contentHash: input.contentHash.trim(),
      title,
      companyName,
      companyLogoUrl: input.companyLogoUrl?.trim() || null,
      locationRaw: input.locationRaw?.trim() || city || null,
      city,
      workMode: input.workMode,
      employmentType: input.employmentType,
      categoryCluster: input.categoryCluster,
      experienceLevel: input.experienceLevel,
      salaryMin: input.salaryMin ?? null,
      salaryMax: input.salaryMax ?? null,
      salaryCurrency: (input.salaryCurrency?.trim() || "IDR").toUpperCase(),
      descriptionRaw: input.descriptionRaw.trim(),
      summaryShort: input.summaryShort?.trim() || null,
      requiredSkills: normalizeSkillArray(input.requiredSkills),
      preferredSkills: normalizeSkillArray(input.preferredSkills),
      requirementsJson: {},
      embedding: normalizedEmbedding,
      embeddingModel: input.embeddingModel?.trim() || DEFAULT_EMBEDDING_MODEL,
      isFeatured: Boolean(input.isFeatured),
      status: input.status ?? "active",
      postedAt: now,
      lastSeenAt: now,
      scrapedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning(ADMIN_JOB_MANAGE_SELECT);

  const created = rows[0];
  if (!created) {
    throw new Error("Failed to insert manual job");
  }

  if (sourceUrl) {
    await db
      .insert(jobPortalListings)
      .values({
        jobId: created.id,
        sourcePortal: portal,
        externalId,
        sourceUrl,
        status: created.status,
        postedAt: now,
        lastSeenAt: now,
        scrapedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
  }

  return {
    ...created,
    requiredSkills: Array.isArray(created.requiredSkills) ? created.requiredSkills : [],
    preferredSkills: Array.isArray(created.preferredSkills) ? created.preferredSkills : [],
    hasEmbedding: Boolean(created.hasEmbedding),
    savedCount: 0,
    matchCount: 0,
  };
}

export async function updateAdminJobFull(
  input: UpdateAdminJobFullInput,
): Promise<AdminJobManageItemDto | null> {
  if (!isValidUuid(input.jobId)) {
    return null;
  }

  const updateSet: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (input.sourcePortal !== undefined) {
    updateSet.sourcePortal = input.sourcePortal.trim().toLowerCase();
  }
  if (input.sourceUrl !== undefined) {
    updateSet.sourceUrl = input.sourceUrl.trim();
  }
  if (input.contentHash !== undefined) {
    updateSet.contentHash = input.contentHash.trim();
  }
  if (input.title !== undefined) {
    updateSet.title = input.title.trim();
  }
  if (input.companyName !== undefined) {
    updateSet.companyName = input.companyName.trim();
  }
  if (input.companyLogoUrl !== undefined) {
    updateSet.companyLogoUrl = input.companyLogoUrl?.trim() || null;
  }
  if (input.locationRaw !== undefined) {
    updateSet.locationRaw = input.locationRaw?.trim() || null;
  }
  if (input.city !== undefined) {
    updateSet.city = input.city?.trim() || null;
  }
  if (input.workMode !== undefined) {
    updateSet.workMode = input.workMode;
  }
  if (input.employmentType !== undefined) {
    updateSet.employmentType = input.employmentType;
  }
  if (input.categoryCluster !== undefined) {
    updateSet.categoryCluster = input.categoryCluster;
  }
  if (input.experienceLevel !== undefined) {
    updateSet.experienceLevel = input.experienceLevel;
  }
  if (input.salaryMin !== undefined) {
    updateSet.salaryMin = input.salaryMin;
  }
  if (input.salaryMax !== undefined) {
    updateSet.salaryMax = input.salaryMax;
  }
  if (input.salaryCurrency !== undefined) {
    updateSet.salaryCurrency = input.salaryCurrency.trim().toUpperCase();
  }
  if (input.descriptionRaw !== undefined) {
    updateSet.descriptionRaw = input.descriptionRaw.trim();
  }
  if (input.summaryShort !== undefined) {
    updateSet.summaryShort = input.summaryShort?.trim() || null;
  }
  if (input.requiredSkills !== undefined) {
    updateSet.requiredSkills = normalizeSkillArray(input.requiredSkills);
  }
  if (input.preferredSkills !== undefined) {
    updateSet.preferredSkills = normalizeSkillArray(input.preferredSkills);
  }
  if (typeof input.isFeatured === "boolean") {
    updateSet.isFeatured = input.isFeatured;
  }
  if (input.status !== undefined) {
    updateSet.status = input.status;
  }
  if (input.embedding !== undefined) {
    updateSet.embedding =
      input.embedding && input.embedding.length > 0
        ? normalizeEmbeddingVectorForJob(input.embedding)
        : null;
    if (input.embeddingModel) {
      updateSet.embeddingModel = input.embeddingModel.trim();
    }
  }

  const rows = await db
    .update(jobs)
    .set(updateSet)
    .where(eq(jobs.id, input.jobId.trim()))
    .returning(ADMIN_JOB_MANAGE_SELECT);

  const updated = rows[0];
  if (!updated) {
    return null;
  }

  if (input.status !== undefined) {
    await db
      .update(jobPortalListings)
      .set({ status: updated.status, updatedAt: new Date() })
      .where(eq(jobPortalListings.jobId, updated.id));
  }

  const [savedCountRows, matchCountRows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(savedApplications)
      .where(eq(savedApplications.jobId, updated.id)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(jobMatchReviews)
      .where(eq(jobMatchReviews.jobId, updated.id)),
  ]);

  return {
    ...updated,
    requiredSkills: Array.isArray(updated.requiredSkills) ? updated.requiredSkills : [],
    preferredSkills: Array.isArray(updated.preferredSkills) ? updated.preferredSkills : [],
    hasEmbedding: Boolean(updated.hasEmbedding),
    savedCount: Math.max(0, Math.trunc(Number(savedCountRows[0]?.count ?? 0) || 0)),
    matchCount: Math.max(0, Math.trunc(Number(matchCountRows[0]?.count ?? 0) || 0)),
  };
}

export async function deleteAdminJobById(
  jobId: string,
): Promise<{ id: string; title: string; companyName: string; sourcePortal: string } | null> {
  if (!isValidUuid(jobId)) {
    return null;
  }

  const rows = await db.delete(jobs).where(eq(jobs.id, jobId.trim())).returning({
    id: jobs.id,
    title: jobs.title,
    companyName: jobs.companyName,
    sourcePortal: jobs.sourcePortal,
  });

  return rows[0] ?? null;
}

export async function bulkUpdateAdminJobs(input: {
  jobIds: readonly string[];
  action: AdminBulkJobAction;
}): Promise<{ affectedCount: number; updatedIds: string[] }> {
  const validIds = Array.from(
    new Set(input.jobIds.map((id) => id.trim()).filter((id) => isValidUuid(id))),
  ).slice(0, 50);

  if (validIds.length === 0) {
    return { affectedCount: 0, updatedIds: [] };
  }

  const now = new Date();
  const updateFields =
    input.action === "archive"
      ? { status: "archived" as const, updatedAt: now }
      : input.action === "activate"
        ? { status: "active" as const, updatedAt: now }
        : input.action === "feature"
          ? { isFeatured: true, updatedAt: now }
          : { isFeatured: false, updatedAt: now };

  const rows = await db
    .update(jobs)
    .set(updateFields)
    .where(inArray(jobs.id, validIds))
    .returning({ id: jobs.id });

  if (rows.length > 0 && (input.action === "archive" || input.action === "activate")) {
    const updatedIds = rows.map((row) => row.id);
    await db
      .update(jobPortalListings)
      .set({
        status: input.action === "archive" ? "archived" : "active",
        updatedAt: now,
      })
      .where(inArray(jobPortalListings.jobId, updatedIds));
  }

  return {
    affectedCount: rows.length,
    updatedIds: rows.map((row) => row.id),
  };
}

export async function bulkDeleteAdminJobs(
  jobIds: readonly string[],
): Promise<{ deletedCount: number; deletedIds: string[] }> {
  const validIds = Array.from(
    new Set(jobIds.map((id) => id.trim()).filter((id) => isValidUuid(id))),
  ).slice(0, 50);

  if (validIds.length === 0) {
    return { deletedCount: 0, deletedIds: [] };
  }

  const rows = await db.delete(jobs).where(inArray(jobs.id, validIds)).returning({ id: jobs.id });

  return {
    deletedCount: rows.length,
    deletedIds: rows.map((row) => row.id),
  };
}

export async function updateAdminJobEmbedding(input: {
  jobId: string;
  embedding: readonly number[];
  embeddingModel?: string;
}): Promise<boolean> {
  if (!isValidUuid(input.jobId)) {
    return false;
  }

  const normalizedEmbedding = normalizeEmbeddingVectorForJob(input.embedding);
  const rows = await db
    .update(jobs)
    .set({
      embedding: normalizedEmbedding,
      embeddingModel: input.embeddingModel?.trim() || DEFAULT_EMBEDDING_MODEL,
      updatedAt: new Date(),
    })
    .where(eq(jobs.id, input.jobId.trim()))
    .returning({ id: jobs.id });

  return Boolean(rows[0]);
}

export async function updateAdminJobEmbeddingsBatch(
  updates: ReadonlyArray<{
    jobId: string;
    embedding: readonly number[];
    embeddingModel?: string;
  }>,
): Promise<number> {
  const normalizedRows: Array<{
    id: string;
    embedding_text: string;
    embedding_model: string;
  }> = [];

  for (const item of updates) {
    if (!isValidUuid(item.jobId)) {
      continue;
    }
    const normalized = normalizeEmbeddingVectorForJob(item.embedding);
    normalizedRows.push({
      id: item.jobId.trim(),
      embedding_text: `[${normalized.join(",")}]`,
      embedding_model: item.embeddingModel?.trim() || DEFAULT_EMBEDDING_MODEL,
    });
  }

  if (normalizedRows.length === 0) {
    return 0;
  }

  const client = getPgClient("pooler");
  const payloadJson = JSON.stringify(normalizedRows);
  const rows = await client<{ count: number }[]>`
    WITH updated AS (
      UPDATE public.jobs AS j
      SET
        embedding = v.embedding_text::vector(768),
        embedding_model = v.embedding_model,
        updated_at = now()
      FROM jsonb_to_recordset((${payloadJson}::text)::jsonb) AS v(
        id uuid,
        embedding_text text,
        embedding_model text
      )
      WHERE j.id = v.id
      RETURNING j.id
    )
    SELECT count(*)::int AS count FROM updated
  `;

  return Math.max(0, Math.trunc(Number(rows[0]?.count ?? 0) || 0));
}

export interface JobForEmbeddingDto {
  id: string;
  title: string;
  companyName: string;
  categoryCluster: CategoryCluster;
  workMode: WorkMode;
  employmentType: EmploymentType;
  experienceLevel: ExperienceLevel;
  city: string | null;
  summaryShort: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  descriptionRaw: string;
}

export async function listAdminJobsMissingEmbedding(limit = 15): Promise<JobForEmbeddingDto[]> {
  const safeLimit = clampLimit(limit, 15, 25);
  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      companyName: jobs.companyName,
      categoryCluster: jobs.categoryCluster,
      workMode: jobs.workMode,
      employmentType: jobs.employmentType,
      experienceLevel: jobs.experienceLevel,
      city: jobs.city,
      summaryShort: jobs.summaryShort,
      requiredSkills: jobs.requiredSkills,
      preferredSkills: jobs.preferredSkills,
      descriptionRaw: jobs.descriptionRaw,
    })
    .from(jobs)
    .where(and(eq(jobs.status, "active"), isNull(jobs.embedding)))
    .orderBy(desc(jobs.lastSeenAt), desc(jobs.id))
    .limit(safeLimit);

  return rows.map((row) => ({
    ...row,
    requiredSkills: Array.isArray(row.requiredSkills) ? row.requiredSkills : [],
    preferredSkills: Array.isArray(row.preferredSkills) ? row.preferredSkills : [],
  }));
}

export async function deleteAdminFeedbackById(
  feedbackId: string,
): Promise<{ id: string; visitorName: string; visitorRole: string } | null> {
  if (!isValidUuid(feedbackId)) {
    return null;
  }

  const rows = await db
    .delete(exhibitionFeedback)
    .where(eq(exhibitionFeedback.id, feedbackId.trim()))
    .returning({
      id: exhibitionFeedback.id,
      visitorName: exhibitionFeedback.visitorName,
      visitorRole: exhibitionFeedback.visitorRole,
    });

  return rows[0] ?? null;
}

export async function recordAdminAuditLog(
  input: RecordAdminAuditLogInput,
  executor?: Pick<typeof db, "insert">,
): Promise<string | null> {
  const targetDb = executor ?? db;
  const adminId =
    input.adminUserId && isValidUuid(input.adminUserId) ? input.adminUserId.trim() : null;

  try {
    const rows = await targetDb
      .insert(adminAuditLogs)
      .values({
        adminUserId: adminId,
        adminEmail: input.adminEmail.trim().slice(0, 200),
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId.trim().slice(0, 120),
        targetLabel: input.targetLabel.trim().slice(0, 200),
        summary: input.summary.trim().slice(0, 500),
        metadataJson: input.metadataJson ?? {},
      })
      .returning({ id: adminAuditLogs.id });

    return rows[0]?.id ?? null;
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return null;
    }
    throw error;
  }
}

export async function listAdminAuditLogs(
  input: ListAdminAuditLogsInput = {},
): Promise<ListAdminAuditLogsResult> {
  const pageSize = clampLimit(input.limit, 30, 100);
  const decodedCursor = input.cursor
    ? decodeCursorOrThrow(input.cursor, adminAuditLogsCursorSchema)
    : null;

  const conditions: SQL[] = [];

  if (input.action && input.action !== "all") {
    conditions.push(eq(adminAuditLogs.action, input.action));
  }

  if (input.targetType && input.targetType !== "all") {
    conditions.push(eq(adminAuditLogs.targetType, input.targetType));
  }

  const normalizedQuery = input.q?.trim();
  if (normalizedQuery && normalizedQuery.length > 0) {
    const pattern = `%${escapeLikePattern(normalizedQuery)}%`;
    conditions.push(
      sql`(${adminAuditLogs.adminEmail} ILIKE ${pattern} ESCAPE '\\' OR ${adminAuditLogs.targetLabel} ILIKE ${pattern} ESCAPE '\\' OR ${adminAuditLogs.targetId} ILIKE ${pattern} ESCAPE '\\' OR ${adminAuditLogs.summary} ILIKE ${pattern} ESCAPE '\\')`,
    );
  }

  if (decodedCursor) {
    conditions.push(
      sql`(${adminAuditLogs.createdAt}, ${adminAuditLogs.id}) < (${decodedCursor.createdAt}::timestamptz, ${decodedCursor.id}::uuid)`,
    );
  }

  const createdAtExactExpr = sql<string>`to_char(${adminAuditLogs.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

  try {
    const baseQuery = db
      .select({
        id: adminAuditLogs.id,
        adminUserId: adminAuditLogs.adminUserId,
        adminEmail: adminAuditLogs.adminEmail,
        action: adminAuditLogs.action,
        targetType: adminAuditLogs.targetType,
        targetId: adminAuditLogs.targetId,
        targetLabel: adminAuditLogs.targetLabel,
        summary: adminAuditLogs.summary,
        metadataJson: adminAuditLogs.metadataJson,
        createdAt: adminAuditLogs.createdAt,
        createdAtExact: createdAtExactExpr,
      })
      .from(adminAuditLogs);

    const filteredQuery = conditions.length > 0 ? baseQuery.where(and(...conditions)) : baseQuery;

    const rows = await filteredQuery
      .orderBy(desc(adminAuditLogs.createdAt), desc(adminAuditLogs.id))
      .limit(pageSize + 1);

    const hasNextPage = rows.length > pageSize;
    const sliced = hasNextPage ? rows.slice(0, pageSize) : rows;

    const items: AdminAuditLogItemDto[] = sliced.map((row) => ({
      id: row.id,
      adminUserId: row.adminUserId,
      adminEmail: row.adminEmail,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      targetLabel: row.targetLabel,
      summary: row.summary,
      metadataJson: row.metadataJson ?? {},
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
            adminAuditLogsCursorSchema,
          )
        : null;

    return {
      items,
      nextCursor,
      hasNextPage,
    };
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return {
        items: [],
        nextCursor: null,
        hasNextPage: false,
        tableMissing: true,
      };
    }
    throw error;
  }
}
