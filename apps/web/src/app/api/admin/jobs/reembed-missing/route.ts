import { buildJobEmbeddingText, embedTexts } from "@lamarin/ai";
import {
  DEFAULT_EMBEDDING_MODEL,
  listAdminJobsMissingEmbedding,
  recordAdminAuditLog,
  updateAdminJobEmbeddingsBatch,
} from "@lamarin/db";
import { revalidateTag } from "next/cache";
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

const reembedMissingSchema = z
  .object({
    limit: z.number().int().min(1).max(20).default(15),
  })
  .strict();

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
        bucketKey: `api:admin:jobs:reembed-missing:${auth.user.userId}`,
        limit: 10,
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
      "Terlalu banyak permintaan indeks ulang vektor. Tunggu sebentar.",
      requestId,
    );
  }

  const parsed = await parseJsonBody(req, reembedMissingSchema, {
    maxBytes: 2048,
    requestId,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const candidates = await timing.measure("db_find_missing", () =>
      listAdminJobsMissingEmbedding(parsed.data.limit),
    );

    if (candidates.length === 0) {
      return apiSuccess(
        {
          processedCount: 0,
          indexedCount: 0,
          message: "Semua lowongan aktif sudah memiliki vektor embedding.",
        },
        {
          requestId,
          timing,
          headers: { ...rl.headers, "Cache-Control": "private, no-store" },
        },
      );
    }

    const texts = candidates.map((job) =>
      buildJobEmbeddingText({
        title: job.title,
        categoryCluster: job.categoryCluster,
        workMode: job.workMode,
        employmentType: job.employmentType,
        experienceLevel: job.experienceLevel,
        city: job.city,
        requiredSkills: job.requiredSkills,
        preferredSkills: job.preferredSkills,
        summaryShort: job.summaryShort,
        descriptionText: job.descriptionRaw,
      }),
    );

    const vectors = await timing.measure("ai_embed_batch", () =>
      embedTexts(texts, {
        taskType: "RETRIEVAL_DOCUMENT",
        batchSize: 10,
        timeoutMs: 15_000,
      }),
    );

    const updates: Array<{ jobId: string; embedding: number[]; embeddingModel: string }> = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      const vec = vectors[i];
      if (!candidate || !vec) {
        continue;
      }
      updates.push({
        jobId: candidate.id,
        embedding: vec,
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
      });
    }

    const indexedCount = await timing.measure("db_reembed_batch", () =>
      updateAdminJobEmbeddingsBatch(updates),
    );

    try {
      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "job.reembed",
        targetType: "job",
        targetId: "batch-missing",
        targetLabel: `${indexedCount} lowongan`,
        summary: `Mengindeks ulang vektor AI untuk ${indexedCount} lowongan aktif yang belum terindeks.`,
        metadataJson: {
          requestedLimit: parsed.data.limit,
          processedCount: candidates.length,
          indexedCount,
        },
      });
    } catch {
      // Best-effort audit log
    }

    revalidateTag("jobs-catalog", { expire: 0 });
    revalidateTag("portal-status", { expire: 0 });

    return apiSuccess(
      {
        processedCount: candidates.length,
        indexedCount,
        message: `${indexedCount} lowongan berhasil diindeks untuk pencarian & pencocokan AI.`,
      },
      {
        requestId,
        timing,
        headers: { ...rl.headers, "Cache-Control": "private, no-store" },
      },
    );
  } catch {
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message: "Layanan embedding Gemini sedang sibuk atau belum dikonfigurasi.",
      requestId,
      timing,
    });
  }
}
