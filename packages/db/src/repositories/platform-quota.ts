import { getPgClient } from "../client";

export const SUPABASE_FREE_DB_BYTES = 500 * 1024 * 1024;
export const SUPABASE_FREE_STORAGE_BYTES = 1024 * 1024 * 1024;
export const BREVO_FREE_DAILY_EMAIL_LIMIT = 300;
export const PLATFORM_QUOTA_WARNING_RATIO = 0.8;
export const PLATFORM_QUOTA_CRITICAL_RATIO = 0.92;

export interface PlatformQuotaSnapshot {
  dbSizeBytes: number | null;
  dbLimitBytes: number;
  storageTrackedBytes: number;
  cvStorageBytes: number;
  missionProofStorageBytes: number;
  storageLimitBytes: number;
  gemini429_24h: number;
  geminiAuthErrors24h: number;
  newSignups24h: number;
  brevoDailyLimitEstimate: number;
  activeJobs: number;
}

function toNonNegInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return 0;
  }
  return Math.trunc(num);
}

function toNullableNonNegInt(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return Math.trunc(num);
}

/**
 * Reads a single-query snapshot of internal platform quota usage:
 * Supabase PostgreSQL DB size, tracked Storage bucket object sizes,
 * 24h Gemini 429/auth events, and 24h signup count (Brevo daily email proxy).
 */
export async function getPlatformQuotaSnapshot(
  mode: "pooler" | "direct" = "pooler",
): Promise<PlatformQuotaSnapshot | null> {
  try {
    const client = getPgClient(mode);
    const rows = await client<
      Array<{
        dbSizeBytes: string | number | null;
        cvStorageBytes: string | number | null;
        missionProofStorageBytes: string | number | null;
        gemini429_24h: string | number | null;
        geminiAuthErrors24h: string | number | null;
        newSignups24h: string | number | null;
        activeJobs: string | number | null;
      }>
    >`
      SELECT
        pg_database_size(current_database())::bigint AS "dbSizeBytes",
        (
          SELECT COALESCE(sum(file_size_bytes) FILTER (WHERE storage_path IS NOT NULL), 0)::bigint
          FROM public.cv_profiles
        ) AS "cvStorageBytes",
        (
          SELECT COALESCE(sum(proof_size_bytes), 0)::bigint
          FROM public.mission_submissions
        ) AS "missionProofStorageBytes",
        (
          SELECT count(*) FILTER (
            WHERE created_at >= now() - interval '24 hours'
              AND event_type IN ('429_daily', '429_rate')
          )::int
          FROM public.gemini_key_events
        ) AS "gemini429_24h",
        (
          SELECT count(*) FILTER (
            WHERE created_at >= now() - interval '24 hours'
              AND event_type = 'auth_error'
          )::int
          FROM public.gemini_key_events
        ) AS "geminiAuthErrors24h",
        (
          SELECT count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int
          FROM public.profiles
        ) AS "newSignups24h",
        (
          SELECT count(*) FILTER (WHERE status = 'active')::int
          FROM public.jobs
        ) AS "activeJobs"
    `;

    const row = rows[0];
    if (!row) {
      return null;
    }

    const cvStorageBytes = toNonNegInt(row.cvStorageBytes);
    const missionProofStorageBytes = toNonNegInt(row.missionProofStorageBytes);

    return {
      dbSizeBytes: toNullableNonNegInt(row.dbSizeBytes),
      dbLimitBytes: SUPABASE_FREE_DB_BYTES,
      storageTrackedBytes: cvStorageBytes + missionProofStorageBytes,
      cvStorageBytes,
      missionProofStorageBytes,
      storageLimitBytes: SUPABASE_FREE_STORAGE_BYTES,
      gemini429_24h: toNonNegInt(row.gemini429_24h),
      geminiAuthErrors24h: toNonNegInt(row.geminiAuthErrors24h),
      newSignups24h: toNonNegInt(row.newSignups24h),
      brevoDailyLimitEstimate: BREVO_FREE_DAILY_EMAIL_LIMIT,
      activeJobs: toNonNegInt(row.activeJobs),
    };
  } catch (error) {
    if (!process.env.VITEST && process.env.NODE_ENV !== "test") {
      const msg = error instanceof Error ? error.message : String(error);
      console.warn("[platform-quota] failed to read snapshot:", msg.slice(0, 200));
    }
    return null;
  }
}
