import { and, eq, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import { CREDIT_COSTS } from "../credits/constants";
import {
  type AiActionType,
  type AiUsageStatus,
  aiFeatureConfigs,
  type CvParsedProfile,
  type CvReviewResult,
  cvProfiles,
  DEFAULT_EMBEDDING_MODEL,
  type DeepMatchAdvice,
  EMBEDDING_DIMENSIONS,
  jobMatchReviews,
  jobs,
  profiles,
  type ShareChannel,
  type TargetRoleSource,
} from "../schema/index";
import { type CvProfileRecord, projectCvProfileForClient } from "./cv";
import { escapeLikePattern, isValidUuid } from "./jobs";

const MIN_L2_NORM = 1e-9;
const DEFAULT_PAGE_LIMIT = 25 as const;
const MAX_PAGE_LIMIT = 100 as const;
const CONFIG_CACHE_TTL_MS = 10_000 as const;

export interface AiFeatureConfigDto {
  featureKey: AiActionType;
  isEnabled: boolean;
  creditCost: number;
  geminiModel: string | null;
  temperature: number | null;
  maxOutputTokens: number | null;
  burstLimitPerMin: number;
  dailyQuotaLimit: number | null;
  maintenanceMessage: string | null;
  customGuidance: string | null;
  updatedByUserId: string | null;
  updatedAt: Date;
}

export interface ListAiFeatureConfigsResult {
  items: AiFeatureConfigDto[];
  tableMissing: boolean;
}

export interface UpdateAiFeatureConfigInput {
  featureKey: AiActionType;
  isEnabled: boolean;
  creditCost: number;
  geminiModel?: string | null;
  temperature?: number | null;
  maxOutputTokens?: number | null;
  burstLimitPerMin: number;
  dailyQuotaLimit?: number | null;
  maintenanceMessage?: string | null;
  customGuidance?: string | null;
  updatedByUserId?: string | null;
}

export type UpdateAiFeatureConfigResult =
  | {
      ok: true;
      config: AiFeatureConfigDto;
    }
  | {
      ok: false;
      reason: "TABLE_MISSING";
      message: string;
    };

const CANONICAL_AI_FEATURE_ORDER: readonly AiActionType[] = [
  "cv_review",
  "cv_builder",
  "deep_match",
  "nl_search",
] as const;

export const DEFAULT_AI_FEATURE_CONFIGS: Readonly<Record<AiActionType, AiFeatureConfigDto>> = {
  cv_review: {
    featureKey: "cv_review",
    isEnabled: true,
    creditCost: CREDIT_COSTS.CV_REVIEW,
    geminiModel: null,
    temperature: 0.1,
    maxOutputTokens: 2500,
    burstLimitPerMin: 5,
    dailyQuotaLimit: 15,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0),
  },
  cv_builder: {
    featureKey: "cv_builder",
    isEnabled: true,
    creditCost: CREDIT_COSTS.CV_BUILDER,
    geminiModel: null,
    temperature: 0.15,
    maxOutputTokens: 3200,
    burstLimitPerMin: 3,
    dailyQuotaLimit: 10,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0),
  },
  deep_match: {
    featureKey: "deep_match",
    isEnabled: true,
    creditCost: CREDIT_COSTS.DEEP_MATCH,
    geminiModel: null,
    temperature: 0.25,
    maxOutputTokens: 1200,
    burstLimitPerMin: 5,
    dailyQuotaLimit: null,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0),
  },
  nl_search: {
    featureKey: "nl_search",
    isEnabled: true,
    creditCost: CREDIT_COSTS.NL_SEARCH,
    geminiModel: null,
    temperature: null,
    maxOutputTokens: null,
    burstLimitPerMin: 6,
    dailyQuotaLimit: null,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0),
  },
};

let aiFeatureConfigCache: {
  map: Map<AiActionType, AiFeatureConfigDto>;
  expiresAt: number;
} | null = null;

export function resetAiFeatureConfigCacheForTests(): void {
  aiFeatureConfigCache = null;
}

function isUndefinedTableError(error: unknown): boolean {
  const visited = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !visited.has(current)) {
    visited.add(current);
    const record = current as { code?: unknown; cause?: unknown };
    if (record.code === "42P01") {
      return true;
    }
    current = record.cause;
  }
  return false;
}

function clampLimit(limit: number | undefined, fallback: number = DEFAULT_PAGE_LIMIT): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(1, Math.min(MAX_PAGE_LIMIT, Math.trunc(limit)));
}

function clampPage(page: number | undefined): number {
  if (typeof page !== "number" || !Number.isFinite(page)) {
    return 1;
  }
  return Math.max(1, Math.trunc(page));
}

function toNonNegInt(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.trunc(num)) : 0;
}

function toNullableScore(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(num)));
}

function normalizeOptionalString(value: string | null | undefined, maxLen: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.slice(0, maxLen);
}

function normalizeEmbeddingVectorForCv(raw: readonly number[]): number[] {
  if (!Array.isArray(raw) || raw.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`CV embedding vector must contain exactly ${EMBEDDING_DIMENSIONS} numbers.`);
  }
  let sumSquares = 0;
  const values: number[] = [];
  for (const entry of raw) {
    if (typeof entry !== "number" || !Number.isFinite(entry)) {
      throw new Error("CV embedding vector contains non-finite numbers.");
    }
    sumSquares += entry * entry;
    values.push(entry);
  }
  const norm = Math.sqrt(sumSquares);
  if (!Number.isFinite(norm) || norm <= MIN_L2_NORM) {
    throw new Error("CV embedding vector L2 norm is zero.");
  }
  return values.map((v) => v / norm);
}

function cloneDefaultConfig(featureKey: AiActionType): AiFeatureConfigDto {
  const base = DEFAULT_AI_FEATURE_CONFIGS[featureKey];
  return {
    ...base,
    updatedAt: new Date(base.updatedAt.getTime()),
  };
}

function normalizeConfigRow(row: typeof aiFeatureConfigs.$inferSelect): AiFeatureConfigDto {
  return {
    featureKey: row.featureKey,
    isEnabled: Boolean(row.isEnabled),
    creditCost: Math.max(0, Math.min(1000, Math.trunc(row.creditCost))),
    geminiModel: row.geminiModel?.trim() || null,
    temperature:
      typeof row.temperature === "number" && Number.isFinite(row.temperature)
        ? Math.max(0, Math.min(2, Math.round(row.temperature * 100) / 100))
        : null,
    maxOutputTokens:
      typeof row.maxOutputTokens === "number" && Number.isFinite(row.maxOutputTokens)
        ? Math.max(256, Math.min(8192, Math.trunc(row.maxOutputTokens)))
        : null,
    burstLimitPerMin: Math.max(1, Math.min(120, Math.trunc(row.burstLimitPerMin))),
    dailyQuotaLimit:
      typeof row.dailyQuotaLimit === "number" && Number.isFinite(row.dailyQuotaLimit)
        ? Math.max(1, Math.min(5000, Math.trunc(row.dailyQuotaLimit)))
        : null,
    maintenanceMessage: row.maintenanceMessage?.trim() || null,
    customGuidance: row.customGuidance?.trim() || null,
    updatedByUserId: row.updatedByUserId ?? null,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt : new Date(row.updatedAt),
  };
}

export async function listAiFeatureConfigs(): Promise<ListAiFeatureConfigsResult> {
  try {
    const rows = await db.select().from(aiFeatureConfigs);
    const map = new Map<AiActionType, AiFeatureConfigDto>();
    for (const row of rows) {
      if (CANONICAL_AI_FEATURE_ORDER.includes(row.featureKey)) {
        map.set(row.featureKey, normalizeConfigRow(row));
      }
    }
    const items = CANONICAL_AI_FEATURE_ORDER.map((key) => map.get(key) ?? cloneDefaultConfig(key));
    if (!(process.env.NODE_ENV === "test" || Boolean(process.env.VITEST))) {
      aiFeatureConfigCache = {
        map: new Map(items.map((item) => [item.featureKey, item])),
        expiresAt: Date.now() + CONFIG_CACHE_TTL_MS,
      };
    }
    return { items, tableMissing: false };
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return {
        items: CANONICAL_AI_FEATURE_ORDER.map(cloneDefaultConfig),
        tableMissing: true,
      };
    }
    throw error;
  }
}

export async function getAiFeatureRuntimeConfig(
  featureKey: AiActionType,
): Promise<AiFeatureConfigDto> {
  if (
    !(process.env.NODE_ENV === "test" || Boolean(process.env.VITEST)) &&
    aiFeatureConfigCache &&
    aiFeatureConfigCache.expiresAt > Date.now()
  ) {
    const cached = aiFeatureConfigCache.map.get(featureKey);
    if (cached) {
      return cached;
    }
  }

  try {
    const res = await listAiFeatureConfigs();
    return (
      res.items.find((item) => item.featureKey === featureKey) ?? cloneDefaultConfig(featureKey)
    );
  } catch {
    return cloneDefaultConfig(featureKey);
  }
}

export async function getEffectiveAiCreditCosts(): Promise<{
  CV_REVIEW: number;
  CV_BUILDER: number;
  NL_SEARCH: number;
  DEEP_MATCH: number;
  CV_REEMBED: number;
  COVER_LETTER: number;
  availability: Record<AiActionType, { isEnabled: boolean; maintenanceMessage: string | null }>;
}> {
  let items: AiFeatureConfigDto[];
  try {
    const res = await listAiFeatureConfigs();
    items = res.items;
  } catch {
    items = CANONICAL_AI_FEATURE_ORDER.map(cloneDefaultConfig);
  }

  const byKey = new Map(items.map((item) => [item.featureKey, item]));
  const cv = byKey.get("cv_review") ?? cloneDefaultConfig("cv_review");
  const builder = byKey.get("cv_builder") ?? cloneDefaultConfig("cv_builder");
  const deep = byKey.get("deep_match") ?? cloneDefaultConfig("deep_match");
  const search = byKey.get("nl_search") ?? cloneDefaultConfig("nl_search");

  return {
    CV_REVIEW: cv.creditCost,
    CV_BUILDER: builder.creditCost,
    NL_SEARCH: search.creditCost,
    DEEP_MATCH: deep.creditCost,
    CV_REEMBED: CREDIT_COSTS.CV_REEMBED,
    COVER_LETTER: CREDIT_COSTS.COVER_LETTER,
    availability: {
      cv_review: { isEnabled: cv.isEnabled, maintenanceMessage: cv.maintenanceMessage },
      cv_builder: { isEnabled: builder.isEnabled, maintenanceMessage: builder.maintenanceMessage },
      deep_match: { isEnabled: deep.isEnabled, maintenanceMessage: deep.maintenanceMessage },
      nl_search: { isEnabled: search.isEnabled, maintenanceMessage: search.maintenanceMessage },
    },
  };
}

export async function updateAiFeatureConfig(
  input: UpdateAiFeatureConfigInput,
): Promise<UpdateAiFeatureConfigResult> {
  const geminiModel = normalizeOptionalString(input.geminiModel, 120);
  const maintenanceMessage = normalizeOptionalString(input.maintenanceMessage, 320);
  const customGuidance = normalizeOptionalString(input.customGuidance, 1500);
  const temperature =
    typeof input.temperature === "number" && Number.isFinite(input.temperature)
      ? Math.max(0, Math.min(2, Math.round(input.temperature * 100) / 100))
      : null;
  const maxOutputTokens =
    typeof input.maxOutputTokens === "number" && Number.isFinite(input.maxOutputTokens)
      ? Math.max(256, Math.min(8192, Math.trunc(input.maxOutputTokens)))
      : null;
  const dailyQuotaLimit =
    typeof input.dailyQuotaLimit === "number" && Number.isFinite(input.dailyQuotaLimit)
      ? Math.max(1, Math.min(5000, Math.trunc(input.dailyQuotaLimit)))
      : null;
  const updatedByUserId =
    input.updatedByUserId && isValidUuid(input.updatedByUserId)
      ? input.updatedByUserId.trim()
      : null;
  const now = new Date();

  try {
    const rows = await db
      .insert(aiFeatureConfigs)
      .values({
        featureKey: input.featureKey,
        isEnabled: Boolean(input.isEnabled),
        creditCost: Math.max(0, Math.min(1000, Math.trunc(input.creditCost))),
        geminiModel,
        temperature: input.featureKey === "nl_search" ? null : temperature,
        maxOutputTokens: input.featureKey === "nl_search" ? null : maxOutputTokens,
        burstLimitPerMin: Math.max(1, Math.min(120, Math.trunc(input.burstLimitPerMin))),
        dailyQuotaLimit:
          input.featureKey === "cv_review" || input.featureKey === "cv_builder"
            ? dailyQuotaLimit
            : null,
        maintenanceMessage,
        customGuidance: input.featureKey === "nl_search" ? null : customGuidance,
        updatedByUserId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: aiFeatureConfigs.featureKey,
        set: {
          isEnabled: Boolean(input.isEnabled),
          creditCost: Math.max(0, Math.min(1000, Math.trunc(input.creditCost))),
          geminiModel,
          temperature: input.featureKey === "nl_search" ? null : temperature,
          maxOutputTokens: input.featureKey === "nl_search" ? null : maxOutputTokens,
          burstLimitPerMin: Math.max(1, Math.min(120, Math.trunc(input.burstLimitPerMin))),
          dailyQuotaLimit:
            input.featureKey === "cv_review" || input.featureKey === "cv_builder"
              ? dailyQuotaLimit
              : null,
          maintenanceMessage,
          customGuidance: input.featureKey === "nl_search" ? null : customGuidance,
          updatedByUserId,
          updatedAt: now,
        },
      })
      .returning();

    aiFeatureConfigCache = null;
    const saved = rows[0] ? normalizeConfigRow(rows[0]) : cloneDefaultConfig(input.featureKey);
    return { ok: true, config: saved };
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return {
        ok: false,
        reason: "TABLE_MISSING",
        message:
          "Tabel ai_feature_configs belum tersedia. Jalankan migrasi `pnpm db:migrate` (0007_ai_control_center.sql) terlebih dahulu.",
      };
    }
    throw error;
  }
}

// ==============================================================================
// 2. AI CV Review Management (`cv_profiles`)
// ==============================================================================

export interface AdminCvReviewSummaryDto {
  totalCvs: number;
  activeCvs: number;
  shareUnlockedCvs: number;
  avgOverallScore: number;
  missingVectorCvs: number;
}

export interface AdminCvReviewListItemDto {
  id: string;
  userId: string;
  userEmail: string;
  userFullName: string | null;
  label: string;
  targetRole: string | null;
  targetRoleSource: TargetRoleSource;
  fileName: string | null;
  fileSizeBytes: number | null;
  isActive: boolean;
  isShareUnlocked: boolean;
  shareUnlockedAt: Date | null;
  shareChannel: ShareChannel | null;
  overallScore: number | null;
  readinessLabel: string | null;
  skillsCount: number;
  matchCount: number;
  hasEmbedding: boolean;
  embeddingModel: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListAdminCvReviewsInput {
  q?: string | null;
  readiness?: "all" | CvReviewResult["readiness_label"] | null;
  shareStatus?: "all" | "unlocked" | "locked" | null;
  activeOnly?: boolean;
  page?: number;
  limit?: number;
}

export interface ListAdminCvReviewsResult {
  summary: AdminCvReviewSummaryDto;
  items: AdminCvReviewListItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminCvReviewDetailDto extends AdminCvReviewListItemDto {
  storagePath: string | null;
  fileSha256: string | null;
  rawTextPreview: string;
  parsedProfile: CvParsedProfile;
  generalReview: string[];
  topPriorities: string[];
  sectionScores: {
    profile_contact: number;
    work_experience: number;
    education_achievements: number;
    skills_target_fit: number;
  };
  sections: {
    profile_contact: { score: number; positives: string[]; improvements: string[] };
    work_experience: { score: number; positives: string[]; improvements: string[] };
    education_achievements: { score: number; positives: string[]; improvements: string[] };
    skills_target_fit: { score: number; positives: string[]; improvements: string[] };
  } | null;
  rewrites: CvReviewResult["rewrite_suggestions"];
  deepMatchCount: number;
}

export async function listAdminCvReviews(
  input: ListAdminCvReviewsInput = {},
): Promise<ListAdminCvReviewsResult> {
  const pageSize = clampLimit(input.limit, DEFAULT_PAGE_LIMIT);
  const page = clampPage(input.page);
  const offset = (page - 1) * pageSize;
  const client = getPgClient("pooler");

  const normalizedQ = input.q?.trim() ?? "";
  const qPattern = normalizedQ.length > 0 ? `%${escapeLikePattern(normalizedQ)}%` : null;
  const readiness = input.readiness ?? "all";
  const shareStatus = input.shareStatus ?? "all";
  const activeOnly = Boolean(input.activeOnly);

  const summaryPromise = client<
    Array<{
      totalCvs: number;
      activeCvs: number;
      shareUnlockedCvs: number;
      avgOverallScore: number;
      missingVectorCvs: number;
    }>
  >`
    SELECT
      COUNT(*)::int AS "totalCvs",
      COUNT(*) FILTER (WHERE is_active = true)::int AS "activeCvs",
      COUNT(*) FILTER (WHERE share_unlocked_at IS NOT NULL)::int AS "shareUnlockedCvs",
      COALESCE(
        ROUND(
          AVG((review_json->>'overall_score')::numeric)
          FILTER (WHERE (review_json->>'overall_score') ~ '^[0-9]+(\\.[0-9]+)?$')
        )::int,
        0
      ) AS "avgOverallScore",
      COUNT(*) FILTER (
        WHERE embedding IS NULL OR embedding_model <> ${DEFAULT_EMBEDDING_MODEL}
      )::int AS "missingVectorCvs"
    FROM public.cv_profiles
  `;

  const countPromise = client<Array<{ count: number }>>`
    SELECT COUNT(*)::int AS "count"
    FROM public.cv_profiles cv
    INNER JOIN public.profiles p ON p.id = cv.user_id
    WHERE (${qPattern}::text IS NULL
        OR p.email ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(p.full_name, '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(cv.target_role, '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(cv.file_name, '') ILIKE ${qPattern} ESCAPE '\\'
        OR cv.label ILIKE ${qPattern} ESCAPE '\\')
      AND (${readiness}::text = 'all' OR COALESCE(cv.review_json->>'readiness_label', '') = ${readiness}::text)
      AND (
        ${shareStatus}::text = 'all'
        OR (${shareStatus}::text = 'unlocked' AND cv.share_unlocked_at IS NOT NULL)
        OR (${shareStatus}::text = 'locked' AND cv.share_unlocked_at IS NULL)
      )
      AND (${activeOnly}::boolean = false OR cv.is_active = true)
  `;

  const listPromise = client<
    Array<{
      id: string;
      userId: string;
      userEmail: string;
      userFullName: string | null;
      label: string;
      targetRole: string | null;
      targetRoleSource: TargetRoleSource;
      fileName: string | null;
      fileSizeBytes: number | null;
      isActive: boolean;
      shareUnlockedAt: Date | null;
      shareChannel: ShareChannel | null;
      overallScore: number | string | null;
      readinessLabel: string | null;
      skillsCount: number;
      matchCount: number;
      hasEmbedding: boolean;
      embeddingModel: string;
      createdAt: Date;
      updatedAt: Date;
    }>
  >`
    SELECT
      cv.id,
      cv.user_id AS "userId",
      p.email AS "userEmail",
      p.full_name AS "userFullName",
      cv.label,
      cv.target_role AS "targetRole",
      cv.target_role_source AS "targetRoleSource",
      cv.file_name AS "fileName",
      cv.file_size_bytes AS "fileSizeBytes",
      cv.is_active AS "isActive",
      cv.share_unlocked_at AS "shareUnlockedAt",
      cv.share_channel AS "shareChannel",
      CASE
        WHEN (cv.review_json->>'overall_score') ~ '^[0-9]+(\\.[0-9]+)?$'
        THEN ROUND((cv.review_json->>'overall_score')::numeric)::int
        ELSE NULL
      END AS "overallScore",
      cv.review_json->>'readiness_label' AS "readinessLabel",
      CASE
        WHEN jsonb_typeof(cv.parsed_json->'skills') = 'array'
        THEN jsonb_array_length(cv.parsed_json->'skills')::int
        ELSE 0
      END AS "skillsCount",
      COALESCE(mr.match_count, 0)::int AS "matchCount",
      (cv.embedding IS NOT NULL)::boolean AS "hasEmbedding",
      cv.embedding_model AS "embeddingModel",
      cv.created_at AS "createdAt",
      cv.updated_at AS "updatedAt"
    FROM public.cv_profiles cv
    INNER JOIN public.profiles p ON p.id = cv.user_id
    LEFT JOIN (
      SELECT cv_profile_id, COUNT(*)::int AS match_count
      FROM public.job_match_reviews
      GROUP BY cv_profile_id
    ) mr ON mr.cv_profile_id = cv.id
    WHERE (${qPattern}::text IS NULL
        OR p.email ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(p.full_name, '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(cv.target_role, '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(cv.file_name, '') ILIKE ${qPattern} ESCAPE '\\'
        OR cv.label ILIKE ${qPattern} ESCAPE '\\')
      AND (${readiness}::text = 'all' OR COALESCE(cv.review_json->>'readiness_label', '') = ${readiness}::text)
      AND (
        ${shareStatus}::text = 'all'
        OR (${shareStatus}::text = 'unlocked' AND cv.share_unlocked_at IS NOT NULL)
        OR (${shareStatus}::text = 'locked' AND cv.share_unlocked_at IS NULL)
      )
      AND (${activeOnly}::boolean = false OR cv.is_active = true)
    ORDER BY cv.created_at DESC, cv.id DESC
    LIMIT ${pageSize}
    OFFSET ${offset}
  `;

  const [summaryRows, countRows, rows] = await Promise.all([
    summaryPromise,
    countPromise,
    listPromise,
  ]);

  const totalCount = toNonNegInt(countRows[0]?.count);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const summaryRow = summaryRows[0];

  return {
    summary: {
      totalCvs: toNonNegInt(summaryRow?.totalCvs),
      activeCvs: toNonNegInt(summaryRow?.activeCvs),
      shareUnlockedCvs: toNonNegInt(summaryRow?.shareUnlockedCvs),
      avgOverallScore: toNonNegInt(summaryRow?.avgOverallScore),
      missingVectorCvs: toNonNegInt(summaryRow?.missingVectorCvs),
    },
    items: rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      userEmail: row.userEmail,
      userFullName: row.userFullName ?? null,
      label: row.label,
      targetRole: row.targetRole ?? null,
      targetRoleSource: row.targetRoleSource,
      fileName: row.fileName ?? null,
      fileSizeBytes: row.fileSizeBytes ?? null,
      isActive: Boolean(row.isActive),
      isShareUnlocked: Boolean(row.shareUnlockedAt),
      shareUnlockedAt: row.shareUnlockedAt ?? null,
      shareChannel: row.shareChannel ?? null,
      overallScore: toNullableScore(row.overallScore),
      readinessLabel: row.readinessLabel ?? null,
      skillsCount: toNonNegInt(row.skillsCount),
      matchCount: toNonNegInt(row.matchCount),
      hasEmbedding: Boolean(row.hasEmbedding),
      embeddingModel: row.embeddingModel,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function getAdminCvReviewDetail(cvId: string): Promise<AdminCvReviewDetailDto | null> {
  if (!isValidUuid(cvId)) {
    return null;
  }
  const normalizedId = cvId.trim();

  const [rowRows, matchStatsRows] = await Promise.all([
    db
      .select({
        id: cvProfiles.id,
        userId: cvProfiles.userId,
        userEmail: profiles.email,
        userFullName: profiles.fullName,
        label: cvProfiles.label,
        targetRole: cvProfiles.targetRole,
        targetRoleSource: cvProfiles.targetRoleSource,
        sourceType: cvProfiles.sourceType,
        presetKey: cvProfiles.presetKey,
        storagePath: cvProfiles.storagePath,
        fileName: cvProfiles.fileName,
        fileSizeBytes: cvProfiles.fileSizeBytes,
        fileSha256: cvProfiles.fileSha256,
        shareUnlockedAt: cvProfiles.shareUnlockedAt,
        shareChannel: cvProfiles.shareChannel,
        rawText: cvProfiles.rawText,
        parsedJson: cvProfiles.parsedJson,
        reviewJson: cvProfiles.reviewJson,
        embeddingModel: cvProfiles.embeddingModel,
        hasEmbedding: sql<boolean>`(${cvProfiles.embedding} IS NOT NULL)::boolean`,
        isActive: cvProfiles.isActive,
        createdAt: cvProfiles.createdAt,
        updatedAt: cvProfiles.updatedAt,
      })
      .from(cvProfiles)
      .innerJoin(profiles, eq(profiles.id, cvProfiles.userId))
      .where(eq(cvProfiles.id, normalizedId))
      .limit(1),
    db
      .select({
        matchCount: sql<number>`COUNT(*)::int`,
        deepMatchCount: sql<number>`COUNT(*) FILTER (WHERE ${jobMatchReviews.deepAdviceJson} IS NOT NULL)::int`,
      })
      .from(jobMatchReviews)
      .where(eq(jobMatchReviews.cvProfileId, normalizedId)),
  ]);

  const row = rowRows[0];
  if (!row) {
    return null;
  }

  const clientDto = projectCvProfileForClient(row as unknown as CvProfileRecord);
  const matchStats = matchStatsRows[0];

  return {
    id: row.id,
    userId: row.userId,
    userEmail: row.userEmail,
    userFullName: row.userFullName ?? null,
    label: clientDto.label,
    targetRole: clientDto.targetRole,
    targetRoleSource: clientDto.targetRoleSource,
    fileName: clientDto.fileName,
    fileSizeBytes: clientDto.fileSizeBytes,
    storagePath: row.storagePath ?? null,
    fileSha256: row.fileSha256 ?? null,
    isActive: clientDto.isActive,
    isShareUnlocked: clientDto.isShareUnlocked,
    shareUnlockedAt: clientDto.shareUnlockedAt,
    shareChannel: clientDto.shareChannel,
    overallScore: clientDto.overallScore,
    readinessLabel: clientDto.readinessLabel,
    skillsCount: clientDto.parsedProfile.skills.length,
    matchCount: toNonNegInt(matchStats?.matchCount),
    deepMatchCount: toNonNegInt(matchStats?.deepMatchCount),
    hasEmbedding: Boolean(row.hasEmbedding),
    embeddingModel: row.embeddingModel,
    rawTextPreview: clientDto.rawText.slice(0, 3000),
    parsedProfile: clientDto.parsedProfile,
    generalReview: clientDto.generalReview,
    topPriorities: clientDto.topPriorities,
    sectionScores: clientDto.sectionScores,
    sections: clientDto.sections,
    rewrites: clientDto.rewrites,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function unlockAdminCvShare(cvId: string): Promise<{
  id: string;
  userId: string;
  label: string;
  fileName: string | null;
  shareUnlockedAt: Date;
  shareChannel: ShareChannel;
} | null> {
  if (!isValidUuid(cvId)) {
    return null;
  }
  const now = new Date();
  const rows = await db
    .update(cvProfiles)
    .set({
      shareUnlockedAt: sql`COALESCE(${cvProfiles.shareUnlockedAt}, now())`,
      shareChannel: sql`COALESCE(${cvProfiles.shareChannel}, 'copy_text')`,
      updatedAt: now,
    })
    .where(eq(cvProfiles.id, cvId.trim()))
    .returning({
      id: cvProfiles.id,
      userId: cvProfiles.userId,
      label: cvProfiles.label,
      fileName: cvProfiles.fileName,
      shareUnlockedAt: cvProfiles.shareUnlockedAt,
      shareChannel: cvProfiles.shareChannel,
    });

  const updated = rows[0];
  if (!updated) {
    return null;
  }
  return {
    id: updated.id,
    userId: updated.userId,
    label: updated.label,
    fileName: updated.fileName ?? null,
    shareUnlockedAt: updated.shareUnlockedAt ?? now,
    shareChannel: updated.shareChannel ?? "copy_text",
  };
}

export async function getAdminCvForReembed(cvId: string): Promise<{
  id: string;
  userId: string;
  userEmail: string;
  label: string;
  fileName: string | null;
  targetRole: string | null;
  parsedProfile: CvParsedProfile;
} | null> {
  if (!isValidUuid(cvId)) {
    return null;
  }
  const rows = await db
    .select({
      id: cvProfiles.id,
      userId: cvProfiles.userId,
      userEmail: profiles.email,
      label: cvProfiles.label,
      fileName: cvProfiles.fileName,
      targetRole: cvProfiles.targetRole,
      parsedJson: cvProfiles.parsedJson,
    })
    .from(cvProfiles)
    .innerJoin(profiles, eq(profiles.id, cvProfiles.userId))
    .where(eq(cvProfiles.id, cvId.trim()))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    userId: row.userId,
    userEmail: row.userEmail,
    label: row.label,
    fileName: row.fileName ?? null,
    targetRole: row.targetRole ?? null,
    parsedProfile: row.parsedJson,
  };
}

export async function updateAdminCvEmbedding(input: {
  cvId: string;
  embedding: readonly number[];
  embeddingModel?: string;
}): Promise<boolean> {
  if (!isValidUuid(input.cvId)) {
    return false;
  }
  const normalized = normalizeEmbeddingVectorForCv(input.embedding);
  const rows = await db
    .update(cvProfiles)
    .set({
      embedding: normalized,
      embeddingModel: input.embeddingModel?.trim() || DEFAULT_EMBEDDING_MODEL,
      updatedAt: new Date(),
    })
    .where(eq(cvProfiles.id, input.cvId.trim()))
    .returning({ id: cvProfiles.id });

  return Boolean(rows[0]);
}

export async function deleteAdminCvProfile(cvId: string): Promise<{
  id: string;
  userId: string;
  label: string;
  fileName: string | null;
  storagePath: string | null;
  isActive: boolean;
} | null> {
  if (!isValidUuid(cvId)) {
    return null;
  }
  const rows = await db.delete(cvProfiles).where(eq(cvProfiles.id, cvId.trim())).returning({
    id: cvProfiles.id,
    userId: cvProfiles.userId,
    label: cvProfiles.label,
    fileName: cvProfiles.fileName,
    storagePath: cvProfiles.storagePath,
    isActive: cvProfiles.isActive,
  });

  return rows[0] ?? null;
}

// ==============================================================================
// 3. AI Deep Review Management (`job_match_reviews`)
// ==============================================================================

export interface AdminDeepMatchSummaryDto {
  totalMatchRows: number;
  withDeepAdviceCount: number;
  avgOverallScore: number;
}

export interface AdminDeepMatchListItemDto {
  id: string;
  userId: string;
  userEmail: string;
  userFullName: string | null;
  cvProfileId: string;
  cvLabel: string;
  jobId: string;
  jobTitle: string;
  companyName: string;
  sourcePortal: string;
  overallScore: number;
  vectorScore: number;
  skillScore: number;
  fitScore: number;
  matchedSkillsCount: number;
  missingSkillsCount: number;
  hasDeepAdvice: boolean;
  createdAt: Date;
}

export interface AdminDeepMatchDetailDto extends AdminDeepMatchListItemDto {
  matchedSkills: string[];
  missingSkills: string[];
  deepAdviceJson: DeepMatchAdvice | null;
}

export interface ListAdminDeepMatchReviewsInput {
  q?: string | null;
  onlyWithAdvice?: boolean;
  page?: number;
  limit?: number;
}

export interface ListAdminDeepMatchReviewsResult {
  summary: AdminDeepMatchSummaryDto;
  items: AdminDeepMatchListItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listAdminDeepMatchReviews(
  input: ListAdminDeepMatchReviewsInput = {},
): Promise<ListAdminDeepMatchReviewsResult> {
  const pageSize = clampLimit(input.limit, DEFAULT_PAGE_LIMIT);
  const page = clampPage(input.page);
  const offset = (page - 1) * pageSize;
  const client = getPgClient("pooler");

  const normalizedQ = input.q?.trim() ?? "";
  const qPattern = normalizedQ.length > 0 ? `%${escapeLikePattern(normalizedQ)}%` : null;
  const onlyWithAdvice = input.onlyWithAdvice ?? true;

  const summaryPromise = client<
    Array<{
      totalMatchRows: number;
      withDeepAdviceCount: number;
      avgOverallScore: number;
    }>
  >`
    SELECT
      COUNT(*)::int AS "totalMatchRows",
      COUNT(*) FILTER (WHERE deep_advice_json IS NOT NULL)::int AS "withDeepAdviceCount",
      COALESCE(ROUND(AVG(overall_score))::int, 0) AS "avgOverallScore"
    FROM public.job_match_reviews
  `;

  const countPromise = client<Array<{ count: number }>>`
    SELECT COUNT(*)::int AS "count"
    FROM public.job_match_reviews jmr
    INNER JOIN public.profiles p ON p.id = jmr.user_id
    INNER JOIN public.jobs j ON j.id = jmr.job_id
    WHERE (${onlyWithAdvice}::boolean = false OR jmr.deep_advice_json IS NOT NULL)
      AND (${qPattern}::text IS NULL
        OR p.email ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(p.full_name, '') ILIKE ${qPattern} ESCAPE '\\'
        OR j.title ILIKE ${qPattern} ESCAPE '\\'
        OR j.company_name ILIKE ${qPattern} ESCAPE '\\')
  `;

  const listPromise = client<
    Array<{
      id: string;
      userId: string;
      userEmail: string;
      userFullName: string | null;
      cvProfileId: string;
      cvLabel: string;
      jobId: string;
      jobTitle: string;
      companyName: string;
      sourcePortal: string;
      overallScore: number;
      vectorScore: number;
      skillScore: number;
      fitScore: number;
      matchedSkillsCount: number;
      missingSkillsCount: number;
      hasDeepAdvice: boolean;
      createdAt: Date;
    }>
  >`
    SELECT
      jmr.id,
      jmr.user_id AS "userId",
      p.email AS "userEmail",
      p.full_name AS "userFullName",
      jmr.cv_profile_id AS "cvProfileId",
      cv.label AS "cvLabel",
      jmr.job_id AS "jobId",
      j.title AS "jobTitle",
      j.company_name AS "companyName",
      j.source_portal AS "sourcePortal",
      jmr.overall_score AS "overallScore",
      jmr.vector_score AS "vectorScore",
      jmr.skill_score AS "skillScore",
      jmr.fit_score AS "fitScore",
      COALESCE(cardinality(jmr.matched_skills), 0)::int AS "matchedSkillsCount",
      COALESCE(cardinality(jmr.missing_skills), 0)::int AS "missingSkillsCount",
      (jmr.deep_advice_json IS NOT NULL)::boolean AS "hasDeepAdvice",
      jmr.created_at AS "createdAt"
    FROM public.job_match_reviews jmr
    INNER JOIN public.profiles p ON p.id = jmr.user_id
    INNER JOIN public.cv_profiles cv ON cv.id = jmr.cv_profile_id
    INNER JOIN public.jobs j ON j.id = jmr.job_id
    WHERE (${onlyWithAdvice}::boolean = false OR jmr.deep_advice_json IS NOT NULL)
      AND (${qPattern}::text IS NULL
        OR p.email ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(p.full_name, '') ILIKE ${qPattern} ESCAPE '\\'
        OR j.title ILIKE ${qPattern} ESCAPE '\\'
        OR j.company_name ILIKE ${qPattern} ESCAPE '\\')
    ORDER BY jmr.created_at DESC, jmr.id DESC
    LIMIT ${pageSize}
    OFFSET ${offset}
  `;

  const [summaryRows, countRows, rows] = await Promise.all([
    summaryPromise,
    countPromise,
    listPromise,
  ]);

  const totalCount = toNonNegInt(countRows[0]?.count);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const summaryRow = summaryRows[0];

  return {
    summary: {
      totalMatchRows: toNonNegInt(summaryRow?.totalMatchRows),
      withDeepAdviceCount: toNonNegInt(summaryRow?.withDeepAdviceCount),
      avgOverallScore: toNonNegInt(summaryRow?.avgOverallScore),
    },
    items: rows.map((row) => ({
      ...row,
      userFullName: row.userFullName ?? null,
      overallScore: toNonNegInt(row.overallScore),
      vectorScore: toNonNegInt(row.vectorScore),
      skillScore: toNonNegInt(row.skillScore),
      fitScore: toNonNegInt(row.fitScore),
      matchedSkillsCount: toNonNegInt(row.matchedSkillsCount),
      missingSkillsCount: toNonNegInt(row.missingSkillsCount),
      hasDeepAdvice: Boolean(row.hasDeepAdvice),
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function getAdminDeepMatchDetail(
  reviewId: string,
): Promise<AdminDeepMatchDetailDto | null> {
  if (!isValidUuid(reviewId)) {
    return null;
  }

  const rows = await db
    .select({
      id: jobMatchReviews.id,
      userId: jobMatchReviews.userId,
      userEmail: profiles.email,
      userFullName: profiles.fullName,
      cvProfileId: jobMatchReviews.cvProfileId,
      cvLabel: cvProfiles.label,
      jobId: jobMatchReviews.jobId,
      jobTitle: jobs.title,
      companyName: jobs.companyName,
      sourcePortal: jobs.sourcePortal,
      overallScore: jobMatchReviews.overallScore,
      vectorScore: jobMatchReviews.vectorScore,
      skillScore: jobMatchReviews.skillScore,
      fitScore: jobMatchReviews.fitScore,
      matchedSkills: jobMatchReviews.matchedSkills,
      missingSkills: jobMatchReviews.missingSkills,
      deepAdviceJson: jobMatchReviews.deepAdviceJson,
      createdAt: jobMatchReviews.createdAt,
    })
    .from(jobMatchReviews)
    .innerJoin(profiles, eq(profiles.id, jobMatchReviews.userId))
    .innerJoin(cvProfiles, eq(cvProfiles.id, jobMatchReviews.cvProfileId))
    .innerJoin(jobs, eq(jobs.id, jobMatchReviews.jobId))
    .where(eq(jobMatchReviews.id, reviewId.trim()))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  const matchedSkills = Array.isArray(row.matchedSkills) ? row.matchedSkills : [];
  const missingSkills = Array.isArray(row.missingSkills) ? row.missingSkills : [];

  return {
    id: row.id,
    userId: row.userId,
    userEmail: row.userEmail,
    userFullName: row.userFullName ?? null,
    cvProfileId: row.cvProfileId,
    cvLabel: row.cvLabel,
    jobId: row.jobId,
    jobTitle: row.jobTitle,
    companyName: row.companyName,
    sourcePortal: row.sourcePortal,
    overallScore: toNonNegInt(row.overallScore),
    vectorScore: toNonNegInt(row.vectorScore),
    skillScore: toNonNegInt(row.skillScore),
    fitScore: toNonNegInt(row.fitScore),
    matchedSkillsCount: matchedSkills.length,
    missingSkillsCount: missingSkills.length,
    hasDeepAdvice: Boolean(row.deepAdviceJson),
    matchedSkills,
    missingSkills,
    deepAdviceJson: row.deepAdviceJson ?? null,
    createdAt: row.createdAt,
  };
}

export async function resetAdminDeepMatchAdvice(input: {
  reviewId?: string;
  jobId?: string;
  resetAllWithAdvice?: boolean;
}): Promise<{ affectedCount: number; scope: "single" | "job" | "all"; targetLabel: string }> {
  if (input.reviewId) {
    if (!isValidUuid(input.reviewId)) {
      return { affectedCount: 0, scope: "single", targetLabel: input.reviewId };
    }
    const rows = await db
      .update(jobMatchReviews)
      .set({ deepAdviceJson: null })
      .where(eq(jobMatchReviews.id, input.reviewId.trim()))
      .returning({ id: jobMatchReviews.id });
    return {
      affectedCount: rows.length,
      scope: "single",
      targetLabel: input.reviewId.trim(),
    };
  }

  if (input.jobId) {
    if (!isValidUuid(input.jobId)) {
      return { affectedCount: 0, scope: "job", targetLabel: input.jobId };
    }
    const rows = await db
      .update(jobMatchReviews)
      .set({ deepAdviceJson: null })
      .where(
        and(
          eq(jobMatchReviews.jobId, input.jobId.trim()),
          sql`${jobMatchReviews.deepAdviceJson} IS NOT NULL`,
        ),
      )
      .returning({ id: jobMatchReviews.id });
    return {
      affectedCount: rows.length,
      scope: "job",
      targetLabel: `Lowongan ${input.jobId.trim()}`,
    };
  }

  if (input.resetAllWithAdvice) {
    const rows = await db
      .update(jobMatchReviews)
      .set({ deepAdviceJson: null })
      .where(sql`${jobMatchReviews.deepAdviceJson} IS NOT NULL`)
      .returning({ id: jobMatchReviews.id });
    return {
      affectedCount: rows.length,
      scope: "all",
      targetLabel: "Semua Cache Saran Taktis AI",
    };
  }

  return { affectedCount: 0, scope: "single", targetLabel: "-" };
}

// ==============================================================================
// 4. AI Search L2 Cache Explorer (`query_embedding_cache`)
// ==============================================================================

export interface AdminQueryCacheSummaryDto {
  totalEntries: number;
  activeEntries: number;
  expiredEntries: number;
  totalHits: number;
}

export interface AdminQueryCacheItemDto {
  cacheKey: string;
  embeddingModel: string;
  hitCount: number;
  lastHitAt: Date;
  createdAt: Date;
  expiresAt: Date;
  isExpired: boolean;
}

export interface ListAdminQueryCacheInput {
  q?: string | null;
  status?: "all" | "active" | "expired" | null;
  page?: number;
  limit?: number;
}

export interface ListAdminQueryCacheResult {
  summary: AdminQueryCacheSummaryDto;
  items: AdminQueryCacheItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listAdminQueryEmbeddingCache(
  input: ListAdminQueryCacheInput = {},
): Promise<ListAdminQueryCacheResult> {
  const pageSize = clampLimit(input.limit, DEFAULT_PAGE_LIMIT);
  const page = clampPage(input.page);
  const offset = (page - 1) * pageSize;
  const client = getPgClient("pooler");

  const normalizedQ = input.q?.trim().toLowerCase() ?? "";
  const qPattern = normalizedQ.length > 0 ? `%${escapeLikePattern(normalizedQ)}%` : null;
  const status = input.status ?? "all";

  const summaryPromise = client<
    Array<{
      totalEntries: number;
      activeEntries: number;
      expiredEntries: number;
      totalHits: number;
    }>
  >`
    SELECT
      COUNT(*)::int AS "totalEntries",
      COUNT(*) FILTER (WHERE expires_at > now())::int AS "activeEntries",
      COUNT(*) FILTER (WHERE expires_at <= now())::int AS "expiredEntries",
      COALESCE(SUM(hit_count), 0)::int AS "totalHits"
    FROM public.query_embedding_cache
  `;

  const countPromise = client<Array<{ count: number }>>`
    SELECT COUNT(*)::int AS "count"
    FROM public.query_embedding_cache
    WHERE (${qPattern}::text IS NULL OR cache_key ILIKE ${qPattern} ESCAPE '\\' OR embedding_model ILIKE ${qPattern} ESCAPE '\\')
      AND (
        ${status}::text = 'all'
        OR (${status}::text = 'active' AND expires_at > now())
        OR (${status}::text = 'expired' AND expires_at <= now())
      )
  `;

  const listPromise = client<
    Array<{
      cacheKey: string;
      embeddingModel: string;
      hitCount: number;
      lastHitAt: Date;
      createdAt: Date;
      expiresAt: Date;
      isExpired: boolean;
    }>
  >`
    SELECT
      cache_key AS "cacheKey",
      embedding_model AS "embeddingModel",
      hit_count::int AS "hitCount",
      last_hit_at AS "lastHitAt",
      created_at AS "createdAt",
      expires_at AS "expiresAt",
      (expires_at <= now())::boolean AS "isExpired"
    FROM public.query_embedding_cache
    WHERE (${qPattern}::text IS NULL OR cache_key ILIKE ${qPattern} ESCAPE '\\' OR embedding_model ILIKE ${qPattern} ESCAPE '\\')
      AND (
        ${status}::text = 'all'
        OR (${status}::text = 'active' AND expires_at > now())
        OR (${status}::text = 'expired' AND expires_at <= now())
      )
    ORDER BY (expires_at > now()) DESC, hit_count DESC, last_hit_at DESC
    LIMIT ${pageSize}
    OFFSET ${offset}
  `;

  const [summaryRows, countRows, rows] = await Promise.all([
    summaryPromise,
    countPromise,
    listPromise,
  ]);

  const totalCount = toNonNegInt(countRows[0]?.count);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const summaryRow = summaryRows[0];

  return {
    summary: {
      totalEntries: toNonNegInt(summaryRow?.totalEntries),
      activeEntries: toNonNegInt(summaryRow?.activeEntries),
      expiredEntries: toNonNegInt(summaryRow?.expiredEntries),
      totalHits: toNonNegInt(summaryRow?.totalHits),
    },
    items: rows.map((row) => ({
      ...row,
      hitCount: toNonNegInt(row.hitCount),
      isExpired: Boolean(row.isExpired),
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function deleteAdminQueryCacheEntry(
  cacheKey: string,
): Promise<{ deleted: boolean; cacheKey: string }> {
  const normalizedKey = cacheKey.trim().toLowerCase();
  if (!normalizedKey || normalizedKey.length > 128) {
    return { deleted: false, cacheKey: normalizedKey };
  }
  const client = getPgClient("pooler");
  const res = await client`
    DELETE FROM public.query_embedding_cache
    WHERE cache_key = ${normalizedKey}
  `;
  return {
    deleted: (res.count ?? 0) > 0,
    cacheKey: normalizedKey,
  };
}

export async function purgeAdminQueryCache(
  mode: "expired" | "all",
): Promise<{ deletedCount: number; mode: "expired" | "all" }> {
  const client = getPgClient("pooler");
  const res =
    mode === "all"
      ? await client`DELETE FROM public.query_embedding_cache`
      : await client`DELETE FROM public.query_embedding_cache WHERE expires_at <= now()`;

  return {
    deletedCount: res.count ?? 0,
    mode,
  };
}

// ==============================================================================
// 5. AI Usage Logs Explorer (`ai_usage_logs`)
// ==============================================================================

export interface AdminAiUsageLogItemDto {
  id: string;
  userId: string;
  userEmail: string;
  userFullName: string | null;
  actionType: AiActionType;
  status: AiUsageStatus;
  latencyMs: number | null;
  metadataJson: Record<string, unknown>;
  createdAt: Date;
}

export interface ListAdminAiUsageLogsInput {
  q?: string | null;
  actionType?: "all" | AiActionType | null;
  status?: "all" | AiUsageStatus | null;
  page?: number;
  limit?: number;
}

export interface ListAdminAiUsageLogsResult {
  items: AdminAiUsageLogItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listAdminAiUsageLogs(
  input: ListAdminAiUsageLogsInput = {},
): Promise<ListAdminAiUsageLogsResult> {
  const pageSize = clampLimit(input.limit, 30);
  const page = clampPage(input.page);
  const offset = (page - 1) * pageSize;
  const client = getPgClient("pooler");

  const normalizedQ = input.q?.trim() ?? "";
  const qPattern = normalizedQ.length > 0 ? `%${escapeLikePattern(normalizedQ)}%` : null;
  const actionType = input.actionType ?? "all";
  const status = input.status ?? "all";

  const countPromise = client<Array<{ count: number }>>`
    SELECT COUNT(*)::int AS "count"
    FROM public.ai_usage_logs aul
    INNER JOIN public.profiles p ON p.id = aul.user_id
    WHERE (${actionType}::text = 'all' OR aul.action_type = ${actionType}::text)
      AND (${status}::text = 'all' OR aul.status = ${status}::text)
      AND (${qPattern}::text IS NULL
        OR p.email ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(p.full_name, '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'reason', '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'degradedReason', '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'errorMessage', '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'httpStatus', '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'operation', '') ILIKE ${qPattern} ESCAPE '\\')
  `;

  const listPromise = client<
    Array<{
      id: string;
      userId: string;
      userEmail: string;
      userFullName: string | null;
      actionType: AiActionType;
      status: AiUsageStatus;
      latencyMs: number | null;
      metadataJson: Record<string, unknown> | null;
      createdAt: Date;
    }>
  >`
    SELECT
      aul.id,
      aul.user_id AS "userId",
      p.email AS "userEmail",
      p.full_name AS "userFullName",
      aul.action_type AS "actionType",
      aul.status,
      aul.latency_ms AS "latencyMs",
      aul.metadata_json AS "metadataJson",
      aul.created_at AS "createdAt"
    FROM public.ai_usage_logs aul
    INNER JOIN public.profiles p ON p.id = aul.user_id
    WHERE (${actionType}::text = 'all' OR aul.action_type = ${actionType}::text)
      AND (${status}::text = 'all' OR aul.status = ${status}::text)
      AND (${qPattern}::text IS NULL
        OR p.email ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(p.full_name, '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'reason', '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'degradedReason', '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'errorMessage', '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'httpStatus', '') ILIKE ${qPattern} ESCAPE '\\'
        OR COALESCE(aul.metadata_json->>'operation', '') ILIKE ${qPattern} ESCAPE '\\')
    ORDER BY aul.created_at DESC, aul.id DESC
    LIMIT ${pageSize}
    OFFSET ${offset}
  `;

  const [countRows, rows] = await Promise.all([countPromise, listPromise]);
  const totalCount = toNonNegInt(countRows[0]?.count);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    items: rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      userEmail: row.userEmail,
      userFullName: row.userFullName ?? null,
      actionType: row.actionType,
      status: row.status,
      latencyMs:
        typeof row.latencyMs === "number" && Number.isFinite(row.latencyMs)
          ? Math.max(0, Math.round(row.latencyMs))
          : null,
      metadataJson:
        row.metadataJson && typeof row.metadataJson === "object" ? row.metadataJson : {},
      createdAt: row.createdAt,
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function cleanupOldAiUsageLogs(retentionDays = 90): Promise<number> {
  const safeDays = Number.isFinite(retentionDays)
    ? Math.max(7, Math.min(3650, Math.trunc(retentionDays)))
    : 90;
  const client = getPgClient("pooler");
  const res = await client`
    DELETE FROM public.ai_usage_logs
    WHERE created_at < now() - make_interval(days => ${safeDays})
  `;
  return Math.max(0, Math.trunc(Number(res.count ?? 0) || 0));
}
