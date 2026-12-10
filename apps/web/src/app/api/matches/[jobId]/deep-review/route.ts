import { computeJobMatchScore, generateDeepMatchAdvice } from "@lamarin/ai";
import {
  type DeepMatchAdvice,
  getActiveCvProfileForUser,
  getCreditBalanceForUser,
  getJobDetailById,
  getJobMatchReviewForUser,
  getJobVectorSimilarityForCv,
  getUserJobPreferences,
  isValidUuid,
  recordAiUsageLog,
  refundCreditsForAiAction,
  reserveCreditsForAiAction,
  saveDeepMatchAdvice,
  type UserJobPreferencesRecord,
} from "@lamarin/db";
import { buildAiErrorMetadata } from "@/lib/ai/error-log";
import { resolveAiFeatureConfig } from "@/lib/ai/runtime-config";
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

const DEEP_MATCH_BURST_LIMIT = 5 as const;
const DEEP_MATCH_BURST_WINDOW_SECONDS = 60 as const;
const DEEP_MATCH_INFLIGHT_LOCK_SECONDS = 65 as const;

type RouteContext = {
  params: Promise<{ jobId: string }>;
};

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
      const creditBalance = await getCreditBalanceForUser(userId, { assumeVerified: true }).catch(
        () => null,
      );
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
          creditsCharged: 0,
          ...(creditBalance !== null ? { creditBalance } : {}),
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

    const runtimeConfig = await timing.measure("ai.config", () =>
      resolveAiFeatureConfig("deep_match"),
    );
    const deepMatchCost = runtimeConfig.creditCost;
    const effectiveBurstLimit = runtimeConfig.burstLimitPerMin || DEEP_MATCH_BURST_LIMIT;

    let burstRl: CheckRateLimitResult;
    try {
      burstRl = await timing.measure("ratelimit", () =>
        checkRateLimit({
          bucketKey: `api:matches:deep-review:burst:${userId}`,
          limit: effectiveBurstLimit,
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
        message: "Saran taktis AI sebelumnya masih diproses. Mohon tunggu sebentar.",
        requestId,
        timing,
      });
    }

    try {
      const doubleChecked = await timing.measure("db.match.recheck", () =>
        getJobMatchReviewForUser({
          userId,
          cvId: cv.id,
          jobId,
        }),
      );

      if (doubleChecked?.deepAdviceJson) {
        const creditBalance = await getCreditBalanceForUser(userId, { assumeVerified: true }).catch(
          () => null,
        );
        return apiSuccess(
          {
            jobId,
            cvId: cv.id,
            cached: true,
            advice: doubleChecked.deepAdviceJson,
            scores: {
              overallScore: doubleChecked.overallScore,
              vectorScore: doubleChecked.vectorScore,
              skillScore: doubleChecked.skillScore,
              fitScore: doubleChecked.fitScore,
              matchedSkills: doubleChecked.matchedSkills,
              missingSkills: doubleChecked.missingSkills,
            },
            creditsCharged: 0,
            ...(creditBalance !== null ? { creditBalance } : {}),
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

      if (!runtimeConfig.isEnabled) {
        return apiError({
          code: "AI_UNAVAILABLE",
          status: 503,
          message:
            runtimeConfig.maintenanceMessage ??
            "Layanan Saran Taktis AI sedang dalam pemeliharaan sementara. Silakan coba lagi sebentar lagi.",
          requestId,
          timing,
        });
      }

      const job = await timing.measure("db.job.detail", () => getJobDetailById(jobId));
      if (job?.status !== "active") {
        return apiError({
          code: "NOT_FOUND",
          status: 404,
          message: "Lowongan tidak ditemukan atau sudah tidak aktif.",
          requestId,
          timing,
        });
      }

      const spendIdempotencyKey = `ai:deep_match:${userId}:${cv.id}:${jobId}:${requestId}`;
      const reservation =
        deepMatchCost > 0
          ? await timing.measure("db.credits.reserve", () =>
              reserveCreditsForAiAction({
                userId,
                amount: deepMatchCost,
                actionType: "deep_match",
                description: `Saran Taktis AI · ${job.title}`,
                idempotencyKey: spendIdempotencyKey,
                referenceId: jobId,
                metadataJson: { jobId, cvId: cv.id },
                assumeVerified: true,
              }),
            )
          : {
              ok: true as const,
              alreadyReserved: false,
              balance: await getCreditBalanceForUser(userId, { assumeVerified: true }).catch(
                () => 0,
              ),
              transactionId: "free-config",
            };

      if (!reservation.ok) {
        return apiError({
          code: "INSUFFICIENT_CREDITS",
          status: 402,
          message: `Kredit kamu (${reservation.balance} kredit) belum cukup untuk Saran Taktis AI (${reservation.required} kredit).`,
          requestId,
          timing,
          details: {
            required: reservation.required,
            balance: reservation.balance,
          },
        });
      }

      const refundReservedCredits = async (reason: string): Promise<number> => {
        if (deepMatchCost <= 0) {
          return reservation.balance;
        }
        try {
          const refunded = await refundCreditsForAiAction({
            userId,
            amount: deepMatchCost,
            actionType: "deep_match",
            originalIdempotencyKey: spendIdempotencyKey,
            description: `Refund otomatis Saran Taktis AI (${reason})`,
            referenceId: jobId,
            metadataJson: { jobId, reason },
          });
          return refunded.balance;
        } catch {
          return reservation.balance;
        }
      };

      const refundNoteSuffix =
        deepMatchCost > 0 ? ` ${deepMatchCost} kredit telah dikembalikan otomatis.` : "";

      const activeExisting = doubleChecked;

      let userPrefs: UserJobPreferencesRecord | null = null;
      let vectorSimilarity: number | null = null;
      let scores: {
        overallScore: number;
        vectorScore: number;
        skillScore: number;
        fitScore: number;
        matchedSkills: string[];
        missingSkills: string[];
      };

      try {
        [userPrefs, vectorSimilarity] = await Promise.all([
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

        scores = activeExisting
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
      } catch {
        const refundedBalance = await refundReservedCredits("gagal_skor");
        return apiError({
          code: "INTERNAL_ERROR",
          status: 500,
          message: `Gagal menghitung skor kecocokan.${refundNoteSuffix}`,
          requestId,
          timing,
          details: { refunded: deepMatchCost > 0, creditBalance: refundedBalance },
        });
      }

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
            ...(runtimeConfig.geminiModel ? { model: runtimeConfig.geminiModel } : {}),
            ...(runtimeConfig.temperature !== null
              ? { temperature: runtimeConfig.temperature }
              : {}),
            ...(runtimeConfig.maxOutputTokens !== null
              ? { maxOutputTokens: runtimeConfig.maxOutputTokens }
              : {}),
            ...(runtimeConfig.customGuidance
              ? { customGuidance: runtimeConfig.customGuidance }
              : {}),
          }),
        );
      } catch (err) {
        try {
          await recordAiUsageLog({
            userId,
            actionType: "deep_match",
            status: "error",
            latencyMs: Date.now() - startedAt,
            metadataJson: buildAiErrorMetadata(err, {
              jobId,
              reason: "deep_advice_failed",
            }),
          });
        } catch {
          // Best-effort error log
        }
        const refundedBalance = await refundReservedCredits("ai_sibuk");
        return apiError({
          code: "AI_UNAVAILABLE",
          status: 503,
          message: `Layanan Saran Taktis AI sedang sibuk sementara.${refundNoteSuffix}`,
          requestId,
          timing,
          details: { refunded: deepMatchCost > 0, creditBalance: refundedBalance },
        });
      }

      try {
        await timing.measure("db.match.saveDeep", () =>
          saveDeepMatchAdvice({
            userId,
            cvId: cv.id,
            jobId,
            advice,
            scores,
          }),
        );
      } catch (err) {
        try {
          await recordAiUsageLog({
            userId,
            actionType: "deep_match",
            status: "error",
            latencyMs: Date.now() - startedAt,
            metadataJson: buildAiErrorMetadata(err, {
              jobId,
              reason: "deep_advice_save_failed",
            }),
          });
        } catch {
          // Best-effort error log
        }
        const refundedBalance = await refundReservedCredits("gagal_simpan");
        return apiError({
          code: "INTERNAL_ERROR",
          status: 500,
          message: `Gagal menyimpan Saran Taktis AI.${refundNoteSuffix}`,
          requestId,
          timing,
          route: "/api/matches/[jobId]/deep-review",
          cause: err,
          details: { refunded: deepMatchCost > 0, creditBalance: refundedBalance },
        });
      }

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
          creditsCharged: deepMatchCost,
          creditBalance: reservation.balance,
        },
        {
          requestId,
          timing,
          headers: {
            "Cache-Control": "no-store",
            ...burstRl.headers,
          },
        },
      );
    } finally {
      await releaseInFlightLock(lockBucketKey, lockToken).catch(() => undefined);
    }
  } catch (err) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memproses saran mendalam lowongan. Silakan coba lagi.",
      requestId,
      timing,
      route: "/api/matches/[jobId]/deep-review",
      cause: err,
    });
  }
}
