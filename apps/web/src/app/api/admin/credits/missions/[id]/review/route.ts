import { isValidUuid, recordAdminAuditLog, reviewMissionSubmissionByAdmin } from "@lamarin/db";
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

const ADMIN_REVIEW_RATE_LIMIT = 60 as const;
const ADMIN_REVIEW_WINDOW_SECONDS = 60 as const;

const reviewSubmissionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    rejectionReason: z.string().trim().max(300).optional().nullable(),
  })
  .strict();

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(req: Request, context: RouteContext) {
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
      message: "ID pengajuan tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:credits:review:${auth.user.userId}`,
        limit: ADMIN_REVIEW_RATE_LIMIT,
        windowSeconds: ADMIN_REVIEW_WINDOW_SECONDS,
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
      "Terlalu banyak aksi verifikasi dalam waktu singkat. Tunggu sebentar.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, reviewSubmissionSchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  try {
    const result = await timing.measure("db.admin.reviewSubmission", () =>
      reviewMissionSubmissionByAdmin({
        submissionId: id,
        adminUserId: auth.user.userId,
        decision: bodyResult.data.decision,
        rejectionReason: bodyResult.data.rejectionReason ?? null,
      }),
    );

    if (!result.ok) {
      const status =
        result.reason === "NOT_FOUND" ? 404 : result.reason === "ALREADY_REVIEWED" ? 409 : 400;
      const code =
        result.reason === "NOT_FOUND"
          ? "NOT_FOUND"
          : result.reason === "ALREADY_REVIEWED"
            ? "CONFLICT"
            : "VALIDATION_ERROR";
      return apiError({
        code,
        status,
        message: result.message,
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      });
    }

    try {
      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: bodyResult.data.decision === "approve" ? "mission.approve" : "mission.reject",
        targetType: "mission_submission",
        targetId: result.submission.id,
        targetLabel: `${result.submission.userEmail} (${result.submission.missionKey})`,
        summary:
          bodyResult.data.decision === "approve"
            ? `Menyetujui misi ${result.submission.missionKey} untuk ${result.submission.userEmail} (+${result.submission.creditsAwarded} kredit).`
            : `Menolak bukti misi ${result.submission.missionKey} milik ${result.submission.userEmail}${bodyResult.data.rejectionReason ? `: ${bodyResult.data.rejectionReason}` : "."}`,
        metadataJson: {
          decision: bodyResult.data.decision,
          missionKey: result.submission.missionKey,
          creditsAwarded: result.submission.creditsAwarded,
          rejectionReason: bodyResult.data.rejectionReason ?? null,
        },
      });
    } catch {
      // Best-effort audit logging
    }

    return apiSuccess(
      {
        submission: result.submission,
        walletBalance: result.walletBalance,
      },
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
      message: "Gagal memproses keputusan verifikasi bukti misi.",
      requestId,
      timing,
    });
  }
}
