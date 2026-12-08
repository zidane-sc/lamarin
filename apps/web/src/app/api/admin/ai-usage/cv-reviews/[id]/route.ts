import { buildCvEmbeddingText, embedSingleText } from "@lamarin/ai";
import {
  DEFAULT_EMBEDDING_MODEL,
  deleteAdminCvProfile,
  getAdminCvForReembed,
  getAdminCvReviewDetail,
  isValidUuid,
  recordAdminAuditLog,
  unlockAdminCvShare,
  updateAdminCvEmbedding,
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
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const ADMIN_CV_ACTION_RATE_LIMIT = 40 as const;
const ADMIN_CV_ACTION_WINDOW_SECONDS = 60 as const;

const cvReviewPatchSchema = z
  .object({
    action: z.enum(["reembed", "unlock_share"]),
  })
  .strict();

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
      message: "ID CV tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "cv-reviews", "detail", auth.user.userId].join(":"),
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
    return rateLimitExceededResponse(rl, "Terlalu banyak permintaan detail CV.", requestId);
  }

  try {
    const detail = await timing.measure("db.admin.cvReviews.detail", () =>
      getAdminCvReviewDetail(id),
    );
    if (!detail) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Data CV Review tidak ditemukan.",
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
      message: "Gagal memuat detail AI CV Review.",
      requestId,
      timing,
    });
  }
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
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
      message: "ID CV tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "cv-reviews", "mutate", auth.user.userId].join(":"),
        limit: ADMIN_CV_ACTION_RATE_LIMIT,
        windowSeconds: ADMIN_CV_ACTION_WINDOW_SECONDS,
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
    return rateLimitExceededResponse(rl, "Terlalu banyak aksi CV Review admin.", requestId);
  }

  const parsed = await parseJsonBody(req, cvReviewPatchSchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    if (parsed.data.action === "unlock_share") {
      const unlocked = await timing.measure("db.admin.cvReviews.unlockShare", () =>
        unlockAdminCvShare(id),
      );
      if (!unlocked) {
        return apiError({
          code: "NOT_FOUND",
          status: 404,
          message: "Data CV tidak ditemukan.",
          requestId,
          timing,
        });
      }

      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "ai.cv_unlock_share",
        targetType: "cv_profile",
        targetId: unlocked.id,
        targetLabel: unlocked.fileName ?? unlocked.label,
        summary: `Membuka akses share CV "${unlocked.fileName ?? unlocked.label}" secara manual`,
        metadataJson: { userId: unlocked.userId, shareChannel: unlocked.shareChannel },
      }).catch(() => undefined);

      return apiSuccess(
        {
          id: unlocked.id,
          action: "unlock_share",
          shareUnlockedAt: unlocked.shareUnlockedAt,
          shareChannel: unlocked.shareChannel,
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
    }

    const cvTarget = await timing.measure("db.admin.cvReviews.reembedTarget", () =>
      getAdminCvForReembed(id),
    );
    if (!cvTarget) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Data CV tidak ditemukan.",
        requestId,
        timing,
      });
    }

    const embeddingText = buildCvEmbeddingText(
      cvTarget.parsedProfile,
      cvTarget.targetRole ?? cvTarget.parsedProfile.target_role_used,
    );
    const embedding = await timing.measure("ai.cv.reembed", () =>
      embedSingleText(embeddingText, { taskType: "RETRIEVAL_QUERY" }),
    );
    const updated = await timing.measure("db.admin.cvReviews.saveEmbedding", () =>
      updateAdminCvEmbedding({
        cvId: cvTarget.id,
        embedding,
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
      }),
    );

    if (!updated) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Data CV tidak ditemukan saat menyimpan embedding.",
        requestId,
        timing,
      });
    }

    await recordAdminAuditLog({
      adminUserId: auth.user.userId,
      adminEmail: auth.user.email,
      action: "ai.cv_reembed",
      targetType: "cv_profile",
      targetId: cvTarget.id,
      targetLabel: cvTarget.fileName ?? cvTarget.label,
      summary: `Re-embed vektor CV milik ${cvTarget.userEmail} (${cvTarget.fileName ?? cvTarget.label})`,
      metadataJson: {
        userId: cvTarget.userId,
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
      },
    }).catch(() => undefined);

    return apiSuccess(
      {
        id: cvTarget.id,
        action: "reembed",
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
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
      message: "Gagal menjalankan aksi pada profil CV.",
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
      message: "ID CV tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "cv-reviews", "delete", auth.user.userId].join(":"),
        limit: ADMIN_CV_ACTION_RATE_LIMIT,
        windowSeconds: ADMIN_CV_ACTION_WINDOW_SECONDS,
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
    return rateLimitExceededResponse(rl, "Terlalu banyak permintaan hapus CV.", requestId);
  }

  try {
    const deleted = await timing.measure("db.admin.cvReviews.delete", () =>
      deleteAdminCvProfile(id),
    );
    if (!deleted) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Data CV tidak ditemukan.",
        requestId,
        timing,
      });
    }

    if (deleted.storagePath) {
      try {
        const adminClient = createAdminSupabaseClient();
        await adminClient.storage.from("cv-files").remove([deleted.storagePath]);
      } catch {
        // Best-effort storage cleanup
      }
    }

    await recordAdminAuditLog({
      adminUserId: auth.user.userId,
      adminEmail: auth.user.email,
      action: "ai.cv_delete",
      targetType: "cv_profile",
      targetId: deleted.id,
      targetLabel: deleted.fileName ?? deleted.label,
      summary: `Menghapus profil CV "${deleted.fileName ?? deleted.label}"`,
      metadataJson: {
        userId: deleted.userId,
        hadStorageFile: Boolean(deleted.storagePath),
        wasActive: deleted.isActive,
      },
    }).catch(() => undefined);

    return apiSuccess(
      { deleted: true, id: deleted.id },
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
      message: "Gagal menghapus profil CV.",
      requestId,
      timing,
    });
  }
}
