import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "../client";
import {
  type CvBuilderDocument,
  type CvEducationItem,
  type CvParsedProfile,
  type CvProfile,
  type CvReviewResult,
  type CvReviewRewriteSuggestion,
  type CvSourceType,
  type CvWorkExperienceItem,
  coverLetters,
  cvProfiles,
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  jobMatchReviews,
  type ShareChannel,
  type TargetRoleSource,
} from "../schema/index";
import { isValidUuid } from "./jobs";

const MIN_L2_NORM = 1e-9;

export class InvalidCvVectorError extends Error {
  readonly code = "INVALID_CV_VECTOR" as const;

  constructor(message: string) {
    super(message);
    this.name = "InvalidCvVectorError";
  }
}

export interface CvReviewSectionInput {
  score: number;
  positives?: string[];
  strengths?: string[];
  improvements?: string[];
}

export interface CvReviewResultInput {
  overall_score: number;
  readiness_label: CvReviewResult["readiness_label"];
  general_review: string[];
  top_priorities?: string[];
  sections: {
    profile_contact: CvReviewSectionInput;
    work_experience: CvReviewSectionInput;
    education_achievements: CvReviewSectionInput;
    skills_target_fit: CvReviewSectionInput;
  };
  rewrite_suggestions: CvReviewRewriteSuggestion[];
}

export type CvProfileRecord = Omit<CvProfile, "embedding" | "reviewJson" | "builderJson"> & {
  reviewJson: CvReviewResultInput;
  builderJson?: CvBuilderDocument | null;
  embedding?: number[] | string | null;
};

export interface CvReviewSectionDto {
  score: number;
  positives: string[];
  strengths: string[];
  improvements: string[];
}

export interface CvLockedSectionSummaryDto {
  score: number;
  positivesCount: number;
  strengthsCount: number;
  improvementsCount: number;
  totalTipsCount: number;
}

export interface CvSectionScoresDto {
  profile_contact: number;
  work_experience: number;
  education_achievements: number;
  skills_target_fit: number;
}

export interface CvReviewSectionsDto {
  profile_contact: CvReviewSectionDto;
  work_experience: CvReviewSectionDto;
  education_achievements: CvReviewSectionDto;
  skills_target_fit: CvReviewSectionDto;
}

export interface CvLockedSectionsSummaryMapDto {
  work_experience: CvLockedSectionSummaryDto;
  education_achievements: CvLockedSectionSummaryDto;
  skills_target_fit: CvLockedSectionSummaryDto;
}

export interface CvProfileClientDto {
  id: string;
  label: string;
  fileName: string | null;
  fileSizeBytes: number | null;
  hasStoredFile?: boolean;
  sourceType: CvSourceType;
  targetRole: string | null;
  targetRoleSource: TargetRoleSource;
  isActive: boolean;
  isShareUnlocked: boolean;
  shareUnlockedAt: Date | null;
  shareChannel: ShareChannel | null;
  rawText: string;
  parsedProfile: CvParsedProfile;
  builderJson?: CvBuilderDocument | null;
  overallScore: number;
  readinessLabel: CvReviewResult["readiness_label"];
  generalReview: string[];
  sectionScores: CvSectionScoresDto;
  profileContactSection: CvReviewSectionDto;
  topPriorities: string[];
  sections: CvReviewSectionsDto | null;
  rewrites: CvReviewRewriteSuggestion[];
  lockedSectionsSummary: CvLockedSectionsSummaryMapDto | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ActiveCvStorageInfo {
  id: string;
  storagePath: string | null;
  fileName: string | null;
}

export interface SaveAnalyzedCvProfileInput {
  userId: string;
  label?: string;
  targetRole?: string | null;
  targetRoleSource?: TargetRoleSource;
  sourceType?: "pdf";
  storagePath?: string | null;
  fileName?: string | null;
  fileSizeBytes?: number | null;
  fileSha256?: string | null;
  shareUnlockedAt?: Date | null;
  shareChannel?: ShareChannel | null;
  rawText: string;
  parsedJson: CvParsedProfile;
  reviewJson: CvReviewResult | CvReviewResultInput;
  embedding: readonly number[];
  embeddingModel?: string;
}

export interface SaveBuilderCvProfileInput {
  userId: string;
  label?: string;
  targetRole?: string | null;
  targetRoleSource?: TargetRoleSource;
  rawText: string;
  parsedJson: CvParsedProfile;
  reviewJson: CvReviewResult | CvReviewResultInput;
  builderJson: CvBuilderDocument;
  embedding: readonly number[];
  embeddingModel?: string;
}

export interface UpdateBuilderCvProfileInput {
  userId: string;
  cvId: string;
  targetRole?: string | null;
  targetRoleSource?: TargetRoleSource;
  rawText: string;
  parsedJson: CvParsedProfile;
  reviewJson: CvReviewResult | CvReviewResultInput;
  builderJson: CvBuilderDocument;
  embedding?: readonly number[];
  embeddingModel?: string;
  invalidateMatches?: boolean;
}

export interface UpdateCvParsedProfileInput {
  userId: string;
  cvId: string;
  parsedProfile: CvParsedProfile;
  targetRole?: string | null;
  targetRoleSource?: TargetRoleSource;
  embedding?: readonly number[];
  embeddingModel?: string;
}

export interface UnlockCvShareInput {
  userId: string;
  cvId: string;
  channel: ShareChannel;
}

export interface DeleteCvProfileInput {
  userId: string;
  cvId: string;
}

export interface DeletedCvProfileResult {
  id: string;
  storagePath: string | null;
}

export interface DeleteAllUserCvDataResult {
  deletedCvCount: number;
  deletedStoragePaths: string[];
}

/**
 * Explicit column selection for `cv_profiles` that ALWAYS excludes `embedding`.
 */
export const CV_CLIENT_SOURCE_COLUMNS = {
  id: cvProfiles.id,
  userId: cvProfiles.userId,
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
  builderJson: cvProfiles.builderJson,
  embeddingModel: cvProfiles.embeddingModel,
  isActive: cvProfiles.isActive,
  createdAt: cvProfiles.createdAt,
  updatedAt: cvProfiles.updatedAt,
} as const;

function clampScore(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(num)));
}

function stripNulBytes(value: string): string {
  return value.includes("\u0000") ? value.replaceAll("\u0000", "") : value;
}

function toTrimmedStringOrNull(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = stripNulBytes(value).trim();
  return trimmed.length > 0 ? trimmed : null;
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
    const trimmed = stripNulBytes(item).trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

function normalizeSection(section: CvReviewSectionInput | null | undefined): CvReviewSectionDto {
  const rawPositives =
    Array.isArray(section?.positives) && section.positives.length > 0
      ? section.positives
      : section?.strengths;
  const normalizedPositives = toStringArray(rawPositives);
  const normalizedImprovements = toStringArray(section?.improvements);

  return {
    score: clampScore(section?.score),
    positives: normalizedPositives,
    strengths: [...normalizedPositives],
    improvements: normalizedImprovements,
  };
}

function normalizeReadinessLabel(value: unknown): CvReviewResult["readiness_label"] {
  if (value === "Siap Melamar" || value === "Perlu Poles" || value === "Butuh Perbaikan") {
    return value;
  }
  return "Perlu Poles";
}

function normalizeRewrites(value: unknown): CvReviewRewriteSuggestion[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const rewrites: CvReviewRewriteSuggestion[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const section = toTrimmedStringOrNull(record.section);
    const before = toTrimmedStringOrNull(record.before);
    const after = toTrimmedStringOrNull(record.after);
    if (!section || !before || !after) {
      continue;
    }
    const rationale = toTrimmedStringOrNull(record.rationale);
    rewrites.push(rationale ? { section, before, after, rationale } : { section, before, after });
  }
  return rewrites;
}

function normalizeWorkExperiences(value: unknown): CvWorkExperienceItem[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      company: toTrimmedStringOrNull(item.company),
      role: toTrimmedStringOrNull(item.role),
      industry: toTrimmedStringOrNull(item.industry),
      start_date: toTrimmedStringOrNull(item.start_date),
      end_date: toTrimmedStringOrNull(item.end_date),
      skills: toStringArray(item.skills),
      description: toTrimmedStringOrNull(item.description),
    }));
}

function normalizeEducations(value: unknown): CvEducationItem[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      institution: toTrimmedStringOrNull(item.institution),
      degree_major: toTrimmedStringOrNull(item.degree_major),
      start_year: toTrimmedStringOrNull(item.start_year),
      end_year: toTrimmedStringOrNull(item.end_year),
      achievements: toTrimmedStringOrNull(item.achievements),
    }));
}

export function normalizeCvParsedProfile(
  parsed: CvParsedProfile | null | undefined,
): CvParsedProfile {
  const raw = parsed ?? { skills: [] };
  const rawIdentity = raw.identity;
  const rawYears = raw.years_of_experience;
  const yearsOfExperience =
    typeof rawYears === "number" && Number.isFinite(rawYears)
      ? Math.max(0, Math.min(60, Math.round(rawYears * 10) / 10))
      : null;

  return {
    target_role_used: toTrimmedStringOrNull(raw.target_role_used),
    target_role_source: raw.target_role_source === "user" ? "user" : "auto_detected",
    identity: rawIdentity
      ? {
          full_name: toTrimmedStringOrNull(rawIdentity.full_name),
          email: toTrimmedStringOrNull(rawIdentity.email),
          phone: toTrimmedStringOrNull(rawIdentity.phone),
          location: toTrimmedStringOrNull(rawIdentity.location),
        }
      : {},
    years_of_experience: yearsOfExperience,
    primary_industry: toTrimmedStringOrNull(raw.primary_industry),
    work_experiences: normalizeWorkExperiences(raw.work_experiences) ?? [],
    educations: normalizeEducations(raw.educations) ?? [],
    skills: toStringArray(raw.skills),
    headline: toTrimmedStringOrNull(raw.headline),
    summary: toTrimmedStringOrNull(raw.summary),
    inferred_level: raw.inferred_level ?? null,
    inferred_clusters: Array.isArray(raw.inferred_clusters) ? [...raw.inferred_clusters] : [],
    preferred_city: toTrimmedStringOrNull(raw.preferred_city),
  };
}

export function validateAndNormalizeCvEmbedding(vector: readonly number[]): number[] {
  if (!Array.isArray(vector)) {
    throw new InvalidCvVectorError("CV embedding must be an array of numbers");
  }
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new InvalidCvVectorError(
      `CV embedding must contain exactly ${EMBEDDING_DIMENSIONS} dimensions, received ${vector.length}`,
    );
  }

  let squaredSum = 0;
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i += 1) {
    const val = vector[i];
    if (typeof val !== "number" || !Number.isFinite(val)) {
      throw new InvalidCvVectorError(`CV embedding contains non-finite value at index ${i}`);
    }
    squaredSum += val * val;
  }

  const norm = Math.sqrt(squaredSum);
  if (!Number.isFinite(norm) || norm <= MIN_L2_NORM) {
    throw new InvalidCvVectorError("CV embedding norm is too close to zero");
  }

  const normalized = new Array<number>(EMBEDDING_DIMENSIONS);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i += 1) {
    const val = (vector[i] ?? 0) / norm;
    normalized[i] = Object.is(val, -0) ? 0 : val;
  }
  return normalized;
}

function buildTopPriorities(
  reviewJson: CvReviewResultInput | null | undefined,
  profileContactSection: CvReviewSectionDto,
  generalReview: readonly string[],
): string[] {
  const explicitPriorities = toStringArray(reviewJson?.top_priorities);
  if (explicitPriorities.length > 0) {
    return explicitPriorities.slice(0, 6);
  }

  const workImprovements = toStringArray(reviewJson?.sections?.work_experience?.improvements);
  const eduImprovements = toStringArray(reviewJson?.sections?.education_achievements?.improvements);
  const skillsImprovements = toStringArray(reviewJson?.sections?.skills_target_fit?.improvements);

  const combined = toStringArray([
    ...profileContactSection.improvements,
    ...workImprovements,
    ...eduImprovements,
    ...skillsImprovements,
  ]);

  if (combined.length > 0) {
    return combined.slice(0, 6);
  }

  return generalReview.slice(0, 3);
}

/**
 * Safe client DTO projection for `cv_profiles`.
 * Strictly omits `embedding`, internal `storagePath`, and `fileSha256`.
 * Exposes full 4 sections, rewrites, and priorities immediately while keeping
 * `isShareUnlocked`/`shareUnlockedAt`/`shareChannel` as optional social share tracking.
 */
export function projectCvProfileForClient(row: CvProfileRecord): CvProfileClientDto {
  const isShareUnlocked = Boolean(row.shareUnlockedAt);
  const review = row.reviewJson;
  const rawSections = review?.sections;

  const profileContactSection = normalizeSection(rawSections?.profile_contact);
  const generalReview = toStringArray(review?.general_review);

  const sectionScores: CvSectionScoresDto = {
    profile_contact: profileContactSection.score,
    work_experience: clampScore(rawSections?.work_experience?.score),
    education_achievements: clampScore(rawSections?.education_achievements?.score),
    skills_target_fit: clampScore(rawSections?.skills_target_fit?.score),
  };

  const topPriorities = buildTopPriorities(review, profileContactSection, generalReview);

  const sections: CvReviewSectionsDto = {
    profile_contact: profileContactSection,
    work_experience: normalizeSection(rawSections?.work_experience),
    education_achievements: normalizeSection(rawSections?.education_achievements),
    skills_target_fit: normalizeSection(rawSections?.skills_target_fit),
  };

  const rewrites: CvReviewRewriteSuggestion[] = normalizeRewrites(review?.rewrite_suggestions);

  return {
    id: row.id,
    label: row.label,
    fileName: row.fileName ?? null,
    fileSizeBytes: row.fileSizeBytes ?? null,
    hasStoredFile: Boolean(row.storagePath),
    sourceType: row.sourceType,
    targetRole: row.targetRole ?? null,
    targetRoleSource: row.targetRoleSource,
    isActive: Boolean(row.isActive),
    isShareUnlocked,
    shareUnlockedAt: row.shareUnlockedAt ?? null,
    shareChannel: row.shareChannel ?? null,
    rawText: row.rawText,
    parsedProfile: normalizeCvParsedProfile(row.parsedJson),
    builderJson: row.builderJson ?? null,
    overallScore: clampScore(review?.overall_score),
    readinessLabel: normalizeReadinessLabel(review?.readiness_label),
    generalReview,
    sectionScores,
    profileContactSection,
    topPriorities,
    sections,
    rewrites,
    lockedSectionsSummary: null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function getActiveCvProfileForUser(
  userId: string,
): Promise<CvProfileClientDto | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const rows = await db
    .select(CV_CLIENT_SOURCE_COLUMNS)
    .from(cvProfiles)
    .where(and(eq(cvProfiles.userId, userId.trim()), eq(cvProfiles.isActive, true)))
    .limit(1);

  const row = rows[0];
  return row ? projectCvProfileForClient(row) : null;
}

export async function getCvProfileByIdForUser(
  userId: string,
  cvId: string,
): Promise<CvProfileClientDto | null> {
  if (!isValidUuid(userId) || !isValidUuid(cvId)) {
    return null;
  }

  const rows = await db
    .select(CV_CLIENT_SOURCE_COLUMNS)
    .from(cvProfiles)
    .where(and(eq(cvProfiles.id, cvId.trim()), eq(cvProfiles.userId, userId.trim())))
    .limit(1);

  const row = rows[0];
  return row ? projectCvProfileForClient(row) : null;
}

export async function getCvStoragePathByIdForUser(
  userId: string,
  cvId: string,
): Promise<{ id: string; storagePath: string | null; fileName?: string | null } | null> {
  if (!isValidUuid(userId) || !isValidUuid(cvId)) {
    return null;
  }

  const rows = await db
    .select({
      id: cvProfiles.id,
      storagePath: cvProfiles.storagePath,
      fileName: cvProfiles.fileName,
    })
    .from(cvProfiles)
    .where(and(eq(cvProfiles.id, cvId.trim()), eq(cvProfiles.userId, userId.trim())))
    .limit(1);

  return rows[0] ?? null;
}

export async function listUserCvStoragePaths(userId: string): Promise<string[]> {
  if (!isValidUuid(userId)) {
    return [];
  }

  const rows = await db
    .select({
      storagePath: cvProfiles.storagePath,
    })
    .from(cvProfiles)
    .where(and(eq(cvProfiles.userId, userId.trim()), isNotNull(cvProfiles.storagePath)))
    .orderBy(desc(cvProfiles.createdAt));

  return toStringArray(rows.map((row) => row.storagePath));
}

export async function getActiveCvStorageInfoForUser(
  userId: string,
): Promise<ActiveCvStorageInfo | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const rows = await db
    .select({
      id: cvProfiles.id,
      storagePath: cvProfiles.storagePath,
      fileName: cvProfiles.fileName,
    })
    .from(cvProfiles)
    .where(and(eq(cvProfiles.userId, userId.trim()), eq(cvProfiles.isActive, true)))
    .limit(1);

  return rows[0] ?? null;
}

export interface DuplicateCvCheckResult {
  exactMatch: CvProfileClientDto | null;
  anySameFileMatch: CvProfileClientDto | null;
}

export async function findExistingCvDuplicateForUser(
  userId: string,
  fileSha256: string,
  targetRole?: string | null,
): Promise<DuplicateCvCheckResult> {
  if (!isValidUuid(userId)) {
    return { exactMatch: null, anySameFileMatch: null };
  }

  const normalizedHash = fileSha256.trim().toLowerCase();
  if (normalizedHash.length === 0) {
    return { exactMatch: null, anySameFileMatch: null };
  }

  const normalizedUserId = userId.trim();
  const rows = await db
    .select(CV_CLIENT_SOURCE_COLUMNS)
    .from(cvProfiles)
    .where(and(eq(cvProfiles.userId, normalizedUserId), eq(cvProfiles.fileSha256, normalizedHash)))
    .orderBy(desc(cvProfiles.isActive), desc(cvProfiles.createdAt))
    .limit(10);

  if (rows.length === 0) {
    return { exactMatch: null, anySameFileMatch: null };
  }

  const normalizedTargetRole = toTrimmedStringOrNull(targetRole)?.toLowerCase() ?? null;
  const exactRow = rows.find((row) => {
    if (normalizedTargetRole !== null) {
      return (row.targetRole ?? "").trim().toLowerCase() === normalizedTargetRole;
    }
    return row.targetRoleSource === "auto_detected" || !toTrimmedStringOrNull(row.targetRole);
  });

  const firstRow = rows[0] ?? null;

  return {
    exactMatch: exactRow ? projectCvProfileForClient(exactRow) : null,
    anySameFileMatch: firstRow ? projectCvProfileForClient(firstRow) : null,
  };
}

export async function activateCvProfileByIdForUser(
  userId: string,
  cvId: string,
): Promise<CvProfileClientDto | null> {
  if (!isValidUuid(userId) || !isValidUuid(cvId)) {
    return null;
  }

  const normalizedUserId = userId.trim();
  const normalizedCvId = cvId.trim();

  const updatedRow = await db.transaction(async (tx) => {
    const existingRows = await tx
      .select({ id: cvProfiles.id })
      .from(cvProfiles)
      .where(and(eq(cvProfiles.id, normalizedCvId), eq(cvProfiles.userId, normalizedUserId)))
      .limit(1);

    if (!existingRows[0]) {
      return null;
    }

    const now = new Date();
    await tx
      .update(cvProfiles)
      .set({
        isActive: false,
        updatedAt: now,
      })
      .where(and(eq(cvProfiles.userId, normalizedUserId), eq(cvProfiles.isActive, true)));

    const activatedRows = await tx
      .update(cvProfiles)
      .set({
        isActive: true,
        updatedAt: now,
      })
      .where(and(eq(cvProfiles.id, normalizedCvId), eq(cvProfiles.userId, normalizedUserId)))
      .returning(CV_CLIENT_SOURCE_COLUMNS);

    return activatedRows[0] ?? null;
  });

  return updatedRow ? projectCvProfileForClient(updatedRow) : null;
}

export async function findCvBySha256ForUser(
  userId: string,
  fileSha256: string,
  targetRole?: string | null,
): Promise<CvProfileClientDto | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const normalizedHash = fileSha256.trim().toLowerCase();
  if (normalizedHash.length === 0) {
    return null;
  }

  const normalizedUserId = userId.trim();

  const rows = await db
    .select(CV_CLIENT_SOURCE_COLUMNS)
    .from(cvProfiles)
    .where(and(eq(cvProfiles.userId, normalizedUserId), eq(cvProfiles.fileSha256, normalizedHash)))
    .orderBy(desc(cvProfiles.isActive), desc(cvProfiles.createdAt))
    .limit(10);

  if (rows.length === 0) {
    return null;
  }

  const normalizedTargetRole = toTrimmedStringOrNull(targetRole)?.toLowerCase() ?? null;
  const matchedRow = rows.find((row) => {
    if (normalizedTargetRole !== null) {
      return (row.targetRole ?? "").trim().toLowerCase() === normalizedTargetRole;
    }
    return row.targetRoleSource === "auto_detected" || !toTrimmedStringOrNull(row.targetRole);
  });

  if (!matchedRow) {
    return null;
  }

  if (!matchedRow.isActive) {
    const reactivatedRow = await db.transaction(async (tx) => {
      const now = new Date();
      await tx
        .update(cvProfiles)
        .set({
          isActive: false,
          updatedAt: now,
        })
        .where(and(eq(cvProfiles.userId, normalizedUserId), eq(cvProfiles.isActive, true)));

      const updatedRows = await tx
        .update(cvProfiles)
        .set({
          isActive: true,
          updatedAt: now,
        })
        .where(and(eq(cvProfiles.id, matchedRow.id), eq(cvProfiles.userId, normalizedUserId)))
        .returning(CV_CLIENT_SOURCE_COLUMNS);

      return updatedRows[0] ?? null;
    });

    return reactivatedRow ? projectCvProfileForClient(reactivatedRow) : null;
  }

  return projectCvProfileForClient(matchedRow);
}

export async function saveAnalyzedCvProfile(
  input: SaveAnalyzedCvProfileInput,
): Promise<CvProfileClientDto> {
  if (!isValidUuid(input.userId)) {
    throw new Error("Invalid userId for saving CV profile");
  }
  if (input.sourceType && input.sourceType !== "pdf") {
    throw new Error("Only PDF CV sourceType is supported");
  }

  const normalizedUserId = input.userId.trim();
  const normalizedEmbedding = validateAndNormalizeCvEmbedding(input.embedding);
  const normalizedTargetRole = toTrimmedStringOrNull(input.targetRole);
  const targetRoleSource: TargetRoleSource =
    input.targetRoleSource ?? (normalizedTargetRole ? "user" : "auto_detected");
  const normalizedSha256 = toTrimmedStringOrNull(input.fileSha256)?.toLowerCase() ?? null;
  const normalizedParsed = normalizeCvParsedProfile(input.parsedJson);

  const inserted = await db.transaction(async (tx) => {
    await tx
      .update(cvProfiles)
      .set({
        isActive: false,
        updatedAt: new Date(),
      })
      .where(and(eq(cvProfiles.userId, normalizedUserId), eq(cvProfiles.isActive, true)));

    const rows = await tx
      .insert(cvProfiles)
      .values({
        userId: normalizedUserId,
        label: toTrimmedStringOrNull(input.label) ?? "CV Utama",
        targetRole: normalizedTargetRole,
        targetRoleSource,
        sourceType: "pdf",
        presetKey: null,
        storagePath: toTrimmedStringOrNull(input.storagePath),
        fileName: toTrimmedStringOrNull(input.fileName),
        fileSizeBytes:
          typeof input.fileSizeBytes === "number" && Number.isFinite(input.fileSizeBytes)
            ? Math.max(0, Math.trunc(input.fileSizeBytes))
            : null,
        fileSha256: normalizedSha256,
        shareUnlockedAt: input.shareUnlockedAt ?? null,
        shareChannel: input.shareChannel ?? null,
        rawText: stripNulBytes(input.rawText),
        parsedJson: normalizedParsed,
        reviewJson: input.reviewJson as CvReviewResult,
        embedding: normalizedEmbedding,
        embeddingModel: toTrimmedStringOrNull(input.embeddingModel) ?? DEFAULT_EMBEDDING_MODEL,
        isActive: true,
      })
      .returning(CV_CLIENT_SOURCE_COLUMNS);

    const created = rows[0];
    if (!created) {
      throw new Error("Failed to insert analyzed CV profile");
    }
    return created;
  });

  return projectCvProfileForClient(inserted);
}

export async function saveBuilderCvProfile(
  input: SaveBuilderCvProfileInput,
): Promise<CvProfileClientDto> {
  if (!isValidUuid(input.userId)) {
    throw new Error("Invalid userId for saving builder CV profile");
  }

  const normalizedUserId = input.userId.trim();
  const normalizedEmbedding = validateAndNormalizeCvEmbedding(input.embedding);
  const normalizedTargetRole = toTrimmedStringOrNull(input.targetRole);
  const targetRoleSource: TargetRoleSource =
    input.targetRoleSource ?? (normalizedTargetRole ? "user" : "auto_detected");
  const normalizedParsed = normalizeCvParsedProfile(input.parsedJson);

  const inserted = await db.transaction(async (tx) => {
    await tx
      .update(cvProfiles)
      .set({
        isActive: false,
        updatedAt: new Date(),
      })
      .where(and(eq(cvProfiles.userId, normalizedUserId), eq(cvProfiles.isActive, true)));

    const rows = await tx
      .insert(cvProfiles)
      .values({
        userId: normalizedUserId,
        label: toTrimmedStringOrNull(input.label) ?? "CV Builder ATS",
        targetRole: normalizedTargetRole,
        targetRoleSource,
        sourceType: "builder",
        presetKey: null,
        storagePath: null,
        fileName: null,
        fileSizeBytes: null,
        fileSha256: null,
        shareUnlockedAt: null,
        shareChannel: null,
        rawText: stripNulBytes(input.rawText),
        parsedJson: normalizedParsed,
        reviewJson: input.reviewJson as CvReviewResult,
        builderJson: input.builderJson,
        embedding: normalizedEmbedding,
        embeddingModel: toTrimmedStringOrNull(input.embeddingModel) ?? DEFAULT_EMBEDDING_MODEL,
        isActive: true,
      })
      .returning(CV_CLIENT_SOURCE_COLUMNS);

    const created = rows[0];
    if (!created) {
      throw new Error("Failed to insert builder CV profile");
    }
    return created;
  });

  return projectCvProfileForClient(inserted);
}

export async function updateBuilderCvProfileForUser(
  input: UpdateBuilderCvProfileInput,
): Promise<CvProfileClientDto | null> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.cvId)) {
    return null;
  }

  const normalizedUserId = input.userId.trim();
  const normalizedCvId = input.cvId.trim();
  const normalizedEmbedding =
    input.embedding !== undefined ? validateAndNormalizeCvEmbedding(input.embedding) : undefined;
  const normalizedParsed = normalizeCvParsedProfile(input.parsedJson);

  const updateFields: {
    rawText: string;
    parsedJson: CvParsedProfile;
    reviewJson: CvReviewResult;
    builderJson: CvBuilderDocument;
    targetRole?: string | null;
    targetRoleSource?: TargetRoleSource;
    embedding?: number[];
    embeddingModel?: string;
    updatedAt: Date;
  } = {
    rawText: stripNulBytes(input.rawText),
    parsedJson: normalizedParsed,
    reviewJson: input.reviewJson as CvReviewResult,
    builderJson: input.builderJson,
    updatedAt: new Date(),
  };

  if (input.targetRole !== undefined) {
    const normalizedTargetRole = toTrimmedStringOrNull(input.targetRole);
    updateFields.targetRole = normalizedTargetRole;
    updateFields.targetRoleSource =
      input.targetRoleSource ?? (normalizedTargetRole ? "user" : "auto_detected");
  }

  if (normalizedEmbedding !== undefined) {
    updateFields.embedding = normalizedEmbedding;
    const model = toTrimmedStringOrNull(input.embeddingModel);
    if (model) {
      updateFields.embeddingModel = model;
    }
  }

  const shouldInvalidateMatches = input.invalidateMatches ?? normalizedEmbedding !== undefined;

  const updatedRow = await db.transaction(async (tx) => {
    const rows = await tx
      .update(cvProfiles)
      .set(updateFields)
      .where(and(eq(cvProfiles.id, normalizedCvId), eq(cvProfiles.userId, normalizedUserId)))
      .returning(CV_CLIENT_SOURCE_COLUMNS);

    const updated = rows[0];
    if (!updated) {
      return null;
    }

    if (shouldInvalidateMatches) {
      await tx
        .delete(jobMatchReviews)
        .where(
          and(
            eq(jobMatchReviews.cvProfileId, normalizedCvId),
            eq(jobMatchReviews.userId, normalizedUserId),
          ),
        );
    }

    return updated;
  });

  return updatedRow ? projectCvProfileForClient(updatedRow) : null;
}

export async function updateCvParsedProfileForUser(
  input: UpdateCvParsedProfileInput,
): Promise<CvProfileClientDto | null> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.cvId)) {
    return null;
  }

  const normalizedUserId = input.userId.trim();
  const normalizedCvId = input.cvId.trim();
  const normalizedEmbedding =
    input.embedding !== undefined ? validateAndNormalizeCvEmbedding(input.embedding) : undefined;
  const normalizedParsed = normalizeCvParsedProfile(input.parsedProfile);

  const updateFields: {
    parsedJson: CvParsedProfile;
    targetRole?: string | null;
    targetRoleSource?: TargetRoleSource;
    embedding?: number[];
    embeddingModel?: string;
    updatedAt: Date;
  } = {
    parsedJson: normalizedParsed,
    updatedAt: new Date(),
  };

  if (input.targetRole !== undefined) {
    const normalizedTargetRole = toTrimmedStringOrNull(input.targetRole);
    updateFields.targetRole = normalizedTargetRole;
    updateFields.targetRoleSource =
      input.targetRoleSource ?? (normalizedTargetRole ? "user" : "auto_detected");
  }

  if (normalizedEmbedding !== undefined) {
    updateFields.embedding = normalizedEmbedding;
    const model = toTrimmedStringOrNull(input.embeddingModel);
    if (model) {
      updateFields.embeddingModel = model;
    }
  }

  const updatedRow = await db.transaction(async (tx) => {
    const rows = await tx
      .update(cvProfiles)
      .set(updateFields)
      .where(and(eq(cvProfiles.id, normalizedCvId), eq(cvProfiles.userId, normalizedUserId)))
      .returning(CV_CLIENT_SOURCE_COLUMNS);

    const updated = rows[0];
    if (!updated) {
      return null;
    }

    // Invalidate cached match scores so updated profile/embedding re-scores cleanly.
    await tx
      .delete(jobMatchReviews)
      .where(
        and(
          eq(jobMatchReviews.cvProfileId, normalizedCvId),
          eq(jobMatchReviews.userId, normalizedUserId),
        ),
      );

    return updated;
  });

  return updatedRow ? projectCvProfileForClient(updatedRow) : null;
}

export async function unlockCvShareForUser(
  input: UnlockCvShareInput,
): Promise<CvProfileClientDto | null> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.cvId)) {
    return null;
  }

  const rows = await db
    .update(cvProfiles)
    .set({
      shareUnlockedAt: sql`COALESCE(${cvProfiles.shareUnlockedAt}, now())`,
      shareChannel: sql`COALESCE(${cvProfiles.shareChannel}, ${input.channel})`,
      updatedAt: new Date(),
    })
    .where(and(eq(cvProfiles.id, input.cvId.trim()), eq(cvProfiles.userId, input.userId.trim())))
    .returning(CV_CLIENT_SOURCE_COLUMNS);

  const row = rows[0];
  return row ? projectCvProfileForClient(row) : null;
}

export async function deleteCvProfileForUser(
  input: DeleteCvProfileInput,
): Promise<DeletedCvProfileResult | null> {
  if (!isValidUuid(input.userId) || !isValidUuid(input.cvId)) {
    return null;
  }

  const rows = await db
    .delete(cvProfiles)
    .where(and(eq(cvProfiles.id, input.cvId.trim()), eq(cvProfiles.userId, input.userId.trim())))
    .returning({
      id: cvProfiles.id,
      storagePath: cvProfiles.storagePath,
    });

  return rows[0] ?? null;
}

export async function deleteAllUserCvData(userId: string): Promise<DeleteAllUserCvDataResult> {
  if (!isValidUuid(userId)) {
    return {
      deletedCvCount: 0,
      deletedStoragePaths: [],
    };
  }

  const normalizedUserId = userId.trim();

  return db.transaction(async (tx) => {
    const deletedCvs = await tx
      .delete(cvProfiles)
      .where(eq(cvProfiles.userId, normalizedUserId))
      .returning({
        id: cvProfiles.id,
        storagePath: cvProfiles.storagePath,
      });

    await tx.delete(coverLetters).where(eq(coverLetters.userId, normalizedUserId));

    return {
      deletedCvCount: deletedCvs.length,
      deletedStoragePaths: toStringArray(deletedCvs.map((row) => row.storagePath)),
    };
  });
}
