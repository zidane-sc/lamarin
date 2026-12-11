import { type AnalyticsRangeDays, getAdminAnalyticsDashboard } from "@lamarin/db";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import {
  ADMIN_ANALYTICS_CACHE_TAG,
  getCachedAdminAnalyticsDashboard,
} from "@/lib/admin/analytics-cache";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ADMIN_ANALYTICS_RATE_LIMIT = 60 as const;
const ADMIN_ANALYTICS_WINDOW_SECONDS = 60 as const;

const analyticsQuerySchema = z
  .object({
    days: z.enum(["7", "30"]).default("30"),
    fresh: z.enum(["0", "1", "true", "false"]).optional(),
  })
  .strict();

export async function GET(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:analytics:get:${auth.user.userId}`,
        limit: ADMIN_ANALYTICS_RATE_LIMIT,
        windowSeconds: ADMIN_ANALYTICS_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan admin sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak permintaan analitik admin. Tunggu sebentar.",
      requestId,
    );
  }

  let searchParams: URLSearchParams;
  try {
    searchParams = new URL(req.url).searchParams;
  } catch {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "URL permintaan tidak valid.",
      requestId,
      timing,
    });
  }

  const parsed = analyticsQuerySchema.safeParse({
    days: searchParams.get("days") ?? undefined,
    fresh: searchParams.get("fresh") ?? undefined,
  });
  if (!parsed.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter rentang hari harus 7 atau 30.",
      requestId,
      timing,
    });
  }

  const rangeDays: AnalyticsRangeDays = parsed.data.days === "7" ? 7 : 30;
  const forceFresh = parsed.data.fresh === "1" || parsed.data.fresh === "true";

  try {
    const dashboard = await timing.measure("db_analytics", async () => {
      if (forceFresh) {
        try {
          revalidateTag(ADMIN_ANALYTICS_CACHE_TAG, { expire: 0 });
        } catch {
          // Ignore outside Next incremental cache context (e.g. unit tests)
        }
        return getAdminAnalyticsDashboard(rangeDays);
      }
      return getCachedAdminAnalyticsDashboard(rangeDays);
    });
    return apiSuccess(
      { analytics: dashboard },
      {
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat data analitik platform LamarIn.",
      requestId,
      timing,
    });
  }
}
