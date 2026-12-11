import { createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { buildJobEmbeddingText, DEFAULT_EMBEDDING_MODEL, embedTexts } from "@lamarin/ai";
import {
  type CategoryCluster,
  cleanupExpiredRateLimits,
  cleanupOldAiUsageLogs,
  cleanupOldGeminiKeyEvents,
  cleanupQueryEmbeddingCache,
  closeDbClients,
  computeJobCanonicalKey,
  type EmploymentType,
  type ExperienceLevel,
  getPgClient,
  type ScrapeLogEntry,
  type ScrapeRunStatus,
  type ScrapeTriggerSource,
  type WorkMode,
} from "@lamarin/db";
import { ADAPTERS } from "./adapters/index";
import { MAX_PER_COMPANY_PER_PORTAL, trimChar, trimTrailingChar } from "./adapters/shared";
import {
  buildSummaryShort,
  classifyCategoryCluster,
  extractCanonicalSkills,
  formatCityDisplayName,
  isForeignLocationJob,
  isOutOfScopeJobListing,
  normalizeCity,
  normalizeEmploymentType,
  normalizeExperienceLevel,
  normalizeJob,
} from "./normalizer/index";
import {
  isPrivateOrReservedIp,
  pickBrowserUserAgent,
  redactScraperErrorMessage,
} from "./polite-http";
import {
  type DnsLookupFn,
  type JobScraperAdapter,
  type Logger,
  type NormalizedJobRecord,
  type PipelineRunOptions,
  type PipelineRunSummary,
  PORTAL_KEYS,
  type PortalKey,
  type PortalSyncSummary,
  type ReembedOptions,
  type ReembedResult,
} from "./types";

export { redactScraperErrorMessage } from "./polite-http";

export const DEFAULT_PIPELINE_LIMIT = 2500;
export const DEFAULT_SCRAPER_CONCURRENCY = 5;
export const DEFAULT_ARCHIVE_STALE_DAYS = 30;
export const DEFAULT_EMBED_BATCH_SIZE = 40;
export const DEFAULT_UPSERT_CHUNK_SIZE = 50;
export const DEFAULT_REEMBED_LIMIT = 200;
export const ORPHAN_CV_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface ExistingJobState {
  id: string;
  canonicalKey?: string;
  sourcePortal: string;
  externalId: string;
  sourceUrl: string;
  contentHash: string;
  embeddingModel: string;
  hasEmbedding: boolean;
  descriptionLength?: number;
}

export interface UpsertBatchResult {
  insertedCount: number;
  updatedCount: number;
}

export interface ReembedJobRow {
  id: string;
  title: string;
  categoryCluster: CategoryCluster;
  experienceLevel: ExperienceLevel;
  employmentType: EmploymentType;
  workMode: WorkMode;
  city: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  summaryShort: string | null;
  descriptionRaw: string;
}

export interface PipelineStore {
  createScrapeRun(input: {
    triggeredBy: ScrapeTriggerSource;
    triggeredByUserId: string | null;
    githubRunId: string | null;
    sourcePortal: PortalKey;
  }): Promise<string>;
  finishScrapeRun(input: {
    runId: string;
    status: ScrapeRunStatus;
    jobsFound: number;
    jobsInserted: number;
    jobsUpdated: number;
    jobsArchived: number;
    vectorIndexedCount: number;
    errorSummary: string | null;
    logs: ScrapeLogEntry[];
  }): Promise<void>;
  findExistingJobs(
    portal: PortalKey,
    externalIds: readonly string[],
    sourceUrls: readonly string[],
    canonicalKeys?: readonly string[],
  ): Promise<ExistingJobState[]>;
  upsertJobs(records: readonly NormalizedJobRecord[]): Promise<UpsertBatchResult>;
  countActiveJobs(portal: PortalKey): Promise<number>;
  archiveStaleJobs(portal: PortalKey, olderThanDays: number): Promise<number>;
  archiveExpiredJobs?: () => Promise<number>;
  cleanupExpiredRateLimits(): Promise<number>;
  cleanupAiCacheAndTelemetry?: () => Promise<{
    expiredCacheDeleted: number;
    lruCacheEvicted: number;
    keyEventsDeleted: number;
    aiUsageLogsDeleted?: number;
  }>;
  listReferencedCvPaths(): Promise<string[]>;
  listReferencedMissionProofPaths?: () => Promise<string[]>;
  queryJobsToReembed(options: {
    limit: number;
    force: boolean;
    portal?: PortalKey;
    portals?: readonly PortalKey[];
  }): Promise<ReembedJobRow[]>;
  updateJobEmbeddings(
    updates: ReadonlyArray<{ id: string; embedding: number[]; embeddingModel: string }>,
  ): Promise<number>;
  cleanupLegacyActiveJobs?: () => Promise<{ archivedOutOfScope: number; updatedMetadata: number }>;
}

export interface PipelineDependencies {
  adapters?: Readonly<Partial<Record<PortalKey, JobScraperAdapter>>>;
  store?: PipelineStore;
  embedFn?: (
    texts: readonly string[],
    options: { taskType: "RETRIEVAL_DOCUMENT"; batchSize?: number },
  ) => Promise<number[][]>;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  now?: () => Date;
}

export interface ReembedDependencies {
  store?: PipelineStore;
  embedFn?: (
    texts: readonly string[],
    options: { taskType: "RETRIEVAL_DOCUMENT"; batchSize?: number },
  ) => Promise<number[][]>;
}

const defaultLogger: Logger = {
  info(message, meta) {
    console.info(JSON.stringify({ level: "info", message, ...(meta ?? {}) }));
  },
  warn(message, meta) {
    console.warn(JSON.stringify({ level: "warn", message, ...(meta ?? {}) }));
  },
  error(message, meta) {
    console.error(JSON.stringify({ level: "error", message, ...(meta ?? {}) }));
  },
};

function createLogEntry(
  level: ScrapeLogEntry["level"],
  message: string,
  meta?: Record<string, unknown>,
  now: () => Date = () => new Date(),
): ScrapeLogEntry {
  return {
    timestamp: now().toISOString(),
    level,
    message,
    ...(meta ? { meta } : {}),
  };
}

export function formatPgVectorLiteral(values: readonly number[]): string {
  return `[${values.map((v) => (Number.isFinite(v) ? v : 0)).join(",")}]`;
}

export function computeArchiveThreshold(limit: number, activeCount?: number): number {
  const safeLimit =
    Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_PIPELINE_LIMIT;
  const baseCount =
    activeCount !== undefined && Number.isFinite(activeCount) && activeCount >= 0
      ? Math.min(safeLimit, Math.floor(activeCount))
      : safeLimit;
  return Math.max(5, Math.ceil(baseCount * 0.3));
}

export function shouldArchivePortal(input: {
  status: ScrapeRunStatus;
  jobsFound: number;
  limit: number;
  activeCount: number;
}): boolean {
  if (input.status !== "success") {
    return false;
  }
  if (!Number.isFinite(input.activeCount) || input.activeCount <= 0) {
    return false;
  }
  return input.jobsFound >= computeArchiveThreshold(input.limit, input.activeCount);
}

function computeRecordCanonicalKey(job: NormalizedJobRecord): string {
  return computeJobCanonicalKey({
    sourcePortal: job.sourcePortal,
    externalId: job.externalId,
    title: job.title,
    companyName: job.companyName,
    city: job.city,
    workMode: job.workMode,
  });
}

function hasDisclosedSalary(job: Pick<NormalizedJobRecord, "salaryMin" | "salaryMax">): boolean {
  return job.salaryMin !== null || job.salaryMax !== null;
}

function isIncomingCanonicalPreferred(
  incoming: NormalizedJobRecord,
  existing: NormalizedJobRecord,
): boolean {
  if (incoming.embedding && !existing.embedding) {
    return true;
  }
  const incomingHasSalary = hasDisclosedSalary(incoming);
  const existingHasSalary = hasDisclosedSalary(existing);
  if (
    incomingHasSalary &&
    !existingHasSalary &&
    incoming.descriptionRaw.length + 40 >= existing.descriptionRaw.length
  ) {
    return true;
  }
  return incoming.descriptionRaw.length > existing.descriptionRaw.length + 40;
}

export function deduplicateNormalizedJobs(
  jobs: readonly NormalizedJobRecord[],
  now: () => Date = () => new Date(),
): {
  unique: NormalizedJobRecord[];
  deduplicatedCount: number;
  logs: ScrapeLogEntry[];
} {
  const seenExternalIds = new Set<string>();
  const seenSourceUrls = new Set<string>();
  const canonicalIndexMap = new Map<string, number>();
  const unique: NormalizedJobRecord[] = [];
  const logs: ScrapeLogEntry[] = [];
  let deduplicatedCount = 0;

  for (const job of jobs) {
    if (seenExternalIds.has(job.externalId)) {
      deduplicatedCount += 1;
      logs.push(
        createLogEntry(
          "warn",
          `Deduplicated batch item with duplicate externalId=${job.externalId}`,
          { sourcePortal: job.sourcePortal, externalId: job.externalId },
          now,
        ),
      );
      continue;
    }

    if (seenSourceUrls.has(job.sourceUrl)) {
      deduplicatedCount += 1;
      logs.push(
        createLogEntry(
          "warn",
          `Deduplicated batch item with duplicate sourceUrl=${job.sourceUrl}`,
          { sourcePortal: job.sourcePortal, sourceUrl: job.sourceUrl },
          now,
        ),
      );
      continue;
    }

    const canonicalKey = computeRecordCanonicalKey(job);
    const existingCanonicalIdx = canonicalIndexMap.get(canonicalKey);
    if (existingCanonicalIdx !== undefined) {
      deduplicatedCount += 1;
      const existing = unique[existingCanonicalIdx];
      if (existing && isIncomingCanonicalPreferred(job, existing)) {
        unique[existingCanonicalIdx] = {
          ...job,
          salaryMin: job.salaryMin ?? existing.salaryMin,
          salaryMax: job.salaryMax ?? existing.salaryMax,
          salaryCurrency:
            job.salaryMin !== null || job.salaryMax !== null
              ? job.salaryCurrency
              : existing.salaryCurrency,
          postedAt: existing.postedAt ?? job.postedAt,
        };
      } else if (existing && !hasDisclosedSalary(existing) && hasDisclosedSalary(job)) {
        unique[existingCanonicalIdx] = {
          ...existing,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          salaryCurrency: job.salaryCurrency,
          postedAt: existing.postedAt ?? job.postedAt,
        };
      }
      seenExternalIds.add(job.externalId);
      seenSourceUrls.add(job.sourceUrl);
      logs.push(
        createLogEntry(
          "warn",
          `Deduplicated batch item with duplicate canonicalKey=${canonicalKey}`,
          { sourcePortal: job.sourcePortal, externalId: job.externalId },
          now,
        ),
      );
      continue;
    }

    seenExternalIds.add(job.externalId);
    seenSourceUrls.add(job.sourceUrl);
    canonicalIndexMap.set(canonicalKey, unique.length);
    unique.push(job);
  }

  return { unique, deduplicatedCount, logs };
}

export interface LegacyCleanupCandidateRow {
  id: string;
  sourcePortal: string;
  sourceUrl: string;
  title: string;
  companyName: string;
  locationRaw: string | null;
  city: string | null;
  workMode: WorkMode;
  employmentType: EmploymentType;
  categoryCluster: CategoryCluster;
  experienceLevel: ExperienceLevel;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  requiredSkills: string[];
  preferredSkills: string[];
  summaryShort: string | null;
  requirementsJson: unknown;
  descriptionRaw: string;
}

export interface LegacyJobMetadataUpdate {
  id: string;
  city: string | null;
  employmentType: EmploymentType;
  categoryCluster: CategoryCluster;
  experienceLevel: ExperienceLevel;
  salaryMin: number | null;
  salaryMax: number | null;
  requiredSkills: string[];
  preferredSkills: string[];
  summaryShort: string | null;
}

function stringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function planLegacyActiveJobCleanups(activeRows: readonly LegacyCleanupCandidateRow[]): {
  archiveIds: string[];
  metadataUpdates: LegacyJobMetadataUpdate[];
} {
  const isLegacyKarirhubBareUuidUrl = (url: string): boolean =>
    /^https:\/\/karirhub\.kemnaker\.go\.id\/lowongan-dalam-negeri\/lowongan\/[0-9a-f-]{36}$/i.test(
      url,
    );

  const hasValidDeallsUrls = activeRows.some(
    (r) => r.sourcePortal === "dealls" && r.sourceUrl.includes("~"),
  );
  const hasValidKarirhubV2Urls = activeRows.some(
    (r) => r.sourcePortal === "karirhub" && !isLegacyKarirhubBareUuidUrl(r.sourceUrl),
  );
  const FOREIGN_ONSITE_CITIES: Readonly<Record<string, true>> = {
    singapore: true,
    malaysia: true,
    philippines: true,
    vietnam: true,
    thailand: true,
    india: true,
    usa: true,
    europe: true,
    americas: true,
    japan: true,
    australia: true,
  };

  const archiveIds: string[] = [];
  const metadataUpdates: LegacyJobMetadataUpdate[] = [];

  for (const row of activeRows) {
    if (isOutOfScopeJobListing({ title: row.title })) {
      archiveIds.push(row.id);
      continue;
    }
    if (
      isForeignLocationJob({
        sourcePortal: row.sourcePortal,
        locationRaw: row.locationRaw,
        city: row.city,
      })
    ) {
      archiveIds.push(row.id);
      continue;
    }
    if (
      row.workMode !== "remote" &&
      row.city !== null &&
      FOREIGN_ONSITE_CITIES[row.city.trim().toLowerCase()] === true
    ) {
      archiveIds.push(row.id);
      continue;
    }
    if (hasValidDeallsUrls && row.sourcePortal === "dealls" && !row.sourceUrl.includes("~")) {
      archiveIds.push(row.id);
      continue;
    }
    if (
      hasValidKarirhubV2Urls &&
      row.sourcePortal === "karirhub" &&
      isLegacyKarirhubBareUuidUrl(row.sourceUrl)
    ) {
      archiveIds.push(row.id);
      continue;
    }

    const normalizedLocationCity = row.locationRaw
      ? normalizeCity(row.locationRaw, row.workMode)
      : null;
    const fixedCity = normalizedLocationCity ?? (row.city ? formatCityDisplayName(row.city) : null);

    const badgeEmpLine =
      row.descriptionRaw.match(/-\s*Tipe Pekerjaan:\s*([^\n]+)/i)?.[1]?.trim() ?? "";
    const badgeExpLine = row.descriptionRaw.match(/-\s*Pengalaman:\s*([^\n]+)/i)?.[1]?.trim() ?? "";

    let nextEmp = row.employmentType;
    if (
      row.sourcePortal === "glints" &&
      row.employmentType === "internship" &&
      !/\b(?:internship|intern|internsip|magang|pkl|kampus\s+merdeka|msib)\b/i.test(row.title)
    ) {
      if (
        badgeEmpLine.includes(",") &&
        /\b(?:penuh\s+waktu|full[- ]?time|kontrak|contract)\b/i.test(badgeEmpLine)
      ) {
        const nonInternFirst = badgeEmpLine
          .split(",")
          .map((part) => part.trim())
          .find((part) => part.length > 0 && !/^(?:magang|internship)$/i.test(part));
        if (nonInternFirst) {
          nextEmp = normalizeEmploymentType({
            employmentTypeHint: nonInternFirst,
            title: row.title,
            descriptionRaw: "",
          });
        }
      }
    }

    const rawSkillsValue =
      row.requirementsJson &&
      typeof row.requirementsJson === "object" &&
      !Array.isArray(row.requirementsJson) &&
      "rawSkills" in row.requirementsJson
        ? row.requirementsJson.rawSkills
        : null;
    const rawSkillsFromMeta = Array.isArray(rawSkillsValue)
      ? rawSkillsValue.filter((entry): entry is string => typeof entry === "string")
      : [];

    const GLUED_GLINTS_NOISE_REGEX =
      /(?:perusahaan\s+premium.+|lamar\s+cepat.+|aktif\s+direkrut.+|gaji\s+tidak\s+ditampilkan.+|(?:kontrak|penuh\s+waktu|paruh\s+waktu|magang)(?:minimal|\d)|\d\s+tahun[a-z]|(?:sma\/smk|\(s1\)|\(d1\s*-\s*d4\)|sarjana|diploma)[a-z+#0-9])/i;

    const cleanRawSkillsFromMeta = rawSkillsFromMeta.filter(
      (s) => !GLUED_GLINTS_NOISE_REGEX.test(s),
    );
    const gluedNoiseCount = rawSkillsFromMeta.length - cleanRawSkillsFromMeta.length;

    const hasMultiCardGlintsLeak =
      row.sourcePortal === "glints" &&
      (badgeEmpLine.includes(",") ||
        badgeExpLine.includes(",") ||
        gluedNoiseCount >= 2 ||
        rawSkillsFromMeta.length >= 12 ||
        row.requiredSkills.length >= 8);

    const effectiveDescForCleanup = hasMultiCardGlintsLeak
      ? row.descriptionRaw
          .split(/\r?\n/)
          .filter((line) => {
            if (/^-\s*Keahlian & Kategori:/i.test(line)) {
              return false;
            }
            if (
              /^-\s*(?:Tipe Pekerjaan|Pengalaman|Sistem Kerja):/i.test(line) &&
              line.includes(",")
            ) {
              return false;
            }
            return true;
          })
          .join("\n")
      : row.sourcePortal === "glints"
        ? row.descriptionRaw
            .split(/\r?\n/)
            .map((line) => {
              if (!/^-\s*Keahlian & Kategori:/i.test(line)) {
                return line;
              }
              const cleanedTags = line
                .replace(/^-\s*Keahlian & Kategori:\s*/i, "")
                .split(",")
                .map((part) => part.trim())
                .filter((part) => part.length > 0 && !GLUED_GLINTS_NOISE_REGEX.test(part));
              return cleanedTags.length > 0
                ? `- Keahlian & Kategori: ${cleanedTags.join(", ")}`
                : "";
            })
            .filter((line) => line.length > 0)
            .join("\n")
        : row.descriptionRaw;

    const nextExp = normalizeExperienceLevel({
      title: row.title,
      descriptionRaw: effectiveDescForCleanup,
      employmentType: nextEmp,
    });

    const effectiveRawSkills = hasMultiCardGlintsLeak ? [] : cleanRawSkillsFromMeta;
    const skillsResult = extractCanonicalSkills(
      `${row.title}\n${effectiveDescForCleanup}`,
      effectiveRawSkills,
    );

    const recomputedCluster = classifyCategoryCluster({
      title: row.title,
      descriptionRaw: effectiveDescForCleanup,
      skills: [...skillsResult.requiredSkills, ...skillsResult.preferredSkills],
    });
    const nextCluster =
      recomputedCluster !== "product-ops" ? recomputedCluster : row.categoryCluster;

    const isIdrCurrency = (row.salaryCurrency || "IDR").toUpperCase() === "IDR";
    const nextSalaryMin =
      isIdrCurrency && row.salaryMin !== null && row.salaryMin < 100_000 ? null : row.salaryMin;
    const nextSalaryMax =
      isIdrCurrency && row.salaryMax !== null && row.salaryMax < 100_000 ? null : row.salaryMax;

    const requiredSkillsChanged = !stringArraysEqual(
      skillsResult.requiredSkills,
      row.requiredSkills,
    );
    const preferredSkillsChanged = !stringArraysEqual(
      skillsResult.preferredSkills,
      row.preferredSkills,
    );

    const nextSummaryShort =
      !row.summaryShort ||
      fixedCity !== row.city ||
      nextEmp !== row.employmentType ||
      requiredSkillsChanged
        ? buildSummaryShort({
            title: row.title,
            companyName: row.companyName,
            city: fixedCity,
            workMode: row.workMode,
            employmentType: nextEmp,
            requiredSkills: skillsResult.requiredSkills,
            cleanDescription: row.descriptionRaw,
          })
        : row.summaryShort;

    if (
      fixedCity !== row.city ||
      nextEmp !== row.employmentType ||
      nextCluster !== row.categoryCluster ||
      nextExp !== row.experienceLevel ||
      nextSalaryMin !== row.salaryMin ||
      nextSalaryMax !== row.salaryMax ||
      requiredSkillsChanged ||
      preferredSkillsChanged ||
      nextSummaryShort !== row.summaryShort
    ) {
      metadataUpdates.push({
        id: row.id,
        city: fixedCity,
        employmentType: nextEmp,
        categoryCluster: nextCluster,
        experienceLevel: nextExp,
        salaryMin: nextSalaryMin,
        salaryMax: nextSalaryMax,
        requiredSkills: skillsResult.requiredSkills,
        preferredSkills: skillsResult.preferredSkills,
        summaryShort: nextSummaryShort,
      });
    }
  }

  return { archiveIds, metadataUpdates };
}

async function syncJobsPortalMetadata(
  sql: ReturnType<typeof getPgClient>,
  jobIds: readonly string[],
): Promise<void> {
  const uniqueIds = Array.from(new Set(jobIds.filter((id) => id.trim().length > 0)));
  if (uniqueIds.length === 0) {
    return;
  }

  await sql`
    WITH listing_ranked AS (
      SELECT
        jpl.job_id,
        jpl.source_portal,
        jpl.external_id,
        jpl.source_url,
        jpl.last_seen_at,
        jpl.posted_at,
        jpl.status,
        j.source_portal AS current_primary_portal,
        EXISTS (
          SELECT 1
          FROM public.job_portal_listings act
          WHERE act.job_id = jpl.job_id
            AND act.status = 'active'
        ) AS has_active_listing
      FROM public.job_portal_listings jpl
      INNER JOIN public.jobs j ON j.id = jpl.job_id
      WHERE jpl.job_id = ANY(${uniqueIds}::uuid[])
    ),
    eligible AS (
      SELECT *
      FROM listing_ranked
      WHERE (has_active_listing AND status = 'active')
         OR (NOT has_active_listing)
    ),
    distinct_portals AS (
      SELECT DISTINCT ON (job_id, source_portal)
        job_id,
        source_portal,
        external_id,
        source_url,
        last_seen_at,
        posted_at,
        current_primary_portal
      FROM eligible
      ORDER BY
        job_id,
        source_portal,
        last_seen_at DESC
    ),
    aggregated AS (
      SELECT
        dp.job_id,
        (ARRAY_AGG(
          dp.source_portal
          ORDER BY
            CASE WHEN dp.source_portal = dp.current_primary_portal THEN 0 ELSE 1 END ASC,
            dp.last_seen_at DESC,
            dp.source_portal ASC
        ))[1] AS primary_portal,
        (ARRAY_AGG(
          dp.external_id
          ORDER BY
            CASE WHEN dp.source_portal = dp.current_primary_portal THEN 0 ELSE 1 END ASC,
            dp.last_seen_at DESC,
            dp.source_portal ASC
        ))[1] AS primary_external_id,
        (ARRAY_AGG(
          dp.source_url
          ORDER BY
            CASE WHEN dp.source_portal = dp.current_primary_portal THEN 0 ELSE 1 END ASC,
            dp.last_seen_at DESC,
            dp.source_portal ASC
        ))[1] AS primary_source_url,
        ARRAY_AGG(
          dp.source_portal
          ORDER BY
            CASE WHEN dp.source_portal = dp.current_primary_portal THEN 0 ELSE 1 END ASC,
            dp.last_seen_at DESC,
            dp.source_portal ASC
        ) AS source_portals,
        jsonb_agg(
          jsonb_build_object(
            'portal', dp.source_portal,
            'url', dp.source_url,
            'lastSeenAt', to_char(dp.last_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'postedAt', CASE
              WHEN dp.posted_at IS NOT NULL
              THEN to_char(dp.posted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              ELSE NULL
            END
          )
          ORDER BY
            CASE WHEN dp.source_portal = dp.current_primary_portal THEN 0 ELSE 1 END ASC,
            dp.last_seen_at DESC,
            dp.source_portal ASC
        ) AS portal_links
      FROM distinct_portals dp
      GROUP BY dp.job_id
    )
    UPDATE public.jobs j
    SET
      source_portal = COALESCE(a.primary_portal, j.source_portal),
      external_id = COALESCE(a.primary_external_id, j.external_id),
      source_url = COALESCE(a.primary_source_url, j.source_url),
      source_portals = COALESCE(a.source_portals, ARRAY[j.source_portal]),
      portal_links = COALESCE(a.portal_links, j.portal_links),
      updated_at = now()
    FROM aggregated a
    WHERE j.id = a.job_id
  `;
}

export function createPgPipelineStore(): PipelineStore {
  return {
    async createScrapeRun(input) {
      const sql = getPgClient("direct");
      const rows = await sql<{ id: string }[]>`
        INSERT INTO public.scrape_runs (
          triggered_by,
          triggered_by_user_id,
          github_run_id,
          source_portal,
          status
        )
        VALUES (
          ${input.triggeredBy},
          ${input.triggeredByUserId},
          ${input.githubRunId},
          ${input.sourcePortal},
          'running'
        )
        RETURNING id
      `;
      const row = rows[0];
      if (!row) {
        throw new Error(`Failed to create scrape_runs record for ${input.sourcePortal}`);
      }
      return row.id;
    },

    async finishScrapeRun(input) {
      const sql = getPgClient("direct");
      const safeErrorSummary =
        input.errorSummary !== null ? redactScraperErrorMessage(input.errorSummary) : null;
      const safeLogs = input.logs.slice(0, 200).map((entry) => ({
        ...entry,
        message: redactScraperErrorMessage(entry.message),
      }));
      const logsJson = JSON.stringify(safeLogs);
      await sql`
        UPDATE public.scrape_runs
        SET
          status = ${input.status},
          jobs_found = ${input.jobsFound},
          jobs_inserted = ${input.jobsInserted},
          jobs_updated = ${input.jobsUpdated},
          jobs_archived = ${input.jobsArchived},
          vector_indexed_count = ${input.vectorIndexedCount},
          error_summary = ${safeErrorSummary},
          logs_json = ${logsJson}::jsonb,
          finished_at = now()
        WHERE id = ${input.runId}::uuid
      `;
    },

    async findExistingJobs(portal, externalIds, sourceUrls, canonicalKeys = []) {
      const extArray = Array.from(new Set(externalIds.filter((v) => v.length > 0)));
      const urlArray = Array.from(new Set(sourceUrls.filter((v) => v.length > 0)));
      const canonicalArray = Array.from(new Set(canonicalKeys.filter((v) => v.length > 0)));

      if (extArray.length === 0 && urlArray.length === 0 && canonicalArray.length === 0) {
        return [];
      }

      const sql = getPgClient("direct");
      const rows = await sql<ExistingJobState[]>`
        WITH matched AS (
          SELECT
            j.id,
            j.canonical_key AS "canonicalKey",
            jpl.source_portal AS "sourcePortal",
            jpl.external_id AS "externalId",
            jpl.source_url AS "sourceUrl",
            j.content_hash AS "contentHash",
            j.embedding_model AS "embeddingModel",
            (j.embedding IS NOT NULL) AS "hasEmbedding",
            length(j.description_raw)::int AS "descriptionLength"
          FROM public.job_portal_listings jpl
          INNER JOIN public.jobs j ON j.id = jpl.job_id
          WHERE (${extArray.length > 0}::boolean AND jpl.source_portal = ${portal} AND jpl.external_id = ANY(${extArray}::text[]))
             OR (${urlArray.length > 0}::boolean AND jpl.source_url = ANY(${urlArray}::text[]))
          UNION ALL
          SELECT
            j.id,
            j.canonical_key AS "canonicalKey",
            j.source_portal AS "sourcePortal",
            j.external_id AS "externalId",
            j.source_url AS "sourceUrl",
            j.content_hash AS "contentHash",
            j.embedding_model AS "embeddingModel",
            (j.embedding IS NOT NULL) AS "hasEmbedding",
            length(j.description_raw)::int AS "descriptionLength"
          FROM public.jobs j
          WHERE (${extArray.length > 0}::boolean AND j.source_portal = ${portal} AND j.external_id = ANY(${extArray}::text[]))
             OR (${urlArray.length > 0}::boolean AND j.source_url = ANY(${urlArray}::text[]))
             OR (${canonicalArray.length > 0}::boolean AND j.canonical_key = ANY(${canonicalArray}::text[]))
        )
        SELECT DISTINCT ON (id, "sourcePortal", "externalId", "sourceUrl")
          id,
          "canonicalKey",
          "sourcePortal",
          "externalId",
          "sourceUrl",
          "contentHash",
          "embeddingModel",
          "hasEmbedding",
          "descriptionLength"
        FROM matched
      `;
      return rows;
    },

    async upsertJobs(records) {
      if (records.length === 0) {
        return { insertedCount: 0, updatedCount: 0 };
      }

      const sql = getPgClient("direct");
      let insertedCount = 0;
      let updatedCount = 0;

      for (let i = 0; i < records.length; i += DEFAULT_UPSERT_CHUNK_SIZE) {
        const chunk = records.slice(i, i + DEFAULT_UPSERT_CHUNK_SIZE);
        const canonicalWinners = new Map<string, NormalizedJobRecord>();
        const uniqueListingsMap = new Map<
          string,
          { canonicalKey: string; job: NormalizedJobRecord }
        >();

        for (const job of chunk) {
          const canonicalKey = computeRecordCanonicalKey(job);
          const listingKey = `${job.sourcePortal}:${job.externalId}`;
          uniqueListingsMap.set(listingKey, { canonicalKey, job });

          const existingWinner = canonicalWinners.get(canonicalKey);
          if (!existingWinner) {
            canonicalWinners.set(canonicalKey, job);
          } else if (isIncomingCanonicalPreferred(job, existingWinner)) {
            canonicalWinners.set(canonicalKey, {
              ...job,
              salaryMin: job.salaryMin ?? existingWinner.salaryMin,
              salaryMax: job.salaryMax ?? existingWinner.salaryMax,
              salaryCurrency:
                job.salaryMin !== null || job.salaryMax !== null
                  ? job.salaryCurrency
                  : existingWinner.salaryCurrency,
              postedAt: existingWinner.postedAt ?? job.postedAt,
            });
          } else if (!hasDisclosedSalary(existingWinner) && hasDisclosedSalary(job)) {
            canonicalWinners.set(canonicalKey, {
              ...existingWinner,
              salaryMin: job.salaryMin,
              salaryMax: job.salaryMax,
              salaryCurrency: job.salaryCurrency,
              postedAt: existingWinner.postedAt ?? job.postedAt,
            });
          }
        }

        const payload = Array.from(canonicalWinners.entries()).map(([canonicalKey, job]) => ({
          canonical_key: canonicalKey,
          source_portal: job.sourcePortal,
          external_id: job.externalId,
          source_url: job.sourceUrl,
          source_portals_json: [job.sourcePortal],
          portal_links_json: [
            {
              portal: job.sourcePortal,
              url: job.sourceUrl,
              lastSeenAt: new Date().toISOString(),
              postedAt: job.postedAt ? job.postedAt.toISOString() : null,
            },
          ],
          content_hash: job.contentHash,
          title: job.title,
          company_name: job.companyName,
          company_logo_url: job.companyLogoUrl,
          location_raw: job.locationRaw,
          city: job.city,
          work_mode: job.workMode,
          employment_type: job.employmentType,
          category_cluster: job.categoryCluster,
          experience_level: job.experienceLevel,
          salary_min: job.salaryMin,
          salary_max: job.salaryMax,
          salary_currency: job.salaryCurrency,
          description_raw: job.descriptionRaw,
          summary_short: job.summaryShort,
          required_skills_json: job.requiredSkills,
          preferred_skills_json: job.preferredSkills,
          requirements_json: job.requirementsJson,
          embedding_text: job.embedding ? formatPgVectorLiteral(job.embedding) : null,
          embedding_model: job.embeddingModel,
          is_featured: job.isFeatured,
          posted_at: job.postedAt ? job.postedAt.toISOString() : null,
          expires_at: job.expiresAt ? job.expiresAt.toISOString() : null,
        }));

        const payloadJson = JSON.stringify(payload);
        const returned = await sql<{ id: string; canonicalKey: string; inserted: boolean }[]>`
          WITH incoming AS (
            SELECT *
            FROM jsonb_to_recordset((${payloadJson}::text)::jsonb) AS r(
              canonical_key text,
              source_portal text,
              external_id text,
              source_url text,
              source_portals_json jsonb,
              portal_links_json jsonb,
              content_hash text,
              title text,
              company_name text,
              company_logo_url text,
              location_raw text,
              city text,
              work_mode text,
              employment_type text,
              category_cluster text,
              experience_level text,
              salary_min integer,
              salary_max integer,
              salary_currency text,
              description_raw text,
              summary_short text,
              required_skills_json jsonb,
              preferred_skills_json jsonb,
              requirements_json jsonb,
              embedding_text text,
              embedding_model text,
              is_featured boolean,
              posted_at timestamptz,
              expires_at timestamptz
            )
          )
          INSERT INTO public.jobs (
            canonical_key,
            source_portal,
            external_id,
            source_url,
            source_portals,
            portal_links,
            content_hash,
            title,
            company_name,
            company_logo_url,
            location_raw,
            city,
            work_mode,
            employment_type,
            category_cluster,
            experience_level,
            salary_min,
            salary_max,
            salary_currency,
            description_raw,
            summary_short,
            required_skills,
            preferred_skills,
            requirements_json,
            embedding,
            embedding_model,
            is_featured,
            status,
            posted_at,
            expires_at,
            last_seen_at,
            scraped_at
          )
          SELECT
            r.canonical_key,
            r.source_portal,
            r.external_id,
            r.source_url,
            COALESCE(ARRAY(SELECT jsonb_array_elements_text(r.source_portals_json)), ARRAY[r.source_portal]),
            COALESCE(r.portal_links_json, '[]'::jsonb),
            r.content_hash,
            r.title,
            r.company_name,
            r.company_logo_url,
            r.location_raw,
            r.city,
            r.work_mode,
            r.employment_type,
            r.category_cluster,
            r.experience_level,
            r.salary_min,
            r.salary_max,
            r.salary_currency,
            r.description_raw,
            r.summary_short,
            COALESCE(ARRAY(SELECT jsonb_array_elements_text(r.required_skills_json)), '{}'::text[]),
            COALESCE(ARRAY(SELECT jsonb_array_elements_text(r.preferred_skills_json)), '{}'::text[]),
            COALESCE(r.requirements_json, '{}'::jsonb),
            CASE WHEN r.embedding_text IS NULL THEN NULL ELSE r.embedding_text::vector(768) END,
            r.embedding_model,
            COALESCE(r.is_featured, false),
            CASE
              WHEN r.expires_at IS NOT NULL AND r.expires_at <= now() THEN 'archived'
              ELSE 'active'
            END,
            r.posted_at,
            r.expires_at,
            now(),
            now()
          FROM incoming r
          ON CONFLICT (canonical_key) DO UPDATE
          SET
            source_portal = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.source_portal
              ELSE public.jobs.source_portal
            END,
            external_id = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.external_id
              ELSE public.jobs.external_id
            END,
            source_url = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.source_url
              ELSE public.jobs.source_url
            END,
            content_hash = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.content_hash
              ELSE public.jobs.content_hash
            END,
            title = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.title
              ELSE public.jobs.title
            END,
            company_name = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.company_name
              ELSE public.jobs.company_name
            END,
            company_logo_url = COALESCE(
              CASE
                WHEN public.jobs.status = 'archived'
                  OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                  OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
                THEN EXCLUDED.company_logo_url
                ELSE public.jobs.company_logo_url
              END,
              public.jobs.company_logo_url,
              EXCLUDED.company_logo_url
            ),
            location_raw = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.location_raw
              ELSE public.jobs.location_raw
            END,
            city = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN COALESCE(EXCLUDED.city, public.jobs.city)
              ELSE COALESCE(public.jobs.city, EXCLUDED.city)
            END,
            work_mode = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.work_mode
              ELSE public.jobs.work_mode
            END,
            employment_type = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.employment_type
              ELSE public.jobs.employment_type
            END,
            category_cluster = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.category_cluster
              ELSE public.jobs.category_cluster
            END,
            experience_level = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.experience_level
              ELSE public.jobs.experience_level
            END,
            salary_min = CASE
              WHEN EXCLUDED.salary_min IS NOT NULL
                AND (
                  (public.jobs.salary_min IS NULL AND public.jobs.salary_max IS NULL)
                  OR public.jobs.status = 'archived'
                  OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                )
              THEN EXCLUDED.salary_min
              ELSE COALESCE(public.jobs.salary_min, EXCLUDED.salary_min)
            END,
            salary_max = CASE
              WHEN EXCLUDED.salary_max IS NOT NULL
                AND (
                  (public.jobs.salary_min IS NULL AND public.jobs.salary_max IS NULL)
                  OR public.jobs.status = 'archived'
                  OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                )
              THEN EXCLUDED.salary_max
              ELSE COALESCE(public.jobs.salary_max, EXCLUDED.salary_max)
            END,
            salary_currency = CASE
              WHEN (EXCLUDED.salary_min IS NOT NULL OR EXCLUDED.salary_max IS NOT NULL)
                AND (
                  (public.jobs.salary_min IS NULL AND public.jobs.salary_max IS NULL)
                  OR public.jobs.status = 'archived'
                  OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                )
              THEN EXCLUDED.salary_currency
              ELSE public.jobs.salary_currency
            END,
            description_raw = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.description_raw
              ELSE public.jobs.description_raw
            END,
            summary_short = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.summary_short
              ELSE public.jobs.summary_short
            END,
            required_skills = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.required_skills
              ELSE public.jobs.required_skills
            END,
            preferred_skills = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.preferred_skills
              ELSE public.jobs.preferred_skills
            END,
            requirements_json = CASE
              WHEN public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              THEN EXCLUDED.requirements_json
              ELSE public.jobs.requirements_json
            END,
            embedding = CASE
              WHEN EXCLUDED.embedding IS NOT NULL THEN EXCLUDED.embedding
              WHEN public.jobs.content_hash = EXCLUDED.content_hash
                AND public.jobs.embedding_model = EXCLUDED.embedding_model
              THEN public.jobs.embedding
              WHEN NOT (
                public.jobs.status = 'archived'
                OR (public.jobs.source_portal = EXCLUDED.source_portal AND public.jobs.external_id = EXCLUDED.external_id)
                OR length(EXCLUDED.description_raw) > length(public.jobs.description_raw) + 40
              ) THEN public.jobs.embedding
              ELSE NULL
            END,
            embedding_model = CASE
              WHEN EXCLUDED.embedding IS NOT NULL THEN EXCLUDED.embedding_model
              ELSE public.jobs.embedding_model
            END,
            status = CASE
              WHEN COALESCE(EXCLUDED.expires_at, public.jobs.expires_at) IS NOT NULL
                AND COALESCE(EXCLUDED.expires_at, public.jobs.expires_at) <= now()
                AND public.jobs.source_portal = EXCLUDED.source_portal
              THEN 'archived'
              ELSE 'active'
            END,
            posted_at = COALESCE(public.jobs.posted_at, EXCLUDED.posted_at),
            expires_at = COALESCE(EXCLUDED.expires_at, public.jobs.expires_at),
            last_seen_at = GREATEST(public.jobs.last_seen_at, now()),
            scraped_at = now(),
            updated_at = now()
          RETURNING id, canonical_key AS "canonicalKey", (xmax = 0) AS inserted
        `;

        const jobIdByCanonical = new Map<string, string>();
        for (const row of returned) {
          jobIdByCanonical.set(row.canonicalKey, row.id);
          if (row.inserted) {
            insertedCount += 1;
          } else {
            updatedCount += 1;
          }
        }

        const listingsPayload = Array.from(uniqueListingsMap.values())
          .map(({ canonicalKey, job }) => {
            const jobId = jobIdByCanonical.get(canonicalKey);
            if (!jobId) {
              return null;
            }
            const isExpired = job.expiresAt !== null && job.expiresAt.getTime() <= Date.now();
            return {
              job_id: jobId,
              source_portal: job.sourcePortal,
              external_id: job.externalId,
              source_url: job.sourceUrl,
              status: isExpired ? "archived" : "active",
              posted_at: job.postedAt ? job.postedAt.toISOString() : null,
              expires_at: job.expiresAt ? job.expiresAt.toISOString() : null,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        if (listingsPayload.length > 0) {
          const listingsJson = JSON.stringify(listingsPayload);
          await sql`
            WITH incoming_listings AS (
              SELECT *
              FROM jsonb_to_recordset((${listingsJson}::text)::jsonb) AS l(
                job_id uuid,
                source_portal text,
                external_id text,
                source_url text,
                status text,
                posted_at timestamptz,
                expires_at timestamptz
              )
            )
            INSERT INTO public.job_portal_listings (
              job_id,
              source_portal,
              external_id,
              source_url,
              status,
              posted_at,
              expires_at,
              last_seen_at,
              scraped_at
            )
            SELECT
              l.job_id,
              l.source_portal,
              l.external_id,
              l.source_url,
              l.status,
              l.posted_at,
              l.expires_at,
              now(),
              now()
            FROM incoming_listings l
            WHERE NOT EXISTS (
              SELECT 1
              FROM public.job_portal_listings existing_url
              WHERE existing_url.source_url = l.source_url
                AND (
                  existing_url.source_portal <> l.source_portal
                  OR existing_url.external_id <> l.external_id
                )
            )
            ON CONFLICT (source_portal, external_id) DO UPDATE
            SET
              job_id = EXCLUDED.job_id,
              source_url = EXCLUDED.source_url,
              status = EXCLUDED.status,
              posted_at = COALESCE(EXCLUDED.posted_at, public.job_portal_listings.posted_at),
              expires_at = COALESCE(EXCLUDED.expires_at, public.job_portal_listings.expires_at),
              last_seen_at = now(),
              scraped_at = now(),
              updated_at = now()
          `;

          await syncJobsPortalMetadata(sql, Array.from(jobIdByCanonical.values()));
        }
      }

      return { insertedCount, updatedCount };
    },

    async countActiveJobs(portal) {
      const sql = getPgClient("direct");
      const rows = await sql<{ count: number }[]>`
        SELECT count(DISTINCT job_id)::int AS count
        FROM public.job_portal_listings
        WHERE source_portal = ${portal}
          AND status = 'active'
      `;
      return rows[0]?.count ?? 0;
    },

    async archiveStaleJobs(portal, olderThanDays) {
      const sql = getPgClient("direct");
      const staleListingRows = await sql<{ jobId: string }[]>`
        UPDATE public.job_portal_listings
        SET status = 'archived', updated_at = now()
        WHERE source_portal = ${portal}
          AND status = 'active'
          AND last_seen_at < now() - make_interval(days => ${olderThanDays})
        RETURNING job_id AS "jobId"
      `;

      const affectedJobIds = Array.from(new Set(staleListingRows.map((row) => row.jobId)));
      let archivedCount = staleListingRows.length;

      if (affectedJobIds.length > 0) {
        await sql`
          UPDATE public.jobs j
          SET status = 'archived', updated_at = now()
          WHERE j.id = ANY(${affectedJobIds}::uuid[])
            AND j.status = 'active'
            AND NOT EXISTS (
              SELECT 1
              FROM public.job_portal_listings jpl
              WHERE jpl.job_id = j.id
                AND jpl.status = 'active'
            )
        `;

        await syncJobsPortalMetadata(sql, affectedJobIds);
      }

      const legacyRows = await sql<{ id: string }[]>`
        UPDATE public.jobs j
        SET status = 'archived', updated_at = now()
        WHERE j.source_portal = ${portal}
          AND j.status = 'active'
          AND j.last_seen_at < now() - make_interval(days => ${olderThanDays})
          AND NOT EXISTS (
            SELECT 1
            FROM public.job_portal_listings jpl
            WHERE jpl.job_id = j.id
              AND jpl.status = 'active'
          )
        RETURNING j.id
      `;
      archivedCount += legacyRows.length;

      return archivedCount;
    },

    async archiveExpiredJobs() {
      const sql = getPgClient("direct");
      const expiredListings = await sql<{ jobId: string }[]>`
        UPDATE public.job_portal_listings
        SET status = 'archived', updated_at = now()
        WHERE status = 'active'
          AND expires_at IS NOT NULL
          AND expires_at <= now()
        RETURNING job_id AS "jobId"
      `;

      const rows = await sql<{ id: string }[]>`
        UPDATE public.jobs j
        SET status = 'archived', updated_at = now()
        WHERE j.status = 'active'
          AND (
            (j.expires_at IS NOT NULL AND j.expires_at <= now())
            OR (
              EXISTS (SELECT 1 FROM public.job_portal_listings all_l WHERE all_l.job_id = j.id)
              AND NOT EXISTS (
                SELECT 1
                FROM public.job_portal_listings act_l
                WHERE act_l.job_id = j.id
                  AND act_l.status = 'active'
              )
            )
          )
        RETURNING j.id
      `;

      const affectedActiveIds = Array.from(new Set(expiredListings.map((row) => row.jobId)));
      if (affectedActiveIds.length > 0) {
        await syncJobsPortalMetadata(sql, affectedActiveIds);
      }

      return rows.length;
    },

    async cleanupExpiredRateLimits() {
      return cleanupExpiredRateLimits();
    },

    async cleanupAiCacheAndTelemetry() {
      const [cacheCleanup, keyEventsDeleted, aiUsageLogsDeleted] = await Promise.all([
        cleanupQueryEmbeddingCache(),
        cleanupOldGeminiKeyEvents(),
        cleanupOldAiUsageLogs().catch(() => 0),
      ]);
      return {
        expiredCacheDeleted: cacheCleanup.expiredDeleted,
        lruCacheEvicted: cacheCleanup.lruEvicted,
        keyEventsDeleted,
        aiUsageLogsDeleted,
      };
    },

    async listReferencedCvPaths() {
      const sql = getPgClient("direct");
      const rows = await sql<{ storagePath: string }[]>`
        SELECT storage_path AS "storagePath"
        FROM public.cv_profiles
        WHERE storage_path IS NOT NULL
      `;
      return rows.map((row) => row.storagePath);
    },

    async listReferencedMissionProofPaths() {
      const sql = getPgClient("direct");
      const rows = await sql<{ proofStoragePath: string }[]>`
        SELECT proof_storage_path AS "proofStoragePath"
        FROM public.mission_submissions
        WHERE proof_storage_path IS NOT NULL
      `;
      return rows.map((row) => row.proofStoragePath);
    },

    async queryJobsToReembed(options) {
      const sql = getPgClient("direct");
      const safeLimit = Math.max(1, Math.min(options.limit, 5000));
      const portalList =
        options.portals && options.portals.length > 0
          ? [...options.portals]
          : options.portal
            ? [options.portal]
            : [];
      const hasPortalFilter = portalList.length > 0;

      return sql<ReembedJobRow[]>`
        SELECT
          id,
          title,
          category_cluster AS "categoryCluster",
          experience_level AS "experienceLevel",
          employment_type AS "employmentType",
          work_mode AS "workMode",
          city,
          required_skills AS "requiredSkills",
          preferred_skills AS "preferredSkills",
          summary_short AS "summaryShort",
          description_raw AS "descriptionRaw"
        FROM public.jobs
        WHERE status = 'active'
          AND (${!hasPortalFilter}::boolean OR source_portal = ANY(${portalList}::text[]))
          AND (${options.force}::boolean OR embedding IS NULL OR embedding_model <> ${DEFAULT_EMBEDDING_MODEL})
        ORDER BY last_seen_at DESC
        LIMIT ${safeLimit}
      `;
    },

    async updateJobEmbeddings(updates) {
      if (updates.length === 0) {
        return 0;
      }
      const sql = getPgClient("direct");
      let totalUpdated = 0;

      for (let i = 0; i < updates.length; i += DEFAULT_UPSERT_CHUNK_SIZE) {
        const chunk = updates.slice(i, i + DEFAULT_UPSERT_CHUNK_SIZE);
        const payloadJson = JSON.stringify(
          chunk.map((item) => ({
            id: item.id,
            embedding_text: formatPgVectorLiteral(item.embedding),
            embedding_model: item.embeddingModel,
          })),
        );

        const rows = await sql<{ count: number }[]>`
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
        totalUpdated += rows[0]?.count ?? 0;
      }

      return totalUpdated;
    },

    async cleanupLegacyActiveJobs() {
      const sql = getPgClient("direct");
      const activeRows = await sql<LegacyCleanupCandidateRow[]>`
        SELECT
          id,
          source_portal AS "sourcePortal",
          source_url AS "sourceUrl",
          title,
          company_name AS "companyName",
          location_raw AS "locationRaw",
          city,
          work_mode AS "workMode",
          employment_type AS "employmentType",
          category_cluster AS "categoryCluster",
          experience_level AS "experienceLevel",
          salary_min AS "salaryMin",
          salary_max AS "salaryMax",
          salary_currency AS "salaryCurrency",
          COALESCE(required_skills, '{}'::text[]) AS "requiredSkills",
          COALESCE(preferred_skills, '{}'::text[]) AS "preferredSkills",
          summary_short AS "summaryShort",
          requirements_json AS "requirementsJson",
          description_raw AS "descriptionRaw"
        FROM public.jobs
        WHERE status = 'active'
      `;

      const { archiveIds, metadataUpdates } = planLegacyActiveJobCleanups(activeRows);

      let archivedOutOfScope = 0;
      if (archiveIds.length > 0) {
        const archivedRows = await sql<{ count: number }[]>`
          WITH archived AS (
            UPDATE public.jobs
            SET status = 'archived', updated_at = now()
            WHERE id = ANY(${archiveIds}::uuid[])
              AND status = 'active'
            RETURNING id
          )
          SELECT count(*)::int AS count FROM archived
        `;
        await sql`
          UPDATE public.job_portal_listings
          SET status = 'archived', updated_at = now()
          WHERE job_id = ANY(${archiveIds}::uuid[])
            AND status = 'active'
        `;
        archivedOutOfScope = archivedRows[0]?.count ?? 0;
      }

      let updatedMetadata = 0;
      for (let i = 0; i < metadataUpdates.length; i += DEFAULT_UPSERT_CHUNK_SIZE) {
        const chunk = metadataUpdates.slice(i, i + DEFAULT_UPSERT_CHUNK_SIZE);
        const payloadJson = JSON.stringify(
          chunk.map((item) => ({
            id: item.id,
            city: item.city,
            employmentType: item.employmentType,
            categoryCluster: item.categoryCluster,
            experienceLevel: item.experienceLevel,
            salaryMin: item.salaryMin,
            salaryMax: item.salaryMax,
            requiredSkillsJson: item.requiredSkills,
            preferredSkillsJson: item.preferredSkills,
            summaryShort: item.summaryShort,
          })),
        );
        const updatedRows = await sql<{ count: number }[]>`
          WITH updated AS (
            UPDATE public.jobs AS j
            SET
              city = v.city,
              employment_type = v."employmentType",
              category_cluster = v."categoryCluster",
              experience_level = v."experienceLevel",
              salary_min = v."salaryMin",
              salary_max = v."salaryMax",
              required_skills = COALESCE(ARRAY(SELECT jsonb_array_elements_text(v."requiredSkillsJson")), '{}'::text[]),
              preferred_skills = COALESCE(ARRAY(SELECT jsonb_array_elements_text(v."preferredSkillsJson")), '{}'::text[]),
              summary_short = v."summaryShort",
              embedding = CASE
                WHEN j.category_cluster IS DISTINCT FROM v."categoryCluster"
                  OR j.required_skills IS DISTINCT FROM COALESCE(ARRAY(SELECT jsonb_array_elements_text(v."requiredSkillsJson")), '{}'::text[])
                THEN NULL
                ELSE j.embedding
              END,
              updated_at = now()
            FROM jsonb_to_recordset((${payloadJson}::text)::jsonb) AS v(
              id uuid,
              city text,
              "employmentType" text,
              "categoryCluster" text,
              "experienceLevel" text,
              "salaryMin" int,
              "salaryMax" int,
              "requiredSkillsJson" jsonb,
              "preferredSkillsJson" jsonb,
              "summaryShort" text
            )
            WHERE j.id = v.id
              AND j.status = 'active'
            RETURNING j.id
          )
          SELECT count(*)::int AS count FROM updated
        `;
        updatedMetadata += updatedRows[0]?.count ?? 0;
      }

      return { archivedOutOfScope, updatedMetadata };
    },
  };
}

export function createRevalidateSignatureHeaders(
  rawBody: string,
  secret: string,
  nowMs: number = Date.now(),
): {
  "x-lamarin-timestamp": string;
  "x-lamarin-signature": string;
} {
  const timestamp = Math.floor(nowMs / 1000).toString();
  const signatureHex = createHmac("sha256", secret)
    .update(timestamp)
    .update(".")
    .update(rawBody)
    .digest("hex");

  return {
    "x-lamarin-timestamp": timestamp,
    "x-lamarin-signature": `sha256=${signatureHex}`,
  };
}

export async function triggerRevalidation(
  options: {
    url?: string;
    secret?: string;
    tags?: readonly ("jobs-catalog" | "portal-status")[];
    fetchImpl?: typeof fetch;
    nowMs?: number;
    logger?: Logger;
  } = {},
): Promise<boolean> {
  const url = options.url ?? process.env.APP_REVALIDATE_URL;
  const secret = options.secret ?? process.env.REVALIDATE_WEBHOOK_SECRET;
  const logger = options.logger ?? defaultLogger;

  if (!url?.trim() || !secret?.trim()) {
    return false;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url.trim());
  } catch {
    logger.warn("Invalid APP_REVALIDATE_URL; skipping webhook", {
      url: redactScraperErrorMessage(url),
    });
    return false;
  }

  const normalizedHost = trimTrailingChar(parsedUrl.hostname.toLowerCase(), ".");
  const unwrappedHost =
    normalizedHost.startsWith("[") && normalizedHost.endsWith("]")
      ? normalizedHost.slice(1, -1)
      : normalizedHost;
  const isLoopbackHost =
    normalizedHost === "localhost" || unwrappedHost === "127.0.0.1" || unwrappedHost === "::1";
  const isLocalHttp = parsedUrl.protocol === "http:" && isLoopbackHost;

  if (parsedUrl.protocol !== "https:" && !isLocalHttp) {
    logger.warn("APP_REVALIDATE_URL must use https:; skipping webhook", {
      url: redactScraperErrorMessage(url),
    });
    return false;
  }

  if (parsedUrl.username || parsedUrl.password) {
    logger.warn("APP_REVALIDATE_URL must not contain credentials; skipping webhook");
    return false;
  }

  if (
    parsedUrl.protocol === "https:" &&
    !isLoopbackHost &&
    (isPrivateOrReservedIp(unwrappedHost) ||
      normalizedHost === "local" ||
      normalizedHost === "internal" ||
      normalizedHost === "localdomain" ||
      normalizedHost.endsWith(".local") ||
      normalizedHost.endsWith(".internal") ||
      normalizedHost.endsWith(".localdomain"))
  ) {
    logger.warn(
      "APP_REVALIDATE_URL host must not be a private or internal address; skipping webhook",
    );
    return false;
  }

  const rawBody = JSON.stringify({
    tags: options.tags ?? ["jobs-catalog", "portal-status"],
  });
  const sigHeaders = createRevalidateSignatureHeaders(rawBody, secret, options.nowMs);
  const fetchFn = options.fetchImpl ?? fetch;

  try {
    const response = await fetchFn(parsedUrl.toString(), {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: {
        "Content-Type": "application/json",
        ...sigHeaders,
      },
      body: rawBody,
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      logger.warn("Revalidate webhook returned non-OK status", { status: response.status });
      return false;
    }

    return true;
  } catch (error) {
    logger.warn("Revalidate webhook failed", {
      error: redactScraperErrorMessage(error),
    });
    return false;
  }
}

interface SupabaseStorageObject {
  name: string;
  id: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function isConfiguredSupabaseEnv(url: string | undefined, key: string | undefined): boolean {
  if (!url?.trim() || !key?.trim()) {
    return false;
  }
  if (url.includes("your-project-ref") || key.includes("your-supabase")) {
    return false;
  }
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

async function cleanupOrphanStorageBucketFiles(options: {
  bucket: "cv-files" | "mission-proofs";
  listReferencedPaths: () => Promise<string[]>;
  supabaseUrl?: string;
  serviceRoleKey?: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  logger?: Logger;
}): Promise<number> {
  const supabaseUrl = options.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = options.serviceRoleKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  const logger = options.logger ?? defaultLogger;

  if (!isConfiguredSupabaseEnv(supabaseUrl, serviceRoleKey) || !supabaseUrl || !serviceRoleKey) {
    return 0;
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const nowMs = options.nowMs ?? Date.now();
  const baseUrl = trimTrailingChar(supabaseUrl.trim(), "/");

  const headers = {
    Authorization: `Bearer ${serviceRoleKey}`,
    apikey: serviceRoleKey,
    "Content-Type": "application/json",
  };

  async function listPrefix(prefix: string): Promise<SupabaseStorageObject[]> {
    const collected: SupabaseStorageObject[] = [];
    for (let offset = 0; offset < 50_000; offset += 100) {
      const response = await fetchFn(`${baseUrl}/storage/v1/object/list/${options.bucket}`, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers,
        body: JSON.stringify({
          prefix,
          limit: 100,
          offset,
        }),
      });
      if (!response.ok) {
        throw new Error(`Storage list failed for ${options.bucket} with HTTP ${response.status}`);
      }
      const items = (await response.json()) as SupabaseStorageObject[];
      if (!Array.isArray(items) || items.length === 0) {
        break;
      }
      collected.push(...items);
      if (items.length < 100) {
        break;
      }
    }
    return collected;
  }

  try {
    const referencedPaths = new Set(
      (await options.listReferencedPaths()).map((path) =>
        trimChar(path, "/", { start: true, end: false }),
      ),
    );
    const topLevel = await listPrefix("");
    const orphanPaths: string[] = [];

    const checkObject = (fullPath: string, item: SupabaseStorageObject) => {
      const normalizedPath = trimChar(fullPath, "/", { start: true, end: false });
      if (referencedPaths.has(normalizedPath)) {
        return;
      }
      const timestampStr = item.created_at ?? item.updated_at;
      if (!timestampStr) {
        return;
      }
      const createdMs = Date.parse(timestampStr);
      if (!Number.isFinite(createdMs)) {
        return;
      }
      if (nowMs - createdMs > ORPHAN_CV_MAX_AGE_MS) {
        orphanPaths.push(normalizedPath);
      }
    };

    for (const entry of topLevel) {
      if (!entry.name) {
        continue;
      }
      if (entry.id === null) {
        // Folder prefix (<userId>)
        const children = await listPrefix(`${entry.name}/`);
        for (const child of children) {
          if (child.id !== null && child.name) {
            checkObject(`${entry.name}/${child.name}`, child);
          }
        }
      } else {
        checkObject(entry.name, entry);
      }
    }

    if (orphanPaths.length === 0) {
      return 0;
    }

    let deletedTotal = 0;
    for (let i = 0; i < orphanPaths.length; i += 100) {
      const chunk = orphanPaths.slice(i, i + 100);
      const deleteResponse = await fetchFn(`${baseUrl}/storage/v1/object/${options.bucket}`, {
        method: "DELETE",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers,
        body: JSON.stringify({ prefixes: chunk }),
      });
      if (!deleteResponse.ok) {
        logger.warn("Orphan storage delete returned non-OK status", {
          bucket: options.bucket,
          status: deleteResponse.status,
        });
        continue;
      }
      deletedTotal += chunk.length;
    }

    return deletedTotal;
  } catch (error) {
    logger.warn("Orphan storage cleanup skipped due to error", {
      bucket: options.bucket,
      error: redactScraperErrorMessage(error),
    });
    return 0;
  }
}

export async function cleanupOrphanCvFiles(options: {
  store: Pick<PipelineStore, "listReferencedCvPaths">;
  supabaseUrl?: string;
  serviceRoleKey?: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  logger?: Logger;
}): Promise<number> {
  return cleanupOrphanStorageBucketFiles({
    bucket: "cv-files",
    listReferencedPaths: () => options.store.listReferencedCvPaths(),
    supabaseUrl: options.supabaseUrl,
    serviceRoleKey: options.serviceRoleKey,
    fetchImpl: options.fetchImpl,
    nowMs: options.nowMs,
    logger: options.logger,
  });
}

export async function cleanupOrphanMissionProofs(options: {
  store: Pick<PipelineStore, "listReferencedMissionProofPaths">;
  supabaseUrl?: string;
  serviceRoleKey?: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  logger?: Logger;
}): Promise<number> {
  const listPaths = options.store.listReferencedMissionProofPaths;
  if (!listPaths) {
    return 0;
  }
  return cleanupOrphanStorageBucketFiles({
    bucket: "mission-proofs",
    listReferencedPaths: () => listPaths(),
    supabaseUrl: options.supabaseUrl,
    serviceRoleKey: options.serviceRoleKey,
    fetchImpl: options.fetchImpl,
    nowMs: options.nowMs,
    logger: options.logger,
  });
}

function createAsyncMutex(): { runExclusive: <T>(fn: () => Promise<T>) => Promise<T> } {
  let tail: Promise<void> = Promise.resolve();
  return {
    runExclusive<T>(fn: () => Promise<T>): Promise<T> {
      const run = tail.then(fn, fn);
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}

function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = copy[i];
    const target = copy[j];
    if (current !== undefined && target !== undefined) {
      copy[i] = target;
      copy[j] = current;
    }
  }
  return copy;
}

function resolveStaggerMs(staggerStartMs: number | readonly [number, number] | undefined): number {
  if (staggerStartMs === undefined) {
    return 0;
  }
  if (typeof staggerStartMs === "number") {
    return Number.isFinite(staggerStartMs) && staggerStartMs > 0 ? Math.floor(staggerStartMs) : 0;
  }
  const [rawMin, rawMax] = staggerStartMs;
  const minMs = Math.max(0, Math.floor(Math.min(rawMin, rawMax)));
  const maxMs = Math.max(minMs, Math.floor(Math.max(rawMin, rawMax)));
  return maxMs === minMs ? minMs : minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}

export async function runScraperPipeline(
  options: PipelineRunOptions = {},
  deps: PipelineDependencies = {},
): Promise<PipelineRunSummary> {
  const logger = options.logger ?? defaultLogger;
  const now = deps.now ?? (() => new Date());
  const dryRun = options.dryRun ?? false;
  const skipEmbedding = options.skipEmbedding ?? false;
  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 0) > 0
      ? Math.floor(options.limit ?? DEFAULT_PIPELINE_LIMIT)
      : DEFAULT_PIPELINE_LIMIT;
  const triggeredBy = options.triggeredBy ?? "cron";
  const triggeredByUserId = options.triggeredByUserId ?? null;
  const githubRunId = options.githubRunId ?? process.env.GITHUB_RUN_ID ?? null;
  const portalsToRun =
    options.portals && options.portals.length > 0 ? [...options.portals] : [...PORTAL_KEYS];
  const requestedConcurrency = options.concurrency ?? 1;
  const effectiveConcurrency = Number.isFinite(requestedConcurrency)
    ? Math.max(1, Math.min(Math.floor(requestedConcurrency), Math.max(1, portalsToRun.length)))
    : 1;
  const store = deps.store ?? createPgPipelineStore();
  const usingDefaultStore = !deps.store;
  const embedFn =
    deps.embedFn ??
    ((texts, embedOpts) =>
      embedTexts(texts, {
        taskType: embedOpts.taskType,
        batchSize: embedOpts.batchSize ?? DEFAULT_EMBED_BATCH_SIZE,
        maxKeyFailovers: 30,
      }));

  const portalSummaries = new Array<PortalSyncSummary>(portalsToRun.length);
  const persistMutex = createAsyncMutex();
  const indexedPortals = portalsToRun.map((portal, index) => ({ portal, index }));
  const executionQueue = options.shufflePortals ? shuffleArray(indexedPortals) : indexedPortals;

  const processPortal = async (
    portal: PortalKey,
    executionPosition: number,
  ): Promise<PortalSyncSummary> => {
    const adapter = deps.adapters?.[portal] ?? ADAPTERS[portal];
    const logs: ScrapeLogEntry[] = [];
    let runId: string | null = null;

    if (!adapter) {
      const message = `No adapter registered for portal "${portal}"`;
      logs.push(createLogEntry("error", message, undefined, now));
      return {
        portal,
        runId: null,
        status: "failed",
        jobsFound: 0,
        jobsInserted: 0,
        jobsUpdated: 0,
        jobsArchived: 0,
        vectorIndexedCount: 0,
        skippedUnchangedCount: 0,
        deduplicatedCount: 0,
        warnings: [message],
        errorSummary: message,
        logs,
      };
    }

    if (effectiveConcurrency > 1 && executionPosition > 0) {
      const staggerMs = resolveStaggerMs(options.staggerStartMs);
      if (staggerMs > 0) {
        await delay(staggerMs);
      }
    }

    if (!dryRun) {
      try {
        runId = await store.createScrapeRun({
          triggeredBy,
          triggeredByUserId,
          githubRunId,
          sourcePortal: portal,
        });
      } catch (error) {
        logger.error("Failed to insert initial scrape_runs record", {
          portal,
          error: redactScraperErrorMessage(error),
        });
      }
    }

    let status: ScrapeRunStatus = "success";
    let jobsFound = 0;
    let jobsInserted = 0;
    let jobsUpdated = 0;
    let jobsArchived = 0;
    let vectorIndexedCount = 0;
    let skippedUnchangedCount = 0;
    let deduplicatedCount = 0;
    let warnings: string[] = [];
    let errorSummary: string | null = null;

    try {
      logs.push(createLogEntry("info", `Fetching ${portal} (limit=${limit})`, undefined, now));
      const fetchResult = await adapter.fetchJobs({
        limit,
        logger,
        requestDelayMs: options.requestDelayMs,
        userAgent: pickBrowserUserAgent(),
        fetchImpl: deps.fetchImpl,
        dnsLookup: deps.dnsLookup,
      });

      warnings = fetchResult.warnings.map((w) => redactScraperErrorMessage(w));
      for (const w of warnings) {
        logs.push(createLogEntry("warn", w, { portal }, now));
      }
      status = fetchResult.status;
      errorSummary = fetchResult.errorSummary
        ? redactScraperErrorMessage(fetchResult.errorSummary)
        : null;
      jobsFound = fetchResult.jobs.length;

      const normalized: NormalizedJobRecord[] = [];
      const companyCountsInBatch = new Map<string, number>();
      const MAX_PER_COMPANY_IN_BATCH = MAX_PER_COMPANY_PER_PORTAL;

      for (const rawJob of fetchResult.jobs) {
        if (
          isOutOfScopeJobListing(rawJob) ||
          isForeignLocationJob({ sourcePortal: portal, locationRaw: rawJob.locationRaw })
        ) {
          deduplicatedCount += 1;
          logs.push(
            createLogEntry(
              "info",
              `Skipped out-of-scope or foreign listing ${rawJob.externalId}: ${rawJob.title}`,
              { portal, externalId: rawJob.externalId },
              now,
            ),
          );
          continue;
        }

        const companyKey = (rawJob.companyName ?? "").trim().toLowerCase();
        if (companyKey.length > 0) {
          const seenCount = companyCountsInBatch.get(companyKey) ?? 0;
          if (seenCount >= MAX_PER_COMPANY_IN_BATCH) {
            deduplicatedCount += 1;
            continue;
          }
          companyCountsInBatch.set(companyKey, seenCount + 1);
        }

        try {
          normalized.push(normalizeJob(rawJob));
        } catch (normErr) {
          const msg = redactScraperErrorMessage(normErr);
          warnings.push(`Skipped invalid job ${rawJob.externalId}: ${msg}`);
          logs.push(
            createLogEntry(
              "warn",
              `Normalization failed for ${rawJob.externalId}: ${msg}`,
              { portal, externalId: rawJob.externalId },
              now,
            ),
          );
        }
      }

      if (fetchResult.jobs.length > 0 && normalized.length === 0 && deduplicatedCount === 0) {
        status = "failed";
        errorSummary =
          errorSummary ?? `All ${fetchResult.jobs.length} fetched items failed normalization`;
      }

      const deduped = deduplicateNormalizedJobs(normalized, now);
      deduplicatedCount += deduped.deduplicatedCount;
      logs.push(...deduped.logs);

      await persistMutex.runExclusive(async () => {
        let activeCount: number | null = null;
        if (!dryRun && status === "success" && jobsFound > 0) {
          activeCount = await store.countActiveJobs(portal);
        }

        if (deduped.unique.length > 0 && !dryRun) {
          const canonicalKeysForBatch = deduped.unique.map((j) => computeRecordCanonicalKey(j));
          const existingRows = await store.findExistingJobs(
            portal,
            deduped.unique.map((j) => j.externalId),
            deduped.unique.map((j) => j.sourceUrl),
            canonicalKeysForBatch,
          );

          const byExternalId = new Map<string, ExistingJobState>();
          const bySourceUrl = new Map<string, ExistingJobState>();
          const byCanonicalKey = new Map<string, ExistingJobState>();
          for (const row of existingRows) {
            if (row.sourcePortal === portal) {
              byExternalId.set(row.externalId, row);
            }
            bySourceUrl.set(row.sourceUrl, row);
            if (row.canonicalKey) {
              byCanonicalKey.set(row.canonicalKey, row);
            }
          }

          const readyJobs: NormalizedJobRecord[] = [];
          for (const job of deduped.unique) {
            const urlOwner = bySourceUrl.get(job.sourceUrl);
            if (
              urlOwner &&
              (urlOwner.sourcePortal !== job.sourcePortal || urlOwner.externalId !== job.externalId)
            ) {
              deduplicatedCount += 1;
              const msg = `Skipped ${job.externalId} due to existing source_url owned by ${urlOwner.sourcePortal}:${urlOwner.externalId}`;
              warnings.push(msg);
              logs.push(createLogEntry("warn", msg, { sourceUrl: job.sourceUrl }, now));
              continue;
            }
            readyJobs.push(job);
          }

          const jobsNeedingEmbedding: NormalizedJobRecord[] = [];
          for (const job of readyJobs) {
            const existing = byExternalId.get(job.externalId);
            const canonicalExisting = byCanonicalKey.get(computeRecordCanonicalKey(job));
            const sameListingUnchanged =
              existing &&
              existing.contentHash === job.contentHash &&
              existing.embeddingModel === DEFAULT_EMBEDDING_MODEL &&
              existing.hasEmbedding;
            const crossPortalCovered =
              canonicalExisting?.hasEmbedding &&
              canonicalExisting.embeddingModel === DEFAULT_EMBEDDING_MODEL &&
              job.descriptionRaw.length <= (canonicalExisting.descriptionLength ?? 0) + 40;

            if (sameListingUnchanged || crossPortalCovered) {
              skippedUnchangedCount += 1;
            } else {
              jobsNeedingEmbedding.push(job);
            }
          }

          if (!skipEmbedding && jobsNeedingEmbedding.length > 0) {
            const EMBED_CHUNK_LIMIT = 100;
            for (
              let chunkStart = 0;
              chunkStart < jobsNeedingEmbedding.length;
              chunkStart += EMBED_CHUNK_LIMIT
            ) {
              const jobChunk = jobsNeedingEmbedding.slice(
                chunkStart,
                chunkStart + EMBED_CHUNK_LIMIT,
              );
              const canonicalTexts = jobChunk.map((job) =>
                buildJobEmbeddingText({
                  title: job.title,
                  categoryCluster: job.categoryCluster,
                  experienceLevel: job.experienceLevel,
                  employmentType: job.employmentType,
                  workMode: job.workMode,
                  city: job.city,
                  requiredSkills: job.requiredSkills,
                  preferredSkills: job.preferredSkills,
                  summaryShort: job.summaryShort,
                  descriptionText: job.descriptionRaw,
                }),
              );

              try {
                const vectors = await embedFn(canonicalTexts, {
                  taskType: "RETRIEVAL_DOCUMENT",
                  batchSize: DEFAULT_EMBED_BATCH_SIZE,
                });
                for (let idx = 0; idx < jobChunk.length; idx += 1) {
                  const vector = vectors[idx];
                  const targetJob = jobChunk[idx];
                  if (targetJob && vector && vector.length > 0) {
                    targetJob.embedding = vector;
                    targetJob.embeddingModel = DEFAULT_EMBEDDING_MODEL;
                    vectorIndexedCount += 1;
                  }
                }
              } catch (embedErr) {
                const msg = redactScraperErrorMessage(embedErr);
                warnings.push(`Embedding generation partial/skipped: ${msg}`);
                logs.push(createLogEntry("warn", `Embedding error: ${msg}`, { portal }, now));
                if (status === "success") {
                  status = "partial";
                }
                errorSummary = errorSummary ?? `Embedding error: ${msg}`;
                break;
              }
            }
          }

          const upsertResult = await store.upsertJobs(readyJobs);
          jobsInserted = upsertResult.insertedCount;
          jobsUpdated = upsertResult.updatedCount;
        }

        const effectiveActiveCount = activeCount ?? 0;
        if (
          !dryRun &&
          shouldArchivePortal({ status, jobsFound, limit, activeCount: effectiveActiveCount })
        ) {
          jobsArchived = await store.archiveStaleJobs(portal, DEFAULT_ARCHIVE_STALE_DAYS);
        } else if (!dryRun && jobsFound > 0) {
          const threshold =
            activeCount !== null && activeCount > 0
              ? computeArchiveThreshold(limit, activeCount)
              : computeArchiveThreshold(limit);
          logs.push(
            createLogEntry(
              "info",
              `Snapshot guard skipped archiving (status=${status}, jobsFound=${jobsFound}, activeCount=${activeCount ?? "n/a"}, threshold=${threshold})`,
              undefined,
              now,
            ),
          );
        }
      });
    } catch (portalErr) {
      status = "failed";
      errorSummary = redactScraperErrorMessage(portalErr);
      warnings.push(errorSummary);
      logs.push(
        createLogEntry("error", `Portal ${portal} failed: ${errorSummary}`, undefined, now),
      );
    }

    if (!dryRun && runId) {
      const currentRunId = runId;
      await persistMutex.runExclusive(async () => {
        try {
          await store.finishScrapeRun({
            runId: currentRunId,
            status,
            jobsFound,
            jobsInserted,
            jobsUpdated,
            jobsArchived,
            vectorIndexedCount,
            errorSummary,
            logs,
          });
        } catch (finishErr) {
          logger.error("Failed to finalize scrape_runs record", {
            portal,
            runId: currentRunId,
            error: redactScraperErrorMessage(finishErr),
          });
        }
      });
    }

    return {
      portal,
      runId,
      status,
      jobsFound,
      jobsInserted,
      jobsUpdated,
      jobsArchived,
      vectorIndexedCount,
      skippedUnchangedCount,
      deduplicatedCount,
      warnings,
      errorSummary,
      logs,
    };
  };

  try {
    let nextCursor = 0;
    const workerCount = Math.min(effectiveConcurrency, executionQueue.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (true) {
          const execPos = nextCursor;
          nextCursor += 1;
          const item = executionQueue[execPos];
          if (!item) {
            break;
          }
          portalSummaries[item.index] = await processPortal(item.portal, execPos);
        }
      }),
    );

    let rateLimitsCleaned = 0;
    let orphanCvsDeleted = 0;
    let legacyOutOfScopeArchived = 0;
    let expiredJobsArchived = 0;
    let revalidated = false;

    if (!dryRun) {
      if (store.archiveExpiredJobs) {
        try {
          expiredJobsArchived = await store.archiveExpiredJobs();
          if (expiredJobsArchived > 0) {
            logger.info("Expired jobs archived", { expiredJobsArchived });
          }
        } catch (err) {
          logger.warn("Expired jobs archive failed", {
            error: redactScraperErrorMessage(err),
          });
        }
      }

      if (store.cleanupLegacyActiveJobs) {
        try {
          const legacyCleanup = await store.cleanupLegacyActiveJobs();
          legacyOutOfScopeArchived = legacyCleanup.archivedOutOfScope;
          if (legacyCleanup.archivedOutOfScope > 0 || legacyCleanup.updatedMetadata > 0) {
            logger.info("Legacy active jobs cleaned", legacyCleanup);
          }
        } catch (err) {
          logger.warn("Legacy active jobs cleanup failed", {
            error: redactScraperErrorMessage(err),
          });
        }
      }

      try {
        rateLimitsCleaned = await store.cleanupExpiredRateLimits();
      } catch (err) {
        logger.warn("Expired rate limit cleanup failed", {
          error: redactScraperErrorMessage(err),
        });
      }

      if (store.cleanupAiCacheAndTelemetry) {
        try {
          const aiCleanup = await store.cleanupAiCacheAndTelemetry();
          logger.info("AI query cache & key telemetry cleaned", aiCleanup);
        } catch (err) {
          logger.warn("AI query cache & key telemetry cleanup failed", {
            error: redactScraperErrorMessage(err),
          });
        }
      }

      orphanCvsDeleted = await cleanupOrphanCvFiles({
        store,
        fetchImpl: deps.fetchImpl,
        nowMs: now().getTime(),
        logger,
      });

      revalidated = await triggerRevalidation({
        fetchImpl: deps.fetchImpl,
        nowMs: now().getTime(),
        logger,
      });
    }

    return {
      portals: portalSummaries,
      totalFound: portalSummaries.reduce((acc, p) => acc + p.jobsFound, 0),
      totalInserted: portalSummaries.reduce((acc, p) => acc + p.jobsInserted, 0),
      totalUpdated: portalSummaries.reduce((acc, p) => acc + p.jobsUpdated, 0),
      totalArchived:
        portalSummaries.reduce((acc, p) => acc + p.jobsArchived, 0) +
        legacyOutOfScopeArchived +
        expiredJobsArchived,
      totalVectorIndexed: portalSummaries.reduce((acc, p) => acc + p.vectorIndexedCount, 0),
      rateLimitsCleaned,
      orphanCvsDeleted,
      revalidated,
      dryRun,
    };
  } finally {
    if (usingDefaultStore && !dryRun) {
      await closeDbClients().catch(() => undefined);
    }
  }
}

export interface HousekeepingOptions {
  dryRun?: boolean;
  logger?: Logger;
}

export interface HousekeepingDependencies {
  store?: Pick<PipelineStore, "cleanupExpiredRateLimits" | "listReferencedCvPaths"> &
    Partial<
      Pick<
        PipelineStore,
        | "archiveExpiredJobs"
        | "cleanupLegacyActiveJobs"
        | "cleanupAiCacheAndTelemetry"
        | "listReferencedMissionProofPaths"
      >
    >;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export interface HousekeepingResult {
  rateLimitsCleaned: number;
  orphanCvsDeleted: number;
  dryRun: boolean;
}

export async function runHousekeeping(
  options: HousekeepingOptions = {},
  deps: HousekeepingDependencies = {},
): Promise<HousekeepingResult> {
  const logger = options.logger ?? defaultLogger;
  const dryRun = options.dryRun ?? false;
  const now = deps.now ?? (() => new Date());

  if (dryRun) {
    logger.info("Housekeeping dry-run completed without mutations");
    return { rateLimitsCleaned: 0, orphanCvsDeleted: 0, dryRun: true };
  }

  const store = deps.store ?? createPgPipelineStore();
  const usingDefaultStore = !deps.store;

  try {
    let expiredJobsArchived = 0;
    if (store.archiveExpiredJobs) {
      try {
        expiredJobsArchived = await store.archiveExpiredJobs();
        if (expiredJobsArchived > 0) {
          logger.info("Housekeeping expired jobs archived", { expiredJobsArchived });
        }
      } catch (err) {
        logger.warn("Housekeeping expired jobs archive failed", {
          error: redactScraperErrorMessage(err),
        });
      }
    }

    if (store.cleanupLegacyActiveJobs) {
      try {
        const legacyCleanup = await store.cleanupLegacyActiveJobs();
        logger.info("Housekeeping legacy jobs cleaned", legacyCleanup);
      } catch (err) {
        logger.warn("Housekeeping legacy jobs cleanup failed", {
          error: redactScraperErrorMessage(err),
        });
      }
    }

    let rateLimitsCleaned = 0;
    try {
      rateLimitsCleaned = await store.cleanupExpiredRateLimits();
    } catch (err) {
      logger.warn("Expired rate limit cleanup failed", {
        error: redactScraperErrorMessage(err),
      });
    }

    let aiTelemetryCleaned: Record<string, number> | null = null;
    if (store.cleanupAiCacheAndTelemetry) {
      try {
        aiTelemetryCleaned = await store.cleanupAiCacheAndTelemetry();
      } catch (err) {
        logger.warn("AI cache and telemetry cleanup failed", {
          error: redactScraperErrorMessage(err),
        });
      }
    }

    const orphanCvsDeleted = await cleanupOrphanCvFiles({
      store,
      fetchImpl: deps.fetchImpl,
      nowMs: now().getTime(),
      logger,
    });

    const orphanMissionProofsDeleted = store.listReferencedMissionProofPaths
      ? await cleanupOrphanMissionProofs({
          store,
          fetchImpl: deps.fetchImpl,
          nowMs: now().getTime(),
          logger,
        })
      : 0;

    logger.info("Housekeeping completed", {
      expiredJobsArchived,
      rateLimitsCleaned,
      orphanCvsDeleted,
      orphanMissionProofsDeleted,
      ...(aiTelemetryCleaned ? { aiTelemetryCleaned } : {}),
    });

    return {
      rateLimitsCleaned,
      orphanCvsDeleted,
      dryRun: false,
    };
  } finally {
    if (usingDefaultStore) {
      await closeDbClients().catch(() => undefined);
    }
  }
}

export async function reembedJobs(
  options: ReembedOptions = {},
  deps: ReembedDependencies = {},
): Promise<ReembedResult> {
  const logger = options.logger ?? defaultLogger;
  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 0) > 0
      ? Math.floor(options.limit ?? DEFAULT_REEMBED_LIMIT)
      : DEFAULT_REEMBED_LIMIT;
  const force = options.force ?? false;
  const dryRun = options.dryRun ?? false;
  const store = deps.store ?? createPgPipelineStore();
  const usingDefaultStore = !deps.store;
  const embedFn =
    deps.embedFn ??
    ((texts, embedOpts) =>
      embedTexts(texts, {
        taskType: embedOpts.taskType,
        batchSize: embedOpts.batchSize ?? DEFAULT_EMBED_BATCH_SIZE,
        maxKeyFailovers: 30,
      }));

  try {
    const rows = await store.queryJobsToReembed({
      limit,
      force,
      portal: options.portal,
      portals: options.portals,
    });

    if (rows.length === 0 || dryRun) {
      if (dryRun) {
        logger.info("Reembed dry-run completed", {
          scanned: rows.length,
          wouldUpdate: rows.length,
        });
      }
      return { scanned: rows.length, updated: 0, failed: 0 };
    }

    const texts = rows.map((row) =>
      buildJobEmbeddingText({
        title: row.title,
        categoryCluster: row.categoryCluster,
        experienceLevel: row.experienceLevel,
        employmentType: row.employmentType,
        workMode: row.workMode,
        city: row.city,
        requiredSkills: row.requiredSkills,
        preferredSkills: row.preferredSkills,
        summaryShort: row.summaryShort,
        descriptionText: row.descriptionRaw,
      }),
    );

    let totalUpdated = 0;
    let totalFailed = 0;
    const REEMBED_CHUNK_LIMIT = 100;

    for (let start = 0; start < rows.length; start += REEMBED_CHUNK_LIMIT) {
      const rowChunk = rows.slice(start, start + REEMBED_CHUNK_LIMIT);
      const textChunk = texts.slice(start, start + REEMBED_CHUNK_LIMIT);
      try {
        const vectors = await embedFn(textChunk, {
          taskType: "RETRIEVAL_DOCUMENT",
          batchSize: DEFAULT_EMBED_BATCH_SIZE,
        });

        const updates: Array<{ id: string; embedding: number[]; embeddingModel: string }> = [];
        let chunkFailed = 0;

        for (let idx = 0; idx < rowChunk.length; idx += 1) {
          const row = rowChunk[idx];
          const vector = vectors[idx];
          if (row && vector && vector.length > 0) {
            updates.push({
              id: row.id,
              embedding: vector,
              embeddingModel: DEFAULT_EMBEDDING_MODEL,
            });
          } else {
            chunkFailed += 1;
          }
        }

        const chunkUpdated = await store.updateJobEmbeddings(updates);
        totalUpdated += chunkUpdated;
        totalFailed += chunkFailed;
      } catch (error) {
        const safeErr = redactScraperErrorMessage(error);
        logger.error("Reembed chunk failed", {
          chunkStart: start,
          chunkSize: rowChunk.length,
          error: safeErr,
        });
        if (/\b(?:429|RESOURCE_EXHAUSTED|quota|per\s+day|rate\s*limit)\b/i.test(safeErr)) {
          const remaining = rows.length - start;
          totalFailed += remaining;
          logger.warn("Reembed stopped early due to embedding quota exhaustion", {
            updated: totalUpdated,
            remainingFailed: remaining,
          });
          break;
        }
        totalFailed += rowChunk.length;
      }
    }

    logger.info("Reembed batch completed", {
      scanned: rows.length,
      updated: totalUpdated,
      failed: totalFailed,
    });
    return { scanned: rows.length, updated: totalUpdated, failed: totalFailed };
  } finally {
    if (usingDefaultStore) {
      await closeDbClients().catch(() => undefined);
    }
  }
}
