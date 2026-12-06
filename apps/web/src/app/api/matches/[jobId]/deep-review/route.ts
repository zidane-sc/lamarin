import { computeJobMatchScore, generateDeepMatchAdvice } from "@lamarin/ai";
import {
  type AiQuotaStatus,
  type DeepMatchAdvice,
  getActiveCvProfileForUser,
  getAiUsageQuotaStatus,
  getJobDetailById,
  getJobMatchReviewForUser,
  getJobVectorSimilarityForCv,
  getUserJobPreferences,
  isValidUuid,
  recordAiUsageLog,
  saveDeepMatchAdvice,
} from "@lamarin/db";
import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { resolveMatchPreferences } from "@/lib/matches/preferences";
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

const DEEP_MATCH_DAILY_LIMIT = 5 as const;
const DEEP_MATCH_WINDOW_SECONDS = 86_400 as const;
const DEEP_MATCH_BURST_LIMIT = 5 as const;
const DEEP_MATCH_BURST_WINDOW_SECONDS = 60 as const;
const DEEP_MATCH_INFLIGHT_LOCK_SECONDS = 65 as const;

type RouteContext = {
  params: Promise<{ jobId: string }>;
};

function buildDailyQuotaHeaders(
  quota: AiQuotaStatus,
  options: { remainingOverride?: number; includeRetryAfter?: boolean } = {},
): Record<string, string> {
  const parsedResetMs = Date.parse(quota.resetAt);
  const nowMs = Date.now();
  const effectiveResetMs = Number.isFinite(parsedResetMs)
    ? parsedResetMs
    : nowMs + DEEP_MATCH_WINDOW_SECONDS * 1000;
  const resetEpochSeconds = Math.ceil(effectiveResetMs / 1000);
  const remaining = Math.max(0, options.remainingOverride ?? quota.remaining);

  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(quota.limit),
    "X-RateLimit-Remaining": String(remaining),
    "X-RateLimit-Reset": String(resetEpochSeconds),
  };

  if (options.includeRetryAfter) {
    headers["Retry-After"] = String(Math.max(1, Math.ceil((effectiveResetMs - nowMs) / 1000)));
  }

  return headers;
}

export async function POST(req: Request, context: RouteContext) {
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

  const { jobId } = await context.params;
  if (!isValidUuid(jobId)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID lowongan tidak valid.",
      requestId,
      timing,
    });
  }

  const userId = auth.user.userId;

  try {
    const cv = await timing.measure("db.cv.active", () => getActiveCvProfileForUser(userId));
    if (!cv) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Analisis CV terlebih dahulu untuk membuka saran taktis lowongan ini.",
        requestId,
        timing,
      });
    }

    const existing = await timing.measure("db.match.existing", () =>
      getJobMatchReviewForUser({
        userId,
        cvId: cv.id,
        jobId,
      }),
    );

    if (existing?.deepAdviceJson) {
      return apiSuccess(
        {
          jobId,
          cvId: cv.id,
          cached: true,
          advice: existing.deepAdviceJson,
          scores: {
            overallScore: existing.overallScore,
            vectorScore: existing.vectorScore,
            skillScore: existing.skillScore,
            fitScore: existing.fitScore,
            matchedSkills: existing.matchedSkills,
            missingSkills: existing.missingSkills,
          },
        },
        {
          requestId,
          timing,
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    }

    let burstRl: CheckRateLimitResult;
    try {
      burstRl = await timing.measure("ratelimit", () =>
        checkRateLimit({
          bucketKey: `api:matches:deep-review:burst:${userId}`,
          limit: DEEP_MATCH_BURST_LIMIT,
          windowSeconds: DEEP_MATCH_BURST_WINDOW_SECONDS,
        }),
      );
    } catch {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 503,
        message:
          "Layanan pembatas permintaan sementara tidak tersedia. Silakan coba lagi sebentar lagi.",
        requestId,
        timing,
      });
    }

    if (!burstRl.allowed) {
      return rateLimitExceededResponse(
        burstRl,
        "Terlalu banyak permintaan saran mendalam dalam waktu singkat. Silakan tunggu sebentar.",
        requestId,
      );
    }

    const lockBucketKey = `inflight:deep-match:${userId}`;
    let lockToken: string | null;
    try {
      lockToken = await acquireInFlightLock(lockBucketKey, DEEP_MATCH_INFLIGHT_LOCK_SECONDS);
    } catch {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 503,
        message: "Layanan saran mendalam sementara tidak tersedia. Silakan coba lagi.",
        requestId,
        timing,
      });
    }

    if (!lockToken) {
      return apiError({
        code: "ANALYSIS_IN_PROGRESS",
        status: 409,
        message: "Permintaan saran mendalam sebelumnya masih diproses. Mohon tunggu sebentar.",
        requestId,
        timing,
      });
    }

    try {
      const recheckedExisting = await timing.measure("db.match.recheck", () =>
        getJobMatchReviewForUser({
          userId,
          cvId: cv.id,
          jobId,
        }),
      );

      if (recheckedExisting?.deepAdviceJson) {
        return apiSuccess(
          {
            jobId,
            cvId: cv.id,
            cached: true,
            advice: recheckedExisting.deepAdviceJson,
            scores: {
              overallScore: recheckedExisting.overallScore,
              vectorScore: recheckedExisting.vectorScore,
              skillScore: recheckedExisting.skillScore,
              fitScore: recheckedExisting.fitScore,
              matchedSkills: recheckedExisting.matchedSkills,
              missingSkills: recheckedExisting.missingSkills,
            },
          },
          {
            requestId,
            timing,
            headers: {
              "Cache-Control": "no-store",
            },
          },
        );
      }

      const activeExisting = recheckedExisting ?? existing;

      const job = await timing.measure("db.job.detail", () => getJobDetailById(jobId, null));
      if (!job) {
        return apiError({
          code: "NOT_FOUND",
          status: 404,
          message: "Lowongan tidak ditemukan.",
          requestId,
          timing,
        });
      }

      const quota = await timing.measure("db.match.quota", () =>
        getAiUsageQuotaStatus({
          userId,
          actionType: "deep_match",
          limit: DEEP_MATCH_DAILY_LIMIT,
          windowSeconds: DEEP_MATCH_WINDOW_SECONDS,
        }),
      );

      if (quota.remaining <= 0) {
        return apiError({
          code: "RATE_LIMITED",
          status: 429,
          message:
            "Batas saran mendalam harian tercapai (maksimal 5 kali per hari). Coba lagi besok.",
          requestId,
          timing,
          headers: buildDailyQuotaHeaders(quota, {
            remainingOverride: 0,
            includeRetryAfter: true,
          }),
        });
      }

      const [userPrefs, vectorSimilarity] = await Promise.all([
        activeExisting
          ? Promise.resolve(null)
          : timing.measure("db.profile.prefs", () =>
              getUserJobPreferences(userId).catch(() => null),
            ),
        activeExisting
          ? Promise.resolve(null)
          : timing.measure("db.match.similarity", () =>
              getJobVectorSimilarityForCv({
                userId,
                cvProfileId: cv.id,
                jobId,
              }),
            ),
      ]);

      const matchPrefs = resolveMatchPreferences(cv.parsedProfile, userPrefs);

      const scores = activeExisting
        ? {
            overallScore: activeExisting.overallScore,
            vectorScore: activeExisting.vectorScore,
            skillScore: activeExisting.skillScore,
            fitScore: activeExisting.fitScore,
            matchedSkills: activeExisting.matchedSkills,
            missingSkills: activeExisting.missingSkills,
          }
        : computeJobMatchScore({
            vectorSimilarity,
            cvSkills: cv.parsedProfile.skills,
            jobRequiredSkills: job.requiredSkills,
            jobPreferredSkills: job.preferredSkills,
            cvCluster: matchPrefs.clusters[0] ?? null,
            cvClusters: matchPrefs.clusters,
            jobCluster: job.categoryCluster,
            cvCity: matchPrefs.city,
            jobCity: job.city,
            jobWorkMode: job.workMode,
            cvPreferredWorkMode: matchPrefs.preferredWorkMode,
            cvYearsOfExperience: cv.parsedProfile.years_of_experience,
            jobExperienceLevel: job.experienceLevel,
            cvPreferredRoles: matchPrefs.preferredRoles,
            cvPreferredEmploymentTypes: matchPrefs.preferredEmploymentTypes,
            cvPreferredExperienceLevels: matchPrefs.preferredExperienceLevels,
            jobTitle: job.title,
            jobEmploymentType: job.employmentType,
          });

      const startedAt = Date.now();
      let advice: DeepMatchAdvice;
      try {
        advice = await timing.measure("ai.match.deep", () =>
          generateDeepMatchAdvice({
            parsedProfile: cv.parsedProfile,
            targetRole: cv.targetRole,
            job: {
              title: job.title,
              companyName: job.companyName,
              summaryShort: job.summaryShort,
              requiredSkills: job.requiredSkills,
              city: job.city,
              workMode: job.workMode,
              employmentType: job.employmentType,
            },
            match: {
              overallScore: scores.overallScore,
              matchedSkills: scores.matchedSkills,
              missingSkills: scores.missingSkills,
            },
            allowFallback: false,
          }),
        );
      } catch {
        try {
          await recordAiUsageLog({
            userId,
            actionType: "deep_match",
            status: "error",
            latencyMs: Date.now() - startedAt,
            metadataJson: {
              jobId,
              reason: "deep_advice_failed",
            },
          });
        } catch {
          // Best-effort error log
        }
        return apiError({
          code: "AI_UNAVAILABLE",
          status: 503,
          message:
            "Layanan saran mendalam AI sedang tidak tersedia. Silakan coba lagi sebentar lagi.",
          requestId,
          timing,
        });
      }

      await timing.measure("db.match.saveDeep", () =>
        saveDeepMatchAdvice({
          userId,
          cvId: cv.id,
          jobId,
          advice,
          scores,
        }),
      );

      const latencyMs = Date.now() - startedAt;
      try {
        await recordAiUsageLog({
          userId,
          actionType: "deep_match",
          status: "success",
          latencyMs,
          metadataJson: {
            jobId,
          },
        });
      } catch {
        // Best-effort usage audit log
      }

      return apiSuccess(
        {
          jobId,
          cvId: cv.id,
          cached: false,
          advice,
          scores,
        },
        {
          requestId,
          timing,
          headers: {
            "Cache-Control": "no-store",
            ...buildDailyQuotaHeaders(quota, {
              remainingOverride: Math.max(0, quota.remaining - 1),
            }),
          },
        },
      );
    } finally {
      await releaseInFlightLock(lockBucketKey, lockToken).catch(() => undefined);
    }
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memproses saran mendalam lowongan. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
