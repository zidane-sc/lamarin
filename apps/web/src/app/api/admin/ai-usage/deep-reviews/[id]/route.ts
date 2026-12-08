import {
  getAdminDeepMatchDetail,
  isValidUuid,
  recordAdminAuditLog,
  resetAdminDeepMatchAdvice,
} from "@lamarin/db";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID ulasan kecocokan tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "deep-reviews", "detail", auth.user.userId].join(
          ":",
        ),
        limit: 90,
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
      "Terlalu banyak permintaan detail Deep Review.",
      requestId,
    );
  }

  try {
    const detail = await timing.measure("db.admin.deepReviews.detail", () =>
      getAdminDeepMatchDetail(id),
    );
    if (!detail) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Data hasil AI Deep Review tidak ditemukan.",
        requestId,
        timing,
      });
    }

    return apiSuccess(
      { detail },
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
      message: "Gagal memuat detail AI Deep Review.",
      requestId,
      timing,
    });
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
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

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID ulasan kecocokan tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "deep-reviews", "delete", auth.user.userId].join(
          ":",
        ),
        limit: 40,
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
    return rateLimitExceededResponse(rl, "Terlalu banyak permintaan reset Deep Review.", requestId);
  }

  try {
    const detail = await timing.measure("db.admin.deepReviews.lookup", () =>
      getAdminDeepMatchDetail(id),
    );
    if (!detail) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Data hasil AI Deep Review tidak ditemukan.",
        requestId,
        timing,
      });
    }

    const res = await timing.measure("db.admin.deepReviews.resetSingle", () =>
      resetAdminDeepMatchAdvice({ reviewId: id }),
    );

    await recordAdminAuditLog({
      adminUserId: auth.user.userId,
      adminEmail: auth.user.email,
      action: "ai.deep_match_reset",
      targetType: "job_match_review",
      targetId: id,
      targetLabel: `${detail.jobTitle} (${detail.userEmail})`,
      summary: `Mereset cache Saran Taktis AI untuk ${detail.userEmail} pada lowongan "${detail.jobTitle}"`,
      metadataJson: {
        jobId: detail.jobId,
        cvProfileId: detail.cvProfileId,
        affectedCount: res.affectedCount,
      },
    }).catch(() => undefined);

    return apiSuccess(
      { reset: true, id, affectedCount: res.affectedCount },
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
      message: "Gagal mereset cache Saran Taktis AI.",
      requestId,
      timing,
    });
  }
}
