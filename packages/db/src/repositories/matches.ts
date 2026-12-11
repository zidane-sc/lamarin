import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import { checkDbHealth, db } from "../client";
import { coercePortalLinks, coerceSourcePortals } from "../jobs/canonical";
import { JOB_CARD_COLUMNS } from "../projections/index";
import {
  type CategoryCluster,
  type CvParsedProfile,
  cvProfiles,
  DEFAULT_EMBEDDING_MODEL,
  type DeepMatchAdvice,
  EMBEDDING_DIMENSIONS,
  type EmploymentType,
  type ExperienceLevel,
  jobMatchReviews,
  jobs,
  type TargetRoleSource,
  type WorkMode,
} from "../schema/index";
import { formatPgVectorLiteral } from "./ai-search";
import { normalizeCvParsedProfile } from "./cv";
import { escapeLikePattern, isValidUuid, type JobCardDto } from "./jobs";

const DEFAULT_VECTOR_CANDIDATE_LIMIT = 60 as const;
const MAX_VECTOR_CANDIDATE_LIMIT = 100 as const;
const DEFAULT_SAVED_MATCH_LIMIT = 30 as const;
const MAX_SAVED_MATCH_LIMIT = 60 as const;

let cachedIterativeScanSupport: boolean | null = null;
let iterativeScanCheckInFlight: Promise<boolean> | null = null;

export function resetMatchesIterativeScanCache(): void {
  cachedIterativeScanSupport = null;
  iterativeScanCheckInFlight = null;
}

async function resolveIterativeScanSupport(explicit?: boolean): Promise<boolean> {
  if (typeof explicit === "boolean") {
    return explicit;
  }
  if (cachedIterativeScanSupport !== null) {
    return cachedIterativeScanSupport;
  }
  if (!iterativeScanCheckInFlight) {
    iterativeScanCheckInFlight = checkDbHealth()
      .then((health) => {
        if (health.ok) {
          cachedIterativeScanSupport = health.supportsIterativeScan;
          return health.supportsIterativeScan;
        }
        return false;
      })
      .catch(() => false)
      .finally(() => {
        iterativeScanCheckInFlight = null;
      });
  }
  return iterativeScanCheckInFlight;
}

export interface FindTopVectorJobCandidatesInput {
  cvId: string;
  userId: string;
  limit?: number;
  supportsIterativeScan?: boolean;
}

export interface VectorJobCandidateDto extends Omit<JobCardDto, "matchSummary"> {
  vectorDistance: number | null;
}

export interface FindTopVectorJobCandidatesResult {
  locked: boolean;
  cvFound: boolean;
  cv: {
    id: string;
    targetRole: string | null;
    targetRoleSource: TargetRoleSource;
    parsedProfile: CvParsedProfile;
    shareUnlockedAt: Date | null;
  } | null;
  candidates: VectorJobCandidateDto[];
  usedVectorSearch: boolean;
}

export interface BatchUpsertJobMatchReviewInput {
  userId: string;
  cvProfileId: string;
  jobId: string;
  overallScore: number;
  vectorScore: number;
  skillScore: number;
  fitScore: number;
  matchedSkills: readonly string[];
  missingSkills: readonly string[];
}

export interface JobMatchReviewDto {
  id: string;
  userId: string;
  cvProfileId: string;
  jobId: string;
  overallScore: number;
  vectorScore: number;
  skillScore: number;
  fitScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  deepAdviceJson: DeepMatchAdvice | null;
  createdAt: Date;
}

export interface ListSavedMatchesForCvInput {
  userId: string;
  cvId: string;
  limit?: number;
  cluster?: CategoryCluster | "all" | null;
  workMode?: WorkMode | null;
  employmentType?: EmploymentType | null;
  city?: string | null;
}

export interface SavedJobMatchDto extends JobCardDto {
  vectorScore: number;
  skillScore: number;
  fitScore: number;
  deepAdviceJson: DeepMatchAdvice | null;
  matchCreatedAt: Date;
}

export interface GetJobMatchReviewInput {
  userId: string;
  cvId: string;
  jobId: string;
}

export interface SaveDeepMatchAdviceInput {
  userId: string;
  cvId: string;
  jobId: string;
  advice: DeepMatchAdvice;
  scores?: {
    overallScore: number;
    vectorScore: number;
    skillScore: number;
    fitScore: number;
    matchedSkills: readonly string[];
    missingSkills: readonly string[];
  };
}

const JOB_MATCH_REVIEW_COLUMNS = {
  id: jobMatchReviews.id,
  userId: jobMatchReviews.userId,
  cvProfileId: jobMatchReviews.cvProfileId,
  jobId: jobMatchReviews.jobId,
  overallScore: jobMatchReviews.overallScore,
  vectorScore: jobMatchReviews.vectorScore,
  skillScore: jobMatchReviews.skillScore,
  fitScore: jobMatchReviews.fitScore,
  matchedSkills: jobMatchReviews.matchedSkills,
  missingSkills: jobMatchReviews.missingSkills,
  deepAdviceJson: jobMatchReviews.deepAdviceJson,
  createdAt: jobMatchReviews.createdAt,
} as const;

function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(1, Math.min(max, Math.trunc(limit)));
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      continue;
    }
    const trimmed = item.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

function toDateOrNull(value: Date | string | null | undefined): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? null : new Date(parsed);
}

function toNullableInt(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function extractExecutedRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return result as T[];
  }
  if (result && typeof result === "object" && "rows" in result && Array.isArray(result.rows)) {
    return result.rows as T[];
  }
  return [];
}

function parseVectorEmbedding(raw: number[] | string | null | undefined): number[] {
  if (Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      const inner = trimmed.slice(1, -1).trim();
      if (inner.length === 0) {
        return [];
      }
      return inner.split(",").map((part) => Number.parseFloat(part.trim()));
    }
  }
  throw new Error(`Missing or invalid ${EMBEDDING_DIMENSIONS}-dim CV embedding`);
}

interface RawCandidateRow {
  id: string;
  sourcePortal: string;
  sourceUrl: string;
  sourcePortals?: unknown;
  portalLinks?: unknown;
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
  requiredSkills: string[] | null;
  preferredSkills: string[] | null;
  isFeatured: boolean;
  status: JobCardDto["status"];
  postedAt: Date | string | null;
  expiresAt?: Date | string | null;
  lastSeenAt: Date | string;
  vectorDistance: number | null;
}

function mapRawCandidateRow(row: RawCandidateRow): VectorJobCandidateDto {
  const distanceNum =
    row.vectorDistance === null || row.vectorDistance === undefined
      ? null
      : Number(row.vectorDistance);

  const lastSeenAt = toDateOrNull(row.lastSeenAt) ?? new Date(0);
  const postedAt = toDateOrNull(row.postedAt);
  const portalLinks = coercePortalLinks(row.portalLinks, {
    sourcePortal: row.sourcePortal,
    sourceUrl: row.sourceUrl,
    lastSeenAt,
    postedAt,
  });
  const sourcePortals = coerceSourcePortals(row.sourcePortals, row.sourcePortal, portalLinks);

  return {
    id: row.id,
    sourcePortal: row.sourcePortal,
    sourceUrl: row.sourceUrl,
    sourcePortals,
    portalLinks,
    title: row.title,
    companyName: row.companyName,
    companyLogoUrl: row.companyLogoUrl ?? null,
    locationRaw: row.locationRaw ?? null,
    city: row.city ?? null,
    workMode: row.workMode,
    employmentType: row.employmentType,
    categoryCluster: row.categoryCluster,
    experienceLevel: row.experienceLevel,
    salaryMin: toNullableInt(row.salaryMin),
    salaryMax: toNullableInt(row.salaryMax),
    salaryCurrency: row.salaryCurrency,
    summaryShort: row.summaryShort ?? null,
    requiredSkills: toStringArray(row.requiredSkills),
    preferredSkills: toStringArray(row.preferredSkills),
    isFeatured: Boolean(row.isFeatured),
    status: row.status,
    postedAt,
    expiresAt: toDateOrNull(row.expiresAt),
    lastSeenAt,
    vectorDistance:
      distanceNum !== null && Number.isFinite(distanceNum)
        ? Math.max(0, Math.min(2, distanceNum))
        : null,
  };
}

export async function findTopVectorJobCandidatesForCv(
  input: FindTopVectorJobCandidatesInput,
): Promise<FindTopVectorJobCandidatesResult> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.cvId)) {
    return {
      locked: true,
      cvFound: false,
      cv: null,
      candidates: [],
      usedVectorSearch: false,
    };
  }

  const trimmedUserId = input.userId.trim();
  const trimmedCvId = input.cvId.trim();
  const candidateLimit = clampLimit(
    input.limit,
    DEFAULT_VECTOR_CANDIDATE_LIMIT,
    MAX_VECTOR_CANDIDATE_LIMIT,
  );

  const cvRows = await db
    .select({
      id: cvProfiles.id,
      targetRole: cvProfiles.targetRole,
      targetRoleSource: cvProfiles.targetRoleSource,
      parsedJson: cvProfiles.parsedJson,
      shareUnlockedAt: cvProfiles.shareUnlockedAt,
      embeddingModel: cvProfiles.embeddingModel,
    })
    .from(cvProfiles)
    .where(and(eq(cvProfiles.id, trimmedCvId), eq(cvProfiles.userId, trimmedUserId)))
    .limit(1);

  const cvRow = cvRows[0];
  if (!cvRow) {
    return {
      locked: true,
      cvFound: false,
      cv: null,
      candidates: [],
      usedVectorSearch: false,
    };
  }

  const embeddingRows = await db
    .select({
      embedding: cvProfiles.embedding,
    })
    .from(cvProfiles)
    .where(and(eq(cvProfiles.id, trimmedCvId), eq(cvProfiles.userId, trimmedUserId)))
    .limit(1);

  const cvEmbedding = embeddingRows[0]?.embedding;
  if (!cvEmbedding) {
    return {
      locked: true,
      cvFound: false,
      cv: null,
      candidates: [],
      usedVectorSearch: false,
    };
  }

  const vectorLiteral = formatPgVectorLiteral(parseVectorEmbedding(cvEmbedding));
  const effectiveEmbeddingModel = cvRow.embeddingModel?.trim() || DEFAULT_EMBEDDING_MODEL;
  const applyIterativeScan = await resolveIterativeScanSupport(input.supportsIterativeScan);

  const vectorQuerySql = sql`
    SELECT
      j.id AS "id",
      j.source_portal AS "sourcePortal",
      j.source_url AS "sourceUrl",
      j.source_portals AS "sourcePortals",
      j.portal_links AS "portalLinks",
      j.title AS "title",
      j.company_name AS "companyName",
      j.company_logo_url AS "companyLogoUrl",
      j.location_raw AS "locationRaw",
      j.city AS "city",
      j.work_mode AS "workMode",
      j.employment_type AS "employmentType",
      j.category_cluster AS "categoryCluster",
      j.experience_level AS "experienceLevel",
      j.salary_min AS "salaryMin",
      j.salary_max AS "salaryMax",
      j.salary_currency AS "salaryCurrency",
      j.summary_short AS "summaryShort",
      j.required_skills AS "requiredSkills",
      j.preferred_skills AS "preferredSkills",
      j.is_featured AS "isFeatured",
      j.status AS "status",
      j.posted_at AS "postedAt",
      j.expires_at AS "expiresAt",
      j.last_seen_at AS "lastSeenAt",
      (j.embedding <=> ${vectorLiteral}::vector)::float8 AS "vectorDistance"
    FROM public.jobs j
    WHERE j.status = 'active'
      AND (j.expires_at IS NULL OR j.expires_at > now())
      AND j.embedding IS NOT NULL
      AND j.embedding_model = ${effectiveEmbeddingModel}
    ORDER BY j.embedding <=> ${vectorLiteral}::vector ASC
    LIMIT ${candidateLimit}
  `;

  const fallbackQuerySql = sql`
    SELECT
      j.id AS "id",
      j.source_portal AS "sourcePortal",
      j.source_url AS "sourceUrl",
      j.source_portals AS "sourcePortals",
      j.portal_links AS "portalLinks",
      j.title AS "title",
      j.company_name AS "companyName",
      j.company_logo_url AS "companyLogoUrl",
      j.location_raw AS "locationRaw",
      j.city AS "city",
      j.work_mode AS "workMode",
      j.employment_type AS "employmentType",
      j.category_cluster AS "categoryCluster",
      j.experience_level AS "experienceLevel",
      j.salary_min AS "salaryMin",
      j.salary_max AS "salaryMax",
      j.salary_currency AS "salaryCurrency",
      j.summary_short AS "summaryShort",
      j.required_skills AS "requiredSkills",
      j.preferred_skills AS "preferredSkills",
      j.is_featured AS "isFeatured",
      j.status AS "status",
      j.posted_at AS "postedAt",
      j.expires_at AS "expiresAt",
      j.last_seen_at AS "lastSeenAt",
      NULL::float8 AS "vectorDistance"
    FROM public.jobs j
    WHERE j.status = 'active'
      AND (j.expires_at IS NULL OR j.expires_at > now())
    ORDER BY j.is_featured DESC, j.last_seen_at DESC, j.id DESC
    LIMIT ${candidateLimit}
  `;

  const { rawRows, usedVectorSearch } = await db.transaction(async (tx) => {
    if (applyIterativeScan) {
      await tx.execute(sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
      await tx.execute(sql`SET LOCAL hnsw.max_scan_tuples = 20000`);
      await tx.execute(sql`SET LOCAL hnsw.ef_search = 100`);
    } else {
      await tx.execute(sql`SET LOCAL hnsw.ef_search = 200`);
    }

    const vectorExecuted = await tx.execute(vectorQuerySql);
    const vectorRows = extractExecutedRows<RawCandidateRow>(vectorExecuted);
    if (vectorRows.length > 0) {
      return { rawRows: vectorRows, usedVectorSearch: true };
    }

    const fallbackExecuted = await tx.execute(fallbackQuerySql);
    return {
      rawRows: extractExecutedRows<RawCandidateRow>(fallbackExecuted),
      usedVectorSearch: false,
    };
  });

  return {
    locked: false,
    cvFound: true,
    cv: {
      id: cvRow.id,
      targetRole: cvRow.targetRole ?? null,
      targetRoleSource: cvRow.targetRoleSource,
      parsedProfile: normalizeCvParsedProfile(cvRow.parsedJson),
      shareUnlockedAt: cvRow.shareUnlockedAt,
    },
    candidates: rawRows.map(mapRawCandidateRow),
    usedVectorSearch,
  };
}

export async function batchUpsertJobMatchReviews(
  rows: readonly BatchUpsertJobMatchReviewInput[],
): Promise<JobMatchReviewDto[]> {
  if (!Array.isArray(rows) || rows.length === 0) {
    return [];
  }

  const dedupedByKey = new Map<
    string,
    {
      userId: string;
      cvProfileId: string;
      jobId: string;
      overallScore: number;
      vectorScore: number;
      skillScore: number;
      fitScore: number;
      matchedSkills: string[];
      missingSkills: string[];
    }
  >();

  for (const row of rows) {
    if (!isValidUuid(row.userId) || !isValidUuid(row.cvProfileId) || !isValidUuid(row.jobId)) {
      continue;
    }
    const userId = row.userId.trim();
    const cvProfileId = row.cvProfileId.trim();
    const jobId = row.jobId.trim();
    const dedupeKey = `${cvProfileId}:${jobId}`;

    dedupedByKey.set(dedupeKey, {
      userId,
      cvProfileId,
      jobId,
      overallScore: clampScore(row.overallScore),
      vectorScore: clampScore(row.vectorScore),
      skillScore: clampScore(row.skillScore),
      fitScore: clampScore(row.fitScore),
      matchedSkills: toStringArray(row.matchedSkills),
      missingSkills: toStringArray(row.missingSkills),
    });
  }

  const values = Array.from(dedupedByKey.values());
  if (values.length === 0) {
    return [];
  }

  // Single multi-row batch upsert; explicitly preserves existing `deep_advice_json`.
  return db
    .insert(jobMatchReviews)
    .values(values)
    .onConflictDoUpdate({
      target: [jobMatchReviews.cvProfileId, jobMatchReviews.jobId],
      set: {
        overallScore: sql`excluded.overall_score`,
        vectorScore: sql`excluded.vector_score`,
        skillScore: sql`excluded.skill_score`,
        fitScore: sql`excluded.fit_score`,
        matchedSkills: sql`excluded.matched_skills`,
        missingSkills: sql`excluded.missing_skills`,
      },
    })
    .returning(JOB_MATCH_REVIEW_COLUMNS);
}

export async function listSavedMatchesForCv(
  input: ListSavedMatchesForCvInput,
): Promise<SavedJobMatchDto[]> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.cvId)) {
    return [];
  }

  const trimmedUserId = input.userId.trim();
  const trimmedCvId = input.cvId.trim();
  const limit = clampLimit(input.limit, DEFAULT_SAVED_MATCH_LIMIT, MAX_SAVED_MATCH_LIMIT);

  const conditions: SQL[] = [
    eq(jobMatchReviews.cvProfileId, trimmedCvId),
    eq(jobMatchReviews.userId, trimmedUserId),
    eq(jobs.status, "active"),
    sql`(${jobs.expiresAt} IS NULL OR ${jobs.expiresAt} > now())`,
  ];

  if (input.cluster && input.cluster !== "all") {
    conditions.push(eq(jobs.categoryCluster, input.cluster));
  }
  if (input.workMode) {
    conditions.push(eq(jobs.workMode, input.workMode));
  }
  if (input.employmentType) {
    conditions.push(eq(jobs.employmentType, input.employmentType));
  }
  const normalizedCity = input.city?.trim();
  if (normalizedCity && normalizedCity.length > 0) {
    const cityPattern = `%${escapeLikePattern(normalizedCity)}%`;
    conditions.push(
      sql`(${jobs.city} ILIKE ${cityPattern} ESCAPE '\\' OR ${jobs.locationRaw} ILIKE ${cityPattern} ESCAPE '\\')`,
    );
  }

  const rows = await db
    .select({
      ...JOB_CARD_COLUMNS,
      overallScore: jobMatchReviews.overallScore,
      vectorScore: jobMatchReviews.vectorScore,
      skillScore: jobMatchReviews.skillScore,
      fitScore: jobMatchReviews.fitScore,
      matchedSkills: jobMatchReviews.matchedSkills,
      missingSkills: jobMatchReviews.missingSkills,
      deepAdviceJson: jobMatchReviews.deepAdviceJson,
      matchCreatedAt: jobMatchReviews.createdAt,
    })
    .from(jobMatchReviews)
    .innerJoin(
      cvProfiles,
      and(eq(cvProfiles.id, jobMatchReviews.cvProfileId), eq(cvProfiles.userId, trimmedUserId)),
    )
    .innerJoin(jobs, eq(jobs.id, jobMatchReviews.jobId))
    .where(and(...conditions))
    .orderBy(desc(jobMatchReviews.overallScore), desc(jobs.lastSeenAt), desc(jobs.id))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    sourcePortal: row.sourcePortal,
    sourcePortals: coerceSourcePortals(row.sourcePortals, row.sourcePortal),
    sourceUrl: row.sourceUrl,
    portalLinks: coercePortalLinks(row.portalLinks, {
      sourcePortal: row.sourcePortal,
      sourceUrl: row.sourceUrl,
      lastSeenAt: row.lastSeenAt,
      postedAt: row.postedAt,
    }),
    title: row.title,
    companyName: row.companyName,
    companyLogoUrl: row.companyLogoUrl,
    locationRaw: row.locationRaw,
    city: row.city,
    workMode: row.workMode,
    employmentType: row.employmentType,
    categoryCluster: row.categoryCluster,
    experienceLevel: row.experienceLevel,
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    salaryCurrency: row.salaryCurrency,
    summaryShort: row.summaryShort,
    requiredSkills: row.requiredSkills ?? [],
    preferredSkills: row.preferredSkills ?? [],
    isFeatured: row.isFeatured,
    status: row.status,
    postedAt: row.postedAt,
    expiresAt: row.expiresAt ?? null,
    lastSeenAt: row.lastSeenAt,
    matchSummary: {
      overallScore: row.overallScore,
      matchedSkills: row.matchedSkills ?? [],
      missingSkills: row.missingSkills ?? [],
    },
    vectorScore: row.vectorScore,
    skillScore: row.skillScore,
    fitScore: row.fitScore,
    deepAdviceJson: row.deepAdviceJson ?? null,
    matchCreatedAt: row.matchCreatedAt,
  }));
}

export async function getJobMatchReviewForUser(
  input: GetJobMatchReviewInput,
): Promise<JobMatchReviewDto | null> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.cvId) || !isValidUuid(input.jobId)) {
    return null;
  }

  const trimmedUserId = input.userId.trim();
  const trimmedCvId = input.cvId.trim();
  const trimmedJobId = input.jobId.trim();

  const rows = await db
    .select(JOB_MATCH_REVIEW_COLUMNS)
    .from(jobMatchReviews)
    .innerJoin(
      cvProfiles,
      and(eq(cvProfiles.id, jobMatchReviews.cvProfileId), eq(cvProfiles.userId, trimmedUserId)),
    )
    .where(
      and(
        eq(jobMatchReviews.cvProfileId, trimmedCvId),
        eq(jobMatchReviews.jobId, trimmedJobId),
        eq(jobMatchReviews.userId, trimmedUserId),
      ),
    )
    .limit(1);

  return rows[0] ?? null;
}

export interface GetJobVectorSimilarityInput {
  userId: string;
  cvProfileId: string;
  jobId: string;
}

export async function getJobVectorSimilarityForCv(
  input: GetJobVectorSimilarityInput,
): Promise<number | null> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.cvProfileId) || !isValidUuid(input.jobId)) {
    return null;
  }

  const trimmedUserId = input.userId.trim();
  const trimmedCvId = input.cvProfileId.trim();
  const trimmedJobId = input.jobId.trim();

  const rows = await db
    .select({
      similarity: sql<number | null>`CASE
        WHEN ${cvProfiles.embedding} IS NOT NULL
         AND ${jobs.embedding} IS NOT NULL
         AND ${cvProfiles.embeddingModel} = ${jobs.embeddingModel}
        THEN GREATEST(0, LEAST(1, (1 - (${jobs.embedding} <=> ${cvProfiles.embedding}))::float8))
        ELSE NULL
      END`,
    })
    .from(cvProfiles)
    .innerJoin(jobs, eq(jobs.id, trimmedJobId))
    .where(and(eq(cvProfiles.id, trimmedCvId), eq(cvProfiles.userId, trimmedUserId)))
    .limit(1);

  const rawSimilarity = rows[0]?.similarity;
  if (typeof rawSimilarity === "number" && Number.isFinite(rawSimilarity)) {
    return Math.max(0, Math.min(1, rawSimilarity));
  }
  if (typeof rawSimilarity === "string") {
    const parsed = Number.parseFloat(rawSimilarity);
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.min(1, parsed));
    }
  }

  return null;
}

export async function saveDeepMatchAdvice(
  input: SaveDeepMatchAdviceInput,
): Promise<JobMatchReviewDto | null> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.cvId) || !isValidUuid(input.jobId)) {
    return null;
  }

  const trimmedUserId = input.userId.trim();
  const trimmedCvId = input.cvId.trim();
  const trimmedJobId = input.jobId.trim();

  if (input.scores) {
    const scores = input.scores;
    return db.transaction(async (tx) => {
      const ownedCv = await tx
        .select({ id: cvProfiles.id })
        .from(cvProfiles)
        .where(and(eq(cvProfiles.id, trimmedCvId), eq(cvProfiles.userId, trimmedUserId)))
        .limit(1);

      if (!ownedCv[0]) {
        return null;
      }

      const upserted = await tx
        .insert(jobMatchReviews)
        .values({
          userId: trimmedUserId,
          cvProfileId: trimmedCvId,
          jobId: trimmedJobId,
          overallScore: clampScore(scores.overallScore),
          vectorScore: clampScore(scores.vectorScore),
          skillScore: clampScore(scores.skillScore),
          fitScore: clampScore(scores.fitScore),
          matchedSkills: toStringArray(scores.matchedSkills),
          missingSkills: toStringArray(scores.missingSkills),
          deepAdviceJson: input.advice,
        })
        .onConflictDoUpdate({
          target: [jobMatchReviews.cvProfileId, jobMatchReviews.jobId],
          set: {
            deepAdviceJson: input.advice,
          },
        })
        .returning(JOB_MATCH_REVIEW_COLUMNS);

      return upserted[0] ?? null;
    });
  }

  const rows = await db
    .update(jobMatchReviews)
    .set({
      deepAdviceJson: input.advice,
    })
    .where(
      and(
        eq(jobMatchReviews.cvProfileId, trimmedCvId),
        eq(jobMatchReviews.jobId, trimmedJobId),
        eq(jobMatchReviews.userId, trimmedUserId),
        sql`EXISTS (
          SELECT 1
          FROM public.cv_profiles cp
          WHERE cp.id = ${trimmedCvId}::uuid
            AND cp.user_id = ${trimmedUserId}::uuid
        )`,
      ),
    )
    .returning(JOB_MATCH_REVIEW_COLUMNS);

  return rows[0] ?? null;
}
