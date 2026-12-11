import { type AiActionType, type AiUsageStatus, listAdminAiUsageLogs } from "@lamarin/db";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ADMIN_AI_LOGS_RATE_LIMIT = 90 as const;
const ADMIN_AI_LOGS_WINDOW_SECONDS = 60 as const;

function parseActionTypeFilter(raw: string | null): "all" | AiActionType {
  if (raw === "cv_review" || raw === "cv_builder" || raw === "deep_match" || raw === "nl_search") {
    return raw;
  }
  return "all";
}

function parseStatusFilter(raw: string | null): "all" | AiUsageStatus {
  if (raw === "success" || raw === "fallback" || raw === "rate_limited" || raw === "error") {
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
        bucketKey: ["api", "admin", "ai-usage", "logs", "get", auth.user.userId].join(":"),
        limit: ADMIN_AI_LOGS_RATE_LIMIT,
        windowSeconds: ADMIN_AI_LOGS_WINDOW_SECONDS,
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
    return rateLimitExceededResponse(rl, "Terlalu banyak permintaan log AI.", requestId);
  }

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const actionType = parseActionTypeFilter(url.searchParams.get("actionType"));
  const status = parseStatusFilter(url.searchParams.get("status"));
  const pageRaw = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
  const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "30", 10);

  try {
    const result = await timing.measure("db.admin.aiLogs.list", () =>
      listAdminAiUsageLogs({
        q: q.length > 0 ? q.slice(0, 120) : null,
        actionType,
        status,
        page: Number.isFinite(pageRaw) ? pageRaw : 1,
        limit: Number.isFinite(limitRaw) ? limitRaw : 30,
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
      message: "Gagal memuat daftar log eksekusi AI.",
      requestId,
      timing,
    });
  }
}
