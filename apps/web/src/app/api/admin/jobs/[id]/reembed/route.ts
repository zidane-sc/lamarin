import { buildJobEmbeddingText, embedSingleText } from "@lamarin/ai";
import {
  DEFAULT_EMBEDDING_MODEL,
  getAdminJobDetailById,
  isValidUuid,
  recordAdminAuditLog,
  updateAdminJobEmbedding,
} from "@lamarin/db";
import { revalidateTag } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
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
      message: "ID lowongan tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:jobs:reembed:${auth.user.userId}`,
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
      "Terlalu banyak permintaan indeks ulang lowongan. Tunggu sebentar.",
      requestId,
    );
  }

  const detail = await timing.measure("db_get_job", () => getAdminJobDetailById(id));
  if (!detail) {
    return apiError({
      code: "NOT_FOUND",
      status: 404,
      message: "Lowongan tidak ditemukan.",
      requestId,
      timing,
    });
  }

  try {
    const text = buildJobEmbeddingText({
      title: detail.title,
      categoryCluster: detail.categoryCluster,
      workMode: detail.workMode,
      employmentType: detail.employmentType,
      experienceLevel: detail.experienceLevel,
      city: detail.city,
      requiredSkills: detail.requiredSkills,
      preferredSkills: detail.preferredSkills,
      summaryShort: detail.summaryShort,
      descriptionText: detail.descriptionRaw,
    });

    const vector = await timing.measure("ai_embed", () =>
      embedSingleText(text, {
        taskType: "RETRIEVAL_DOCUMENT",
        timeoutMs: 12_000,
      }),
    );

    await timing.measure("db_update_embed", () =>
      updateAdminJobEmbedding({
        jobId: detail.id,
        embedding: vector,
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
      }),
    );

    try {
      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "job.reembed",
        targetType: "job",
        targetId: detail.id,
        targetLabel: `${detail.title} — ${detail.companyName}`,
        summary: `Memperbarui vektor AI lowongan "${detail.title}" (${detail.companyName}).`,
        metadataJson: { embeddingModel: DEFAULT_EMBEDDING_MODEL },
      });
    } catch {
      // Best-effort audit log
    }

    revalidateTag("portal-status", { expire: 0 });

    return apiSuccess(
      {
        id: detail.id,
        hasEmbedding: true,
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
      code: "AI_UNAVAILABLE",
      status: 503,
      message: "Gagal membuat vektor embedding dari Gemini saat ini.",
      requestId,
      timing,
    });
  }
}
