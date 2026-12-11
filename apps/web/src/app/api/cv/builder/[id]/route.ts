import {
  buildBuilderRawText,
  buildBuilderSemanticKey,
  buildCvEmbeddingText,
  cvBuilderDocumentSchema,
  embedSingleText,
  lintCvBuilderDocument,
  MAX_BUILDER_INPUT_CHARS,
  mapBuilderDocToParsedProfile,
} from "@lamarin/ai";
import {
  type AiQuotaStatus,
  getAiUsageQuotaStatus,
  getCvProfileByIdForUser,
  isValidUuid,
  recordAiUsageLog,
  updateBuilderCvProfileForUser,
} from "@lamarin/db";
import { z } from "zod";
import { buildAiErrorMetadata } from "@/lib/ai/error-log";
import { requireVerifiedUser } from "@/lib/auth";
import {
  buildBuilderQuotaHeaders,
  computeBuilderInputChars,
  hasMeaningfulBuilderContent,
} from "@/lib/cv/builder-server";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import {
  acquireInFlightLock,
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
  releaseInFlightLock,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CV_BUILDER_PATCH_RATE_LIMIT = 10 as const;
const CV_BUILDER_PATCH_WINDOW_SECONDS = 60 as const;
const CV_BUILDER_PATCH_LOCK_SECONDS = 30 as const;
const CV_REEMBED_HOURLY_LIMIT = 15 as const;
const CV_REEMBED_HOURLY_WINDOW_SECONDS = 3_600 as const;
const CV_REEMBED_DAILY_LIMIT = 30 as const;
const CV_REEMBED_DAILY_WINDOW_SECONDS = 86_400 as const;

const patchBuilderBodySchema = z
  .object({
    document: cvBuilderDocumentSchema,
  })
  .strict();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: Request, context: RouteContext) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await requireVerifiedUser(requestId);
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

  const bodyResult = await parseJsonBody(req, patchBuilderBodySchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const userId = auth.user.userId;
  const nextDoc = bodyResult.data.document;

  if (!hasMeaningfulBuilderContent(nextDoc)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Minimal Nama Lengkap dan satu bagian profil harus tetap terisi.",
      requestId,
      timing,
    });
  }

  const totalInputChars = computeBuilderInputChars(nextDoc);
  if (totalInputChars > MAX_BUILDER_INPUT_CHARS) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: `Total panjang teks melebihi batas aman ${MAX_BUILDER_INPUT_CHARS.toLocaleString("id-ID")} karakter.`,
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:cv:builder:patch:${userId}`,
        limit: CV_BUILDER_PATCH_RATE_LIMIT,
        windowSeconds: CV_BUILDER_PATCH_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak pembaruan CV dalam waktu singkat. Silakan tunggu sebentar.",
      requestId,
    );
  }

  try {
    const existing = await timing.measure("db.cv_builder.byId", () =>
      getCvProfileByIdForUser(userId, id),
    );
    if (!existing) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Profil CV tidak ditemukan.",
        requestId,
        timing,
      });
    }

    if (existing.sourceType !== "builder") {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Hanya profil CV dari CV Builder yang dapat diperbarui melalui studio ini.",
        requestId,
        timing,
      });
    }

    const lintReport = lintCvBuilderDocument(nextDoc);
    const parsedProfile = mapBuilderDocToParsedProfile(nextDoc);
    const rawText = buildBuilderRawText(nextDoc);
    const resolvedTargetRole =
      nextDoc.targetRole?.trim() || parsedProfile.target_role_used || existing.targetRole || null;

    const prevSemanticKey = existing.builderJson
      ? buildBuilderSemanticKey(existing.builderJson)
      : "";
    const nextSemanticKey = buildBuilderSemanticKey(nextDoc);
    const needsReembed = prevSemanticKey !== nextSemanticKey;

    let updatedEmbedding: number[] | undefined;
    let embeddingUpdated = false;
    let embeddingWarning: string | null = null;

    if (needsReembed) {
      const lockBucketKey = `inflight:cv-patch:${userId}`;
      let lockToken: string | null;
      try {
        lockToken = await acquireInFlightLock(lockBucketKey, CV_BUILDER_PATCH_LOCK_SECONDS);
      } catch {
        return apiError({
          code: "INTERNAL_ERROR",
          status: 503,
          message: "Layanan pembaruan profil CV sementara tidak tersedia. Silakan coba lagi.",
          requestId,
          timing,
        });
      }

      if (!lockToken) {
        return apiError({
          code: "ANALYSIS_IN_PROGRESS",
          status: 409,
          message:
            "Pembaruan embedding profil CV sebelumnya masih diproses. Mohon tunggu sebentar.",
          requestId,
          timing,
        });
      }

      try {
        let hourlyQuota: AiQuotaStatus;
        let dailyQuota: AiQuotaStatus;
        try {
          hourlyQuota = await timing.measure("db.cv_builder.reembedHourly", () =>
            getAiUsageQuotaStatus({
              userId,
              actionType: "cv_builder",
              operation: "cv_reembed",
              limit: CV_REEMBED_HOURLY_LIMIT,
              windowSeconds: CV_REEMBED_HOURLY_WINDOW_SECONDS,
              includeStatuses: ["success", "error"],
            }),
          );
          dailyQuota = await timing.measure("db.cv_builder.reembedDaily", () =>
            getAiUsageQuotaStatus({
              userId,
              actionType: "cv_builder",
              operation: "cv_reembed",
              limit: CV_REEMBED_DAILY_LIMIT,
              windowSeconds: CV_REEMBED_DAILY_WINDOW_SECONDS,
              includeStatuses: ["success", "error"],
            }),
          );
        } catch {
          return apiError({
            code: "INTERNAL_ERROR",
            status: 503,
            message: "Layanan kuota pembaruan CV sementara tidak tersedia. Silakan coba lagi.",
            requestId,
            timing,
          });
        }

        if (hourlyQuota.remaining <= 0) {
          return apiError({
            code: "RATE_LIMITED",
            status: 429,
            message:
              "Batas pembaruan embedding CV per jam tercapai (maksimal 15 kali/jam). Coba lagi sebentar.",
            requestId,
            timing,
            headers: buildBuilderQuotaHeaders(hourlyQuota, CV_REEMBED_HOURLY_WINDOW_SECONDS, {
              remainingOverride: 0,
              includeRetryAfter: true,
            }),
          });
        }

        if (dailyQuota.remaining <= 0) {
          return apiError({
            code: "RATE_LIMITED",
            status: 429,
            message:
              "Batas pembaruan embedding CV harian tercapai (maksimal 30 kali/hari). Coba lagi besok.",
            requestId,
            timing,
            headers: buildBuilderQuotaHeaders(dailyQuota, CV_REEMBED_DAILY_WINDOW_SECONDS, {
              remainingOverride: 0,
              includeRetryAfter: true,
            }),
          });
        }

        const embedStartedAt = Date.now();
        try {
          const embeddingText = buildCvEmbeddingText(parsedProfile, resolvedTargetRole);
          const vector = await timing.measure("ai.cv_builder.reembed", () =>
            embedSingleText(embeddingText, {
              taskType: "RETRIEVAL_QUERY",
            }),
          );
          const embedLatencyMs = Math.max(0, Date.now() - embedStartedAt);
          if (Array.isArray(vector) && vector.length > 0 && !vector.every((val) => val === 0)) {
            updatedEmbedding = vector;
            embeddingUpdated = true;
            await recordAiUsageLog({
              userId,
              actionType: "cv_builder",
              status: "success",
              latencyMs: embedLatencyMs,
              metadataJson: {
                operation: "cv_reembed",
                cvId: id,
              },
            }).catch(() => undefined);
          } else {
            embeddingWarning =
              "Perubahan CV tersimpan, namun vektor AI gagal diperbarui. Skor kecocokan masih memakai versi sebelumnya.";
            await recordAiUsageLog({
              userId,
              actionType: "cv_builder",
              status: "error",
              latencyMs: embedLatencyMs,
              metadataJson: {
                operation: "cv_reembed",
                cvId: id,
                reason: "invalid_vector",
              },
            }).catch(() => undefined);
          }
        } catch (err) {
          const embedLatencyMs = Math.max(0, Date.now() - embedStartedAt);
          embeddingWarning =
            "Perubahan CV tersimpan, namun layanan AI sementara sibuk sehingga vektor kecocokan belum diperbarui.";
          await recordAiUsageLog({
            userId,
            actionType: "cv_builder",
            status: "error",
            latencyMs: embedLatencyMs,
            metadataJson: buildAiErrorMetadata(err, {
              operation: "cv_reembed",
              cvId: id,
              reason: "cv_reembed_failed",
            }),
          }).catch(() => undefined);
        }
      } finally {
        await releaseInFlightLock(lockBucketKey, lockToken).catch(() => undefined);
      }
    }

    const updated = await timing.measure("db.cv_builder.update", () =>
      updateBuilderCvProfileForUser({
        userId,
        cvId: id,
        targetRole: resolvedTargetRole,
        targetRoleSource: nextDoc.targetRole?.trim() ? "user" : existing.targetRoleSource,
        rawText,
        parsedJson: parsedProfile,
        reviewJson: lintReport.reviewJson,
        builderJson: nextDoc,
        embedding: updatedEmbedding,
        invalidateMatches: embeddingUpdated,
      }),
    );

    if (!updated) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Profil CV tidak ditemukan.",
        requestId,
        timing,
      });
    }

    return apiSuccess(
      {
        cv: updated,
        builderDoc: updated.builderJson ?? nextDoc,
        lintReport,
        creditsCharged: 0,
      },
      {
        requestId,
        timing,
        meta: {
          reembedAttempted: needsReembed,
          embeddingUpdated,
          ...(embeddingWarning ? { embeddingWarning } : {}),
        },
        headers: {
          ...rl.headers,
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (err) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memperbarui draf CV Builder. Silakan coba lagi.",
      requestId,
      timing,
      route: "/api/cv/builder/[id]",
      cause: err,
    });
  }
}
