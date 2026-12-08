import {
  listAdminDeepMatchReviews,
  recordAdminAuditLog,
  resetAdminDeepMatchAdvice,
} from "@lamarin/db";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const ADMIN_DEEP_REVIEWS_RATE_LIMIT = 90 as const;
const ADMIN_DEEP_REVIEWS_WINDOW_SECONDS = 60 as const;

const bulkResetSchema = z
  .object({
    action: z.enum(["reset_by_job", "reset_all_advice"]),
    jobId: z.string().uuid().optional(),
  })
  .strict()
  .refine((val) => val.action === "reset_all_advice" || Boolean(val.jobId), {
    message: "jobId UUID wajib diisi untuk reset_by_job.",
  });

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
        bucketKey: ["api", "admin", "ai-usage", "deep-reviews", "get", auth.user.userId].join(":"),
        limit: ADMIN_DEEP_REVIEWS_RATE_LIMIT,
        windowSeconds: ADMIN_DEEP_REVIEWS_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan daftar Deep Review.",
      requestId,
    );
  }

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const onlyWithAdvice = url.searchParams.get("onlyWithAdvice") !== "false";
  const pageRaw = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
  const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "25", 10);

  try {
    const result = await timing.measure("db.admin.deepReviews.list", () =>
      listAdminDeepMatchReviews({
        q: q.length > 0 ? q.slice(0, 120) : null,
        onlyWithAdvice,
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
      message: "Gagal memuat daftar hasil AI Deep Review.",
      requestId,
      timing,
    });
  }
}

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "deep-reviews", "post", auth.user.userId].join(":"),
        limit: 30,
        windowSeconds: 60,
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
      "Terlalu banyak permintaan reset cache Deep Review.",
      requestId,
    );
  }

  const parsed = await parseJsonBody(req, bulkResetSchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const res = await timing.measure("db.admin.deepReviews.bulkReset", () =>
      parsed.data.action === "reset_by_job"
        ? resetAdminDeepMatchAdvice({ jobId: parsed.data.jobId })
        : resetAdminDeepMatchAdvice({ resetAllWithAdvice: true }),
    );

    await recordAdminAuditLog({
      adminUserId: auth.user.userId,
      adminEmail: auth.user.email,
      action: "ai.deep_match_reset",
      targetType: "job_match_review",
      targetId: parsed.data.jobId ?? "all",
      targetLabel: res.targetLabel,
      summary: `Reset ${res.affectedCount} cache Saran Taktis AI (${res.scope})`,
      metadataJson: {
        scope: res.scope,
        affectedCount: res.affectedCount,
        jobId: parsed.data.jobId ?? null,
      },
    }).catch(() => undefined);

    return apiSuccess(res, {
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
      message: "Gagal mereset cache Saran Taktis AI.",
      requestId,
      timing,
    });
  }
}
