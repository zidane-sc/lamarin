import { and, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import { decodeCursorOrThrow, encodeCursor, trackerCursorSchema } from "../pagination/cursor";
import {
  type ApplicationStatus,
  type CategoryCluster,
  type CoverLetterLanguage,
  type CoverLetterTone,
  coverLetters,
  cvProfiles,
  type EmploymentType,
  type JobStatus,
  savedApplications,
  type WorkMode,
} from "../schema/index";
import { isValidUuid } from "./jobs";

export const DEFAULT_TRACKER_PAGE_SIZE = 60 as const;
export const MAX_TRACKER_PAGE_SIZE = 100 as const;
export const DEFAULT_COVER_LETTERS_LIMIT = 10 as const;
export const MAX_COVER_LETTERS_LIMIT = 20 as const;

export interface SaveCoverLetterInput {
  userId: string;
  jobId: string;
  cvProfileId?: string | null;
  tone: CoverLetterTone;
  language: CoverLetterLanguage;
  content: string;
}

export interface CoverLetterDto {
  id: string;
  userId: string;
  cvProfileId: string | null;
  jobId: string;
  tone: CoverLetterTone;
  language: CoverLetterLanguage;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListCoverLettersForJobInput {
  userId: string;
  jobId: string;
  limit?: number;
}

export interface ListSavedApplicationsInput {
  userId: string;
  status?: ApplicationStatus | "all" | null;
  cursor?: string | null;
  limit?: number;
}

export interface TrackerApplicationDto {
  id: string;
  userId: string;
  jobId: string;
  status: ApplicationStatus;
  notes: string;
  appliedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  jobTitle: string;
  companyName: string;
  companyLogoUrl: string | null;
  sourcePortal: string;
  sourceUrl: string;
  locationRaw: string | null;
  city: string | null;
  workMode: WorkMode;
  employmentType: EmploymentType;
  categoryCluster: CategoryCluster;
  jobStatus: JobStatus;
  matchOverallScore: number | null;
  hasCoverLetter: boolean;
}

export interface ListSavedApplicationsResult {
  items: TrackerApplicationDto[];
  nextCursor: string | null;
  hasNextPage: boolean;
  statusCounts: Record<ApplicationStatus, number>;
  totalAll: number;
}

export interface UpsertSavedApplicationInput {
  userId: string;
  jobId: string;
  status?: ApplicationStatus;
  notes?: string;
}

export interface UpdateSavedApplicationInput {
  userId: string;
  applicationId: string;
  status?: ApplicationStatus;
  notes?: string;
}

export interface DeleteSavedApplicationInput {
  userId: string;
  applicationId: string;
}

export interface SavedApplicationRecordDto {
  id: string;
  userId: string;
  jobId: string;
  status: ApplicationStatus;
  notes: string;
  appliedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const COVER_LETTER_COLUMNS = {
  id: coverLetters.id,
  userId: coverLetters.userId,
  cvProfileId: coverLetters.cvProfileId,
  jobId: coverLetters.jobId,
  tone: coverLetters.tone,
  language: coverLetters.language,
  content: coverLetters.content,
  createdAt: coverLetters.createdAt,
  updatedAt: coverLetters.updatedAt,
} as const;

const SAVED_APPLICATION_COLUMNS = {
  id: savedApplications.id,
  userId: savedApplications.userId,
  jobId: savedApplications.jobId,
  status: savedApplications.status,
  notes: savedApplications.notes,
  appliedAt: savedApplications.appliedAt,
  createdAt: savedApplications.createdAt,
  updatedAt: savedApplications.updatedAt,
} as const;

function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(1, Math.min(max, Math.trunc(limit)));
}

export async function saveCoverLetterForUser(input: SaveCoverLetterInput): Promise<CoverLetterDto> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.jobId)) {
    throw new Error("Invalid userId or jobId for cover letter");
  }

  const trimmedUserId = input.userId.trim();
  const trimmedJobId = input.jobId.trim();
  const content = input.content.trim();
  if (content.length === 0) {
    throw new Error("Cover letter content must not be empty");
  }

  let validatedCvId: string | null = null;
  if (input.cvProfileId !== undefined && input.cvProfileId !== null) {
    if (!isValidUuid(input.cvProfileId)) {
      throw new Error("Invalid cvProfileId for cover letter");
    }
    const candidateCvId = input.cvProfileId.trim();
    const ownedRows = await db
      .select({ id: cvProfiles.id })
      .from(cvProfiles)
      .where(and(eq(cvProfiles.id, candidateCvId), eq(cvProfiles.userId, trimmedUserId)))
      .limit(1);

    if (!ownedRows[0]) {
      throw new Error("Referenced CV profile not found for user");
    }
    validatedCvId = ownedRows[0].id;
  }

  const rows = await db
    .insert(coverLetters)
    .values({
      userId: trimmedUserId,
      jobId: trimmedJobId,
      cvProfileId: validatedCvId,
      tone: input.tone,
      language: input.language,
      content,
    })
    .returning(COVER_LETTER_COLUMNS);

  const created = rows[0];
  if (!created) {
    throw new Error("Failed to save cover letter");
  }
  return created;
}

export async function listCoverLettersForJob(
  input: ListCoverLettersForJobInput,
): Promise<CoverLetterDto[]> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.jobId)) {
    return [];
  }

  const limit = clampLimit(input.limit, DEFAULT_COVER_LETTERS_LIMIT, MAX_COVER_LETTERS_LIMIT);

  return db
    .select(COVER_LETTER_COLUMNS)
    .from(coverLetters)
    .where(
      and(eq(coverLetters.userId, input.userId.trim()), eq(coverLetters.jobId, input.jobId.trim())),
    )
    .orderBy(desc(coverLetters.updatedAt), desc(coverLetters.createdAt), desc(coverLetters.id))
    .limit(limit);
}

const EMPTY_STATUS_COUNTS: Record<ApplicationStatus, number> = {
  saved: 0,
  applied: 0,
  interview: 0,
  offer: 0,
  rejected: 0,
};

interface RawTrackerItemRow {
  id: string;
  userId: string;
  jobId: string;
  status: ApplicationStatus;
  notes: string | null;
  appliedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  jobTitle: string;
  companyName: string;
  companyLogoUrl: string | null;
  sourcePortal: string;
  sourceUrl: string;
  locationRaw: string | null;
  city: string | null;
  workMode: WorkMode;
  employmentType: EmploymentType;
  categoryCluster: CategoryCluster;
  jobStatus: JobStatus;
  matchOverallScore: number | null;
  hasCoverLetter: boolean;
  updatedAtExact: string | null;
}

interface RawTrackerQueryRow {
  totalAll: number;
  countSaved: number;
  countApplied: number;
  countInterview: number;
  countOffer: number;
  countRejected: number;
  itemsJson: RawTrackerItemRow[] | string;
}

function parseJsonArray<T>(value: T[] | string | null | undefined): T[] {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseRequiredDate(value: Date | string, fallback = new Date(0)): Date {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? fallback : value;
  }
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? fallback : new Date(parsed);
}

function parseOptionalDate(value: Date | string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? null : new Date(parsed);
}

function normalizeCount(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return 0;
  }
  return Math.trunc(num);
}

/**
 * Fetches the user's application tracker rows + full per-status KPI counts in strictly 1 SQL query,
 * joining lightweight job card columns + active unlocked CV match score + cover-letter flag.
 */
export async function listSavedApplicationsForUser(
  input: ListSavedApplicationsInput,
): Promise<ListSavedApplicationsResult> {
  if (!isValidUuid(input.userId)) {
    return {
      items: [],
      nextCursor: null,
      hasNextPage: false,
      statusCounts: { ...EMPTY_STATUS_COUNTS },
      totalAll: 0,
    };
  }

  const trimmedUserId = input.userId.trim();
  const pageSize = clampLimit(input.limit, DEFAULT_TRACKER_PAGE_SIZE, MAX_TRACKER_PAGE_SIZE);
  const decodedCursor = input.cursor
    ? decodeCursorOrThrow(input.cursor, trackerCursorSchema)
    : null;

  const statusParam: ApplicationStatus | null =
    input.status && input.status !== "all" ? input.status : null;
  const cursorUpdatedAt: string | null = decodedCursor?.updatedAt ?? null;
  const cursorId: string | null = decodedCursor?.id ?? null;

  const client = getPgClient("pooler");
  const rows = await client<RawTrackerQueryRow[]>`
    WITH user_apps AS MATERIALIZED (
      SELECT
        sa.id,
        sa.user_id,
        sa.job_id,
        sa.status,
        sa.notes,
        sa.applied_at,
        sa.created_at,
        sa.updated_at
      FROM public.saved_applications sa
      WHERE sa.user_id = ${trimmedUserId}::uuid
    ),
    counts AS (
      SELECT
        count(*)::int AS "totalAll",
        count(*) FILTER (WHERE status = 'saved')::int AS "countSaved",
        count(*) FILTER (WHERE status = 'applied')::int AS "countApplied",
        count(*) FILTER (WHERE status = 'interview')::int AS "countInterview",
        count(*) FILTER (WHERE status = 'offer')::int AS "countOffer",
        count(*) FILTER (WHERE status = 'rejected')::int AS "countRejected"
      FROM user_apps
    ),
    paged AS (
      SELECT
        ua.id,
        ua.user_id AS "userId",
        ua.job_id AS "jobId",
        ua.status,
        ua.notes,
        ua.applied_at AS "appliedAt",
        ua.created_at AS "createdAt",
        ua.updated_at AS "updatedAt",
        j.title AS "jobTitle",
        j.company_name AS "companyName",
        j.company_logo_url AS "companyLogoUrl",
        j.source_portal AS "sourcePortal",
        j.source_url AS "sourceUrl",
        j.location_raw AS "locationRaw",
        j.city,
        j.work_mode AS "workMode",
        j.employment_type AS "employmentType",
        j.category_cluster AS "categoryCluster",
        j.status AS "jobStatus",
        jmr.overall_score AS "matchOverallScore",
        EXISTS (
          SELECT 1
          FROM public.cover_letters cl
          WHERE cl.user_id = ua.user_id
            AND cl.job_id = ua.job_id
        ) AS "hasCoverLetter",
        to_char(ua.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedAtExact"
      FROM user_apps ua
      INNER JOIN public.jobs j ON j.id = ua.job_id
      LEFT JOIN public.cv_profiles cp
        ON cp.user_id = ua.user_id
       AND cp.is_active = true
      LEFT JOIN public.job_match_reviews jmr
        ON jmr.cv_profile_id = cp.id
       AND jmr.job_id = ua.job_id
      WHERE (${statusParam}::text IS NULL OR ua.status = ${statusParam}::text)
        AND (
          ${cursorUpdatedAt}::timestamptz IS NULL
          OR (ua.updated_at, ua.id) < (${cursorUpdatedAt}::timestamptz, ${cursorId}::uuid)
        )
      ORDER BY ua.updated_at DESC, ua.id DESC
      LIMIT ${pageSize + 1}
    )
    SELECT
      c."totalAll",
      c."countSaved",
      c."countApplied",
      c."countInterview",
      c."countOffer",
      c."countRejected",
      COALESCE(
        (SELECT jsonb_agg(to_jsonb(p) ORDER BY p."updatedAt" DESC, p.id DESC) FROM paged p),
        '[]'::jsonb
      ) AS "itemsJson"
    FROM counts c
  `;

  const resultRow = rows[0];
  if (!resultRow) {
    return {
      items: [],
      nextCursor: null,
      hasNextPage: false,
      statusCounts: { ...EMPTY_STATUS_COUNTS },
      totalAll: 0,
    };
  }

  const rawItems = parseJsonArray<RawTrackerItemRow>(resultRow.itemsJson);
  const hasNextPage = rawItems.length > pageSize;
  const sliced = hasNextPage ? rawItems.slice(0, pageSize) : rawItems;

  const items: TrackerApplicationDto[] = sliced.map((row) => ({
    id: row.id,
    userId: row.userId,
    jobId: row.jobId,
    status: row.status,
    notes: row.notes ?? "",
    appliedAt: parseOptionalDate(row.appliedAt),
    createdAt: parseRequiredDate(row.createdAt),
    updatedAt: parseRequiredDate(row.updatedAt),
    jobTitle: row.jobTitle,
    companyName: row.companyName,
    companyLogoUrl: row.companyLogoUrl ?? null,
    sourcePortal: row.sourcePortal,
    sourceUrl: row.sourceUrl,
    locationRaw: row.locationRaw ?? null,
    city: row.city ?? null,
    workMode: row.workMode,
    employmentType: row.employmentType,
    categoryCluster: row.categoryCluster,
    jobStatus: row.jobStatus,
    matchOverallScore:
      typeof row.matchOverallScore === "number" && Number.isFinite(row.matchOverallScore)
        ? row.matchOverallScore
        : null,
    hasCoverLetter: Boolean(row.hasCoverLetter),
  }));

  const lastRow = sliced[sliced.length - 1];
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasNextPage && lastItem
      ? encodeCursor(
          {
            updatedAt:
              typeof lastRow?.updatedAtExact === "string" && lastRow.updatedAtExact.length > 0
                ? lastRow.updatedAtExact
                : lastItem.updatedAt.toISOString(),
            id: lastItem.id,
          },
          trackerCursorSchema,
        )
      : null;

  const statusCounts: Record<ApplicationStatus, number> = {
    saved: normalizeCount(resultRow.countSaved),
    applied: normalizeCount(resultRow.countApplied),
    interview: normalizeCount(resultRow.countInterview),
    offer: normalizeCount(resultRow.countOffer),
    rejected: normalizeCount(resultRow.countRejected),
  };

  return {
    items,
    nextCursor,
    hasNextPage,
    statusCounts,
    totalAll: normalizeCount(resultRow.totalAll),
  };
}

export async function upsertSavedApplication(
  input: UpsertSavedApplicationInput,
): Promise<SavedApplicationRecordDto> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.jobId)) {
    throw new Error("Invalid userId or jobId for saved application");
  }

  const trimmedUserId = input.userId.trim();
  const trimmedJobId = input.jobId.trim();
  const status: ApplicationStatus = input.status ?? "saved";
  const initialNotes = input.notes ?? "";
  const now = new Date();
  const isAppliedOrLater = status === "applied" || status === "interview" || status === "offer";

  const conflictSet: {
    status: SQL<ApplicationStatus>;
    notes?: string;
    appliedAt?: SQL<Date | null>;
    updatedAt: Date;
  } = {
    status: sql<ApplicationStatus>`CASE WHEN EXCLUDED.status = 'saved' THEN ${savedApplications.status} ELSE EXCLUDED.status END`,
    updatedAt: now,
  };

  if (input.notes !== undefined) {
    conflictSet.notes = input.notes;
  }

  if (isAppliedOrLater) {
    conflictSet.appliedAt = sql<Date | null>`COALESCE(${savedApplications.appliedAt}, now())`;
  }

  const rows = await db
    .insert(savedApplications)
    .values({
      userId: trimmedUserId,
      jobId: trimmedJobId,
      status,
      notes: initialNotes,
      appliedAt: isAppliedOrLater ? now : null,
    })
    .onConflictDoUpdate({
      target: [savedApplications.userId, savedApplications.jobId],
      set: conflictSet,
    })
    .returning(SAVED_APPLICATION_COLUMNS);

  const upserted = rows[0];
  if (!upserted) {
    throw new Error("Failed to upsert saved application");
  }
  return upserted;
}

export async function updateSavedApplicationForUser(
  input: UpdateSavedApplicationInput,
): Promise<SavedApplicationRecordDto | null> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.applicationId)) {
    return null;
  }

  const trimmedUserId = input.userId.trim();
  const trimmedAppId = input.applicationId.trim();

  if (input.status === undefined && input.notes === undefined) {
    const existing = await db
      .select(SAVED_APPLICATION_COLUMNS)
      .from(savedApplications)
      .where(
        and(eq(savedApplications.id, trimmedAppId), eq(savedApplications.userId, trimmedUserId)),
      )
      .limit(1);
    return existing[0] ?? null;
  }

  const updateSet: {
    status?: ApplicationStatus;
    notes?: string;
    appliedAt?: SQL<Date | null>;
    updatedAt: Date;
  } = {
    updatedAt: new Date(),
  };

  if (input.status !== undefined) {
    updateSet.status = input.status;
    if (input.status === "applied" || input.status === "interview" || input.status === "offer") {
      updateSet.appliedAt = sql<Date | null>`COALESCE(${savedApplications.appliedAt}, now())`;
    }
  }

  if (input.notes !== undefined) {
    updateSet.notes = input.notes;
  }

  const rows = await db
    .update(savedApplications)
    .set(updateSet)
    .where(and(eq(savedApplications.id, trimmedAppId), eq(savedApplications.userId, trimmedUserId)))
    .returning(SAVED_APPLICATION_COLUMNS);

  return rows[0] ?? null;
}

export async function deleteSavedApplicationForUser(
  input: DeleteSavedApplicationInput,
): Promise<{ id: string; jobId: string } | null> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.applicationId)) {
    return null;
  }

  const rows = await db
    .delete(savedApplications)
    .where(
      and(
        eq(savedApplications.id, input.applicationId.trim()),
        eq(savedApplications.userId, input.userId.trim()),
      ),
    )
    .returning({
      id: savedApplications.id,
      jobId: savedApplications.jobId,
    });

  return rows[0] ?? null;
}

export async function getSavedApplicationsByJobIds(
  userId: string,
  jobIds: readonly string[],
): Promise<Record<string, { id: string; status: ApplicationStatus }>> {
  if (!isValidUuid(userId) || jobIds.length === 0) {
    return {};
  }

  const validJobIds = Array.from(
    new Set(jobIds.filter((id) => isValidUuid(id)).map((id) => id.trim())),
  );
  if (validJobIds.length === 0) {
    return {};
  }

  const rows = await db
    .select({
      id: savedApplications.id,
      jobId: savedApplications.jobId,
      status: savedApplications.status,
    })
    .from(savedApplications)
    .where(
      and(
        eq(savedApplications.userId, userId.trim()),
        inArray(savedApplications.jobId, validJobIds),
      ),
    );

  const map: Record<string, { id: string; status: ApplicationStatus }> = {};
  for (const row of rows) {
    map[row.jobId] = {
      id: row.id,
      status: row.status,
    };
  }
  return map;
}
