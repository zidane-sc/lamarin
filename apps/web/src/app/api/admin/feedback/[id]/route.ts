import { deleteAdminFeedbackById, isValidUuid, recordAdminAuditLog } from "@lamarin/db";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const ADMIN_FEEDBACK_DELETE_RATE_LIMIT = 40 as const;
const ADMIN_FEEDBACK_DELETE_WINDOW_SECONDS = 60 as const;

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
      message: "ID masukan tidak valid.",
      requestId,
      timing,
    });
  }

  const rateLimitBucketKey = ["api", "admin", "feedback", "remove", auth.user.userId].join(":");
  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: rateLimitBucketKey,
        limit: ADMIN_FEEDBACK_DELETE_RATE_LIMIT,
        windowSeconds: ADMIN_FEEDBACK_DELETE_WINDOW_SECONDS,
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
      "Terlalu banyak aksi penghapusan masukan. Tunggu sebentar.",
      requestId,
    );
  }

  try {
    const deleted = await timing.measure("db_delete_feedback", () => deleteAdminFeedbackById(id));
    if (!deleted) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Masukan pameran tidak ditemukan.",
        requestId,
        timing,
      });
    }

    try {
      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "feedback.delete",
        targetType: "feedback",
        targetId: deleted.id,
        targetLabel: `${deleted.visitorName} (${deleted.visitorRole})`,
        summary: `Menghapus masukan pameran dari ${deleted.visitorName} (${deleted.visitorRole}).`,
        metadataJson: {
          visitorName: deleted.visitorName,
          visitorRole: deleted.visitorRole,
        },
      });
    } catch {
      // Best-effort audit logging
    }

    return apiSuccess(
      { deletedId: deleted.id },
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
      message: "Gagal menghapus masukan pameran.",
      requestId,
      timing,
    });
  }
}
