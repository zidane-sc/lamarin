import { computeJobMatchScore, generateDeepMatchAdvice } from "@lamarin/ai";
import {
  type AiQuotaStatus,
  type DeepMatchAdvice,
  getActiveCvProfileForUser,
  getAiUsageQuotaStatus,
  getJobDetailById,
  getJobMatchReviewForUser,
  getJobVectorSimilarityForCv,
  isValidUuid,
  recordAiUsageLog,
  saveDeepMatchAdvice,
} from "@lamarin/db";
import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEEP_MATCH_DAILY_LIMIT = 5 as const;
const DEEP_MATCH_WINDOW_SECONDS = 86_400 as const;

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

  const cv = await timing.measure("db.cv.active", () => getActiveCvProfileForUser(userId));
  if (!cv) {
    return apiError({
      code: "NOT_FOUND",
      status: 404,
      message: "Unggah CV PDF terlebih dahulu untuk membuka analisis mendalam lowongan ini.",
      requestId,
      timing,
    });
  }

  if (!cv.isShareUnlocked) {
    return apiError({
      code: "SHARE_LOCKED",
      status: 403,
      message:
        "Bagikan ringkasan skor AI CV Review ke media sosial terlebih dahulu untuk membuka saran mendalam.",
      requestId,
      timing,
      headers: {
        "Cache-Control": "no-store",
      },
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
      message: "Batas saran mendalam harian tercapai (maksimal 5 kali per hari). Coba lagi besok.",
      requestId,
      timing,
      headers: buildDailyQuotaHeaders(quota, {
        remainingOverride: 0,
        includeRetryAfter: true,
      }),
    });
  }

  const cvCity = cv.parsedProfile.preferred_city ?? cv.parsedProfile.identity?.location ?? null;
  const vectorSimilarity = existing
    ? null
    : await timing.measure("db.match.similarity", () =>
        getJobVectorSimilarityForCv({
          userId,
          cvProfileId: cv.id,
          jobId,
        }),
      );

  const scores = existing
    ? {
        overallScore: existing.overallScore,
        vectorScore: existing.vectorScore,
        skillScore: existing.skillScore,
        fitScore: existing.fitScore,
        matchedSkills: existing.matchedSkills,
        missingSkills: existing.missingSkills,
      }
    : computeJobMatchScore({
        vectorSimilarity,
        cvSkills: cv.parsedProfile.skills,
        jobRequiredSkills: job.requiredSkills,
        jobPreferredSkills: job.preferredSkills,
        cvCluster: cv.parsedProfile.inferred_clusters?.[0] ?? null,
        cvClusters: cv.parsedProfile.inferred_clusters,
        jobCluster: job.categoryCluster,
        cvCity,
        jobCity: job.city,
        jobWorkMode: job.workMode,
        cvYearsOfExperience: cv.parsedProfile.years_of_experience,
        jobExperienceLevel: job.experienceLevel,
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
      message: "Layanan saran mendalam AI sedang tidak tersedia. Silakan coba lagi sebentar lagi.",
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
}
