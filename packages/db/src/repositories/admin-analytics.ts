import { getPgClient } from "../client";
import type {
  ApplicationStatus,
  CategoryCluster,
  CoverLetterLanguage,
  CoverLetterTone,
  EmploymentType,
  ExperienceLevel,
  ShareChannel,
  WorkMode,
} from "../schema/index";

export type AnalyticsRangeDays = 7 | 30;

export interface CountBucketDto<TKey extends string = string> {
  key: TKey;
  count: number;
}

export interface OrderPackageStatDto {
  packageKey: string;
  paidCount: number;
  revenueIdr: number;
}

export interface CreditTxVolumeStatDto {
  txType: string;
  txCount: number;
  netCredits: number;
}

export interface TopSavedJobStatDto {
  jobId: string;
  title: string;
  companyName: string;
  sourcePortal: string;
  savedCount: number;
  appliedOrFurtherCount: number;
}

export interface DailyAnalyticsPointDto {
  date: string;
  newUsers: number;
  cvReviews: number;
  aiCalls: number;
  savedApps: number;
  paidOrders: number;
  revenueIdr: number;
}

export interface AdminAnalyticsDashboardDto {
  generatedAt: string;
  rangeDays: AnalyticsRangeDays;
  users: {
    total: number;
    verified: number;
    unverified: number;
    admins: number;
    new24h: number;
    new7d: number;
    new30d: number;
    withPreferences: number;
    withCv: number;
    withUnlockedCv: number;
    withSavedApp: number;
  };
  jobs: {
    total: number;
    active: number;
    archived: number;
    featured: number;
    vectorReady: number;
    salaryDisclosed: number;
    manualOrPartner: number;
    stale14d: number;
    byPortal: Array<CountBucketDto>;
    byCluster: Array<CountBucketDto<CategoryCluster>>;
    byWorkMode: Array<CountBucketDto<WorkMode>>;
    byEmploymentType: Array<CountBucketDto<EmploymentType>>;
    byExperienceLevel: Array<CountBucketDto<ExperienceLevel>>;
    topCities: Array<{ city: string; count: number }>;
  };
  productFunnel: {
    totalCvProfiles: number;
    avgCvScore: number;
    readinessDistribution: Array<{ label: string; count: number }>;
    shareChannels: Array<CountBucketDto<ShareChannel>>;
    totalMatchReviews: number;
    deepAdviceCount: number;
    avgMatchScore: number;
    totalCoverLetters: number;
    coverLettersByTone: Array<CountBucketDto<CoverLetterTone>>;
    coverLettersByLanguage: Array<CountBucketDto<CoverLetterLanguage>>;
    trackerTotal: number;
    trackerByStatus: Array<CountBucketDto<ApplicationStatus>>;
    topSavedJobs: TopSavedJobStatDto[];
  };
  creditsAndRevenue: {
    totalCirculatingCredits: number;
    totalLifetimeEarned: number;
    totalLifetimeSpent: number;
    activeStreaks3Plus: number;
    totalPaidOrders: number;
    totalRevenueIdr: number;
    revenue30dIdr: number;
    revenue7dIdr: number;
    ordersByStatus: Array<CountBucketDto>;
    ordersByPackage: OrderPackageStatDto[];
    paymentMethods: Array<{ paymentType: string; count: number; revenueIdr: number }>;
    missionClaimsByKey: Array<CountBucketDto>;
    pendingMissionSubmissions: number;
    approvedMissionSubmissions: number;
    rejectedMissionSubmissions: number;
    referralsTotal: number;
    referralsRewarded: number;
    referralsPending: number;
    referralsRejected: number;
    txVolume30dByType: CreditTxVolumeStatDto[];
  };
  systemAndFeedback: {
    aiCalls24h: number;
    aiSuccessRate24h: number;
    aiCalls7d: number;
    aiAvgLatencyMs7d: number | null;
    aiP95LatencyMs7d: number | null;
    queryCacheActiveEntries: number;
    queryCacheTotalHits: number;
    activeRateLimitBuckets: number;
    totalFeedbackCount: number;
    avgUsability: number;
    avgUi: number;
    avgBusinessValue: number;
    recentScrapeRuns24hSuccess: number;
    recentScrapeRuns24hFailed: number;
    dbSizeBytes: number | null;
    storageTrackedBytes: number;
    cvStorageBytes: number;
    missionProofStorageBytes: number;
    gemini429_24h: number;
    geminiAuthErrors24h: number;
  };
  dailySeries: DailyAnalyticsPointDto[];
}

function toSafeInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return Math.trunc(num);
}

function toNonNegInt(value: unknown): number {
  return Math.max(0, toSafeInt(value));
}

function toRoundDecimal(value: unknown, digits = 1): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  const factor = 10 ** digits;
  return Math.round(num * factor) / factor;
}

function parseJsonArraySafe<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) {
    return raw as T[];
  }
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function getAdminAnalyticsDashboard(
  rangeDays: AnalyticsRangeDays = 30,
): Promise<AdminAnalyticsDashboardDto> {
  const safeRangeDays: AnalyticsRangeDays = rangeDays === 7 ? 7 : 30;
  const client = getPgClient("pooler");

  const usersFunnelPromise = client<
    Array<{
      totalUsers: number;
      verifiedUsers: number;
      unverifiedUsers: number;
      adminUsers: number;
      new24h: number;
      new7d: number;
      new30d: number;
      withPreferences: number;
      totalCvProfiles: number;
      withCv: number;
      withUnlockedCv: number;
      avgCvScore: number;
      readinessJson: unknown;
      shareChannelsJson: unknown;
      totalMatchReviews: number;
      deepAdviceCount: number;
      avgMatchScore: number;
      totalCoverLetters: number;
      tonesJson: unknown;
      languagesJson: unknown;
      trackerTotal: number;
      withSavedApp: number;
      trackerStatusJson: unknown;
      topSavedJobsJson: unknown;
    }>
  >`
    WITH profile_agg AS (
      SELECT
        count(*)::int AS "totalUsers",
        count(*) FILTER (WHERE email_verified_at IS NOT NULL)::int AS "verifiedUsers",
        count(*) FILTER (WHERE email_verified_at IS NULL)::int AS "unverifiedUsers",
        count(*) FILTER (WHERE role = 'admin')::int AS "adminUsers",
        count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS "new24h",
        count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS "new7d",
        count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS "new30d",
        count(*) FILTER (
          WHERE preferred_city IS NOT NULL
            OR preferred_work_mode IS NOT NULL
            OR cardinality(preferred_clusters) > 0
            OR cardinality(preferred_roles) > 0
        )::int AS "withPreferences"
      FROM public.profiles
    ),
    cv_agg AS (
      SELECT
        count(*)::int AS "totalCvProfiles",
        count(DISTINCT user_id)::int AS "withCv",
        count(DISTINCT user_id) FILTER (WHERE share_unlocked_at IS NOT NULL)::int AS "withUnlockedCv",
        COALESCE(ROUND(AVG(CASE WHEN (review_json->>'overall_score') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (review_json->>'overall_score')::numeric ELSE NULL END), 1)::float8, 0) AS "avgCvScore"
      FROM public.cv_profiles
    ),
    cv_readiness AS (
      SELECT
        COALESCE(review_json->>'readiness_label', 'Lainnya') AS label,
        count(*)::int AS count
      FROM public.cv_profiles
      GROUP BY 1
    ),
    cv_share AS (
      SELECT
        share_channel AS key,
        count(*)::int AS count
      FROM public.cv_profiles
      WHERE share_channel IS NOT NULL
      GROUP BY 1
    ),
    match_agg AS (
      SELECT
        count(*)::int AS "totalMatchReviews",
        count(*) FILTER (WHERE deep_advice_json IS NOT NULL)::int AS "deepAdviceCount",
        COALESCE(ROUND(AVG(overall_score)::numeric, 1)::float8, 0) AS "avgMatchScore"
      FROM public.job_match_reviews
    ),
    cl_agg AS (
      SELECT count(*)::int AS "totalCoverLetters"
      FROM public.cover_letters
    ),
    cl_tones AS (
      SELECT tone AS key, count(*)::int AS count
      FROM public.cover_letters
      GROUP BY 1
    ),
    cl_langs AS (
      SELECT language AS key, count(*)::int AS count
      FROM public.cover_letters
      GROUP BY 1
    ),
    tracker_agg AS (
      SELECT
        count(*)::int AS "trackerTotal",
        count(DISTINCT user_id)::int AS "withSavedApp"
      FROM public.saved_applications
    ),
    tracker_statuses AS (
      SELECT status AS key, count(*)::int AS count
      FROM public.saved_applications
      GROUP BY 1
    ),
    top_saved_jobs AS (
      SELECT
        j.id AS "jobId",
        j.title AS "title",
        j.company_name AS "companyName",
        j.source_portal AS "sourcePortal",
        count(*)::int AS "savedCount",
        count(*) FILTER (WHERE sa.status IN ('applied', 'interview', 'offer'))::int AS "appliedOrFurtherCount"
      FROM public.saved_applications sa
      INNER JOIN public.jobs j ON j.id = sa.job_id
      GROUP BY j.id, j.title, j.company_name, j.source_portal
      ORDER BY "savedCount" DESC, "appliedOrFurtherCount" DESC
      LIMIT 6
    )
    SELECT
      p.*,
      c.*,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('label', r.label, 'count', r.count) ORDER BY r.count DESC) FROM cv_readiness r), '[]'::jsonb) AS "readinessJson",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', s.key, 'count', s.count) ORDER BY s.count DESC) FROM cv_share s), '[]'::jsonb) AS "shareChannelsJson",
      m.*,
      cl.*,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', t.key, 'count', t.count) ORDER BY t.count DESC) FROM cl_tones t), '[]'::jsonb) AS "tonesJson",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', l.key, 'count', l.count) ORDER BY l.count DESC) FROM cl_langs l), '[]'::jsonb) AS "languagesJson",
      tr.*,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', ts.key, 'count', ts.count) ORDER BY ts.count DESC) FROM tracker_statuses ts), '[]'::jsonb) AS "trackerStatusJson",
      COALESCE((SELECT jsonb_agg(row_to_json(tj)) FROM top_saved_jobs tj), '[]'::jsonb) AS "topSavedJobsJson"
    FROM profile_agg p, cv_agg c, match_agg m, cl_agg cl, tracker_agg tr
  `;

  const jobsPromise = client<
    Array<{
      total: number;
      active: number;
      archived: number;
      featured: number;
      vectorReady: number;
      salaryDisclosed: number;
      manualOrPartner: number;
      stale14d: number;
      byPortalJson: unknown;
      byClusterJson: unknown;
      byWorkModeJson: unknown;
      byEmploymentTypeJson: unknown;
      byExperienceLevelJson: unknown;
      topCitiesJson: unknown;
    }>
  >`
    WITH base AS MATERIALIZED (
      SELECT
        status,
        is_featured,
        (embedding IS NOT NULL) AS has_embedding,
        (salary_min IS NOT NULL OR salary_max IS NOT NULL) AS has_salary,
        source_portal,
        category_cluster,
        work_mode,
        employment_type,
        experience_level,
        last_seen_at,
        CASE
          WHEN city IS NOT NULL
            AND length(trim(city)) > 0
            AND lower(trim(city)) NOT IN ('indonesia', 'worldwide', 'anywhere', 'global', 'remote')
          THEN city
          ELSE NULL
        END AS clean_city
      FROM public.jobs
    ),
    totals AS (
      SELECT
        count(*)::int AS "total",
        count(*) FILTER (WHERE status = 'active')::int AS "active",
        count(*) FILTER (WHERE status = 'archived')::int AS "archived",
        count(*) FILTER (WHERE status = 'active' AND is_featured = true)::int AS "featured",
        count(*) FILTER (WHERE status = 'active' AND has_embedding)::int AS "vectorReady",
        count(*) FILTER (WHERE status = 'active' AND has_salary)::int AS "salaryDisclosed",
        count(*) FILTER (WHERE source_portal IN ('manual', 'partner'))::int AS "manualOrPartner",
        count(*) FILTER (WHERE status = 'active' AND last_seen_at < now() - interval '14 days')::int AS "stale14d"
      FROM base
    ),
    gs AS (
      SELECT
        GROUPING(source_portal) AS g_portal,
        GROUPING(category_cluster) AS g_cluster,
        GROUPING(work_mode) AS g_mode,
        GROUPING(employment_type) AS g_type,
        GROUPING(experience_level) AS g_level,
        GROUPING(clean_city) AS g_city,
        source_portal,
        category_cluster,
        work_mode,
        employment_type,
        experience_level,
        clean_city,
        count(*)::int AS count
      FROM base
      WHERE status = 'active'
      GROUP BY GROUPING SETS (
        (source_portal),
        (category_cluster),
        (work_mode),
        (employment_type),
        (experience_level),
        (clean_city)
      )
    )
    SELECT
      t.*,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', source_portal, 'count', count) ORDER BY count DESC) FROM gs WHERE g_portal = 0), '[]'::jsonb) AS "byPortalJson",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', category_cluster, 'count', count) ORDER BY count DESC) FROM gs WHERE g_cluster = 0), '[]'::jsonb) AS "byClusterJson",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', work_mode, 'count', count) ORDER BY count DESC) FROM gs WHERE g_mode = 0), '[]'::jsonb) AS "byWorkModeJson",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', employment_type, 'count', count) ORDER BY count DESC) FROM gs WHERE g_type = 0), '[]'::jsonb) AS "byEmploymentTypeJson",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', experience_level, 'count', count) ORDER BY count DESC) FROM gs WHERE g_level = 0), '[]'::jsonb) AS "byExperienceLevelJson",
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('city', sub.clean_city, 'count', sub.count) ORDER BY sub.count DESC, sub.clean_city ASC)
        FROM (
          SELECT clean_city, count
          FROM gs
          WHERE g_city = 0 AND clean_city IS NOT NULL
          ORDER BY count DESC, clean_city ASC
          LIMIT 8
        ) sub
      ), '[]'::jsonb) AS "topCitiesJson"
    FROM totals t
  `;

  const creditsPromise = client<
    Array<{
      totalCirculatingCredits: number;
      totalLifetimeEarned: number;
      totalLifetimeSpent: number;
      activeStreaks3Plus: number;
      totalPaidOrders: number;
      totalRevenueIdr: number;
      revenue30dIdr: number;
      revenue7dIdr: number;
      ordersByStatusJson: unknown;
      ordersByPackageJson: unknown;
      paymentMethodsJson: unknown;
      missionClaimsJson: unknown;
      pendingMissionSubmissions: number;
      approvedMissionSubmissions: number;
      rejectedMissionSubmissions: number;
      referralsTotal: number;
      referralsRewarded: number;
      referralsPending: number;
      referralsRejected: number;
      txVolume30dJson: unknown;
    }>
  >`
    WITH wallet_agg AS (
      SELECT
        COALESCE(sum(balance), 0)::float8 AS "totalCirculatingCredits",
        COALESCE(sum(lifetime_earned), 0)::float8 AS "totalLifetimeEarned",
        COALESCE(sum(lifetime_spent), 0)::float8 AS "totalLifetimeSpent",
        count(*) FILTER (WHERE current_checkin_streak >= 3)::int AS "activeStreaks3Plus"
      FROM public.credit_wallets
    ),
    order_agg AS (
      SELECT
        count(*) FILTER (WHERE status = 'paid')::int AS "totalPaidOrders",
        COALESCE(sum(gross_amount_idr) FILTER (WHERE status = 'paid'), 0)::float8 AS "totalRevenueIdr",
        COALESCE(sum(gross_amount_idr) FILTER (WHERE status = 'paid' AND COALESCE(paid_at, created_at) >= now() - interval '30 days'), 0)::float8 AS "revenue30dIdr",
        COALESCE(sum(gross_amount_idr) FILTER (WHERE status = 'paid' AND COALESCE(paid_at, created_at) >= now() - interval '7 days'), 0)::float8 AS "revenue7dIdr"
      FROM public.credit_orders
    ),
    order_status_agg AS (
      SELECT status AS key, count(*)::int AS count
      FROM public.credit_orders
      GROUP BY 1 ORDER BY 2 DESC
    ),
    order_package_agg AS (
      SELECT
        package_key AS "packageKey",
        count(*) FILTER (WHERE status = 'paid')::int AS "paidCount",
        COALESCE(sum(gross_amount_idr) FILTER (WHERE status = 'paid'), 0)::float8 AS "revenueIdr"
      FROM public.credit_orders
      GROUP BY 1 ORDER BY "revenueIdr" DESC, "paidCount" DESC
    ),
    payment_method_agg AS (
      SELECT
        COALESCE(NULLIF(trim(payment_type), ''), 'lainnya') AS "paymentType",
        count(*)::int AS "count",
        COALESCE(sum(gross_amount_idr), 0)::float8 AS "revenueIdr"
      FROM public.credit_orders
      WHERE status = 'paid'
      GROUP BY 1 ORDER BY "count" DESC
    ),
    claims_agg AS (
      SELECT mission_key AS key, count(*)::int AS count
      FROM public.mission_claims
      GROUP BY 1 ORDER BY 2 DESC
    ),
    submissions_agg AS (
      SELECT
        count(*) FILTER (WHERE status = 'pending')::int AS "pendingMissionSubmissions",
        count(*) FILTER (WHERE status = 'approved')::int AS "approvedMissionSubmissions",
        count(*) FILTER (WHERE status = 'rejected')::int AS "rejectedMissionSubmissions"
      FROM public.mission_submissions
    ),
    referrals_agg AS (
      SELECT
        count(*)::int AS "referralsTotal",
        count(*) FILTER (WHERE status = 'rewarded')::int AS "referralsRewarded",
        count(*) FILTER (WHERE status = 'pending')::int AS "referralsPending",
        count(*) FILTER (WHERE status = 'rejected')::int AS "referralsRejected"
      FROM public.credit_referrals
    ),
    tx_30d_agg AS (
      SELECT
        tx_type AS "txType",
        count(*)::int AS "txCount",
        COALESCE(sum(amount), 0)::float8 AS "netCredits"
      FROM public.credit_transactions
      WHERE created_at >= now() - interval '30 days'
      GROUP BY 1 ORDER BY "txCount" DESC
    )
    SELECT
      w.*,
      o.*,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', os.key, 'count', os.count)) FROM order_status_agg os), '[]'::jsonb) AS "ordersByStatusJson",
      COALESCE((SELECT jsonb_agg(row_to_json(op)) FROM order_package_agg op), '[]'::jsonb) AS "ordersByPackageJson",
      COALESCE((SELECT jsonb_agg(row_to_json(pm)) FROM payment_method_agg pm), '[]'::jsonb) AS "paymentMethodsJson",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('key', mc.key, 'count', mc.count)) FROM claims_agg mc), '[]'::jsonb) AS "missionClaimsJson",
      s.*,
      r.*,
      COALESCE((SELECT jsonb_agg(row_to_json(tx)) FROM tx_30d_agg tx), '[]'::jsonb) AS "txVolume30dJson"
    FROM wallet_agg w, order_agg o, submissions_agg s, referrals_agg r
  `;

  const systemPromise = client<
    Array<{
      aiCalls24h: number;
      aiSuccess24h: number;
      aiCalls7d: number;
      aiAvgLatencyMs7d: number | null;
      aiP95LatencyMs7d: number | null;
      queryCacheActiveEntries: number;
      queryCacheTotalHits: number;
      activeRateLimitBuckets: number;
      totalFeedbackCount: number;
      avgUsability: number;
      avgUi: number;
      avgBusinessValue: number;
      recentScrapeRuns24hSuccess: number;
      recentScrapeRuns24hFailed: number;
      dbSizeBytes: number | string | null;
      cvStorageBytes: number | string | null;
      missionProofStorageBytes: number | string | null;
      gemini429_24h: number | string | null;
      geminiAuthErrors24h: number | string | null;
    }>
  >`
    WITH ai_agg AS (
      SELECT
        count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS "aiCalls24h",
        count(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND status = 'success')::int AS "aiSuccess24h",
        count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS "aiCalls7d",
        ROUND(AVG(latency_ms) FILTER (WHERE created_at >= now() - interval '7 days' AND latency_ms IS NOT NULL)::numeric)::float8 AS "aiAvgLatencyMs7d",
        ROUND((percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE created_at >= now() - interval '7 days' AND latency_ms IS NOT NULL))::numeric)::float8 AS "aiP95LatencyMs7d"
      FROM public.ai_usage_logs
    ),
    cache_agg AS (
      SELECT
        count(*) FILTER (WHERE expires_at > now())::int AS "queryCacheActiveEntries",
        COALESCE(sum(hit_count), 0)::float8 AS "queryCacheTotalHits"
      FROM public.query_embedding_cache
    ),
    rl_agg AS (
      SELECT count(*) FILTER (WHERE expires_at > now())::int AS "activeRateLimitBuckets"
      FROM public.rate_limit_buckets
    ),
    fb_agg AS (
      SELECT
        count(*)::int AS "totalFeedbackCount",
        COALESCE(ROUND(AVG(rating_usability)::numeric, 2)::float8, 0) AS "avgUsability",
        COALESCE(ROUND(AVG(rating_ui)::numeric, 2)::float8, 0) AS "avgUi",
        COALESCE(ROUND(AVG(rating_business_value)::numeric, 2)::float8, 0) AS "avgBusinessValue"
      FROM public.exhibition_feedback
    ),
    scrape_agg AS (
      SELECT
        count(*) FILTER (WHERE sr.started_at >= now() - interval '24 hours' AND sr.status IN ('success', 'partial'))::int AS "recentScrapeRuns24hSuccess",
        count(*) FILTER (
          WHERE sr.started_at >= now() - interval '24 hours'
            AND sr.status = 'failed'
            AND NOT EXISTS (
              SELECT 1
              FROM public.scrape_runs later
              WHERE later.source_portal = sr.source_portal
                AND later.started_at > sr.started_at
                AND later.status IN ('success', 'partial')
            )
        )::int AS "recentScrapeRuns24hFailed"
      FROM public.scrape_runs sr
    ),
    storage_cv_agg AS (
      SELECT COALESCE(sum(file_size_bytes) FILTER (WHERE storage_path IS NOT NULL), 0)::bigint AS "cvStorageBytes"
      FROM public.cv_profiles
    ),
    storage_mission_agg AS (
      SELECT COALESCE(sum(proof_size_bytes), 0)::bigint AS "missionProofStorageBytes"
      FROM public.mission_submissions
    ),
    gemini_agg AS (
      SELECT
        count(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND event_type IN ('429_daily', '429_rate'))::int AS "gemini429_24h",
        count(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND event_type = 'auth_error')::int AS "geminiAuthErrors24h"
      FROM public.gemini_key_events
    )
    SELECT
      a.*,
      c.*,
      r.*,
      f.*,
      s.*,
      sc.*,
      sm.*,
      g.*,
      pg_database_size(current_database())::bigint AS "dbSizeBytes"
    FROM ai_agg a, cache_agg c, rl_agg r, fb_agg f, scrape_agg s, storage_cv_agg sc, storage_mission_agg sm, gemini_agg g
  `;

  const dailySeriesPromise = client<
    Array<{
      date: string;
      newUsers: number;
      cvReviews: number;
      aiCalls: number;
      savedApps: number;
      paidOrders: number;
      revenueIdr: number;
    }>
  >`
    WITH days AS (
      SELECT generate_series(
        ((now() AT TIME ZONE 'Asia/Jakarta')::date - (${safeRangeDays}::int - 1))::timestamp,
        ((now() AT TIME ZONE 'Asia/Jakarta')::date)::timestamp,
        interval '1 day'
      )::date AS day_wib
    ),
    u AS (
      SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date AS d, count(*)::int AS cnt
      FROM public.profiles
      WHERE created_at >= now() - (${safeRangeDays}::int + 2) * interval '1 day'
      GROUP BY 1
    ),
    cv AS (
      SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date AS d, count(*)::int AS cnt
      FROM public.cv_profiles
      WHERE created_at >= now() - (${safeRangeDays}::int + 2) * interval '1 day'
      GROUP BY 1
    ),
    ai AS (
      SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date AS d, count(*)::int AS cnt
      FROM public.ai_usage_logs
      WHERE created_at >= now() - (${safeRangeDays}::int + 2) * interval '1 day'
      GROUP BY 1
    ),
    sa AS (
      SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date AS d, count(*)::int AS cnt
      FROM public.saved_applications
      WHERE created_at >= now() - (${safeRangeDays}::int + 2) * interval '1 day'
      GROUP BY 1
    ),
    ord AS (
      SELECT
        (COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta')::date AS d,
        count(*)::int AS cnt,
        COALESCE(sum(gross_amount_idr), 0)::float8 AS rev
      FROM public.credit_orders
      WHERE status = 'paid'
        AND COALESCE(paid_at, created_at) >= now() - (${safeRangeDays}::int + 2) * interval '1 day'
      GROUP BY 1
    )
    SELECT
      to_char(days.day_wib, 'YYYY-MM-DD') AS "date",
      COALESCE(u.cnt, 0)::int AS "newUsers",
      COALESCE(cv.cnt, 0)::int AS "cvReviews",
      COALESCE(ai.cnt, 0)::int AS "aiCalls",
      COALESCE(sa.cnt, 0)::int AS "savedApps",
      COALESCE(ord.cnt, 0)::int AS "paidOrders",
      COALESCE(ord.rev, 0)::float8 AS "revenueIdr"
    FROM days
    LEFT JOIN u ON u.d = days.day_wib
    LEFT JOIN cv ON cv.d = days.day_wib
    LEFT JOIN ai ON ai.d = days.day_wib
    LEFT JOIN sa ON sa.d = days.day_wib
    LEFT JOIN ord ON ord.d = days.day_wib
    ORDER BY days.day_wib ASC
  `;

  const [usersFunnelRows, jobsRows, creditsRows, systemRows, dailySeriesRows] = await Promise.all([
    usersFunnelPromise,
    jobsPromise,
    creditsPromise,
    systemPromise,
    dailySeriesPromise,
  ]);

  const uf = usersFunnelRows[0];
  const jb = jobsRows[0];
  const cr = creditsRows[0];
  const sy = systemRows[0];

  const aiCalls24h = toNonNegInt(sy?.aiCalls24h);
  const aiSuccess24h = toNonNegInt(sy?.aiSuccess24h);
  const aiSuccessRate24h =
    aiCalls24h > 0 ? toRoundDecimal((aiSuccess24h / aiCalls24h) * 100, 1) : 100;

  return {
    generatedAt: new Date().toISOString(),
    rangeDays: safeRangeDays,
    users: {
      total: toNonNegInt(uf?.totalUsers),
      verified: toNonNegInt(uf?.verifiedUsers),
      unverified: toNonNegInt(uf?.unverifiedUsers),
      admins: toNonNegInt(uf?.adminUsers),
      new24h: toNonNegInt(uf?.new24h),
      new7d: toNonNegInt(uf?.new7d),
      new30d: toNonNegInt(uf?.new30d),
      withPreferences: toNonNegInt(uf?.withPreferences),
      withCv: toNonNegInt(uf?.withCv),
      withUnlockedCv: toNonNegInt(uf?.withUnlockedCv),
      withSavedApp: toNonNegInt(uf?.withSavedApp),
    },
    jobs: {
      total: toNonNegInt(jb?.total),
      active: toNonNegInt(jb?.active),
      archived: toNonNegInt(jb?.archived),
      featured: toNonNegInt(jb?.featured),
      vectorReady: toNonNegInt(jb?.vectorReady),
      salaryDisclosed: toNonNegInt(jb?.salaryDisclosed),
      manualOrPartner: toNonNegInt(jb?.manualOrPartner),
      stale14d: toNonNegInt(jb?.stale14d),
      byPortal: parseJsonArraySafe<CountBucketDto>(jb?.byPortalJson).map((item) => ({
        key: String(item.key ?? ""),
        count: toNonNegInt(item.count),
      })),
      byCluster: parseJsonArraySafe<CountBucketDto<CategoryCluster>>(jb?.byClusterJson).map(
        (item) => ({
          key: item.key,
          count: toNonNegInt(item.count),
        }),
      ),
      byWorkMode: parseJsonArraySafe<CountBucketDto<WorkMode>>(jb?.byWorkModeJson).map((item) => ({
        key: item.key,
        count: toNonNegInt(item.count),
      })),
      byEmploymentType: parseJsonArraySafe<CountBucketDto<EmploymentType>>(
        jb?.byEmploymentTypeJson,
      ).map((item) => ({
        key: item.key,
        count: toNonNegInt(item.count),
      })),
      byExperienceLevel: parseJsonArraySafe<CountBucketDto<ExperienceLevel>>(
        jb?.byExperienceLevelJson,
      ).map((item) => ({
        key: item.key,
        count: toNonNegInt(item.count),
      })),
      topCities: parseJsonArraySafe<{ city: string; count: number }>(jb?.topCitiesJson).map(
        (item) => ({
          city: String(item.city ?? ""),
          count: toNonNegInt(item.count),
        }),
      ),
    },
    productFunnel: {
      totalCvProfiles: toNonNegInt(uf?.totalCvProfiles),
      avgCvScore: toRoundDecimal(uf?.avgCvScore, 1),
      readinessDistribution: parseJsonArraySafe<{ label: string; count: number }>(
        uf?.readinessJson,
      ).map((item) => ({
        label: String(item.label ?? ""),
        count: toNonNegInt(item.count),
      })),
      shareChannels: parseJsonArraySafe<CountBucketDto<ShareChannel>>(uf?.shareChannelsJson).map(
        (item) => ({
          key: item.key,
          count: toNonNegInt(item.count),
        }),
      ),
      totalMatchReviews: toNonNegInt(uf?.totalMatchReviews),
      deepAdviceCount: toNonNegInt(uf?.deepAdviceCount),
      avgMatchScore: toRoundDecimal(uf?.avgMatchScore, 1),
      totalCoverLetters: toNonNegInt(uf?.totalCoverLetters),
      coverLettersByTone: parseJsonArraySafe<CountBucketDto<CoverLetterTone>>(uf?.tonesJson).map(
        (item) => ({
          key: item.key,
          count: toNonNegInt(item.count),
        }),
      ),
      coverLettersByLanguage: parseJsonArraySafe<CountBucketDto<CoverLetterLanguage>>(
        uf?.languagesJson,
      ).map((item) => ({
        key: item.key,
        count: toNonNegInt(item.count),
      })),
      trackerTotal: toNonNegInt(uf?.trackerTotal),
      trackerByStatus: parseJsonArraySafe<CountBucketDto<ApplicationStatus>>(
        uf?.trackerStatusJson,
      ).map((item) => ({
        key: item.key,
        count: toNonNegInt(item.count),
      })),
      topSavedJobs: parseJsonArraySafe<TopSavedJobStatDto>(uf?.topSavedJobsJson).map((item) => ({
        jobId: String(item.jobId ?? ""),
        title: String(item.title ?? ""),
        companyName: String(item.companyName ?? ""),
        sourcePortal: String(item.sourcePortal ?? ""),
        savedCount: toNonNegInt(item.savedCount),
        appliedOrFurtherCount: toNonNegInt(item.appliedOrFurtherCount),
      })),
    },
    creditsAndRevenue: {
      totalCirculatingCredits: toNonNegInt(cr?.totalCirculatingCredits),
      totalLifetimeEarned: toNonNegInt(cr?.totalLifetimeEarned),
      totalLifetimeSpent: toNonNegInt(cr?.totalLifetimeSpent),
      activeStreaks3Plus: toNonNegInt(cr?.activeStreaks3Plus),
      totalPaidOrders: toNonNegInt(cr?.totalPaidOrders),
      totalRevenueIdr: toNonNegInt(cr?.totalRevenueIdr),
      revenue30dIdr: toNonNegInt(cr?.revenue30dIdr),
      revenue7dIdr: toNonNegInt(cr?.revenue7dIdr),
      ordersByStatus: parseJsonArraySafe<CountBucketDto>(cr?.ordersByStatusJson).map((item) => ({
        key: String(item.key ?? ""),
        count: toNonNegInt(item.count),
      })),
      ordersByPackage: parseJsonArraySafe<OrderPackageStatDto>(cr?.ordersByPackageJson).map(
        (item) => ({
          packageKey: String(item.packageKey ?? ""),
          paidCount: toNonNegInt(item.paidCount),
          revenueIdr: toNonNegInt(item.revenueIdr),
        }),
      ),
      paymentMethods: parseJsonArraySafe<{
        paymentType: string;
        count: number;
        revenueIdr: number;
      }>(cr?.paymentMethodsJson).map((item) => ({
        paymentType: String(item.paymentType ?? ""),
        count: toNonNegInt(item.count),
        revenueIdr: toNonNegInt(item.revenueIdr),
      })),
      missionClaimsByKey: parseJsonArraySafe<CountBucketDto>(cr?.missionClaimsJson).map((item) => ({
        key: String(item.key ?? ""),
        count: toNonNegInt(item.count),
      })),
      pendingMissionSubmissions: toNonNegInt(cr?.pendingMissionSubmissions),
      approvedMissionSubmissions: toNonNegInt(cr?.approvedMissionSubmissions),
      rejectedMissionSubmissions: toNonNegInt(cr?.rejectedMissionSubmissions),
      referralsTotal: toNonNegInt(cr?.referralsTotal),
      referralsRewarded: toNonNegInt(cr?.referralsRewarded),
      referralsPending: toNonNegInt(cr?.referralsPending),
      referralsRejected: toNonNegInt(cr?.referralsRejected),
      txVolume30dByType: parseJsonArraySafe<CreditTxVolumeStatDto>(cr?.txVolume30dJson).map(
        (item) => ({
          txType: String(item.txType ?? ""),
          txCount: toNonNegInt(item.txCount),
          netCredits: toSafeInt(item.netCredits),
        }),
      ),
    },
    systemAndFeedback: {
      aiCalls24h,
      aiSuccessRate24h,
      aiCalls7d: toNonNegInt(sy?.aiCalls7d),
      aiAvgLatencyMs7d:
        sy?.aiAvgLatencyMs7d !== null && sy?.aiAvgLatencyMs7d !== undefined
          ? toNonNegInt(sy.aiAvgLatencyMs7d)
          : null,
      aiP95LatencyMs7d:
        sy?.aiP95LatencyMs7d !== null && sy?.aiP95LatencyMs7d !== undefined
          ? toNonNegInt(sy.aiP95LatencyMs7d)
          : null,
      queryCacheActiveEntries: toNonNegInt(sy?.queryCacheActiveEntries),
      queryCacheTotalHits: toNonNegInt(sy?.queryCacheTotalHits),
      activeRateLimitBuckets: toNonNegInt(sy?.activeRateLimitBuckets),
      totalFeedbackCount: toNonNegInt(sy?.totalFeedbackCount),
      avgUsability: toRoundDecimal(sy?.avgUsability, 2),
      avgUi: toRoundDecimal(sy?.avgUi, 2),
      avgBusinessValue: toRoundDecimal(sy?.avgBusinessValue, 2),
      recentScrapeRuns24hSuccess: toNonNegInt(sy?.recentScrapeRuns24hSuccess),
      recentScrapeRuns24hFailed: toNonNegInt(sy?.recentScrapeRuns24hFailed),
      dbSizeBytes:
        sy?.dbSizeBytes !== null && sy?.dbSizeBytes !== undefined
          ? toNonNegInt(sy.dbSizeBytes)
          : null,
      storageTrackedBytes:
        toNonNegInt(sy?.cvStorageBytes) + toNonNegInt(sy?.missionProofStorageBytes),
      cvStorageBytes: toNonNegInt(sy?.cvStorageBytes),
      missionProofStorageBytes: toNonNegInt(sy?.missionProofStorageBytes),
      gemini429_24h: toNonNegInt(sy?.gemini429_24h),
      geminiAuthErrors24h: toNonNegInt(sy?.geminiAuthErrors24h),
    },
    dailySeries: dailySeriesRows.map((row) => ({
      date: String(row.date ?? ""),
      newUsers: toNonNegInt(row.newUsers),
      cvReviews: toNonNegInt(row.cvReviews),
      aiCalls: toNonNegInt(row.aiCalls),
      savedApps: toNonNegInt(row.savedApps),
      paidOrders: toNonNegInt(row.paidOrders),
      revenueIdr: toNonNegInt(row.revenueIdr),
    })),
  };
}
