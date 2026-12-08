import { type CvReviewResult, listAdminCvReviews } from "@lamarin/db";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ADMIN_CV_REVIEWS_RATE_LIMIT = 90 as const;
const ADMIN_CV_REVIEWS_WINDOW_SECONDS = 60 as const;

function parseReadinessFilter(raw: string | null): "all" | CvReviewResult["readiness_label"] {
  if (raw === "Siap Melamar" || raw === "Perlu Poles" || raw === "Butuh Perbaikan") {
    return raw;
  }
  return "all";
}

function parseShareStatusFilter(raw: string | null): "all" | "unlocked" | "locked" {
  if (raw === "unlocked" || raw === "locked") {
    return raw;
  }
  return "all";
}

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
        bucketKey: ["api", "admin", "ai-usage", "cv-reviews", "get", auth.user.userId].join(":"),
        limit: ADMIN_CV_REVIEWS_RATE_LIMIT,
        windowSeconds: ADMIN_CV_REVIEWS_WINDOW_SECONDS,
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
    return rateLimitExceededResponse(rl, "Terlalu banyak permintaan daftar CV Review.", requestId);
  }

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const readiness = parseReadinessFilter(url.searchParams.get("readiness"));
  const shareStatus = parseShareStatusFilter(url.searchParams.get("shareStatus"));
  const activeOnly = url.searchParams.get("activeOnly") === "true";
  const pageRaw = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
  const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "25", 10);

  try {
    const result = await timing.measure("db.admin.cvReviews.list", () =>
      listAdminCvReviews({
        q: q.length > 0 ? q.slice(0, 120) : null,
        readiness,
        shareStatus,
        activeOnly,
        page: Number.isFinite(pageRaw) ? pageRaw : 1,
        limit: Number.isFinite(limitRaw) ? limitRaw : 25,
      }),
    );

    return apiSuccess(result, {
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat daftar hasil AI CV Review.",
      requestId,
      timing,
    });
  }
}
