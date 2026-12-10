import { buildCvEmbeddingText, embedSingleText } from "@lamarin/ai";
import {
  type AiQuotaStatus,
  type CvParsedProfile,
  deleteCvProfileForUser,
  getAiUsageQuotaStatus,
  getCvProfileByIdForUser,
  getCvStoragePathByIdForUser,
  isValidUuid,
  recordAiUsageLog,
  type TargetRoleSource,
  updateCvParsedProfileForUser,
} from "@lamarin/db";
import { z } from "zod";
import { buildAiErrorMetadata } from "@/lib/ai/error-log";
import { resolveAiFeatureConfig } from "@/lib/ai/runtime-config";
import { requireVerifiedUser } from "@/lib/auth";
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
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CV_PATCH_RATE_LIMIT = 10 as const;
const CV_PATCH_WINDOW_SECONDS = 60 as const;
const CV_PATCH_LOCK_SECONDS = 30 as const;
const CV_REEMBED_HOURLY_LIMIT = 15 as const;
const CV_REEMBED_HOURLY_WINDOW_SECONDS = 3_600 as const;
const CV_REEMBED_DAILY_LIMIT = 30 as const;
const CV_REEMBED_DAILY_WINDOW_SECONDS = 86_400 as const;
const CV_DELETE_LOCK_SECONDS = 30 as const;

function buildQuotaExceededHeaders(
  quota: AiQuotaStatus,
  fallbackWindowSeconds: number,
): Record<string, string> {
  const parsedResetMs = Date.parse(quota.resetAt);
  const nowMs = Date.now();
  const effectiveResetMs = Number.isFinite(parsedResetMs)
    ? parsedResetMs
    : nowMs + fallbackWindowSeconds * 1000;
  const resetEpochSeconds = Math.ceil(effectiveResetMs / 1000);
  const retryAfterSeconds = Math.max(1, Math.ceil((effectiveResetMs - nowMs) / 1000));

  return {
    "X-RateLimit-Limit": String(quota.limit),
    "X-RateLimit-Remaining": "0",
    "X-RateLimit-Reset": String(resetEpochSeconds),
    "Retry-After": String(retryAfterSeconds),
  };
}

const categoryClusterEnum = z.enum([
  "software-it",
  "data-analytics",
  "uiux-design",
  "digital-marketing",
  "product-ops",
  "finance-admin",
]);

const identitySchema = z
  .object({
    full_name: z.string().trim().max(160).nullable().optional(),
    email: z.string().trim().max(160).nullable().optional(),
    phone: z.string().trim().max(60).nullable().optional(),
    location: z.string().trim().max(160).nullable().optional(),
  })
  .strict();

const workExperienceSchema = z
  .object({
    company: z.string().trim().max(160).nullable().optional(),
    role: z.string().trim().max(160).nullable().optional(),
    industry: z.string().trim().max(120).nullable().optional(),
    start_date: z.string().trim().max(60).nullable().optional(),
    end_date: z.string().trim().max(60).nullable().optional(),
    skills: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

const educationSchema = z
  .object({
    institution: z.string().trim().max(160).nullable().optional(),
    degree_major: z.string().trim().max(160).nullable().optional(),
    start_year: z.string().trim().max(20).nullable().optional(),
    end_year: z.string().trim().max(20).nullable().optional(),
    achievements: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

const parsedProfilePatchSchema = z
  .object({
    identity: identitySchema.optional(),
    headline: z.string().trim().max(200).nullable().optional(),
    summary: z.string().trim().max(2000).nullable().optional(),
    skills: z.array(z.string().trim().min(1).max(80)).max(80).optional(),
    years_of_experience: z.number().min(0).max(60).nullable().optional(),
    primary_industry: z.string().trim().max(120).nullable().optional(),
    preferred_city: z.string().trim().max(120).nullable().optional(),
    inferred_clusters: z.array(categoryClusterEnum).max(6).optional(),
    inferred_level: z.enum(["intern", "fresh_grad", "junior", "mid"]).nullable().optional(),
    work_experiences: z.array(workExperienceSchema).max(30).optional(),
    educations: z.array(educationSchema).max(15).optional(),
  })
  .strict();

const patchCvBodySchema = z
  .object({
    parsedProfile: parsedProfilePatchSchema.optional(),
    targetRole: z.string().trim().max(120).nullable().optional(),
  })
  .strict()
  .refine((val) => val.parsedProfile !== undefined || val.targetRole !== undefined, {
    message: "Minimal satu field (parsedProfile atau targetRole) wajib diisi.",
  });

type RouteContext = {
  params: Promise<{ id: string }>;
};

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

  const bodyResult = await parseJsonBody(req, patchCvBodySchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const userId = auth.user.userId;
  const { parsedProfile, targetRole } = bodyResult.data;

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:cv:patch:${userId}`,
        limit: CV_PATCH_RATE_LIMIT,
        windowSeconds: CV_PATCH_WINDOW_SECONDS,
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
      "Terlalu banyak pembaruan profil CV dalam waktu singkat. Silakan tunggu sebentar.",
      requestId,
    );
  }

  try {
    const existing = await timing.measure("db.cv.byId", () => getCvProfileByIdForUser(userId, id));
    if (!existing) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Profil CV tidak ditemukan.",
        requestId,
        timing,
      });
    }

    const normalizedTargetRole =
      targetRole === undefined
        ? undefined
        : targetRole && targetRole.length > 0
          ? targetRole
          : null;

    const effectiveTargetRoleSource: TargetRoleSource =
      normalizedTargetRole === undefined
        ? existing.targetRoleSource
        : normalizedTargetRole
          ? "user"
          : "auto_detected";

    const baseParsed = existing.parsedProfile;
    const mergedWorkExperiences = parsedProfile?.work_experiences ?? baseParsed.work_experiences;
    const mergedHeadline =
      parsedProfile?.headline !== undefined ? parsedProfile.headline : baseParsed.headline;

    const existingEffectiveTargetRole = existing.targetRole ?? baseParsed.target_role_used ?? null;
    const effectiveTargetRole =
      normalizedTargetRole === undefined
        ? existingEffectiveTargetRole
        : (normalizedTargetRole ?? mergedHeadline ?? mergedWorkExperiences?.[0]?.role ?? null);

    const mergedProfile: CvParsedProfile = {
      ...baseParsed,
      ...(parsedProfile ?? {}),
      skills: parsedProfile?.skills ?? baseParsed.skills,
      identity: parsedProfile?.identity
        ? {
            ...baseParsed.identity,
            ...parsedProfile.identity,
          }
        : baseParsed.identity,
      work_experiences: mergedWorkExperiences,
      educations: parsedProfile?.educations ?? baseParsed.educations,
      target_role_used: effectiveTargetRole,
      target_role_source: effectiveTargetRoleSource,
    };

    const hasParsedChange = parsedProfile !== undefined;
    const hasTargetRoleChange =
      normalizedTargetRole !== undefined && normalizedTargetRole !== existing.targetRole;

    const previousEmbeddingText = buildCvEmbeddingText(baseParsed, existingEffectiveTargetRole);
    const nextEmbeddingText = buildCvEmbeddingText(mergedProfile, effectiveTargetRole);
    const needsReembed =
      (hasParsedChange || hasTargetRoleChange) && nextEmbeddingText !== previousEmbeddingText;

    let updatedEmbedding: number[] | undefined;
    let embeddingUpdated = false;
    let embeddingWarning: string | null = null;

    if (needsReembed) {
      const runtimeConfig = await timing.measure("ai.config", () =>
        resolveAiFeatureConfig("cv_review"),
      );

      if (!runtimeConfig.isEnabled) {
        embeddingWarning =
          runtimeConfig.maintenanceMessage ??
          "Perubahan profil tersimpan, tetapi pembaruan vektor AI sementara dijeda karena mode pemeliharaan.";
      } else {
        const lockBucketKey = `inflight:cv-patch:${userId}`;
        let lockToken: string | null;
        try {
          lockToken = await acquireInFlightLock(lockBucketKey, CV_PATCH_LOCK_SECONDS);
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
            hourlyQuota = await timing.measure("db.cv.reembedHourlyQuota", () =>
              getAiUsageQuotaStatus({
                userId,
                actionType: "cv_review",
                operation: "cv_reembed",
                limit: CV_REEMBED_HOURLY_LIMIT,
                windowSeconds: CV_REEMBED_HOURLY_WINDOW_SECONDS,
                includeStatuses: ["success", "error"],
              }),
            );
            dailyQuota = await timing.measure("db.cv.reembedDailyQuota", () =>
              getAiUsageQuotaStatus({
                userId,
                actionType: "cv_review",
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
              headers: buildQuotaExceededHeaders(hourlyQuota, CV_REEMBED_HOURLY_WINDOW_SECONDS),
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
              headers: buildQuotaExceededHeaders(dailyQuota, CV_REEMBED_DAILY_WINDOW_SECONDS),
            });
          }

          const embedStartedAt = Date.now();
          try {
            const vector = await timing.measure("ai.cv.reembed", () =>
              embedSingleText(nextEmbeddingText, {
                taskType: "RETRIEVAL_QUERY",
              }),
            );
            const embedLatencyMs = Math.max(0, Date.now() - embedStartedAt);
            if (Array.isArray(vector) && vector.length > 0 && !vector.every((val) => val === 0)) {
              updatedEmbedding = vector;
              embeddingUpdated = true;
              await recordAiUsageLog({
                userId,
                actionType: "cv_review",
                status: "success",
                latencyMs: embedLatencyMs,
                metadataJson: {
                  operation: "cv_reembed",
                  cvId: id,
                },
              }).catch(() => undefined);
            } else {
              embeddingWarning =
                "Perubahan profil tersimpan, namun vektor AI gagal diperbarui. Skor kecocokan masih memakai profil sebelumnya.";
              await recordAiUsageLog({
                userId,
                actionType: "cv_review",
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
              "Perubahan profil tersimpan, namun layanan AI sementara sibuk sehingga vektor kecocokan belum diperbarui.";
            await recordAiUsageLog({
              userId,
              actionType: "cv_review",
              status: "error",
              latencyMs: embedLatencyMs,
              metadataJson: buildAiErrorMetadata(err, {
                operation: "cv_reembed",
                cvId: id,
                reason: "cv_reembed_failed",
              }),
            }).catch(() => undefined);
            // Skip embedding update cleanly if Gemini is temporarily unavailable
          }
        } finally {
          await releaseInFlightLock(lockBucketKey, lockToken).catch(() => undefined);
        }
      }
    }

    const updated = await timing.measure("db.cv.update", () =>
      updateCvParsedProfileForUser({
        userId,
        cvId: id,
        parsedProfile: mergedProfile,
        targetRole: normalizedTargetRole,
        targetRoleSource:
          normalizedTargetRole !== undefined ? effectiveTargetRoleSource : undefined,
        embedding: updatedEmbedding,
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

    return apiSuccess(updated, {
      requestId,
      timing,
      ...(needsReembed
        ? {
            meta: {
              reembedAttempted: true,
              embeddingUpdated,
              ...(embeddingWarning ? { embeddingWarning } : {}),
            },
          }
        : {}),
      headers: {
        ...rl.headers,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memperbarui profil CV. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}

export async function DELETE(req: Request, context: RouteContext) {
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

  const userId = auth.user.userId;
  const lockBucketKey = `inflight:cv:${userId}`;
  let lockToken: string | null;
  try {
    lockToken = await acquireInFlightLock(lockBucketKey, CV_DELETE_LOCK_SECONDS);
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan penghapusan CV sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

  if (!lockToken) {
    return apiError({
      code: "ANALYSIS_IN_PROGRESS",
      status: 409,
      message: "Operasi CV sebelumnya masih diproses. Mohon tunggu sebentar.",
      requestId,
      timing,
    });
  }

  try {
    const target = await timing.measure("db.cv.storageInfo", () =>
      getCvStoragePathByIdForUser(userId, id),
    );

    if (!target) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Profil CV tidak ditemukan.",
        requestId,
        timing,
      });
    }

    if (target.storagePath) {
      try {
        const admin = createAdminSupabaseClient();
        const { error } = await admin.storage.from("cv-files").remove([target.storagePath]);
        if (error) {
          console.error("[cv/delete] failed to remove storage object", {
            requestId,
            userId,
            cvId: id,
          });
          return apiError({
            code: "INTERNAL_ERROR",
            status: 500,
            message: "Gagal menghapus file CV dari penyimpanan. Silakan coba lagi.",
            requestId,
            timing,
          });
        }
      } catch {
        console.error("[cv/delete] storage client error", {
          requestId,
          userId,
          cvId: id,
        });
        return apiError({
          code: "INTERNAL_ERROR",
          status: 500,
          message: "Gagal menghapus file CV dari penyimpanan. Silakan coba lagi.",
          requestId,
          timing,
        });
      }
    }

    const deleted = await timing.measure("db.cv.delete", () =>
      deleteCvProfileForUser({
        userId,
        cvId: id,
      }),
    );

    if (!deleted) {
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
        deletedId: id,
      },
      {
        requestId,
        timing,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menghapus profil CV. Silakan coba lagi.",
      requestId,
      timing,
    });
  } finally {
    await releaseInFlightLock(lockBucketKey, lockToken).catch(() => undefined);
  }
}
