import {
  type AdminAnalyticsDashboardDto,
  type AnalyticsRangeDays,
  getAdminAnalyticsDashboard,
} from "@lamarin/db";

export const ADMIN_ANALYTICS_CACHE_TAG = "admin-analytics";
export const ADMIN_ANALYTICS_REVALIDATE_SECONDS = 30;

type CachedAnalyticsRunner = (rangeDays: AnalyticsRangeDays) => Promise<AdminAnalyticsDashboardDto>;
let cachedAnalyticsRunner: CachedAnalyticsRunner | undefined;

async function getDataCachedAdminAnalytics(
  rangeDays: AnalyticsRangeDays,
): Promise<AdminAnalyticsDashboardDto> {
  if (!cachedAnalyticsRunner) {
    try {
      const nextCache = await import("next/cache");
      if (typeof nextCache.unstable_cache === "function") {
        cachedAnalyticsRunner = nextCache.unstable_cache(
          async (days: AnalyticsRangeDays) => getAdminAnalyticsDashboard(days),
          ["lamarin-admin-analytics-v1"],
          {
            tags: [ADMIN_ANALYTICS_CACHE_TAG],
            revalidate: ADMIN_ANALYTICS_REVALIDATE_SECONDS,
          },
        );
      }
    } catch {
      // Partial test mocks of next/cache fall through to direct DB query.
    }
    if (!cachedAnalyticsRunner) {
      cachedAnalyticsRunner = async (days: AnalyticsRangeDays) => getAdminAnalyticsDashboard(days);
    }
  }
  return cachedAnalyticsRunner(rangeDays);
}

/**
 * Serves short-lived cached aggregate admin analytics (30s) so SSR page renders
 * avoid re-running heavy multi-CTE database scans on every tab navigation.
 * Explicit refreshes pass `?fresh=1` on `/api/admin/analytics` to bypass this cache.
 */
export async function getCachedAdminAnalyticsDashboard(
  rangeDays: AnalyticsRangeDays,
): Promise<AdminAnalyticsDashboardDto> {
  try {
    return await getDataCachedAdminAnalytics(rangeDays);
  } catch (err) {
    if (err instanceof Error && err.message.includes("incrementalCache")) {
      return getAdminAnalyticsDashboard(rangeDays);
    }
    throw err;
  }
}
