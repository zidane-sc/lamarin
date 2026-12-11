import { desc, inArray, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import { PUBLIC_SCRAPE_RUN_COLUMNS, SCRAPE_RUN_SUMMARY_COLUMNS } from "../projections/index";
import {
  type CategoryCluster,
  type ScrapeRunStatus,
  type ScrapeTriggerSource,
  scrapeRuns,
} from "../schema/index";

export const CANONICAL_PORTALS = [
  { key: "glints", name: "Glints" },
  { key: "karirhub", name: "Karirhub Kemnaker" },
  { key: "techinasia", name: "Tech in Asia" },
  { key: "kalibrr", name: "Kalibrr" },
  { key: "dealls", name: "Dealls" },
  { key: "foundit", name: "Foundit" },
  { key: "pintarnya", name: "Pintarnya" },
  { key: "kitalulus", name: "KitaLulus" },
  { key: "jobstreet", name: "JobStreet" },
] as const;

const CANONICAL_PORTAL_KEYS = CANONICAL_PORTALS.map((portal) => portal.key);

export interface PortalHealthDto {
  portal: string;
  displayName: string;
  activeJobsCount: number;
  lastJobSeenAt: string | null;
  latestRun: {
    id: string;
    status: ScrapeRunStatus;
    triggeredBy: ScrapeTriggerSource;
    jobsFound: number;
    jobsInserted: number;
    jobsUpdated: number;
    jobsArchived: number;
    vectorIndexedCount: number;
    errorSummary: string | null;
    startedAt: string;
    finishedAt: string | null;
  } | null;
}

export interface PublicPortalHealthDto {
  portal: string;
  displayName: string;
  activeJobsCount: number;
  lastJobSeenAt: string | null;
  latestRun: {
    id: string;
    status: ScrapeRunStatus;
    triggeredBy: ScrapeTriggerSource;
    jobsFound: number;
    jobsInserted: number;
    jobsUpdated: number;
    jobsArchived: number;
    vectorIndexedCount: number;
    hasError: boolean;
    startedAt: string;
    finishedAt: string | null;
  } | null;
}

export interface ScrapeRunSummaryDto {
  id: string;
  triggeredBy: ScrapeTriggerSource;
  triggeredByUserId: string | null;
  githubRunId: string | null;
  sourcePortal: string;
  status: ScrapeRunStatus;
  jobsFound: number;
  jobsInserted: number;
  jobsUpdated: number;
  jobsArchived: number;
  vectorIndexedCount: number;
  errorSummary: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface PublicScrapeRunSummaryDto {
  id: string;
  triggeredBy: ScrapeTriggerSource;
  sourcePortal: string;
  status: ScrapeRunStatus;
  jobsFound: number;
  jobsInserted: number;
  jobsUpdated: number;
  jobsArchived: number;
  vectorIndexedCount: number;
  hasError: boolean;
  startedAt: string;
  finishedAt: string | null;
}

export interface ClusterDistributionDto {
  cluster: CategoryCluster;
  count: number;
}

export interface PortalStatusSummaryDto {
  totalActiveJobs: number;
  totalVectorReadyJobs: number;
  lastGlobalSyncAt: string | null;
  portals: PortalHealthDto[];
  clusters: ClusterDistributionDto[];
  recentRuns: ScrapeRunSummaryDto[];
}

export interface PublicPortalStatusSummaryDto {
  totalActiveJobs: number;
  totalVectorReadyJobs: number;
  lastGlobalSyncAt: string | null;
  portals: PublicPortalHealthDto[];
  clusters: ClusterDistributionDto[];
  recentRuns: PublicScrapeRunSummaryDto[];
}

interface RawPortalLatestRow {
  sourcePortal: string;
  activeJobsCount: number;
  lastJobSeenAt: Date | string | null;
  runId: string | null;
  runStatus: ScrapeRunStatus | null;
  triggeredBy: ScrapeTriggerSource | null;
  jobsFound: number | null;
  jobsInserted: number | null;
  jobsUpdated: number | null;
  jobsArchived: number | null;
  vectorIndexedCount: number | null;
  errorSummary: string | null;
  startedAt: Date | string | null;
  finishedAt: Date | string | null;
}

interface RawPublicPortalLatestRow {
  sourcePortal: string;
  activeJobsCount: number;
  lastJobSeenAt: Date | string | null;
  runId: string | null;
  runStatus: ScrapeRunStatus | null;
  triggeredBy: ScrapeTriggerSource | null;
  jobsFound: number | null;
  jobsInserted: number | null;
  jobsUpdated: number | null;
  jobsArchived: number | null;
  vectorIndexedCount: number | null;
  hasError: boolean | null;
  startedAt: Date | string | null;
  finishedAt: Date | string | null;
}

interface RawClusterRow {
  cluster: CategoryCluster;
  count: number;
}

interface RawStatusSummaryRow {
  totalActiveJobs: number;
  totalVectorReadyJobs: number;
  lastGlobalSyncAt: Date | string | null;
  portalsJson: RawPortalLatestRow[] | string;
  clustersJson: RawClusterRow[] | string;
}

interface RawPublicStatusSummaryRow {
  totalActiveJobs: number;
  totalVectorReadyJobs: number;
  lastGlobalSyncAt: Date | string | null;
  portalsJson: RawPublicPortalLatestRow[] | string;
  clustersJson: RawClusterRow[] | string;
}

const CLUSTER_ORDER: readonly CategoryCluster[] = [
  "software-it",
  "data-analytics",
  "uiux-design",
  "digital-marketing",
  "product-ops",
  "finance-admin",
];

function mapOrderedClusters(clusterRows: readonly RawClusterRow[]): ClusterDistributionDto[] {
  const clusterCountMap = new Map<CategoryCluster, number>();
  for (const row of clusterRows) {
    clusterCountMap.set(row.cluster, row.count);
  }

  return CLUSTER_ORDER.map((cluster) => ({
    cluster,
    count: clusterCountMap.get(cluster) ?? 0,
  }));
}

export function sanitizePortalStatusForPublic(
  summary: PortalStatusSummaryDto,
): PublicPortalStatusSummaryDto {
  return {
    totalActiveJobs: summary.totalActiveJobs,
    totalVectorReadyJobs: summary.totalVectorReadyJobs,
    lastGlobalSyncAt: summary.lastGlobalSyncAt,
    portals: summary.portals.map((portal) => ({
      portal: portal.portal,
      displayName: portal.displayName,
      activeJobsCount: portal.activeJobsCount,
      lastJobSeenAt: portal.lastJobSeenAt,
      latestRun: portal.latestRun
        ? {
            id: portal.latestRun.id,
            status: portal.latestRun.status,
            triggeredBy: portal.latestRun.triggeredBy,
            jobsFound: portal.latestRun.jobsFound,
            jobsInserted: portal.latestRun.jobsInserted,
            jobsUpdated: portal.latestRun.jobsUpdated,
            jobsArchived: portal.latestRun.jobsArchived,
            vectorIndexedCount: portal.latestRun.vectorIndexedCount,
            hasError:
              typeof portal.latestRun.errorSummary === "string" &&
              portal.latestRun.errorSummary.trim().length > 0,
            startedAt: portal.latestRun.startedAt,
            finishedAt: portal.latestRun.finishedAt,
          }
        : null,
    })),
    clusters: summary.clusters.map((cluster) => ({
      cluster: cluster.cluster,
      count: cluster.count,
    })),
    recentRuns: summary.recentRuns.map((run) => ({
      id: run.id,
      triggeredBy: run.triggeredBy,
      sourcePortal: run.sourcePortal,
      status: run.status,
      jobsFound: run.jobsFound,
      jobsInserted: run.jobsInserted,
      jobsUpdated: run.jobsUpdated,
      jobsArchived: run.jobsArchived,
      vectorIndexedCount: run.vectorIndexedCount,
      hasError: typeof run.errorSummary === "string" && run.errorSummary.trim().length > 0,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
    })),
  };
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

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

export async function getPortalStatusSummary(): Promise<PortalStatusSummaryDto> {
  const client = getPgClient("pooler");

  const summaryPromise = client<RawStatusSummaryRow[]>`
    WITH base_active AS MATERIALIZED (
      SELECT
        source_portal,
        source_portals,
        category_cluster,
        (embedding IS NOT NULL) AS has_embedding,
        last_seen_at
      FROM public.jobs
      WHERE status = 'active'
    ),
    totals AS (
      SELECT
        count(*)::int AS total_active_jobs,
        count(*) FILTER (WHERE has_embedding)::int AS total_vector_ready_jobs
      FROM base_active
    ),
    active_counts AS (
      SELECT
        portal AS source_portal,
        count(*)::int AS active_jobs,
        max(last_seen_at) AS last_seen_at
      FROM base_active
      CROSS JOIN LATERAL unnest(
        CASE
          WHEN cardinality(source_portals) > 0 THEN source_portals
          ELSE ARRAY[source_portal]
        END
      ) AS portal
      GROUP BY portal
    ),
    cluster_counts AS (
      SELECT
        category_cluster AS cluster,
        count(*)::int AS count
      FROM base_active
      GROUP BY category_cluster
    ),
    latest_runs AS (
      SELECT DISTINCT ON (source_portal)
        id,
        source_portal,
        status,
        triggered_by,
        jobs_found,
        jobs_inserted,
        jobs_updated,
        jobs_archived,
        vector_indexed_count,
        error_summary,
        started_at,
        finished_at
      FROM public.scrape_runs
      ORDER BY source_portal, started_at DESC
    ),
    last_sync AS (
      SELECT max(COALESCE(finished_at, started_at)) AS last_global_sync_at
      FROM public.scrape_runs
    ),
    all_portals AS (
      SELECT source_portal FROM latest_runs
      UNION
      SELECT source_portal FROM active_counts
    )
    SELECT
      t.total_active_jobs AS "totalActiveJobs",
      t.total_vector_ready_jobs AS "totalVectorReadyJobs",
      ls.last_global_sync_at AS "lastGlobalSyncAt",
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'sourcePortal', p.source_portal,
              'activeJobsCount', COALESCE(ac.active_jobs, 0),
              'lastJobSeenAt', ac.last_seen_at,
              'runId', lr.id,
              'runStatus', lr.status,
              'triggeredBy', lr.triggered_by,
              'jobsFound', lr.jobs_found,
              'jobsInserted', lr.jobs_inserted,
              'jobsUpdated', lr.jobs_updated,
              'jobsArchived', lr.jobs_archived,
              'vectorIndexedCount', lr.vector_indexed_count,
              'errorSummary', lr.error_summary,
              'startedAt', lr.started_at,
              'finishedAt', lr.finished_at
            )
          )
          FROM all_portals p
          LEFT JOIN latest_runs lr ON lr.source_portal = p.source_portal
          LEFT JOIN active_counts ac ON ac.source_portal = p.source_portal
        ),
        '[]'::jsonb
      ) AS "portalsJson",
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'cluster', cc.cluster,
              'count', cc.count
            )
          )
          FROM cluster_counts cc
        ),
        '[]'::jsonb
      ) AS "clustersJson"
    FROM totals t
    CROSS JOIN last_sync ls
  `;

  const recentRunsPromise = db
    .select(SCRAPE_RUN_SUMMARY_COLUMNS)
    .from(scrapeRuns)
    .where(inArray(scrapeRuns.sourcePortal, CANONICAL_PORTAL_KEYS))
    .orderBy(desc(scrapeRuns.startedAt), desc(scrapeRuns.id))
    .limit(15);

  const [summaryRows, recentRunRows] = await Promise.all([summaryPromise, recentRunsPromise]);

  const summaryRow = summaryRows[0];
  const portalRows = parseJsonArray<RawPortalLatestRow>(summaryRow?.portalsJson);
  const clusterRows = parseJsonArray<RawClusterRow>(summaryRow?.clustersJson);

  const byPortal = new Map<string, RawPortalLatestRow>();
  for (const row of portalRows) {
    byPortal.set(row.sourcePortal, row);
  }

  const portals: PortalHealthDto[] = CANONICAL_PORTALS.map((portalMeta) => {
    const row = byPortal.get(portalMeta.key);
    return {
      portal: portalMeta.key,
      displayName: portalMeta.name,
      activeJobsCount: row?.activeJobsCount ?? 0,
      lastJobSeenAt: toIsoOrNull(row?.lastJobSeenAt),
      latestRun:
        row?.runId && row.runStatus && row.triggeredBy && row.startedAt
          ? {
              id: row.runId,
              status: row.runStatus,
              triggeredBy: row.triggeredBy,
              jobsFound: row.jobsFound ?? 0,
              jobsInserted: row.jobsInserted ?? 0,
              jobsUpdated: row.jobsUpdated ?? 0,
              jobsArchived: row.jobsArchived ?? 0,
              vectorIndexedCount: row.vectorIndexedCount ?? 0,
              errorSummary: row.errorSummary ?? null,
              startedAt: toIsoOrNull(row.startedAt) ?? new Date(0).toISOString(),
              finishedAt: toIsoOrNull(row.finishedAt),
            }
          : null,
    };
  });

  const clusters = mapOrderedClusters(clusterRows);

  const recentRuns: ScrapeRunSummaryDto[] = recentRunRows.map((run) => ({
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
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt ? run.finishedAt.toISOString() : null,
  }));

  return {
    totalActiveJobs: summaryRow?.totalActiveJobs ?? 0,
    totalVectorReadyJobs: summaryRow?.totalVectorReadyJobs ?? 0,
    lastGlobalSyncAt: toIsoOrNull(summaryRow?.lastGlobalSyncAt),
    portals,
    clusters,
    recentRuns,
  };
}

/**
 * Public-safe portal status summary for `/status` and `/api/status`.
 * Excludes admin/internal columns (`triggered_by_user_id`, `github_run_id`, `error_summary`, `logs_json`),
 * projecting only a boolean `hasError` indicator computed in SQL.
 */
export async function getPublicPortalStatusSummary(): Promise<PublicPortalStatusSummaryDto> {
  const client = getPgClient("pooler");

  const summaryPromise = client<RawPublicStatusSummaryRow[]>`
    WITH base_active AS MATERIALIZED (
      SELECT
        source_portal,
        source_portals,
        category_cluster,
        (embedding IS NOT NULL) AS has_embedding,
        last_seen_at
      FROM public.jobs
      WHERE status = 'active'
    ),
    totals AS (
      SELECT
        count(*)::int AS total_active_jobs,
        count(*) FILTER (WHERE has_embedding)::int AS total_vector_ready_jobs
      FROM base_active
    ),
    active_counts AS (
      SELECT
        portal AS source_portal,
        count(*)::int AS active_jobs,
        max(last_seen_at) AS last_seen_at
      FROM base_active
      CROSS JOIN LATERAL unnest(
        CASE
          WHEN cardinality(source_portals) > 0 THEN source_portals
          ELSE ARRAY[source_portal]
        END
      ) AS portal
      GROUP BY portal
    ),
    cluster_counts AS (
      SELECT
        category_cluster AS cluster,
        count(*)::int AS count
      FROM base_active
      GROUP BY category_cluster
    ),
    latest_runs AS (
      SELECT DISTINCT ON (source_portal)
        id,
        source_portal,
        status,
        triggered_by,
        jobs_found,
        jobs_inserted,
        jobs_updated,
        jobs_archived,
        vector_indexed_count,
        (error_summary IS NOT NULL AND length(trim(error_summary)) > 0) AS has_error,
        started_at,
        finished_at
      FROM public.scrape_runs
      ORDER BY source_portal, started_at DESC
    ),
    last_sync AS (
      SELECT max(COALESCE(finished_at, started_at)) AS last_global_sync_at
      FROM public.scrape_runs
    ),
    all_portals AS (
      SELECT source_portal FROM latest_runs
      UNION
      SELECT source_portal FROM active_counts
    )
    SELECT
      t.total_active_jobs AS "totalActiveJobs",
      t.total_vector_ready_jobs AS "totalVectorReadyJobs",
      ls.last_global_sync_at AS "lastGlobalSyncAt",
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'sourcePortal', p.source_portal,
              'activeJobsCount', COALESCE(ac.active_jobs, 0),
              'lastJobSeenAt', ac.last_seen_at,
              'runId', lr.id,
              'runStatus', lr.status,
              'triggeredBy', lr.triggered_by,
              'jobsFound', lr.jobs_found,
              'jobsInserted', lr.jobs_inserted,
              'jobsUpdated', lr.jobs_updated,
              'jobsArchived', lr.jobs_archived,
              'vectorIndexedCount', lr.vector_indexed_count,
              'hasError', COALESCE(lr.has_error, false),
              'startedAt', lr.started_at,
              'finishedAt', lr.finished_at
            )
          )
          FROM all_portals p
          LEFT JOIN latest_runs lr ON lr.source_portal = p.source_portal
          LEFT JOIN active_counts ac ON ac.source_portal = p.source_portal
        ),
        '[]'::jsonb
      ) AS "portalsJson",
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'cluster', cc.cluster,
              'count', cc.count
            )
          )
          FROM cluster_counts cc
        ),
        '[]'::jsonb
      ) AS "clustersJson"
    FROM totals t
    CROSS JOIN last_sync ls
  `;

  const recentRunsPromise = db
    .select({
      ...PUBLIC_SCRAPE_RUN_COLUMNS,
      hasError: sql<boolean>`(${scrapeRuns.errorSummary} IS NOT NULL AND length(trim(${scrapeRuns.errorSummary})) > 0)`,
    })
    .from(scrapeRuns)
    .where(inArray(scrapeRuns.sourcePortal, CANONICAL_PORTAL_KEYS))
    .orderBy(desc(scrapeRuns.startedAt), desc(scrapeRuns.id))
    .limit(15);

  const [summaryRows, recentRunRows] = await Promise.all([summaryPromise, recentRunsPromise]);

  const summaryRow = summaryRows[0];
  const portalRows = parseJsonArray<RawPublicPortalLatestRow>(summaryRow?.portalsJson);
  const clusterRows = parseJsonArray<RawClusterRow>(summaryRow?.clustersJson);

  const byPortal = new Map<string, RawPublicPortalLatestRow>();
  for (const row of portalRows) {
    byPortal.set(row.sourcePortal, row);
  }

  const portals: PublicPortalHealthDto[] = CANONICAL_PORTALS.map((portalMeta) => {
    const row = byPortal.get(portalMeta.key);
    return {
      portal: portalMeta.key,
      displayName: portalMeta.name,
      activeJobsCount: row?.activeJobsCount ?? 0,
      lastJobSeenAt: toIsoOrNull(row?.lastJobSeenAt),
      latestRun:
        row?.runId && row.runStatus && row.triggeredBy && row.startedAt
          ? {
              id: row.runId,
              status: row.runStatus,
              triggeredBy: row.triggeredBy,
              jobsFound: row.jobsFound ?? 0,
              jobsInserted: row.jobsInserted ?? 0,
              jobsUpdated: row.jobsUpdated ?? 0,
              jobsArchived: row.jobsArchived ?? 0,
              vectorIndexedCount: row.vectorIndexedCount ?? 0,
              hasError: Boolean(row.hasError),
              startedAt: toIsoOrNull(row.startedAt) ?? new Date(0).toISOString(),
              finishedAt: toIsoOrNull(row.finishedAt),
            }
          : null,
    };
  });

  const clusters = mapOrderedClusters(clusterRows);

  const recentRuns: PublicScrapeRunSummaryDto[] = recentRunRows.map((run) => ({
    id: run.id,
    triggeredBy: run.triggeredBy,
    sourcePortal: run.sourcePortal,
    status: run.status,
    jobsFound: run.jobsFound,
    jobsInserted: run.jobsInserted,
    jobsUpdated: run.jobsUpdated,
    jobsArchived: run.jobsArchived,
    vectorIndexedCount: run.vectorIndexedCount,
    hasError: Boolean(run.hasError),
    startedAt:
      run.startedAt instanceof Date
        ? run.startedAt.toISOString()
        : (toIsoOrNull(run.startedAt) ?? new Date(0).toISOString()),
    finishedAt: toIsoOrNull(run.finishedAt),
  }));

  return {
    totalActiveJobs: summaryRow?.totalActiveJobs ?? 0,
    totalVectorReadyJobs: summaryRow?.totalVectorReadyJobs ?? 0,
    lastGlobalSyncAt: toIsoOrNull(summaryRow?.lastGlobalSyncAt),
    portals,
    clusters,
    recentRuns,
  };
}
