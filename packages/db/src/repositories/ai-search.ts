import { and, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { checkDbHealth, getDb } from "../client";
import { coercePortalLinks, coerceSourcePortals } from "../jobs/canonical";
import { JOB_CARD_COLUMNS } from "../projections/index";
import {
  type AiActionType,
  type AiUsageMetadata,
  type AiUsageStatus,
  aiUsageLogs,
  type CategoryCluster,
  type CvParsedProfile,
  cvProfiles,
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  type EmploymentType,
  type ExperienceLevel,
  jobMatchReviews,
  jobs,
  type WorkMode,
} from "../schema/index";
import {
  buildSkillSearchCandidates,
  escapeLikePattern,
  isValidUuid,
  type JobCardDto,
  type JobMatchSummaryDto,
} from "./jobs";

export const AI_SEARCH_HOURLY_LIMIT = 30 as const;
export const DEFAULT_AI_SEARCH_LIMIT = 24 as const;
export const MAX_AI_SEARCH_LIMIT = 60 as const;
export const MIN_RESULTS_BEFORE_RELAXATION = 3 as const;
const MAX_RESULTS_BEFORE_QUALITY_RELAXATION = 12 as const;

const HNSW_CANDIDATE_MULTIPLIER = 3;
const MIN_HNSW_CANDIDATES = MAX_AI_SEARCH_LIMIT * HNSW_CANDIDATE_MULTIPLIER;
const MIN_TRIGRAM_MATCH_THRESHOLD = 0.12;

const QUERY_STOPWORDS: Readonly<Record<string, true>> = {
  dan: true,
  atau: true,
  yang: true,
  di: true,
  ke: true,
  dari: true,
  untuk: true,
  dengan: true,
  pada: true,
  cari: true,
  carikan: true,
  lowongan: true,
  loker: true,
  kerja: true,
  pekerjaan: true,
  karir: true,
  karier: true,
  posisi: true,
  role: true,
  bidang: true,
  gaji: true,
  minimal: true,
  min: true,
  sekitar: true,
  sistem: true,
  tipe: true,
  level: true,
  pengalaman: true,
  kota: true,
  area: true,
  wilayah: true,
  daerah: true,
};

export interface AiQuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
}

export interface AiUsageQuotaInput {
  userId: string;
  actionType: AiActionType;
  limit: number;
  windowSeconds: number;
  includeStatuses?: readonly AiUsageStatus[];
  operation?: string;
}

export interface RecordAiUsageLogInput {
  userId: string;
  actionType: AiActionType;
  status: AiUsageStatus;
  latencyMs?: number;
  metadataJson?: AiUsageMetadata;
}

export interface HybridSearchFilters {
  cluster?: CategoryCluster | null;
  workMode?: WorkMode | null;
  workModes?: WorkMode[] | null;
  employmentType?: EmploymentType | null;
  employmentTypes?: EmploymentType[] | null;
  experienceLevel?: ExperienceLevel | null;
  city?: string | null;
  skills?: string[];
  salaryMin?: number | null;
}

export interface HybridSearchInput {
  query: string;
  normalizedQuery: string;
  roleTerms?: string[];
  filters: HybridSearchFilters;
  queryEmbedding?: number[] | null;
  limit?: number;
  offset?: number;
  activeUnlockedCvId?: string | null;
  activeCvUserId?: string | null;
  supportsIterativeScan?: boolean;
}

export interface HybridSearchItemDto extends JobCardDto {
  relevanceScore: number;
  vectorSimilarity: number | null;
  keywordScore: number;
  matchedTerms: string[];
}

export type RelaxedFilterKey =
  | "salaryMin"
  | "city"
  | "workMode"
  | "employmentType"
  | "experienceLevel"
  | "cluster";

export interface HybridSearchResult {
  items: HybridSearchItemDto[];
  totalCandidates: number;
  relaxed: boolean;
  relaxedFilters: RelaxedFilterKey[];
  relaxationMessage: string | null;
  usedVectorSearch: boolean;
  iterativeScanApplied: boolean;
}

export interface RelaxationStep {
  relaxedFilters: RelaxedFilterKey[];
  filters: HybridSearchFilters;
}

export class InvalidSearchVectorError extends Error {
  readonly code = "INVALID_SEARCH_VECTOR" as const;

  constructor(message: string) {
    super(message);
    this.name = "InvalidSearchVectorError";
  }
}

const NON_REMOTE_RELAXATION_TIERS: ReadonlyArray<readonly RelaxedFilterKey[]> = [
  ["salaryMin"],
  ["experienceLevel"],
  ["cluster"],
  ["workMode"],
  ["city"],
  ["employmentType"],
];

const PURE_REMOTE_RELAXATION_TIERS: ReadonlyArray<readonly RelaxedFilterKey[]> = [
  ["salaryMin"],
  ["city"],
  ["experienceLevel"],
  ["cluster"],
  ["workMode"],
  ["employmentType"],
];

const RELAXATION_LABEL_BY_KEY: Readonly<Record<RelaxedFilterKey, string>> = {
  salaryMin: "estimasi gaji",
  city: "lokasi",
  workMode: "sistem kerja",
  experienceLevel: "level pengalaman",
  employmentType: "tipe pekerjaan",
  cluster: "bidang pekerjaan",
};

const ITERATIVE_SCAN_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedIterativeScanSupport: { supported: boolean; expiresAt: number } | null = null;
let iterativeScanCheckInFlight: Promise<boolean> | null = null;

export function resetIterativeScanSupportCache(): void {
  cachedIterativeScanSupport = null;
  iterativeScanCheckInFlight = null;
}

async function resolveIterativeScanSupport(explicit?: boolean): Promise<boolean> {
  if (typeof explicit === "boolean") {
    return explicit;
  }
  const now = Date.now();
  if (cachedIterativeScanSupport !== null && cachedIterativeScanSupport.expiresAt > now) {
    return cachedIterativeScanSupport.supported;
  }
  if (!iterativeScanCheckInFlight) {
    iterativeScanCheckInFlight = checkDbHealth()
      .then((health) => {
        if (health.ok) {
          cachedIterativeScanSupport = {
            supported: health.supportsIterativeScan,
            expiresAt: Date.now() + ITERATIVE_SCAN_CACHE_TTL_MS,
          };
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

function parseTimestampMs(value: Date | string | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

const VALID_AI_USAGE_STATUSES: Readonly<Record<AiUsageStatus, true>> = {
  success: true,
  fallback: true,
  rate_limited: true,
  error: true,
};

export async function getAiUsageQuotaStatus(input: AiUsageQuotaInput): Promise<AiQuotaStatus> {
  const normalizedUserId = input.userId.trim();
  if (
    normalizedUserId.length === 0 ||
    !Number.isInteger(input.limit) ||
    input.limit < 0 ||
    !Number.isInteger(input.windowSeconds) ||
    input.windowSeconds < 1
  ) {
    throw new Error("Invalid AI usage quota parameters");
  }

  let statusCondition: SQL;
  if (input.includeStatuses === undefined) {
    statusCondition = sql`${aiUsageLogs.status} = 'success'`;
  } else {
    const uniqueStatuses = Array.from(new Set(input.includeStatuses));
    for (const status of uniqueStatuses) {
      if (!Object.hasOwn(VALID_AI_USAGE_STATUSES, status)) {
        throw new Error("Invalid AI usage quota parameters");
      }
    }
    if (uniqueStatuses.length === 0) {
      statusCondition = sql`false`;
    } else if (uniqueStatuses.length === 1 && uniqueStatuses[0] === "success") {
      statusCondition = sql`${aiUsageLogs.status} = 'success'`;
    } else {
      statusCondition = inArray(aiUsageLogs.status, uniqueStatuses);
    }
  }

  let operationCondition: SQL;
  if (input.operation !== undefined) {
    const normalizedOperation = input.operation.trim();
    if (normalizedOperation.length === 0) {
      throw new Error("Invalid AI usage quota parameters");
    }
    operationCondition = sql`COALESCE(${aiUsageLogs.metadataJson}->>'operation', '') = ${normalizedOperation}`;
  } else {
    operationCondition = sql`COALESCE(${aiUsageLogs.metadataJson}->>'operation', '') <> 'cv_reembed'`;
  }

  const rows = await getDb()
    .select({
      count: sql<number>`count(*)::int`,
      oldestInWindow: sql<Date | string | null>`min(${aiUsageLogs.createdAt})`,
      serverNow: sql<Date | string>`now()`,
    })
    .from(aiUsageLogs)
    .where(
      and(
        eq(aiUsageLogs.userId, normalizedUserId),
        eq(aiUsageLogs.actionType, input.actionType),
        statusCondition,
        operationCondition,
        sql`COALESCE(${aiUsageLogs.metadataJson}->>'cacheHit', 'false') <> 'true'`,
        sql`${aiUsageLogs.createdAt} >= now() - make_interval(secs => ${input.windowSeconds})`,
      ),
    );

  const row = rows[0];
  const rawCount = Number(row?.count ?? 0);
  const used = Number.isFinite(rawCount) ? Math.max(0, Math.trunc(rawCount)) : 0;
  const remaining = Math.max(0, input.limit - used);
  const nowMs = parseTimestampMs(row?.serverNow) ?? Date.now();
  const oldestMs = used > 0 ? parseTimestampMs(row?.oldestInWindow) : null;
  const resetAtMs = (oldestMs ?? nowMs) + input.windowSeconds * 1000;

  return {
    used,
    limit: input.limit,
    remaining,
    resetAt: new Date(resetAtMs).toISOString(),
  };
}

export async function recordAiUsageLog(input: RecordAiUsageLogInput): Promise<void> {
  const normalizedUserId = input.userId.trim();
  if (normalizedUserId.length === 0) {
    throw new Error("Invalid userId for AI usage log");
  }

  const latencyMs =
    typeof input.latencyMs === "number" && Number.isFinite(input.latencyMs)
      ? Math.max(0, Math.round(input.latencyMs))
      : null;

  await getDb()
    .insert(aiUsageLogs)
    .values({
      userId: normalizedUserId,
      actionType: input.actionType,
      status: input.status,
      latencyMs,
      metadataJson: input.metadataJson ?? {},
    });
}

export function formatPgVectorLiteral(vector: readonly number[]): string {
  if (!Array.isArray(vector)) {
    throw new InvalidSearchVectorError("Query embedding must be an array of numbers");
  }
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new InvalidSearchVectorError(
      `Query embedding must contain exactly ${EMBEDDING_DIMENSIONS} dimensions, received ${vector.length}`,
    );
  }

  const formattedValues = new Array<string>(EMBEDDING_DIMENSIONS);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i += 1) {
    const val = vector[i];
    if (typeof val !== "number" || !Number.isFinite(val)) {
      throw new InvalidSearchVectorError(`Query embedding contains non-finite value at index ${i}`);
    }
    formattedValues[i] = Object.is(val, -0) ? "0" : String(val);
  }

  return `[${formattedValues.join(",")}]`;
}

function clampSearchOffset(offset?: number): number {
  if (typeof offset !== "number" || !Number.isFinite(offset)) {
    return 0;
  }
  return Math.max(0, Math.min(MAX_AI_SEARCH_LIMIT - 1, Math.trunc(offset)));
}

function clampSearchLimit(limit?: number, offset = 0): number {
  const remainingBudget = Math.max(1, MAX_AI_SEARCH_LIMIT - offset);
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return Math.min(DEFAULT_AI_SEARCH_LIMIT, remainingBudget);
  }
  return Math.max(1, Math.min(remainingBudget, Math.trunc(limit)));
}

function normalizeUniqueTerms(values: readonly string[] | undefined): string[] {
  if (!values || values.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const lower = trimmed.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(trimmed);
    }
  }
  return result;
}

function normalizeUniqueEnumValues<T extends string>(
  single: T | null | undefined,
  multi: readonly T[] | null | undefined,
): T[] {
  const seen = new Set<T>();
  const result: T[] = [];
  if (Array.isArray(multi)) {
    for (const val of multi) {
      if (val && !seen.has(val)) {
        seen.add(val);
        result.push(val);
      }
    }
  }
  if (result.length === 0 && single) {
    seen.add(single);
    result.push(single);
  }
  return result;
}

function normalizeFilters(filters: HybridSearchFilters): HybridSearchFilters {
  const trimmedCity = filters.city?.trim();
  const normalizedSalaryMin =
    typeof filters.salaryMin === "number" &&
    Number.isFinite(filters.salaryMin) &&
    filters.salaryMin > 0
      ? Math.trunc(filters.salaryMin)
      : null;

  const effectiveWorkModes = normalizeUniqueEnumValues(filters.workMode, filters.workModes);
  const effectiveEmploymentTypes = normalizeUniqueEnumValues(
    filters.employmentType,
    filters.employmentTypes,
  );

  return {
    cluster: filters.cluster ?? null,
    workMode: effectiveWorkModes.length === 1 ? (effectiveWorkModes[0] ?? null) : null,
    ...(effectiveWorkModes.length > 1 ? { workModes: effectiveWorkModes } : {}),
    employmentType:
      effectiveEmploymentTypes.length === 1 ? (effectiveEmploymentTypes[0] ?? null) : null,
    ...(effectiveEmploymentTypes.length > 1 ? { employmentTypes: effectiveEmploymentTypes } : {}),
    experienceLevel: filters.experienceLevel ?? null,
    city: trimmedCity && trimmedCity.length > 0 ? trimmedCity : null,
    skills: normalizeUniqueTerms(filters.skills),
    salaryMin: normalizedSalaryMin,
  };
}

function isFilterActive(filters: HybridSearchFilters, key: RelaxedFilterKey): boolean {
  switch (key) {
    case "salaryMin":
      return (
        typeof filters.salaryMin === "number" &&
        Number.isFinite(filters.salaryMin) &&
        filters.salaryMin > 0
      );
    case "city":
      return typeof filters.city === "string" && filters.city.trim().length > 0;
    case "workMode":
      return normalizeUniqueEnumValues(filters.workMode, filters.workModes).length > 0;
    case "experienceLevel":
      return Boolean(filters.experienceLevel);
    case "employmentType":
      return normalizeUniqueEnumValues(filters.employmentType, filters.employmentTypes).length > 0;
    case "cluster":
      return Boolean(filters.cluster);
  }
}

function isPureRemoteFilter(filters: HybridSearchFilters): boolean {
  const effectiveWorkModes = normalizeUniqueEnumValues(filters.workMode, filters.workModes);
  return effectiveWorkModes.length === 1 && effectiveWorkModes[0] === "remote";
}

function applyRelaxationKey(
  filters: HybridSearchFilters,
  key: RelaxedFilterKey,
): HybridSearchFilters {
  const next: HybridSearchFilters = {
    ...filters,
    [key]: null,
  };
  if (key === "workMode") {
    delete next.workModes;
  } else if (key === "employmentType") {
    delete next.employmentTypes;
  }
  return next;
}

export function buildRelaxationPlan(filters: HybridSearchFilters): RelaxationStep[] {
  const baseFilters = normalizeFilters(filters);
  const pureRemote = isPureRemoteFilter(baseFilters);
  const hasActiveCity = isFilterActive(baseFilters, "city");
  const tiers = pureRemote ? PURE_REMOTE_RELAXATION_TIERS : NON_REMOTE_RELAXATION_TIERS;
  const steps: RelaxationStep[] = [];
  const relaxedSoFar: RelaxedFilterKey[] = [];
  let workingFilters: HybridSearchFilters = { ...baseFilters };

  // When a pure-remote search with a city runs out of remote matches across the country
  // and must drop `workMode`, first restore `city` (plus intermediate filters) so a query
  // like "data analyst remote Surabaya" keeps Surabaya instead of widening both city & mode.
  const insertLocalFallbackBeforeWorkModeDrop = pureRemote && hasActiveCity;

  for (const tierKeys of tiers) {
    if (insertLocalFallbackBeforeWorkModeDrop && tierKeys.includes("workMode")) {
      const localWorking: HybridSearchFilters = {
        ...baseFilters,
        ...(isFilterActive(baseFilters, "salaryMin") ? { salaryMin: null } : {}),
        workMode: null,
      };
      delete localWorking.workModes;
      const localRelaxedSoFar: RelaxedFilterKey[] = [
        ...(isFilterActive(baseFilters, "salaryMin") ? (["salaryMin"] as const) : []),
        "workMode",
      ];
      steps.push({
        relaxedFilters: [...localRelaxedSoFar],
        filters: { ...localWorking },
      });

      let branchFilters: HybridSearchFilters = { ...localWorking };
      const branchRelaxed: RelaxedFilterKey[] = [...localRelaxedSoFar];
      for (const localTierKeys of NON_REMOTE_RELAXATION_TIERS) {
        if (localTierKeys.includes("salaryMin") || localTierKeys.includes("workMode")) {
          continue;
        }
        const added: RelaxedFilterKey[] = [];
        for (const key of localTierKeys) {
          if (isFilterActive(branchFilters, key)) {
            added.push(key);
            branchFilters = applyRelaxationKey(branchFilters, key);
          }
        }
        if (added.length > 0) {
          branchRelaxed.push(...added);
          steps.push({
            relaxedFilters: [...branchRelaxed],
            filters: { ...branchFilters },
          });
        }
      }
      break;
    }

    const tierRelaxedKeys: RelaxedFilterKey[] = [];
    for (const key of tierKeys) {
      if (isFilterActive(workingFilters, key)) {
        tierRelaxedKeys.push(key);
        workingFilters = applyRelaxationKey(workingFilters, key);
      }
    }

    if (tierRelaxedKeys.length === 0) {
      continue;
    }

    relaxedSoFar.push(...tierRelaxedKeys);
    steps.push({
      relaxedFilters: [...relaxedSoFar],
      filters: { ...workingFilters },
    });
  }

  return steps;
}

export function buildRelaxationMessage(
  relaxedFilters: readonly RelaxedFilterKey[],
  initialCount = 0,
): string | null {
  if (relaxedFilters.length === 0) {
    return null;
  }

  const labels = relaxedFilters.map((key) => RELAXATION_LABEL_BY_KEY[key]);
  let joinedLabels = labels[0] ?? "";
  if (labels.length === 2) {
    joinedLabels = `${labels[0]} & ${labels[1]}`;
  } else if (labels.length > 2) {
    const head = labels.slice(0, -1).join(", ");
    const tail = labels[labels.length - 1];
    joinedLabels = `${head} & ${tail}`;
  }

  const prefix = initialCount <= 0 ? "Hasil persis kosong" : "Hasil terlalu sempit";
  return `${prefix} — filter ${joinedLabels} diperluas agar lowongan tetap relevan.`;
}

function extractFallbackTokens(text: string, filters: HybridSearchFilters): string[] {
  const collapsed = text.trim().replace(/\s+/g, " ");
  if (collapsed.length === 0) {
    return [];
  }
  const cityTokens = new Set(
    (filters.city ?? "")
      .toLowerCase()
      .split(/\s+/)
      .filter((part) => part.length > 0),
  );
  const tokens = collapsed
    .split(/[\s,;()]+/)
    .map((part) => part.trim())
    .filter((part) => {
      const lower = part.toLowerCase();
      return part.length >= 2 && !QUERY_STOPWORDS[lower] && !cityTokens.has(lower);
    });
  return normalizeUniqueTerms(tokens);
}

interface SearchTermsContext {
  requestedSkills: string[];
  lowerSkills: string[];
  roleTerms: string[];
  keywordQueryText: string;
  effectiveTextTerms: string[];
  roleOnlyKeywordText: string;
  roleOnlyTextTerms: string[];
  hasExplicitEmptyRoleTerms: boolean;
}

const ROLE_LIKE_SKILL_LOWERS: Readonly<Record<string, true>> = {
  "ui/ux": true,
  "data analysis": true,
  "product management": true,
  "project management": true,
  "content marketing": true,
  "social media": true,
  copywriting: true,
  "user research": true,
  "motion design": true,
  "email marketing": true,
  "supply chain": true,
  "vendor management": true,
  accounting: true,
  taxation: true,
  audit: true,
  bookkeeping: true,
  payroll: true,
  budgeting: true,
  operations: true,
  hr: true,
  "content writing": true,
  "business development": true,
  sales: true,
  "qa testing": true,
};

function buildSkillTokenStripSet(requestedSkills: readonly string[]): Set<string> {
  const tokensToStrip = new Set<string>();
  for (const skill of requestedSkills) {
    const skillLower = skill.trim().toLowerCase();
    if (!skillLower || Object.hasOwn(ROLE_LIKE_SKILL_LOWERS, skillLower)) {
      continue;
    }
    for (const part of skillLower.split(/\s+/)) {
      if (part.length > 0) {
        tokensToStrip.add(part);
      }
    }
    const reverseAliases = Object.hasOwn(CANONICAL_REVERSE_SKILL_ALIASES, skillLower)
      ? CANONICAL_REVERSE_SKILL_ALIASES[skillLower]
      : undefined;
    if (reverseAliases) {
      for (const alias of reverseAliases) {
        for (const part of alias.toLowerCase().split(/\s+/)) {
          if (part.length >= 2) {
            tokensToStrip.add(part);
          }
        }
      }
    }
  }
  return tokensToStrip;
}

function buildSearchTermsContext(
  input: HybridSearchInput,
  normalizedFilters: HybridSearchFilters,
): SearchTermsContext {
  const requestedSkills = normalizeUniqueTerms(normalizedFilters.skills);
  const lowerSkills = requestedSkills.map((skill) => skill.toLowerCase());
  const roleTerms = normalizeUniqueTerms(input.roleTerms);
  const hasExplicitEmptyRoleTerms = Array.isArray(input.roleTerms) && roleTerms.length === 0;

  const fallbackQuery = (input.normalizedQuery || input.query || "").trim();
  const effectiveTextTerms =
    roleTerms.length > 0
      ? roleTerms
      : hasExplicitEmptyRoleTerms
        ? []
        : extractFallbackTokens(fallbackQuery, normalizedFilters);

  const keywordQueryText =
    roleTerms.length > 0
      ? roleTerms.join(" ")
      : hasExplicitEmptyRoleTerms
        ? ""
        : effectiveTextTerms.length > 0
          ? effectiveTextTerms.join(" ")
          : fallbackQuery;

  const stripTokens = buildSkillTokenStripSet(requestedSkills);
  const strippedRoleTerms =
    stripTokens.size > 0
      ? effectiveTextTerms.filter((term) => !stripTokens.has(term.toLowerCase()))
      : [];
  const roleOnlyTextTerms =
    strippedRoleTerms.length > 0 && strippedRoleTerms.length < effectiveTextTerms.length
      ? strippedRoleTerms
      : [];
  const roleOnlyKeywordText = roleOnlyTextTerms.length > 0 ? roleOnlyTextTerms.join(" ") : "";

  return {
    requestedSkills,
    lowerSkills,
    roleTerms,
    keywordQueryText,
    effectiveTextTerms,
    roleOnlyKeywordText,
    roleOnlyTextTerms,
    hasExplicitEmptyRoleTerms,
  };
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsBoundaryTerm(textLower: string, termLower: string): boolean {
  if (termLower.length === 0) {
    return false;
  }
  const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegexLiteral(termLower)}(?:$|[^a-z0-9])`);
  return pattern.test(textLower);
}

const BILINGUAL_ROLE_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  akuntansi: ["accounting", "accountant", "akuntan"],
  akuntan: ["accountant", "accounting", "akuntansi"],
  accounting: ["akuntansi", "akuntan"],
  accountant: ["akuntan", "akuntansi"],
  keuangan: ["finance", "financial"],
  finance: ["keuangan"],
  pajak: ["tax", "taxation"],
  perpajakan: ["taxation", "tax", "pajak"],
  tax: ["pajak", "perpajakan"],
  taxation: ["perpajakan", "pajak"],
  pemasaran: ["marketing"],
  marketing: ["pemasaran"],
  desain: ["design", "designer", "desainer"],
  desainer: ["designer", "design", "desain"],
  design: ["desain", "desainer", "designer"],
  designer: ["desainer", "desain", "design"],
  grafis: ["graphic"],
  graphic: ["grafis"],
  pengembang: ["developer", "engineer"],
  developer: ["pengembang"],
  analis: ["analyst", "analytics"],
  analyst: ["analis"],
  administrasi: ["administration", "administrative", "admin"],
  administration: ["administrasi"],
  administrative: ["administrasi"],
  admin: ["administrasi"],
  penjualan: ["sales"],
  sales: ["penjualan"],
  rekrutmen: ["recruitment", "recruiter", "talent acquisition", "hr", "hrd"],
  recruitment: ["rekrutmen", "recruiter", "talent acquisition", "hr", "hrd"],
  recruiter: ["rekrutmen", "recruitment", "talent acquisition", "hr", "hrd"],
  hrd: [
    "hr",
    "hrga",
    "human resources",
    "human resource",
    "people ops",
    "talent acquisition",
    "recruiter",
    "recruitment",
  ],
  hr: [
    "hrd",
    "hrga",
    "human resources",
    "human resource",
    "people ops",
    "talent acquisition",
    "recruiter",
    "recruitment",
  ],
  hrga: ["hr", "hrd", "human resources", "general affairs"],
  operasional: ["operations", "operational"],
  operations: ["operasional"],
  penulis: ["writer", "copywriter", "content writer"],
  writer: ["penulis", "copywriter"],
  copywriter: ["penulis", "copywriting"],
  konten: ["content"],
  content: ["konten"],
  manajemen: ["management"],
  management: ["manajemen"],
  manajer: ["manager"],
  manager: ["manajer"],
  backend: ["back-end", "back end"],
  "back-end": ["backend", "back end"],
  frontend: ["front-end", "front end"],
  "front-end": ["frontend", "front end"],
  fullstack: ["full-stack", "full stack"],
  "full-stack": ["fullstack", "full stack"],
  "node.js": ["nodejs", "node js"],
  nodejs: ["node.js", "node js"],
  "next.js": ["nextjs", "next js"],
  nextjs: ["next.js", "next js"],
  "vue.js": ["vuejs", "vue"],
  vuejs: ["vue.js", "vue"],
  "express.js": ["expressjs", "express"],
  expressjs: ["express.js", "express"],
  "react.js": ["reactjs", "react"],
  reactjs: ["react.js", "react"],
  "ui/ux": [
    "uiux",
    "ui ux",
    "ui design",
    "ux design",
    "ui designer",
    "ux designer",
    "product designer",
  ],
  uiux: ["ui/ux", "ui ux", "ui design", "ux design", "product designer"],
  ux: ["ui/ux", "uiux", "user experience"],
  qa: ["quality assurance", "sdet", "software testing", "test engineer"],
  devops: ["dev ops", "sre", "site reliability", "platform engineer"],
  produk: ["product"],
  product: ["produk"],
  proyek: ["project"],
  project: ["proyek"],
  bisnis: ["business"],
  business: ["bisnis"],
  pengembangan: ["development"],
  development: ["pengembangan"],
  logistik: ["logistics"],
  logistics: ["logistik"],
  pengadaan: ["procurement", "purchasing"],
  procurement: ["pengadaan", "purchasing"],
  gudang: ["warehouse"],
  warehouse: ["gudang"],
  sosial: ["social"],
  social: ["sosial"],
  pelanggan: ["customer"],
  customer: ["pelanggan"],
  hukum: ["legal"],
  legal: ["hukum"],
};

function getBilingualRoleSynonyms(termLower: string): readonly string[] {
  return Object.hasOwn(BILINGUAL_ROLE_SYNONYMS, termLower)
    ? (BILINGUAL_ROLE_SYNONYMS[termLower] ?? [])
    : [];
}

const COMPUTED_MATCH_TITLE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "ui/ux": ["ui/ux", "ui ux", "uiux", "ui design", "ux design", "ui designer", "ux designer"],
  hr: ["hr", "hrd", "hrga", "human resource", "human resources", "recruiter", "recruitment"],
  "data analysis": [
    "data analysis",
    "data analytics",
    "data analyst",
    "data analis",
    "analisis data",
  ],
  accounting: ["accounting", "accountant", "akuntansi", "akuntan"],
  taxation: ["taxation", "tax", "pajak", "perpajakan"],
  "content writing": ["content writing", "content writer", "penulis konten", "copywriter"],
  "business development": ["business development", "bizdev", "pengembangan bisnis"],
  sales: ["sales", "penjualan", "account executive"],
  golang: ["golang", "go/golang", "golang/go", "go backend", "go developer", "go engineer"],
  "node.js": ["node.js", "nodejs", "node js"],
  "next.js": ["next.js", "nextjs", "next js"],
  "vue.js": ["vue.js", "vuejs", "vue"],
};

export function computeMatchedTerms(
  jobTitle: string,
  requiredSkills: readonly string[],
  requestedSkills: readonly string[],
  roleTerms: readonly string[],
  preferredSkills: readonly string[] = [],
): string[] {
  const titleLower = jobTitle.toLowerCase();
  const requiredByLower = new Map<string, string>();
  for (const skill of requiredSkills) {
    const trimmed = skill.trim();
    if (trimmed.length > 0) {
      const lower = trimmed.toLowerCase();
      if (!requiredByLower.has(lower)) {
        requiredByLower.set(lower, trimmed);
      }
    }
  }

  const preferredByLower = new Map<string, string>();
  for (const skill of preferredSkills) {
    const trimmed = skill.trim();
    if (trimmed.length > 0) {
      const lower = trimmed.toLowerCase();
      if (!requiredByLower.has(lower) && !preferredByLower.has(lower)) {
        preferredByLower.set(lower, trimmed);
      }
    }
  }

  const matched: string[] = [];
  const seenLower = new Set<string>();

  const pushMatched = (value: string): void => {
    const lower = value.toLowerCase();
    if (!seenLower.has(lower)) {
      seenLower.add(lower);
      matched.push(value);
    }
  };

  for (const skill of requestedSkills) {
    const lower = skill.toLowerCase();
    const canonicalRequired = requiredByLower.get(lower) ?? preferredByLower.get(lower);
    if (canonicalRequired) {
      pushMatched(canonicalRequired);
      continue;
    }

    const aliasCandidates = buildSkillSearchCandidates(skill);
    let aliasMatched: string | null = null;
    for (const candidate of aliasCandidates) {
      const found =
        requiredByLower.get(candidate.toLowerCase()) ??
        preferredByLower.get(candidate.toLowerCase());
      if (found) {
        aliasMatched = found;
        break;
      }
    }
    if (aliasMatched) {
      pushMatched(aliasMatched);
      continue;
    }

    if (containsBoundaryTerm(titleLower, lower)) {
      pushMatched(skill);
      continue;
    }

    const titleAliases = Object.hasOwn(COMPUTED_MATCH_TITLE_ALIASES, lower)
      ? COMPUTED_MATCH_TITLE_ALIASES[lower]
      : undefined;
    if (titleAliases?.some((alias) => containsBoundaryTerm(titleLower, alias))) {
      pushMatched(skill);
    }
  }

  for (const term of roleTerms) {
    const lower = term.toLowerCase();
    if (lower.length < 2 || seenLower.has(lower)) {
      continue;
    }
    const skillMatch = requiredByLower.get(lower) ?? preferredByLower.get(lower);
    if (skillMatch) {
      pushMatched(skillMatch);
      continue;
    }
    if (containsBoundaryTerm(titleLower, lower)) {
      pushMatched(term);
      continue;
    }
    const synonyms = getBilingualRoleSynonyms(lower);
    if (synonyms.some((synonym) => containsBoundaryTerm(titleLower, synonym.toLowerCase()))) {
      pushMatched(term);
    }
  }

  return matched.slice(0, 8);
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

function toRequiredDate(value: Date | string | null | undefined): Date {
  return toDateOrNull(value) ?? new Date(0);
}

function toNullableInt(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function clampUnitScore(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  const clamped = Math.max(0, Math.min(1, num));
  return Math.round(clamped * 10000) / 10000;
}

function clampRelevanceScore(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 1;
  }
  return Math.max(1, Math.min(100, Math.round(num)));
}

const MATCH_SKILL_ALIASES: Readonly<Record<string, string>> = {
  go: "golang",
  golang: "golang",
  postgres: "postgresql",
  postgresql: "postgresql",
  psql: "postgresql",
  js: "javascript",
  javascript: "javascript",
  ecmascript: "javascript",
  ts: "typescript",
  typescript: "typescript",
  nextjs: "nextjs",
  "next.js": "nextjs",
  "next js": "nextjs",
  nodejs: "nodejs",
  "node.js": "nodejs",
  "node js": "nodejs",
  node: "nodejs",
  reactjs: "react",
  "react.js": "react",
  "react js": "react",
  react: "react",
  vuejs: "vue",
  "vue.js": "vue",
  "vue js": "vue",
  vue: "vue",
  uiux: "uiux",
  "ui/ux": "uiux",
  "ui ux": "uiux",
  "ui-ux": "uiux",
  "ui/ux design": "uiux",
  "ui ux design": "uiux",
  tailwind: "tailwindcss",
  tailwindcss: "tailwindcss",
  "tailwind css": "tailwindcss",
  k8s: "kubernetes",
  kubernetes: "kubernetes",
  py: "python",
  python: "python",
  "c#": "csharp",
  csharp: "csharp",
  "c++": "cpp",
  cpp: "cpp",
  "ms excel": "excel",
  "microsoft excel": "excel",
  excel: "excel",
  powerbi: "powerbi",
  "power bi": "powerbi",
  gcp: "gcp",
  "google cloud": "gcp",
  "google cloud platform": "gcp",
  aws: "aws",
  "amazon web services": "aws",
  "rest api": "restapi",
  "restful api": "restapi",
  rest: "restapi",
  graphql: "graphql",
  "graph ql": "graphql",
  mysql: "mysql",
  mongo: "mongodb",
  mongodb: "mongodb",
  scrum: "scrum",
  "agile/scrum": "scrum",
  pm: "productmanagement",
  "product management": "productmanagement",
  "product manager": "productmanagement",
};

const MATCH_RELATED_CLUSTERS: Readonly<Record<CategoryCluster, readonly CategoryCluster[]>> = {
  "software-it": ["data-analytics", "product-ops", "uiux-design"],
  "data-analytics": ["software-it", "finance-admin", "product-ops"],
  "uiux-design": ["product-ops", "digital-marketing", "software-it"],
  "digital-marketing": ["product-ops", "uiux-design", "data-analytics"],
  "product-ops": ["software-it", "uiux-design", "data-analytics", "digital-marketing"],
  "finance-admin": ["data-analytics", "product-ops"],
};

const MATCH_CITY_REGION_BY_NAME: Readonly<Record<string, string>> = {
  jakarta: "jabodetabek",
  "jakarta selatan": "jabodetabek",
  "jakarta pusat": "jabodetabek",
  "jakarta barat": "jabodetabek",
  "jakarta timur": "jabodetabek",
  "jakarta utara": "jabodetabek",
  bogor: "jabodetabek",
  depok: "jabodetabek",
  tangerang: "jabodetabek",
  "tangerang selatan": "jabodetabek",
  bekasi: "jabodetabek",
  jabodetabek: "jabodetabek",
  bandung: "bandung-raya",
  "bandung barat": "bandung-raya",
  cimahi: "bandung-raya",
  sumedang: "bandung-raya",
  surabaya: "surabaya-raya",
  sidoarjo: "surabaya-raya",
  gresik: "surabaya-raya",
  yogyakarta: "jogja-raya",
  jogja: "jogja-raya",
  sleman: "jogja-raya",
  bantul: "jogja-raya",
};

function normalizeMatchSkillToken(skill: string): string {
  const lowered = skill.trim().toLowerCase().replace(/\s+/g, " ");
  if (!lowered) {
    return "";
  }
  const directAlias = Object.hasOwn(MATCH_SKILL_ALIASES, lowered)
    ? MATCH_SKILL_ALIASES[lowered]
    : undefined;
  if (directAlias) {
    return directAlias;
  }
  const punctuationCollapsed = lowered
    .replace(/[._\-/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const collapsedAlias = Object.hasOwn(MATCH_SKILL_ALIASES, punctuationCollapsed)
    ? MATCH_SKILL_ALIASES[punctuationCollapsed]
    : undefined;
  if (collapsedAlias) {
    return collapsedAlias;
  }
  const tight = punctuationCollapsed.replace(/\s+/g, "");
  return (
    (Object.hasOwn(MATCH_SKILL_ALIASES, tight) ? MATCH_SKILL_ALIASES[tight] : undefined) ?? tight
  );
}

function dedupeMatchSkillEntries(skills: readonly string[]): Array<{ raw: string; key: string }> {
  const seen = new Set<string>();
  const result: Array<{ raw: string; key: string }> = [];
  for (const skill of skills) {
    const raw = skill.trim();
    const key = normalizeMatchSkillToken(raw);
    if (!raw || !key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push({ raw, key });
  }
  return result;
}

function calibrateMatchVectorSimilarity(similarity: number): number {
  if (!Number.isFinite(similarity)) {
    return 0;
  }
  const sim = Math.max(0, Math.min(1, similarity));
  const anchors: ReadonlyArray<readonly [number, number]> = [
    [0.0, 0],
    [0.4, 25],
    [0.65, 70],
    [0.8, 90],
    [0.9, 98],
    [1.0, 100],
  ];
  for (let i = 1; i < anchors.length; i += 1) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    if (!prev || !curr) {
      continue;
    }
    const [x0, y0] = prev;
    const [x1, y1] = curr;
    if (sim <= x1) {
      const ratio = (sim - x0) / (x1 - x0);
      return Math.round(y0 + ratio * (y1 - y0));
    }
  }
  return 100;
}

function normalizeMatchCityName(city: string | null | undefined): string {
  if (!city) {
    return "";
  }
  const cleaned = city
    .trim()
    .toLowerCase()
    .replace(/^(?:kota|kabupaten|kab\.?)\s+/i, "")
    .replace(/\s+/g, " ");
  if (cleaned === "jogja" || cleaned === "d.i. yogyakarta" || cleaned === "diy") {
    return "yogyakarta";
  }
  return cleaned;
}

function resolveMatchCityRegion(normalizedCity: string): string {
  if (!normalizedCity) {
    return "";
  }
  const mapped = Object.hasOwn(MATCH_CITY_REGION_BY_NAME, normalizedCity)
    ? MATCH_CITY_REGION_BY_NAME[normalizedCity]
    : undefined;
  if (mapped) {
    return mapped;
  }
  if (normalizedCity.includes("jakarta")) {
    return "jabodetabek";
  }
  return normalizedCity;
}

function parseCvParsedJson(
  raw: CvParsedProfile | string | null | undefined,
): CvParsedProfile | null {
  if (!raw) {
    return null;
  }
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as CvParsedProfile)
        : null;
    } catch {
      return null;
    }
  }
  return typeof raw === "object" && !Array.isArray(raw) ? raw : null;
}

function computeInlineJobMatchSummary(input: {
  cvParsed: CvParsedProfile;
  cvVectorSimilarity: number | null;
  jobRequiredSkills: readonly string[];
  jobPreferredSkills: readonly string[];
  jobCluster: CategoryCluster;
  jobCity: string | null;
  jobWorkMode: WorkMode;
  jobExperienceLevel: ExperienceLevel;
}): JobMatchSummaryDto {
  const cvSkillEntries = dedupeMatchSkillEntries(toStringArray(input.cvParsed.skills));
  const cvSkillKeys = new Set(cvSkillEntries.map((entry) => entry.key));

  const requiredEntries = dedupeMatchSkillEntries(input.jobRequiredSkills);
  const preferredEntries = dedupeMatchSkillEntries(input.jobPreferredSkills).filter(
    (pref) => !requiredEntries.some((req) => req.key === pref.key),
  );

  const matchedSkills: string[] = [];
  const matchedKeys = new Set<string>();
  const missingSkills: string[] = [];

  for (const req of requiredEntries) {
    if (cvSkillKeys.has(req.key)) {
      matchedKeys.add(req.key);
      matchedSkills.push(req.raw);
    } else {
      missingSkills.push(req.raw);
    }
  }

  let preferredMatchedCount = 0;
  for (const pref of preferredEntries) {
    if (cvSkillKeys.has(pref.key)) {
      preferredMatchedCount += 1;
      if (!matchedKeys.has(pref.key)) {
        matchedKeys.add(pref.key);
        matchedSkills.push(pref.raw);
      }
    }
  }

  const requiredTotal = requiredEntries.length;
  const preferredTotal = preferredEntries.length;
  const requiredMatchedCount = requiredEntries.filter((req) => matchedKeys.has(req.key)).length;

  let skillScore: number;
  if (requiredTotal === 0 && preferredTotal === 0) {
    skillScore = 70;
  } else if (requiredTotal === 0 && preferredTotal > 0) {
    const preferredRatio = preferredMatchedCount / preferredTotal;
    skillScore = Math.round((0.8 * 0.7 + 0.2 * preferredRatio) * 100);
  } else if (preferredTotal === 0) {
    skillScore = Math.round((requiredMatchedCount / requiredTotal) * 100);
  } else {
    const requiredRatio = requiredMatchedCount / requiredTotal;
    const preferredRatio = preferredMatchedCount / preferredTotal;
    skillScore = Math.round((0.8 * requiredRatio + 0.2 * preferredRatio) * 100);
  }
  skillScore = Math.max(0, Math.min(100, skillScore));

  const cvClusters = Array.isArray(input.cvParsed.inferred_clusters)
    ? input.cvParsed.inferred_clusters
    : [];
  let clusterPoints = 12;
  if (cvClusters.length === 0) {
    clusterPoints = 28;
  } else if (cvClusters.includes(input.jobCluster)) {
    clusterPoints = 45;
  } else {
    const related = MATCH_RELATED_CLUSTERS[input.jobCluster] ?? [];
    if (cvClusters.some((c) => related.includes(c))) {
      clusterPoints = 28;
    }
  }

  const cvCity = input.cvParsed.preferred_city ?? input.cvParsed.identity?.location ?? null;
  let locationPoints: number;
  if (input.jobWorkMode === "remote") {
    locationPoints = 30;
  } else {
    const normCv = normalizeMatchCityName(cvCity);
    const normJob = normalizeMatchCityName(input.jobCity);
    if (!normCv || !normJob) {
      locationPoints = input.jobWorkMode === "hybrid" ? 22 : 18;
    } else if (
      normCv === normJob ||
      (normCv.startsWith("jakarta") && normJob === "jakarta") ||
      (normJob.startsWith("jakarta") && normCv === "jakarta")
    ) {
      locationPoints = 30;
    } else {
      const cvRegion = resolveMatchCityRegion(normCv);
      const jobRegion = resolveMatchCityRegion(normJob);
      if (cvRegion && jobRegion && cvRegion === jobRegion) {
        locationPoints = input.jobWorkMode === "hybrid" ? 25 : 22;
      } else {
        locationPoints = input.jobWorkMode === "hybrid" ? 16 : 10;
      }
    }
  }

  const yoeRaw = input.cvParsed.years_of_experience;
  let experiencePoints = 18;
  if (typeof yoeRaw === "number" && Number.isFinite(yoeRaw)) {
    const yoe = Math.max(0, yoeRaw);
    switch (input.jobExperienceLevel) {
      case "intern":
        experiencePoints = yoe <= 1 ? 25 : yoe <= 2 ? 18 : 10;
        break;
      case "fresh_grad":
        experiencePoints = yoe <= 1.5 ? 25 : yoe <= 3 ? 18 : 10;
        break;
      case "junior":
        experiencePoints = yoe <= 3 ? 25 : yoe <= 5 ? 16 : 10;
        break;
      case "mid":
        experiencePoints =
          yoe >= 1 && yoe <= 5 ? 25 : yoe >= 0.5 && yoe < 1 ? 17 : yoe > 5 ? 20 : 12;
        break;
      case "senior":
        experiencePoints = yoe >= 4 ? 25 : yoe >= 2 ? 16 : 8;
        break;
    }
  }

  const fitScore = Math.max(
    0,
    Math.min(100, Math.round(clusterPoints + locationPoints + experiencePoints)),
  );
  const clusterNormalized = Math.round((clusterPoints / 45) * 100);
  const vectorScore =
    input.cvVectorSimilarity !== null
      ? calibrateMatchVectorSimilarity(input.cvVectorSimilarity)
      : Math.max(25, Math.min(85, Math.round(0.65 * skillScore + 0.35 * clusterNormalized)));

  const overallScore = Math.max(
    0,
    Math.min(100, Math.round(0.45 * vectorScore + 0.35 * skillScore + 0.2 * fitScore)),
  );

  return {
    overallScore,
    matchedSkills: matchedSkills.slice(0, 15),
    missingSkills: missingSkills.slice(0, 10),
  };
}

interface RawSearchRow {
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
  vectorSimilarity?: number | null;
  keywordScore: number;
  relevanceScore: number;
  totalCandidates?: number;
  matchOverallScore?: number | null;
  matchMatchedSkills?: string[] | null;
  matchMissingSkills?: string[] | null;
  cvVectorSimilarity?: number | null;
  cvHasEmbedding?: boolean | null;
  cvParsedJson?: CvParsedProfile | string | null;
}

function mapRawRowToHybridItem(
  row: RawSearchRow,
  termsCtx: SearchTermsContext,
  includeVectorSimilarity: boolean,
): HybridSearchItemDto {
  const requiredSkills = toStringArray(row.requiredSkills);
  const preferredSkills = toStringArray(row.preferredSkills);

  let matchSummary: JobMatchSummaryDto | null = null;
  if (row.matchOverallScore !== null && row.matchOverallScore !== undefined) {
    const scoreNum = Number(row.matchOverallScore);
    if (Number.isFinite(scoreNum)) {
      matchSummary = {
        overallScore: Math.max(0, Math.min(100, Math.round(scoreNum))),
        matchedSkills: toStringArray(row.matchMatchedSkills),
        missingSkills: toStringArray(row.matchMissingSkills),
      };
    }
  } else {
    const cvParsed = parseCvParsedJson(row.cvParsedJson);
    const cvSimRaw =
      row.cvVectorSimilarity !== null && row.cvVectorSimilarity !== undefined
        ? Number(row.cvVectorSimilarity)
        : null;
    const cvVectorSimilarity =
      cvSimRaw !== null && Number.isFinite(cvSimRaw) ? Math.max(0, Math.min(1, cvSimRaw)) : null;

    if (
      cvParsed !== null &&
      row.cvHasEmbedding !== false &&
      (cvVectorSimilarity !== null || row.cvHasEmbedding === true)
    ) {
      matchSummary = computeInlineJobMatchSummary({
        cvParsed,
        cvVectorSimilarity,
        jobRequiredSkills: requiredSkills,
        jobPreferredSkills: preferredSkills,
        jobCluster: row.categoryCluster,
        jobCity: row.city ?? null,
        jobWorkMode: row.workMode,
        jobExperienceLevel: row.experienceLevel,
      });
    }
  }

  const lastSeenAt = toRequiredDate(row.lastSeenAt);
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
    requiredSkills,
    preferredSkills,
    isFeatured: Boolean(row.isFeatured),
    status: row.status,
    postedAt,
    expiresAt: toDateOrNull(row.expiresAt),
    lastSeenAt,
    matchSummary,
    relevanceScore: clampRelevanceScore(row.relevanceScore),
    vectorSimilarity:
      includeVectorSimilarity && row.vectorSimilarity !== null && row.vectorSimilarity !== undefined
        ? clampUnitScore(row.vectorSimilarity)
        : null,
    keywordScore: clampUnitScore(row.keywordScore),
    matchedTerms: computeMatchedTerms(
      row.title,
      requiredSkills,
      termsCtx.requestedSkills,
      termsCtx.effectiveTextTerms,
      preferredSkills,
    ),
  };
}

function buildSqlTextArray(values: readonly string[]): SQL {
  return sql`ARRAY[${sql.join(
    values.map((val) => sql`${val}`),
    sql`, `,
  )}]::text[]`;
}

function escapePosixRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildCityWordBoundaryPattern(terms: readonly string[]): string {
  const parts = terms
    .map((term) => term.trim())
    .filter((term) => term.length > 0)
    .map((term) => escapePosixRegexLiteral(term).replace(/\s+/g, "\\s+"));
  if (parts.length === 0) {
    return "";
  }
  const body = parts.length === 1 ? parts[0] : `(?:${parts.join("|")})`;
  return `(?:^|[^[:alnum:]])${body}(?:$|[^[:alnum:]])`;
}

const JAKARTA_SUB_CITY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "jakarta selatan": ["Jakarta Selatan", "South Jakarta", "Jaksel"],
  "jakarta pusat": ["Jakarta Pusat", "Central Jakarta", "Jakpus"],
  "jakarta barat": ["Jakarta Barat", "West Jakarta", "Jakbar"],
  "jakarta timur": ["Jakarta Timur", "East Jakarta", "Jaktim"],
  "jakarta utara": ["Jakarta Utara", "North Jakarta", "Jakut"],
};

const CITY_AREA_ALIASES: Readonly<Record<string, readonly string[]>> = {
  bali: ["Bali", "Denpasar", "Badung", "Gianyar", "Ubud", "Canggu", "Kuta", "Seminyak"],
};

function buildCityFilterSql(city: string, cityCol: SQL, locationRawCol: SQL): SQL {
  const trimmed = city.trim();
  const lower = trimmed.toLowerCase();
  const cityPattern = `%${escapeLikePattern(trimmed)}%`;

  const subCityAliases = Object.hasOwn(JAKARTA_SUB_CITY_ALIASES, lower)
    ? JAKARTA_SUB_CITY_ALIASES[lower]
    : undefined;
  if (subCityAliases && subCityAliases.length > 0) {
    const aliasChecks = subCityAliases.flatMap((alias) => {
      const aliasPattern = `%${escapeLikePattern(alias)}%`;
      return [
        sql`${cityCol} ILIKE ${aliasPattern} ESCAPE '\\'`,
        sql`${locationRawCol} ILIKE ${aliasPattern} ESCAPE '\\'`,
      ];
    });
    return sql`(${sql.join(aliasChecks, sql` OR `)} OR ${cityCol} = 'Jakarta')`;
  }

  if (lower === "jabodetabek") {
    return sql`(${cityCol} IN ('Jakarta', 'Bogor', 'Depok', 'Tangerang', 'Bekasi') OR ${locationRawCol} ILIKE ${cityPattern} ESCAPE '\\' OR ${cityCol} ILIKE ${cityPattern} ESCAPE '\\')`;
  }

  const areaAliases = Object.hasOwn(CITY_AREA_ALIASES, lower)
    ? CITY_AREA_ALIASES[lower]
    : undefined;
  const boundaryRegex = buildCityWordBoundaryPattern(
    areaAliases && areaAliases.length > 0 ? areaAliases : [trimmed],
  );
  return sql`(${cityCol} ~* ${boundaryRegex} OR ${locationRawCol} ~* ${boundaryRegex})`;
}

function buildCityMatchBoostSql(
  city: string | null | undefined,
  cityCol: SQL,
  locationRawCol: SQL,
  options: { isRelaxed?: boolean } = {},
): { boostScoreSql: SQL<number>; exactMatchOrderExpr: SQL | null } {
  const trimmed = city?.trim() ?? "";
  if (!trimmed) {
    return { boostScoreSql: sql<number>`0::float8`, exactMatchOrderExpr: null };
  }

  const isRelaxed = options.isRelaxed === true;
  const lower = trimmed.toLowerCase();
  const aliases = Object.hasOwn(JAKARTA_SUB_CITY_ALIASES, lower)
    ? JAKARTA_SUB_CITY_ALIASES[lower]
    : undefined;
  if (aliases) {
    const matchChecks = aliases.flatMap((alias) => {
      const pattern = `%${escapeLikePattern(alias)}%`;
      return [
        sql`${cityCol} ILIKE ${pattern} ESCAPE '\\'`,
        sql`${locationRawCol} ILIKE ${pattern} ESCAPE '\\'`,
      ];
    });
    const exactExpr = sql`(${sql.join(matchChecks, sql` OR `)})`;
    if (isRelaxed) {
      return {
        boostScoreSql: sql<number>`CASE WHEN ${exactExpr} THEN 0.04::float8 WHEN ${cityCol} = 'Jakarta' THEN 0.02::float8 ELSE 0::float8 END`,
        exactMatchOrderExpr: sql`CASE WHEN ${exactExpr} THEN 2 WHEN ${cityCol} = 'Jakarta' THEN 1 ELSE 0 END`,
      };
    }
    return {
      boostScoreSql: sql<number>`CASE WHEN ${exactExpr} THEN 0.05::float8 ELSE 0::float8 END`,
      exactMatchOrderExpr: sql`CASE WHEN ${exactExpr} THEN 1 ELSE 0 END`,
    };
  }

  if (lower === "jabodetabek") {
    const jabodetabekPattern = `%${escapeLikePattern(trimmed)}%`;
    const explicitExpr = sql`(${locationRawCol} ILIKE ${jabodetabekPattern} ESCAPE '\\' OR ${cityCol} ILIKE ${jabodetabekPattern} ESCAPE '\\')`;
    if (isRelaxed) {
      return {
        boostScoreSql: sql<number>`CASE WHEN ${explicitExpr} THEN 0.04::float8 WHEN ${cityCol} IN ('Jakarta', 'Bogor', 'Depok', 'Tangerang', 'Bekasi') THEN 0.02::float8 ELSE 0::float8 END`,
        exactMatchOrderExpr: sql`CASE WHEN ${explicitExpr} THEN 2 WHEN ${cityCol} IN ('Jakarta', 'Bogor', 'Depok', 'Tangerang', 'Bekasi') THEN 1 ELSE 0 END`,
      };
    }
    return {
      boostScoreSql: sql<number>`CASE WHEN ${explicitExpr} THEN 0.05::float8 WHEN ${cityCol} = 'Jakarta' THEN 0.02::float8 ELSE 0::float8 END`,
      exactMatchOrderExpr: sql`CASE WHEN ${explicitExpr} THEN 2 WHEN ${cityCol} = 'Jakarta' THEN 1 ELSE 0 END`,
    };
  }

  if (isRelaxed) {
    const areaAliases = Object.hasOwn(CITY_AREA_ALIASES, lower)
      ? CITY_AREA_ALIASES[lower]
      : undefined;
    const boundaryRegex = buildCityWordBoundaryPattern(
      areaAliases && areaAliases.length > 0 ? areaAliases : [trimmed],
    );
    const exactExpr = sql`(${cityCol} ~* ${boundaryRegex} OR ${locationRawCol} ~* ${boundaryRegex})`;
    return {
      boostScoreSql: sql<number>`CASE WHEN ${exactExpr} THEN 0.03::float8 ELSE 0::float8 END`,
      exactMatchOrderExpr: sql`CASE WHEN ${exactExpr} THEN 1 ELSE 0 END`,
    };
  }

  return { boostScoreSql: sql<number>`0::float8`, exactMatchOrderExpr: null };
}

const CANONICAL_REVERSE_SKILL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  golang: ["go", "go fiber", "gofiber", "go/golang", "golang/go", "go-gin", "gin-gonic"],
  postgresql: ["postgres", "psql", "pgsql", "pgadmin", "pgvector"],
  javascript: ["js", "ecmascript", "es6"],
  typescript: ["ts"],
  kubernetes: ["k8s"],
  "next.js": ["nextjs", "next js", "next"],
  "node.js": ["nodejs", "node js", "node"],
  react: ["reactjs", "react.js"],
  "vue.js": ["vue", "vuejs", "nuxt", "nuxt.js", "nuxtjs"],
  "express.js": ["express", "expressjs", "express js"],
  "spring boot": ["springboot", "spring framework"],
  "tailwind css": ["tailwind", "tailwindcss"],
  "power bi": ["powerbi"],
  "c#": ["csharp"],
  ".net": ["dotnet", "asp.net"],
  "rest api": ["restful api", "restful"],
  "qa testing": ["qa", "quality assurance", "software testing", "qa automation"],
  python: ["python3"],
  php: ["php8"],
  docker: ["dockerfile", "containerization"],
  flutter: ["dart"],
  "ui/ux": ["ui ux", "uiux", "ui design", "ux design"],
  hr: ["hrd", "hrga", "human resources", "human resource", "people ops", "talent acquisition"],
  "social media": ["media sosial", "sosial media", "instagram", "tiktok"],
  "data analysis": ["data analytics", "analisis data"],
  "content writing": ["penulis konten"],
  "business development": ["bizdev", "busdev"],
  sales: ["penjualan", "b2b sales"],
};

function buildPerSkillCandidateSets(requestedSkills: readonly string[]): string[][] {
  return requestedSkills
    .map((skill) => {
      const candidates = new Set<string>();
      const baseLower = skill.trim().toLowerCase();
      if (baseLower.length > 0) {
        candidates.add(baseLower);
      }
      for (const candidate of buildSkillSearchCandidates(skill)) {
        const lower = candidate.trim().toLowerCase();
        if (lower.length > 0) {
          candidates.add(lower);
        }
      }
      const reverseAliases = Object.hasOwn(CANONICAL_REVERSE_SKILL_ALIASES, baseLower)
        ? CANONICAL_REVERSE_SKILL_ALIASES[baseLower]
        : undefined;
      if (reverseAliases) {
        for (const alias of reverseAliases) {
          candidates.add(alias);
        }
      }
      return Array.from(candidates);
    })
    .filter((set) => set.length > 0);
}

const SKILL_TEXT_REGEX_PATTERNS: Readonly<Record<string, readonly string[]>> = {
  golang: [
    "golang",
    "go/golang",
    "golang/go",
    "bahasa\\s+go",
    "go\\s+language",
    "go\\s+developer",
    "go\\s+engineer",
    "go\\s+backend",
    "go\\s+fiber",
    "gofiber",
  ],
  postgresql: ["postgresql", "postgres", "psql", "pgadmin", "pgvector", "pgsql"],
  r: [
    "r\\s+programming",
    "r\\s+language",
    "r\\s+studio",
    "rstudio",
    "r/python",
    "python/r",
    "sql\\s*&\\s*r",
    "r\\s*&\\s*sql",
  ],
  hr: [
    "hr",
    "hrd",
    "hrga",
    "human\\s+resources?",
    "people\\s+ops",
    "talent\\s+acquisition",
    "recruiter",
    "recruitment",
  ],
  "ui/ux": [
    "ui\\s*/?\\s*ux",
    "uiux",
    "ui\\s+design(?:er|ing)?",
    "ux\\s+design(?:er|ing)?",
    "user\\s+experience\\s+design(?:er|ing)?",
  ],
  "data analysis": [
    "data\\s+analys(?:is|t)",
    "data\\s+analis",
    "analisis\\s+data",
    "data\\s+analytics",
  ],
  accounting: ["accounting", "accountant", "akuntansi", "akuntan"],
  "content writing": ["content\\s+writ(?:ing|er)", "copywrit(?:ing|er)", "penulis\\s+konten"],
  "business development": ["business\\s+development", "bizdev", "pengembangan\\s+bisnis"],
  sales: ["sales", "penjualan", "account\\s+executive"],
  sql: ["sql", "t-sql", "pl/sql", "sql\\s+server", "sqlite"],
  accurate: ["accurate\\s+online", "accurate\\s+accounting"],
};

function buildSkillTextRegexPattern(skill: string): string | null {
  const baseLower = skill.trim().toLowerCase();
  if (!baseLower) {
    return null;
  }

  const curated = Object.hasOwn(SKILL_TEXT_REGEX_PATTERNS, baseLower)
    ? SKILL_TEXT_REGEX_PATTERNS[baseLower]
    : undefined;
  if (curated && curated.length > 0) {
    return `(?:^|[^[:alnum:]_+#])(?:${curated.join("|")})(?:$|[^[:alnum:]_+#])`;
  }

  const parts = new Set<string>();
  parts.add(escapePosixRegexLiteral(baseLower).replace(/\s+/g, "\\s+"));

  const reverseAliases = Object.hasOwn(CANONICAL_REVERSE_SKILL_ALIASES, baseLower)
    ? CANONICAL_REVERSE_SKILL_ALIASES[baseLower]
    : undefined;
  if (reverseAliases) {
    for (const alias of reverseAliases) {
      const aliasLower = alias.trim().toLowerCase();
      if (aliasLower.length >= 3 || aliasLower === "c#" || aliasLower === "qa") {
        parts.add(escapePosixRegexLiteral(aliasLower).replace(/\s+/g, "\\s+"));
      }
    }
  }

  const joined = Array.from(parts).join("|");
  if (!joined) {
    return null;
  }
  return `(?:^|[^[:alnum:]_+#])(?:${joined})(?:$|[^[:alnum:]_+#])`;
}

function buildCalibratedVectorSimilaritySql(vecSimExpr: SQL): SQL<number> {
  return sql<number>`CASE
    WHEN ${vecSimExpr} <= 0.40::float8 THEN (${vecSimExpr} / 0.40::float8) * 0.25::float8
    WHEN ${vecSimExpr} <= 0.65::float8 THEN 0.25::float8 + ((${vecSimExpr} - 0.40::float8) / 0.25::float8) * 0.45::float8
    WHEN ${vecSimExpr} <= 0.80::float8 THEN 0.70::float8 + ((${vecSimExpr} - 0.65::float8) / 0.15::float8) * 0.20::float8
    WHEN ${vecSimExpr} <= 0.90::float8 THEN 0.90::float8 + ((${vecSimExpr} - 0.80::float8) / 0.10::float8) * 0.08::float8
    ELSE 0.98::float8 + ((LEAST(1::float8, ${vecSimExpr}) - 0.90::float8) / 0.10::float8) * 0.02::float8
  END`;
}

function buildRelaxedScoreAdjustment(
  activeFilters: HybridSearchFilters,
  preferredFilters: HybridSearchFilters,
  cols: {
    clusterCol: SQL;
    workModeCol: SQL;
    employmentTypeCol: SQL;
    experienceLevelCol: SQL;
    salaryMinCol: SQL;
    salaryMaxCol: SQL;
    salaryCurrencyCol: SQL;
    cityExactMatchExpr: SQL | null;
  },
): { adjustSql: SQL<number>; mismatchConditionSql: SQL | null } {
  const adjustTerms: SQL<number>[] = [];
  const mismatchChecks: SQL[] = [];

  if (!activeFilters.cluster && preferredFilters.cluster) {
    adjustTerms.push(
      sql<number>`CASE WHEN ${cols.clusterCol} = ${preferredFilters.cluster} THEN 0.02::float8 ELSE -0.08::float8 END`,
    );
    mismatchChecks.push(sql`${cols.clusterCol} <> ${preferredFilters.cluster}`);
  }

  const activeWorkModes = normalizeUniqueEnumValues(
    activeFilters.workMode,
    activeFilters.workModes,
  );
  const preferredWorkModes = normalizeUniqueEnumValues(
    preferredFilters.workMode,
    preferredFilters.workModes,
  );
  if (activeWorkModes.length === 0 && preferredWorkModes.length > 0) {
    const preferredModeArraySql = buildSqlTextArray(preferredWorkModes);
    if (preferredWorkModes.includes("remote") && !preferredWorkModes.includes("hybrid")) {
      adjustTerms.push(
        sql<number>`CASE WHEN ${cols.workModeCol} = ANY(${preferredModeArraySql}) THEN 0.02::float8 WHEN ${cols.workModeCol} = 'hybrid' THEN -0.05::float8 ELSE -0.14::float8 END`,
      );
    } else {
      adjustTerms.push(
        sql<number>`CASE WHEN ${cols.workModeCol} = ANY(${preferredModeArraySql}) THEN 0.02::float8 ELSE -0.14::float8 END`,
      );
    }
    mismatchChecks.push(sql`NOT (${cols.workModeCol} = ANY(${preferredModeArraySql}))`);
  }

  const activeEmpTypes = normalizeUniqueEnumValues(
    activeFilters.employmentType,
    activeFilters.employmentTypes,
  );
  const preferredEmpTypes = normalizeUniqueEnumValues(
    preferredFilters.employmentType,
    preferredFilters.employmentTypes,
  );
  if (activeEmpTypes.length === 0 && preferredEmpTypes.length > 0) {
    const preferredEmpArraySql = buildSqlTextArray(preferredEmpTypes);
    adjustTerms.push(
      sql<number>`CASE WHEN ${cols.employmentTypeCol} = ANY(${preferredEmpArraySql}) THEN 0.02::float8 ELSE -0.14::float8 END`,
    );
    mismatchChecks.push(sql`NOT (${cols.employmentTypeCol} = ANY(${preferredEmpArraySql}))`);
  }

  if (!activeFilters.experienceLevel && preferredFilters.experienceLevel) {
    adjustTerms.push(
      sql<number>`CASE WHEN ${cols.experienceLevelCol} = ${preferredFilters.experienceLevel} THEN 0.02::float8 ELSE -0.06::float8 END`,
    );
    mismatchChecks.push(sql`${cols.experienceLevelCol} <> ${preferredFilters.experienceLevel}`);
  }

  if (!activeFilters.city && preferredFilters.city?.trim() && cols.cityExactMatchExpr) {
    adjustTerms.push(
      sql<number>`CASE WHEN (${cols.cityExactMatchExpr}) = 0 THEN -0.05::float8 ELSE 0::float8 END`,
    );
    mismatchChecks.push(sql`(${cols.cityExactMatchExpr}) = 0`);
  }

  if (
    !(typeof activeFilters.salaryMin === "number" && activeFilters.salaryMin > 0) &&
    typeof preferredFilters.salaryMin === "number" &&
    preferredFilters.salaryMin > 0
  ) {
    const minSal = Math.trunc(preferredFilters.salaryMin);
    const meetsSalarySql = sql`${cols.salaryCurrencyCol} = 'IDR' AND (${cols.salaryMaxCol} >= ${minSal} OR ${cols.salaryMinCol} >= ${minSal})`;
    const disclosedBelowSql = sql`((${cols.salaryMinCol} IS NOT NULL OR ${cols.salaryMaxCol} IS NOT NULL) AND NOT (${meetsSalarySql}))`;
    adjustTerms.push(
      sql<number>`CASE WHEN ${meetsSalarySql} THEN 0.04::float8 WHEN ${disclosedBelowSql} THEN -0.10::float8 ELSE 0::float8 END`,
    );
    mismatchChecks.push(disclosedBelowSql);
  }

  const adjustSql =
    adjustTerms.length === 0
      ? sql<number>`0::float8`
      : adjustTerms.length === 1
        ? (adjustTerms[0] ?? sql<number>`0::float8`)
        : sql<number>`(${sql.join(adjustTerms, sql` + `)})`;

  const mismatchConditionSql =
    mismatchChecks.length > 0 ? sql.join(mismatchChecks, sql` OR `) : null;

  return { adjustSql, mismatchConditionSql };
}

function buildActiveSalaryBoostSql(
  filters: HybridSearchFilters,
  cols: {
    salaryMinCol: SQL;
    salaryMaxCol: SQL;
    salaryCurrencyCol: SQL;
  },
): SQL<number> {
  if (typeof filters.salaryMin === "number" && filters.salaryMin > 0) {
    const minSal = Math.trunc(filters.salaryMin);
    return sql<number>`CASE WHEN ${cols.salaryCurrencyCol} = 'IDR' AND (${cols.salaryMaxCol} >= ${minSal} OR ${cols.salaryMinCol} >= ${minSal}) THEN 0.05::float8 ELSE 0::float8 END`;
  }
  return sql<number>`0::float8`;
}

function buildVectorFilterClauses(filters: HybridSearchFilters): SQL[] {
  const clauses: SQL[] = [
    sql`j.status = 'active'`,
    sql`j.embedding IS NOT NULL`,
    sql`j.embedding_model = ${DEFAULT_EMBEDDING_MODEL}`,
    sql`(j.expires_at IS NULL OR j.expires_at > now())`,
  ];

  if (filters.cluster) {
    clauses.push(sql`j.category_cluster = ${filters.cluster}`);
  }
  const effectiveWorkModes = normalizeUniqueEnumValues(filters.workMode, filters.workModes);
  if (effectiveWorkModes.length === 1 && effectiveWorkModes[0]) {
    clauses.push(sql`j.work_mode = ${effectiveWorkModes[0]}`);
  } else if (effectiveWorkModes.length > 1) {
    clauses.push(sql`j.work_mode = ANY(${buildSqlTextArray(effectiveWorkModes)})`);
  }

  const effectiveEmploymentTypes = normalizeUniqueEnumValues(
    filters.employmentType,
    filters.employmentTypes,
  );
  if (effectiveEmploymentTypes.length > 0 && filters.experienceLevel) {
    if (effectiveEmploymentTypes.length === 1 && effectiveEmploymentTypes[0]) {
      const singleEmp = effectiveEmploymentTypes[0];
      if (singleEmp === "internship" && filters.experienceLevel === "fresh_grad") {
        clauses.push(sql`j.employment_type = 'internship'`);
        clauses.push(sql`j.experience_level IN ('intern', 'fresh_grad')`);
      } else if (singleEmp !== "internship" && filters.experienceLevel === "intern") {
        clauses.push(sql`j.employment_type = ${singleEmp}`);
        clauses.push(sql`j.experience_level IN ('intern', 'fresh_grad')`);
      } else {
        clauses.push(sql`j.employment_type = ${singleEmp}`);
        clauses.push(sql`j.experience_level = ${filters.experienceLevel}`);
      }
    } else {
      clauses.push(sql`j.employment_type = ANY(${buildSqlTextArray(effectiveEmploymentTypes)})`);
      if (
        (filters.experienceLevel === "fresh_grad" &&
          effectiveEmploymentTypes.includes("internship")) ||
        (filters.experienceLevel === "intern" &&
          effectiveEmploymentTypes.some((type) => type !== "internship"))
      ) {
        clauses.push(sql`j.experience_level IN ('intern', 'fresh_grad')`);
      } else {
        clauses.push(sql`j.experience_level = ${filters.experienceLevel}`);
      }
    }
  } else {
    if (effectiveEmploymentTypes.length === 1 && effectiveEmploymentTypes[0]) {
      clauses.push(sql`j.employment_type = ${effectiveEmploymentTypes[0]}`);
    } else if (effectiveEmploymentTypes.length > 1) {
      clauses.push(sql`j.employment_type = ANY(${buildSqlTextArray(effectiveEmploymentTypes)})`);
    }
    if (filters.experienceLevel) {
      clauses.push(sql`j.experience_level = ${filters.experienceLevel}`);
    }
  }
  if (filters.city && filters.city.trim().length > 0) {
    clauses.push(buildCityFilterSql(filters.city, sql`j.city`, sql`j.location_raw`));
  }
  if (typeof filters.salaryMin === "number" && filters.salaryMin > 0) {
    const salaryMinVal = Math.trunc(filters.salaryMin);
    clauses.push(
      sql`((j.salary_min IS NULL AND j.salary_max IS NULL) OR (j.salary_currency = 'IDR' AND (j.salary_max >= ${salaryMinVal} OR j.salary_min >= ${salaryMinVal})))`,
    );
  }

  return clauses;
}

function buildVectorSkillScoreSql(requestedSkills: readonly string[]): SQL {
  const perSkillSets = buildPerSkillCandidateSets(requestedSkills);
  if (perSkillSets.length === 0) {
    return sql`0::float8`;
  }

  const perSkillScoreExprs = requestedSkills
    .map((skill, idx) => {
      const candidates = perSkillSets[idx];
      if (!candidates || candidates.length === 0) {
        return null;
      }
      const candidateArraySql = buildSqlTextArray(candidates);
      const textPattern = buildSkillTextRegexPattern(skill);
      const titleMatchClause = textPattern
        ? sql`WHEN vc."title" ~* ${textPattern} THEN 1::float8`
        : sql``;
      const summaryMatchClause = textPattern
        ? sql`WHEN COALESCE(vc."summaryShort", '') ~* ${textPattern} THEN 0.50::float8`
        : sql``;

      return sql`CASE
        ${titleMatchClause}
        WHEN coalesce(array_length(vc."requiredSkills", 1), 0) <= 6
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(vc."requiredSkills", '{}'::text[])) AS job_skill(val)
            WHERE lower(job_skill.val) = ANY(${candidateArraySql})
          ) THEN 0.90::float8
        WHEN coalesce(array_length(vc."requiredSkills", 1), 0) <= 10
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(vc."requiredSkills", '{}'::text[])) AS job_skill(val)
            WHERE lower(job_skill.val) = ANY(${candidateArraySql})
          ) THEN 0.62::float8
        WHEN EXISTS (
          SELECT 1
          FROM unnest(COALESCE(vc."requiredSkills", '{}'::text[])) AS job_skill(val)
          WHERE lower(job_skill.val) = ANY(${candidateArraySql})
        ) THEN 0.35::float8
        WHEN EXISTS (
          SELECT 1
          FROM unnest(COALESCE(vc."preferredSkills", '{}'::text[])) AS job_skill(val)
          WHERE lower(job_skill.val) = ANY(${candidateArraySql})
        ) THEN 0.60::float8
        ${summaryMatchClause}
        ELSE 0::float8
      END`;
    })
    .filter((expr): expr is SQL => expr !== null);

  if (perSkillScoreExprs.length === 0) {
    return sql`0::float8`;
  }

  return sql`((${sql.join(perSkillScoreExprs, sql` + `)}) / ${perSkillScoreExprs.length}::float8)`;
}

function getKeywordTermVariants(term: string): string[] {
  const trimmed = term.trim();
  if (!trimmed) {
    return [];
  }
  const lower = trimmed.toLowerCase();
  const synonyms = getBilingualRoleSynonyms(lower);
  if (synonyms.length === 0) {
    return [trimmed];
  }
  const seen = new Set<string>([lower]);
  const variants = [trimmed];
  for (const synonym of synonyms) {
    const synLower = synonym.toLowerCase();
    if (!seen.has(synLower)) {
      seen.add(synLower);
      variants.push(synonym);
    }
  }
  return variants;
}

function buildKeywordVariantMatchSql(targetExpr: SQL, variant: string): SQL {
  const trimmed = variant.trim();
  if (!trimmed) {
    return sql`FALSE`;
  }
  const lower = trimmed.toLowerCase();
  const escaped = escapePosixRegexLiteral(lower).replace(/\s+/g, "\\s+");
  const optionalPlural = lower.length >= 4 && /^[a-z]+$/.test(lower) ? "s?" : "";
  const boundaryPattern = `(?:^|[^[:alnum:]_+#])${escaped}${optionalPlural}(?:$|[^[:alnum:]_+#])`;
  return sql`${targetExpr} ~* ${boundaryPattern}`;
}

function buildSingleKeywordScoreSql(
  titleCompanyExpr: SQL,
  keywordText: string,
  terms: readonly string[],
  multiTermWeight = 0.85,
  phraseWeight = 0.95,
): SQL<number> {
  if (terms.length > 1) {
    const keywordPattern = `%${escapeLikePattern(keywordText)}%`;
    const termScores = terms.map((term) => {
      const variants = getKeywordTermVariants(term);
      const variantChecks = variants.map((variant) =>
        buildKeywordVariantMatchSql(titleCompanyExpr, variant),
      );
      const matchPredicate =
        variantChecks.length > 1
          ? sql`(${sql.join(variantChecks, sql` OR `)})`
          : (variantChecks[0] ?? sql`FALSE`);
      return sql`CASE WHEN ${matchPredicate} THEN 1::float8 ELSE 0::float8 END`;
    });
    const termRatioSql = sql`((${sql.join(termScores, sql` + `)}) / ${terms.length}::float8) * ${multiTermWeight}::float8`;
    return sql<number>`LEAST(
      1::float8,
      GREATEST(
        COALESCE(similarity(${titleCompanyExpr}, ${keywordText}), 0)::float8,
        CASE WHEN ${titleCompanyExpr} ILIKE ${keywordPattern} ESCAPE '\\' THEN ${phraseWeight}::float8 ELSE 0::float8 END,
        ${termRatioSql}
      )
    )`;
  }

  const singleTerm = terms[0] ?? keywordText;
  const singleVariants = getKeywordTermVariants(singleTerm);
  const singleChecks = [
    buildKeywordVariantMatchSql(titleCompanyExpr, keywordText),
    ...singleVariants.map((variant) => buildKeywordVariantMatchSql(titleCompanyExpr, variant)),
  ];
  return sql<number>`LEAST(
    1::float8,
    GREATEST(
      COALESCE(similarity(${titleCompanyExpr}, ${keywordText}), 0)::float8,
      CASE WHEN (${sql.join(singleChecks, sql` OR `)}) THEN ${phraseWeight}::float8 ELSE 0::float8 END
    )
  )`;
}

function buildVectorKeywordScoreSql(termsCtx: SearchTermsContext): SQL {
  const keywordText = termsCtx.keywordQueryText;
  if (keywordText.length === 0) {
    return sql`0::float8`;
  }

  const titleCompanyExpr = sql`(vc."title" || ' ' || vc."companyName")`;
  const fullScoreSql = buildSingleKeywordScoreSql(
    titleCompanyExpr,
    keywordText,
    termsCtx.effectiveTextTerms,
    0.85,
    0.95,
  );

  if (termsCtx.roleOnlyKeywordText.length > 0 && termsCtx.roleOnlyTextTerms.length > 0) {
    const roleOnlyScoreSql = buildSingleKeywordScoreSql(
      titleCompanyExpr,
      termsCtx.roleOnlyKeywordText,
      termsCtx.roleOnlyTextTerms,
      0.85,
      0.95,
    );
    return sql`GREATEST(${fullScoreSql}, ${roleOnlyScoreSql})`;
  }

  return fullScoreSql;
}

async function runVectorSearchPass(
  vectorLiteral: string,
  filters: HybridSearchFilters,
  termsCtx: SearchTermsContext,
  limit: number,
  offset: number,
  unlockedCvId: string | null,
  unlockedCvUserId: string | null,
  applyIterativeScan: boolean,
  preferredFilters: HybridSearchFilters = {},
): Promise<{ items: HybridSearchItemDto[]; totalCandidates: number }> {
  const candidatePoolLimit = Math.max(
    (offset + limit) * HNSW_CANDIDATE_MULTIPLIER,
    MIN_HNSW_CANDIDATES,
  );
  const limitOffsetSql = offset > 0 ? sql`LIMIT ${limit} OFFSET ${offset}` : sql`LIMIT ${limit}`;
  const whereSql = sql.join(buildVectorFilterClauses(filters), sql` AND `);
  const skillScoreSql = buildVectorSkillScoreSql(termsCtx.requestedSkills);
  const keywordScoreSql = buildVectorKeywordScoreSql(termsCtx);
  const hasSkillsFilter = termsCtx.lowerSkills.length > 0;
  const hasTechnicalSkill = termsCtx.lowerSkills.some(
    (skill) => !Object.hasOwn(ROLE_LIKE_SKILL_LOWERS, skill),
  );
  const hasKeyword = termsCtx.keywordQueryText.length > 0;
  const preferredCity = preferredFilters.city ?? null;
  const boostCity = filters.city ?? preferredCity ?? null;
  const isRelaxedCityBoost = !filters.city && Boolean(preferredCity?.trim());
  const scoredCityBoost = buildCityMatchBoostSql(boostCity, sql`s."city"`, sql`s."locationRaw"`, {
    isRelaxed: isRelaxedCityBoost,
  });

  const calibratedVecSql = buildCalibratedVectorSimilaritySql(sql`s."vectorSimilarity"`);
  const baseCoreScoreSql = hasKeyword
    ? sql`(0.82 * ${calibratedVecSql} + 0.18 * s."keywordScore")`
    : calibratedVecSql;

  const skillAdjustSql = hasSkillsFilter
    ? hasTechnicalSkill
      ? sql`CASE WHEN s."skillScore" > 0 THEN (0.11::float8 * s."skillScore") ELSE 0::float8 END`
      : sql`CASE WHEN s."skillScore" > 0 THEN (0.08::float8 * s."skillScore") ELSE 0::float8 END`
    : sql`0::float8`;

  const activeSalaryBoostSql = buildActiveSalaryBoostSql(filters, {
    salaryMinCol: sql`s."salaryMin"`,
    salaryMaxCol: sql`s."salaryMax"`,
    salaryCurrencyCol: sql`s."salaryCurrency"`,
  });

  const { adjustSql: relaxedAdjustSql, mismatchConditionSql: relaxedMismatchSql } =
    buildRelaxedScoreAdjustment(filters, preferredFilters, {
      clusterCol: sql`s."categoryCluster"`,
      workModeCol: sql`s."workMode"`,
      employmentTypeCol: sql`s."employmentType"`,
      experienceLevelCol: sql`s."experienceLevel"`,
      salaryMinCol: sql`s."salaryMin"`,
      salaryMaxCol: sql`s."salaryMax"`,
      salaryCurrencyCol: sql`s."salaryCurrency"`,
      cityExactMatchExpr: isRelaxedCityBoost ? scoredCityBoost.exactMatchOrderExpr : null,
    });

  const combinedCoreSql = hasSkillsFilter
    ? sql`(${baseCoreScoreSql} + ${skillAdjustSql} + ${activeSalaryBoostSql} + ${relaxedAdjustSql})`
    : sql`(${baseCoreScoreSql} + ${activeSalaryBoostSql} + ${relaxedAdjustSql})`;

  const rawWeightedScoreSql = scoredCityBoost.exactMatchOrderExpr
    ? sql`(${combinedCoreSql} + ${scoredCityBoost.boostScoreSql})`
    : combinedCoreSql;

  const weightedScoreSql = relaxedMismatchSql
    ? sql`CASE WHEN (${relaxedMismatchSql}) THEN LEAST(0.88::float8, ${rawWeightedScoreSql}) ELSE ${rawWeightedScoreSql} END`
    : rawWeightedScoreSql;

  const scoredOrderBySql = scoredCityBoost.exactMatchOrderExpr
    ? sql`"relevanceScore" DESC, ${scoredCityBoost.exactMatchOrderExpr} DESC, s."isFeatured" DESC, s."lastSeenAt" DESC, s."id" DESC`
    : sql`"relevanceScore" DESC, s."isFeatured" DESC, s."lastSeenAt" DESC, s."id" DESC`;

  const outerCityBoost = buildCityMatchBoostSql(boostCity, sql`tr."city"`, sql`tr."locationRaw"`, {
    isRelaxed: isRelaxedCityBoost,
  });
  const outerOrderBySql = outerCityBoost.exactMatchOrderExpr
    ? sql`tr."relevanceScore" DESC, ${outerCityBoost.exactMatchOrderExpr} DESC, tr."isFeatured" DESC, tr."lastSeenAt" DESC, tr."id" DESC`
    : sql`tr."relevanceScore" DESC, tr."isFeatured" DESC, tr."lastSeenAt" DESC, tr."id" DESC`;

  const cvUserJoinClauseSql = unlockedCvUserId
    ? sql` AND cp.user_id = ${unlockedCvUserId}::uuid`
    : sql``;

  const querySql = unlockedCvId
    ? sql`
    WITH vector_candidates AS MATERIALIZED (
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
        GREATEST(0::float8, 1::float8 - (j.embedding <=> ${vectorLiteral}::vector)) AS "vectorSimilarity"
      FROM public.jobs j
      WHERE ${whereSql}
      ORDER BY j.embedding <=> ${vectorLiteral}::vector ASC
      LIMIT ${candidatePoolLimit}
    ),
    scored AS (
      SELECT
        vc.*,
        ${skillScoreSql} AS "skillScore",
        ${keywordScoreSql} AS "keywordScore"
      FROM vector_candidates vc
    ),
    top_results AS MATERIALIZED (
      SELECT
        s."id",
        s."sourcePortal",
        s."sourceUrl",
        s."sourcePortals",
        s."portalLinks",
        s."title",
        s."companyName",
        s."companyLogoUrl",
        s."locationRaw",
        s."city",
        s."workMode",
        s."employmentType",
        s."categoryCluster",
        s."experienceLevel",
        s."salaryMin",
        s."salaryMax",
        s."salaryCurrency",
        s."summaryShort",
        s."requiredSkills",
        s."preferredSkills",
        s."isFeatured",
        s."status",
        s."postedAt",
        s."expiresAt",
        s."lastSeenAt",
        s."vectorSimilarity",
        s."keywordScore",
        ROUND(LEAST(100, GREATEST(1, ${weightedScoreSql} * 100)))::int AS "relevanceScore",
        count(*) OVER ()::int AS "totalCandidates"
      FROM scored s
      ORDER BY ${scoredOrderBySql}
      ${limitOffsetSql}
    )
    SELECT
      tr."id",
      tr."sourcePortal",
      tr."sourceUrl",
      tr."sourcePortals",
      tr."portalLinks",
      tr."title",
      tr."companyName",
      tr."companyLogoUrl",
      tr."locationRaw",
      tr."city",
      tr."workMode",
      tr."employmentType",
      tr."categoryCluster",
      tr."experienceLevel",
      tr."salaryMin",
      tr."salaryMax",
      tr."salaryCurrency",
      tr."summaryShort",
      tr."requiredSkills",
      tr."preferredSkills",
      tr."isFeatured",
      tr."status",
      tr."postedAt",
      tr."expiresAt",
      tr."lastSeenAt",
      tr."vectorSimilarity",
      tr."keywordScore",
      tr."relevanceScore",
      tr."totalCandidates",
      jmr.overall_score AS "matchOverallScore",
      jmr.matched_skills AS "matchMatchedSkills",
      jmr.missing_skills AS "matchMissingSkills",
      CASE
        WHEN jmr.id IS NULL
          AND cp.id IS NOT NULL
          AND cp.embedding IS NOT NULL
          AND j_vec.embedding IS NOT NULL
          AND cp.embedding_model = j_vec.embedding_model
        THEN GREATEST(0::float8, LEAST(1::float8, 1::float8 - (j_vec.embedding <=> cp.embedding)))
        ELSE NULL::float8
      END AS "cvVectorSimilarity",
      (cp.id IS NOT NULL AND cp.embedding IS NOT NULL) AS "cvHasEmbedding",
      CASE
        WHEN jmr.id IS NULL AND cp.id IS NOT NULL
        THEN cp.parsed_json
        ELSE NULL::jsonb
      END AS "cvParsedJson"
    FROM top_results tr
    LEFT JOIN public.cv_profiles cp
      ON cp.id = ${unlockedCvId}::uuid${cvUserJoinClauseSql}
    LEFT JOIN public.job_match_reviews jmr
      ON jmr.job_id = tr."id"
      AND jmr.cv_profile_id = cp.id
    LEFT JOIN public.jobs j_vec
      ON jmr.id IS NULL
      AND cp.id IS NOT NULL
      AND j_vec.id = tr."id"
    ORDER BY ${outerOrderBySql}
  `
    : sql`
    WITH vector_candidates AS MATERIALIZED (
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
        GREATEST(0::float8, 1::float8 - (j.embedding <=> ${vectorLiteral}::vector)) AS "vectorSimilarity"
      FROM public.jobs j
      WHERE ${whereSql}
      ORDER BY j.embedding <=> ${vectorLiteral}::vector ASC
      LIMIT ${candidatePoolLimit}
    ),
    scored AS (
      SELECT
        vc.*,
        ${skillScoreSql} AS "skillScore",
        ${keywordScoreSql} AS "keywordScore"
      FROM vector_candidates vc
    )
    SELECT
      s."id",
      s."sourcePortal",
      s."sourceUrl",
      s."sourcePortals",
      s."portalLinks",
      s."title",
      s."companyName",
      s."companyLogoUrl",
      s."locationRaw",
      s."city",
      s."workMode",
      s."employmentType",
      s."categoryCluster",
      s."experienceLevel",
      s."salaryMin",
      s."salaryMax",
      s."salaryCurrency",
      s."summaryShort",
      s."requiredSkills",
      s."preferredSkills",
      s."isFeatured",
      s."status",
      s."postedAt",
      s."lastSeenAt",
      s."vectorSimilarity",
      s."keywordScore",
      ROUND(LEAST(100, GREATEST(1, ${weightedScoreSql} * 100)))::int AS "relevanceScore",
      count(*) OVER ()::int AS "totalCandidates"
    FROM scored s
    ORDER BY ${scoredOrderBySql}
    ${limitOffsetSql}
  `;

  const rows = await getDb().transaction(async (tx) => {
    if (applyIterativeScan) {
      await tx.execute(
        sql`SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true), set_config('hnsw.max_scan_tuples', '20000', true), set_config('hnsw.ef_search', '100', true)`,
      );
    } else {
      await tx.execute(sql`SELECT set_config('hnsw.ef_search', '200', true)`);
    }
    const executed = await tx.execute(querySql);
    return extractExecutedRows<RawSearchRow>(executed);
  });

  const items = rows.map((row) => mapRawRowToHybridItem(row, termsCtx, true));
  const firstRow = rows[0];
  const rawTotal = Number(firstRow?.totalCandidates ?? items.length);
  const totalCandidates = Number.isFinite(rawTotal)
    ? Math.max(items.length, rawTotal)
    : items.length;

  return { items, totalCandidates };
}

function buildDeterministicSkillScoreSql(requestedSkills: readonly string[]): SQL<number> {
  const perSkillSets = buildPerSkillCandidateSets(requestedSkills);
  if (perSkillSets.length === 0) {
    return sql<number>`0::float8`;
  }

  const perSkillScoreExprs = requestedSkills
    .map((skill, idx) => {
      const candidates = perSkillSets[idx];
      if (!candidates || candidates.length === 0) {
        return null;
      }
      const candidateArraySql = buildSqlTextArray(candidates);
      const textPattern = buildSkillTextRegexPattern(skill);
      const titleMatchClause = textPattern
        ? sql`WHEN ${jobs.title} ~* ${textPattern} THEN 1::float8`
        : sql``;
      const summaryMatchClause = textPattern
        ? sql`WHEN COALESCE(${jobs.summaryShort}, '') ~* ${textPattern} THEN 0.50::float8`
        : sql``;

      return sql`CASE
        ${titleMatchClause}
        WHEN coalesce(array_length(${jobs.requiredSkills}, 1), 0) <= 6
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(${jobs.requiredSkills}, '{}'::text[])) AS job_skill(val)
            WHERE lower(job_skill.val) = ANY(${candidateArraySql})
          ) THEN 0.90::float8
        WHEN coalesce(array_length(${jobs.requiredSkills}, 1), 0) <= 10
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(${jobs.requiredSkills}, '{}'::text[])) AS job_skill(val)
            WHERE lower(job_skill.val) = ANY(${candidateArraySql})
          ) THEN 0.62::float8
        WHEN EXISTS (
          SELECT 1
          FROM unnest(COALESCE(${jobs.requiredSkills}, '{}'::text[])) AS job_skill(val)
          WHERE lower(job_skill.val) = ANY(${candidateArraySql})
        ) THEN 0.35::float8
        WHEN EXISTS (
          SELECT 1
          FROM unnest(COALESCE(${jobs.preferredSkills}, '{}'::text[])) AS job_skill(val)
          WHERE lower(job_skill.val) = ANY(${candidateArraySql})
        ) THEN 0.60::float8
        ${summaryMatchClause}
        ELSE 0::float8
      END`;
    })
    .filter((expr): expr is SQL => expr !== null);

  if (perSkillScoreExprs.length === 0) {
    return sql<number>`0::float8`;
  }

  return sql<number>`((${sql.join(perSkillScoreExprs, sql` + `)}) / ${perSkillScoreExprs.length}::float8)`;
}

function buildDeterministicKeywordScoreSql(termsCtx: SearchTermsContext): SQL<number> {
  const keywordText = termsCtx.keywordQueryText;
  if (keywordText.length === 0) {
    return sql<number>`0::float8`;
  }

  const titleCompanyExpr = sql`(${jobs.title} || ' ' || ${jobs.companyName})`;
  const fullScoreSql = buildSingleKeywordScoreSql(
    titleCompanyExpr,
    keywordText,
    termsCtx.effectiveTextTerms,
    0.85,
    0.95,
  );

  if (termsCtx.roleOnlyKeywordText.length > 0 && termsCtx.roleOnlyTextTerms.length > 0) {
    const roleOnlyScoreSql = buildSingleKeywordScoreSql(
      titleCompanyExpr,
      termsCtx.roleOnlyKeywordText,
      termsCtx.roleOnlyTextTerms,
      0.85,
      0.95,
    );
    return sql<number>`GREATEST(${fullScoreSql}, ${roleOnlyScoreSql})`;
  }

  return fullScoreSql;
}

function buildDeterministicRelevanceScoreSql(
  termsCtx: SearchTermsContext,
  skillScoreSql: SQL<number>,
  keywordScoreSql: SQL<number>,
  cityBoostSql: SQL<number>,
  hasCityBoost: boolean,
  activeSalaryBoostSql: SQL<number>,
  relaxedAdjustSql: SQL<number>,
  relaxedMismatchSql: SQL | null,
): SQL<number> {
  const hasSkills = termsCtx.lowerSkills.length > 0;
  const hasTechnicalSkill = termsCtx.lowerSkills.some(
    (skill) => !Object.hasOwn(ROLE_LIKE_SKILL_LOWERS, skill),
  );
  const hasKeyword = termsCtx.keywordQueryText.length > 0;

  let baseRatioSql: SQL<number>;
  if (hasSkills && hasKeyword) {
    const skillAdjustSql = hasTechnicalSkill
      ? sql<number>`CASE WHEN ${skillScoreSql} > 0 THEN (0.11::float8 * ${skillScoreSql}) ELSE 0::float8 END`
      : sql<number>`CASE WHEN ${skillScoreSql} > 0 THEN (0.08::float8 * ${skillScoreSql}) ELSE 0::float8 END`;
    baseRatioSql = sql<number>`(${keywordScoreSql} + ${skillAdjustSql})`;
  } else if (hasSkills) {
    baseRatioSql = skillScoreSql;
  } else if (hasKeyword) {
    baseRatioSql = keywordScoreSql;
  } else {
    baseRatioSql = sql<number>`(CASE WHEN ${jobs.isFeatured} THEN 0.85::float8 ELSE 0.75::float8 END)`;
  }

  const rawCombinedSql = hasCityBoost
    ? sql<number>`(${baseRatioSql} + ${activeSalaryBoostSql} + ${relaxedAdjustSql} + ${cityBoostSql})`
    : sql<number>`(${baseRatioSql} + ${activeSalaryBoostSql} + ${relaxedAdjustSql})`;

  const finalRatioSql = relaxedMismatchSql
    ? sql<number>`CASE WHEN (${relaxedMismatchSql}) THEN LEAST(0.88::float8, ${rawCombinedSql}) ELSE ${rawCombinedSql} END`
    : rawCombinedSql;

  return sql<number>`ROUND(LEAST(100, GREATEST(1, ${finalRatioSql} * 100)))::int`;
}

function buildDeterministicWhereConditions(
  filters: HybridSearchFilters,
  termsCtx: SearchTermsContext,
): SQL[] {
  const conditions: SQL[] = [
    eq(jobs.status, "active"),
    sql`(${jobs.expiresAt} IS NULL OR ${jobs.expiresAt} > now())`,
  ];

  if (filters.cluster) {
    conditions.push(eq(jobs.categoryCluster, filters.cluster));
  }
  const effectiveWorkModes = normalizeUniqueEnumValues(filters.workMode, filters.workModes);
  if (effectiveWorkModes.length === 1 && effectiveWorkModes[0]) {
    conditions.push(eq(jobs.workMode, effectiveWorkModes[0]));
  } else if (effectiveWorkModes.length > 1) {
    conditions.push(inArray(jobs.workMode, effectiveWorkModes));
  }

  const effectiveEmploymentTypes = normalizeUniqueEnumValues(
    filters.employmentType,
    filters.employmentTypes,
  );
  if (effectiveEmploymentTypes.length > 0 && filters.experienceLevel) {
    if (effectiveEmploymentTypes.length === 1 && effectiveEmploymentTypes[0]) {
      const singleEmp = effectiveEmploymentTypes[0];
      if (singleEmp === "internship" && filters.experienceLevel === "fresh_grad") {
        conditions.push(eq(jobs.employmentType, "internship"));
        conditions.push(inArray(jobs.experienceLevel, ["intern", "fresh_grad"]));
      } else if (singleEmp !== "internship" && filters.experienceLevel === "intern") {
        conditions.push(eq(jobs.employmentType, singleEmp));
        conditions.push(inArray(jobs.experienceLevel, ["intern", "fresh_grad"]));
      } else {
        conditions.push(eq(jobs.employmentType, singleEmp));
        conditions.push(eq(jobs.experienceLevel, filters.experienceLevel));
      }
    } else {
      conditions.push(inArray(jobs.employmentType, effectiveEmploymentTypes));
      if (
        (filters.experienceLevel === "fresh_grad" &&
          effectiveEmploymentTypes.includes("internship")) ||
        (filters.experienceLevel === "intern" &&
          effectiveEmploymentTypes.some((type) => type !== "internship"))
      ) {
        conditions.push(inArray(jobs.experienceLevel, ["intern", "fresh_grad"]));
      } else {
        conditions.push(eq(jobs.experienceLevel, filters.experienceLevel));
      }
    }
  } else {
    if (effectiveEmploymentTypes.length === 1 && effectiveEmploymentTypes[0]) {
      conditions.push(eq(jobs.employmentType, effectiveEmploymentTypes[0]));
    } else if (effectiveEmploymentTypes.length > 1) {
      conditions.push(inArray(jobs.employmentType, effectiveEmploymentTypes));
    }
    if (filters.experienceLevel) {
      conditions.push(eq(jobs.experienceLevel, filters.experienceLevel));
    }
  }
  if (filters.city && filters.city.trim().length > 0) {
    conditions.push(buildCityFilterSql(filters.city, sql`${jobs.city}`, sql`${jobs.locationRaw}`));
  }
  if (typeof filters.salaryMin === "number" && filters.salaryMin > 0) {
    const salaryMinVal = Math.trunc(filters.salaryMin);
    conditions.push(
      sql`((${jobs.salaryMin} IS NULL AND ${jobs.salaryMax} IS NULL) OR (${jobs.salaryCurrency} = 'IDR' AND (${jobs.salaryMax} >= ${salaryMinVal} OR ${jobs.salaryMin} >= ${salaryMinVal})))`,
    );
  }

  const textOrSkillPredicates: SQL[] = [];

  if (termsCtx.keywordQueryText.length > 0) {
    const titleCompanyExpr = sql`(${jobs.title} || ' ' || ${jobs.companyName})`;
    const fullPattern = `%${escapeLikePattern(termsCtx.keywordQueryText)}%`;
    textOrSkillPredicates.push(sql`${titleCompanyExpr} ILIKE ${fullPattern} ESCAPE '\\'`);
    textOrSkillPredicates.push(
      sql`similarity(${titleCompanyExpr}, ${termsCtx.keywordQueryText}) >= ${MIN_TRIGRAM_MATCH_THRESHOLD}`,
    );

    for (const term of termsCtx.effectiveTextTerms) {
      for (const variant of getKeywordTermVariants(term)) {
        textOrSkillPredicates.push(buildKeywordVariantMatchSql(titleCompanyExpr, variant));
        if (variant.length >= 4) {
          const termPattern = `%${escapeLikePattern(variant)}%`;
          textOrSkillPredicates.push(sql`${jobs.summaryShort} ILIKE ${termPattern} ESCAPE '\\'`);
        }
      }
    }
  }

  const allSkillCandidates = new Set<string>();
  for (const skill of termsCtx.requestedSkills) {
    for (const candidate of buildSkillSearchCandidates(skill)) {
      allSkillCandidates.add(candidate);
    }
  }
  for (const term of termsCtx.effectiveTextTerms) {
    for (const candidate of buildSkillSearchCandidates(term)) {
      allSkillCandidates.add(candidate);
    }
  }

  if (allSkillCandidates.size > 0) {
    const skillArraySql = buildSqlTextArray(Array.from(allSkillCandidates).slice(0, 48));
    textOrSkillPredicates.push(
      sql`(${jobs.requiredSkills} && ${skillArraySql} OR ${jobs.preferredSkills} && ${skillArraySql})`,
    );
  }

  if (textOrSkillPredicates.length > 0) {
    conditions.push(sql`(${sql.join(textOrSkillPredicates, sql` OR `)})`);
  }

  return conditions;
}

async function runDeterministicSearchPass(
  filters: HybridSearchFilters,
  termsCtx: SearchTermsContext,
  limit: number,
  offset: number,
  unlockedCvId: string | null,
  unlockedCvUserId: string | null,
  preferredFilters: HybridSearchFilters = {},
): Promise<{ items: HybridSearchItemDto[]; totalCandidates: number }> {
  const conditions = buildDeterministicWhereConditions(filters, termsCtx);
  const skillScoreSql = buildDeterministicSkillScoreSql(termsCtx.requestedSkills);
  const keywordScoreSql = buildDeterministicKeywordScoreSql(termsCtx);
  const preferredCity = preferredFilters.city ?? null;
  const boostCity = filters.city ?? preferredCity ?? null;
  const isRelaxedCityBoost = !filters.city && Boolean(preferredCity?.trim());
  const cityBoost = buildCityMatchBoostSql(boostCity, sql`${jobs.city}`, sql`${jobs.locationRaw}`, {
    isRelaxed: isRelaxedCityBoost,
  });
  const hasCityBoost = cityBoost.exactMatchOrderExpr !== null;
  const activeSalaryBoostSql = buildActiveSalaryBoostSql(filters, {
    salaryMinCol: sql`${jobs.salaryMin}`,
    salaryMaxCol: sql`${jobs.salaryMax}`,
    salaryCurrencyCol: sql`${jobs.salaryCurrency}`,
  });
  const { adjustSql: relaxedAdjustSql, mismatchConditionSql: relaxedMismatchSql } =
    buildRelaxedScoreAdjustment(filters, preferredFilters, {
      clusterCol: sql`${jobs.categoryCluster}`,
      workModeCol: sql`${jobs.workMode}`,
      employmentTypeCol: sql`${jobs.employmentType}`,
      experienceLevelCol: sql`${jobs.experienceLevel}`,
      salaryMinCol: sql`${jobs.salaryMin}`,
      salaryMaxCol: sql`${jobs.salaryMax}`,
      salaryCurrencyCol: sql`${jobs.salaryCurrency}`,
      cityExactMatchExpr: isRelaxedCityBoost ? cityBoost.exactMatchOrderExpr : null,
    });
  const relevanceScoreSql = buildDeterministicRelevanceScoreSql(
    termsCtx,
    skillScoreSql,
    keywordScoreSql,
    cityBoost.boostScoreSql,
    hasCityBoost,
    activeSalaryBoostSql,
    relaxedAdjustSql,
    relaxedMismatchSql,
  );
  const totalCandidatesSql = sql<number>`count(*) OVER ()::int`;
  const orderByClauses = cityBoost.exactMatchOrderExpr
    ? [
        desc(relevanceScoreSql),
        desc(cityBoost.exactMatchOrderExpr),
        desc(jobs.isFeatured),
        desc(jobs.lastSeenAt),
        desc(jobs.id),
      ]
    : [desc(relevanceScoreSql), desc(jobs.isFeatured), desc(jobs.lastSeenAt), desc(jobs.id)];

  if (unlockedCvId) {
    const cvJoinConditions = [
      eq(cvProfiles.id, unlockedCvId),
      ...(unlockedCvUserId !== null ? [eq(cvProfiles.userId, unlockedCvUserId)] : []),
    ];

    const baseQuery = getDb()
      .select({
        ...JOB_CARD_COLUMNS,
        keywordScore: keywordScoreSql,
        relevanceScore: relevanceScoreSql,
        totalCandidates: totalCandidatesSql,
        matchOverallScore: jobMatchReviews.overallScore,
        matchMatchedSkills: jobMatchReviews.matchedSkills,
        matchMissingSkills: jobMatchReviews.missingSkills,
        cvVectorSimilarity: sql<number | null>`CASE
          WHEN ${jobMatchReviews.id} IS NULL
            AND ${cvProfiles.id} IS NOT NULL
            AND ${cvProfiles.embedding} IS NOT NULL
            AND ${jobs.embedding} IS NOT NULL
            AND ${cvProfiles.embeddingModel} = ${jobs.embeddingModel}
          THEN GREATEST(0::float8, LEAST(1::float8, 1::float8 - (${jobs.embedding} <=> ${cvProfiles.embedding})))
          ELSE NULL::float8
        END`,
        cvHasEmbedding: sql<boolean>`(${cvProfiles.id} IS NOT NULL AND ${cvProfiles.embedding} IS NOT NULL)`,
        cvParsedJson: sql<CvParsedProfile | null>`CASE
          WHEN ${jobMatchReviews.id} IS NULL AND ${cvProfiles.id} IS NOT NULL
          THEN ${cvProfiles.parsedJson}
          ELSE NULL::jsonb
        END`,
      })
      .from(jobs)
      .leftJoin(cvProfiles, and(...cvJoinConditions))
      .leftJoin(
        jobMatchReviews,
        and(eq(jobMatchReviews.jobId, jobs.id), eq(jobMatchReviews.cvProfileId, cvProfiles.id)),
      )
      .where(and(...conditions))
      .orderBy(...orderByClauses)
      .limit(limit);

    const rows = await (offset > 0 ? baseQuery.offset(offset) : baseQuery);

    const items = rows.map((row) => mapRawRowToHybridItem(row, termsCtx, false));
    const rawTotal = Number(rows[0]?.totalCandidates ?? items.length);
    const totalCandidates = Number.isFinite(rawTotal)
      ? Math.max(items.length, rawTotal)
      : items.length;

    return { items, totalCandidates };
  }

  const baseQuery = getDb()
    .select({
      ...JOB_CARD_COLUMNS,
      keywordScore: keywordScoreSql,
      relevanceScore: relevanceScoreSql,
      totalCandidates: totalCandidatesSql,
    })
    .from(jobs)
    .where(and(...conditions))
    .orderBy(...orderByClauses)
    .limit(limit);

  const rows = await (offset > 0 ? baseQuery.offset(offset) : baseQuery);

  const items = rows.map((row) => mapRawRowToHybridItem(row, termsCtx, false));
  const rawTotal = Number(rows[0]?.totalCandidates ?? items.length);
  const totalCandidates = Number.isFinite(rawTotal)
    ? Math.max(items.length, rawTotal)
    : items.length;

  return { items, totalCandidates };
}

function isStrongTopicMatch(item: HybridSearchItemDto, termsCtx: SearchTermsContext): boolean {
  const hasSkills = termsCtx.requestedSkills.length > 0;
  const roleTerms =
    termsCtx.roleOnlyTextTerms.length > 0
      ? termsCtx.roleOnlyTextTerms
      : termsCtx.effectiveTextTerms;

  if (!hasSkills && roleTerms.length === 0) {
    return true;
  }

  if (hasSkills) {
    const matchedLower = new Set(item.matchedTerms.map((term) => term.toLowerCase()));
    const titleSummaryLower = `${item.title} ${item.summaryShort ?? ""}`.toLowerCase();
    for (const skill of termsCtx.requestedSkills) {
      const skillLower = skill.toLowerCase();
      if (matchedLower.has(skillLower)) {
        return true;
      }
      const candidates = buildSkillSearchCandidates(skill);
      for (const candidate of candidates) {
        if (matchedLower.has(candidate.toLowerCase())) {
          return true;
        }
      }
      const titleAliases = Object.hasOwn(COMPUTED_MATCH_TITLE_ALIASES, skillLower)
        ? COMPUTED_MATCH_TITLE_ALIASES[skillLower]
        : undefined;
      if (
        containsBoundaryTerm(titleSummaryLower, skillLower) ||
        titleAliases?.some((alias) => containsBoundaryTerm(titleSummaryLower, alias))
      ) {
        return true;
      }
    }
  }

  const minKeywordThreshold = roleTerms.length <= 1 ? 0.35 : 0.45;
  if (item.keywordScore >= minKeywordThreshold) {
    return true;
  }

  if (roleTerms.length === 1 && roleTerms[0]) {
    const onlyRoleLower = roleTerms[0].toLowerCase();
    const titleLower = item.title.toLowerCase();
    if (
      item.matchedTerms.some((term) => term.toLowerCase() === onlyRoleLower) ||
      containsBoundaryTerm(titleLower, onlyRoleLower) ||
      getBilingualRoleSynonyms(onlyRoleLower).some((syn) =>
        containsBoundaryTerm(titleLower, syn.toLowerCase()),
      )
    ) {
      return true;
    }
  }

  return false;
}

function countStrongTopicMatches(
  items: readonly HybridSearchItemDto[],
  termsCtx: SearchTermsContext,
): number {
  let count = 0;
  for (const item of items) {
    if (isStrongTopicMatch(item, termsCtx)) {
      count += 1;
    }
  }
  return count;
}

function pruneIrrelevantSearchTail(
  pass: { items: HybridSearchItemDto[]; totalCandidates: number },
  termsCtx: SearchTermsContext,
  offset: number,
): { items: HybridSearchItemDto[]; totalCandidates: number } {
  const hasTopicSignal =
    termsCtx.requestedSkills.length > 0 || termsCtx.effectiveTextTerms.length > 0;
  if (!hasTopicSignal || pass.items.length === 0) {
    return pass;
  }

  const hasSkills = termsCtx.requestedSkills.length > 0;
  const hasKeywordSignal = termsCtx.keywordQueryText.length > 0;
  const strongTopicItems = pass.items.filter((item) => isStrongTopicMatch(item, termsCtx));
  const minStrongNeeded = strongTopicItems.length >= 2 ? 2 : MIN_RESULTS_BEFORE_RELAXATION;
  const substantialTopicItems = pass.items.filter(
    (item) =>
      isStrongTopicMatch(item, termsCtx) ||
      item.relevanceScore >= 70 ||
      (!hasSkills && item.keywordScore >= 0.4 && item.relevanceScore >= 64),
  );

  if (offset === 0 && substantialTopicItems.length < minStrongNeeded) {
    return pass;
  }

  const kept = pass.items.filter((item) => {
    if (isStrongTopicMatch(item, termsCtx)) {
      return item.relevanceScore >= 63 || item.keywordScore >= 0.2 || !hasKeywordSignal;
    }
    if (!hasSkills && item.keywordScore >= 0.4 && item.relevanceScore >= 62) {
      return true;
    }
    return item.relevanceScore >= 69 && (item.keywordScore >= 0.15 || !hasKeywordSignal);
  });

  if (offset === 0 && kept.length < minStrongNeeded) {
    return pass;
  }

  if (kept.length === pass.items.length) {
    return pass;
  }

  return {
    items: kept,
    totalCandidates: offset === 0 ? kept.length : offset + kept.length,
  };
}

export async function hybridSearchJobs(input: HybridSearchInput): Promise<HybridSearchResult> {
  const offset = clampSearchOffset(input.offset);
  const limit = clampSearchLimit(input.limit, offset);
  const normalizedFilters = normalizeFilters(input.filters);
  const termsCtx = buildSearchTermsContext(input, normalizedFilters);
  const hasActiveCvUserScope = input.activeCvUserId !== undefined;
  const unlockedCvUserId = isValidUuid(input.activeCvUserId) ? input.activeCvUserId.trim() : null;
  const unlockedCvId =
    isValidUuid(input.activeUnlockedCvId) && (!hasActiveCvUserScope || unlockedCvUserId !== null)
      ? input.activeUnlockedCvId.trim()
      : null;

  const vectorLiteral =
    input.queryEmbedding !== null && input.queryEmbedding !== undefined
      ? formatPgVectorLiteral(input.queryEmbedding)
      : null;

  const applyIterativeScan =
    vectorLiteral !== null ? await resolveIterativeScanSupport(input.supportsIterativeScan) : false;
  const relaxationPlan = buildRelaxationPlan(normalizedFilters);

  const executePassSequence = async (
    useVector: boolean,
  ): Promise<{
    bestPass: { items: HybridSearchItemDto[]; totalCandidates: number };
    initialCount: number;
    relaxedFilters: RelaxedFilterKey[];
    usedVectorSearch: boolean;
    iterativeScanApplied: boolean;
  }> => {
    const runSinglePass = async (passFilters: HybridSearchFilters) => {
      if (useVector && vectorLiteral !== null) {
        return runVectorSearchPass(
          vectorLiteral,
          passFilters,
          termsCtx,
          limit,
          offset,
          unlockedCvId,
          unlockedCvUserId,
          applyIterativeScan,
          normalizedFilters,
        );
      }
      return runDeterministicSearchPass(
        passFilters,
        termsCtx,
        limit,
        offset,
        unlockedCvId,
        unlockedCvUserId,
        normalizedFilters,
      );
    };

    const initialPass = await runSinglePass(normalizedFilters);
    const initialCount = initialPass.items.length;
    const effectiveInitialTotal =
      offset > 0 && initialPass.totalCandidates > initialCount
        ? initialPass.totalCandidates
        : initialCount;

    const hasTopicSignal =
      termsCtx.requestedSkills.length > 0 || termsCtx.effectiveTextTerms.length > 0;
    const initialTopicMatches = countStrongTopicMatches(initialPass.items, termsCtx);
    const initialTopScore = initialPass.items[0]?.relevanceScore ?? 0;
    const pureRemote = isPureRemoteFilter(normalizedFilters);
    const hasSkillsFilter = termsCtx.requestedSkills.length > 0;

    const hasExplicitModeOrEmployment =
      normalizeUniqueEnumValues(normalizedFilters.workMode, normalizedFilters.workModes).length >
        0 ||
      normalizeUniqueEnumValues(normalizedFilters.employmentType, normalizedFilters.employmentTypes)
        .length > 0;

    const countStrongLocalPartialMatches = (items: readonly HybridSearchItemDto[]): number => {
      if (hasSkillsFilter) {
        return 0;
      }
      return items.filter((item) => item.keywordScore >= 0.4 && item.relevanceScore >= 72).length;
    };

    const isBelowCountFloor = effectiveInitialTotal < MIN_RESULTS_BEFORE_RELAXATION;
    const isQualityStarvedNarrowPass =
      offset === 0 &&
      !isBelowCountFloor &&
      relaxationPlan.length > 0 &&
      hasTopicSignal &&
      (initialTopicMatches === 0 ||
        (initialTopicMatches < MIN_RESULTS_BEFORE_RELAXATION && initialTopScore < 75) ||
        (!hasExplicitModeOrEmployment &&
          effectiveInitialTotal < MAX_RESULTS_BEFORE_QUALITY_RELAXATION &&
          initialTopicMatches < MIN_RESULTS_BEFORE_RELAXATION));

    if (!isBelowCountFloor && !isQualityStarvedNarrowPass) {
      return {
        bestPass: pruneIrrelevantSearchTail(initialPass, termsCtx, offset),
        initialCount: effectiveInitialTotal,
        relaxedFilters: [],
        usedVectorSearch: useVector,
        iterativeScanApplied: useVector ? applyIterativeScan : false,
      };
    }

    let bestPass = initialPass;
    let bestTopicMatches = initialTopicMatches;
    let bestRelaxedFilters: RelaxedFilterKey[] = [];
    let bestFilters: HybridSearchFilters = normalizedFilters;

    for (const step of relaxationPlan) {
      const newlyRelaxesModeOrEmployment =
        (step.relaxedFilters.includes("workMode") && !bestRelaxedFilters.includes("workMode")) ||
        (step.relaxedFilters.includes("employmentType") &&
          !bestRelaxedFilters.includes("employmentType"));
      const newlyRelaxesNonRemoteCity =
        !pureRemote && step.relaxedFilters.includes("city") && !bestRelaxedFilters.includes("city");

      const bestTopScore = bestPass.items[0]?.relevanceScore ?? 0;
      const bestTopicMatchTopScore =
        bestPass.items.find((item) => isStrongTopicMatch(item, termsCtx))?.relevanceScore ?? 0;
      const bestStrongLocalMatches = countStrongLocalPartialMatches(bestPass.items);

      if (newlyRelaxesModeOrEmployment && bestPass.items.length >= 2 && bestTopicMatches >= 1) {
        break;
      }

      if (
        newlyRelaxesNonRemoteCity &&
        bestPass.items.length >= MIN_RESULTS_BEFORE_RELAXATION &&
        ((bestTopicMatches >= 1 && bestTopicMatchTopScore >= 78) ||
          bestStrongLocalMatches >= MIN_RESULTS_BEFORE_RELAXATION)
      ) {
        break;
      }

      const candidatePass = await runSinglePass(step.filters);
      const candidateTopicMatches = countStrongTopicMatches(candidatePass.items, termsCtx);
      const candidateTopScore = candidatePass.items[0]?.relevanceScore ?? 0;

      if (isBelowCountFloor) {
        const bestHasEnoughRows = bestPass.items.length >= MIN_RESULTS_BEFORE_RELAXATION;
        const candidateHasEnoughRows = candidatePass.items.length >= MIN_RESULTS_BEFORE_RELAXATION;
        const shouldAdopt = bestHasEnoughRows
          ? candidateHasEnoughRows &&
            (candidateTopicMatches > bestTopicMatches ||
              (candidateTopicMatches === bestTopicMatches &&
                bestTopicMatches === 0 &&
                candidateTopScore > bestTopScore))
          : candidatePass.items.length > bestPass.items.length ||
            (candidatePass.items.length === bestPass.items.length &&
              candidateTopicMatches > bestTopicMatches);

        if (shouldAdopt) {
          bestPass = candidatePass;
          bestTopicMatches = candidateTopicMatches;
          bestRelaxedFilters = step.relaxedFilters;
          bestFilters = step.filters;
        }
        const adoptedTopScore = bestPass.items[0]?.relevanceScore ?? 0;
        const bestIsQualityAcceptable =
          !hasTopicSignal || bestTopicMatches >= 1 || adoptedTopScore >= 72;
        if (bestPass.items.length >= MIN_RESULTS_BEFORE_RELAXATION && bestIsQualityAcceptable) {
          break;
        }
      } else {
        const relaxesCoreConstraint =
          step.relaxedFilters.includes("city") ||
          step.relaxedFilters.includes("workMode") ||
          step.relaxedFilters.includes("employmentType");
        const bestHasBaselineRelevance =
          bestTopicMatches >= 1 || bestStrongLocalMatches >= 1 || bestTopScore >= 72;
        const isTrivialCoreRelaxation =
          relaxesCoreConstraint &&
          bestHasBaselineRelevance &&
          candidateTopicMatches < 2 &&
          candidateTopScore < bestTopScore + 5;

        if (!isTrivialCoreRelaxation && candidateTopicMatches > bestTopicMatches) {
          bestPass = candidatePass;
          bestTopicMatches = candidateTopicMatches;
          bestRelaxedFilters = step.relaxedFilters;
          bestFilters = step.filters;
        }
        const targetTopicMatches =
          hasExplicitModeOrEmployment && bestTopicMatches >= 2 ? 2 : MIN_RESULTS_BEFORE_RELAXATION;
        if (bestTopicMatches >= targetTopicMatches) {
          break;
        }
      }
    }

    // Tighten unnecessary earlier relaxations (cluster / experienceLevel) when a later tier
    // (such as city or workMode) unlocked enough results that already satisfy those earlier filters.
    if (bestRelaxedFilters.length >= 2) {
      const restorableEarlierKeys: Array<"cluster" | "experienceLevel"> = [];
      if (
        bestRelaxedFilters.includes("cluster") &&
        normalizedFilters.cluster &&
        bestPass.items.filter((item) => item.categoryCluster === normalizedFilters.cluster)
          .length >= MIN_RESULTS_BEFORE_RELAXATION
      ) {
        restorableEarlierKeys.push("cluster");
      }
      if (
        bestRelaxedFilters.includes("experienceLevel") &&
        normalizedFilters.experienceLevel &&
        bestPass.items.filter((item) => item.experienceLevel === normalizedFilters.experienceLevel)
          .length >= MIN_RESULTS_BEFORE_RELAXATION
      ) {
        restorableEarlierKeys.push("experienceLevel");
      }

      if (restorableEarlierKeys.length > 0) {
        const tightenedFilters: HybridSearchFilters = { ...bestFilters };
        for (const key of restorableEarlierKeys) {
          if (key === "cluster") {
            tightenedFilters.cluster = normalizedFilters.cluster;
          } else {
            tightenedFilters.experienceLevel = normalizedFilters.experienceLevel;
          }
        }
        const tightenedPass = await runSinglePass(tightenedFilters);
        const tightenedTopicMatches = countStrongTopicMatches(tightenedPass.items, termsCtx);
        const tightenedTopScore = tightenedPass.items[0]?.relevanceScore ?? 0;
        const bestPassTopScore = bestPass.items[0]?.relevanceScore ?? 0;
        const minNeededItems = isBelowCountFloor
          ? Math.min(MIN_RESULTS_BEFORE_RELAXATION, bestPass.items.length)
          : MIN_RESULTS_BEFORE_RELAXATION;
        const minNeededTopicMatches = Math.min(bestTopicMatches, MIN_RESULTS_BEFORE_RELAXATION);

        if (
          tightenedPass.items.length >= minNeededItems &&
          tightenedTopicMatches >= minNeededTopicMatches &&
          tightenedTopScore >= bestPassTopScore - 2
        ) {
          bestPass = tightenedPass;
          bestRelaxedFilters = bestRelaxedFilters.filter(
            (key) => !restorableEarlierKeys.includes(key as "cluster" | "experienceLevel"),
          );
        }
      }
    }

    return {
      bestPass: pruneIrrelevantSearchTail(bestPass, termsCtx, offset),
      initialCount,
      relaxedFilters: bestRelaxedFilters,
      usedVectorSearch: useVector,
      iterativeScanApplied: useVector ? applyIterativeScan : false,
    };
  };

  let outcome =
    vectorLiteral !== null ? await executePassSequence(true) : await executePassSequence(false);

  // Only fall back to deterministic SQL search when vectorLiteral === null OR
  // even the final relaxed/unconstrained vector pass returns 0 rows (no embedded active jobs yet).
  if (vectorLiteral !== null && outcome.bestPass.items.length === 0) {
    outcome = await executePassSequence(false);
  }

  const relaxed = outcome.relaxedFilters.length > 0;
  return {
    items: outcome.bestPass.items,
    totalCandidates: outcome.bestPass.totalCandidates,
    relaxed,
    relaxedFilters: outcome.relaxedFilters,
    relaxationMessage: relaxed
      ? buildRelaxationMessage(outcome.relaxedFilters, outcome.initialCount)
      : null,
    usedVectorSearch: outcome.usedVectorSearch,
    iterativeScanApplied: outcome.iterativeScanApplied,
  };
}
