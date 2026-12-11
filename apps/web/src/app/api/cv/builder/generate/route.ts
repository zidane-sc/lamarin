import {
  buildBuilderRawText,
  buildCvEmbeddingText,
  cvBuilderGenerateInputSchema,
  embedSingleText,
  type GenerateCvWithBuilderAiResult,
  generateCvWithBuilderAi,
  lintCvBuilderDocument,
  MAX_BUILDER_INPUT_CHARS,
  mapBuilderDocToParsedProfile,
} from "@lamarin/ai";
import {
  type AiQuotaStatus,
  type CvProfileClientDto,
  getAiUsageQuotaStatus,
  getCreditBalanceForUser,
  recordAiUsageLog,
  refundCreditsForAiAction,
  reserveCreditsForAiAction,
  saveBuilderCvProfile,
  tryCompleteReferralAfterCvReview,
} from "@lamarin/db";
import { buildAiErrorMetadata } from "@/lib/ai/error-log";
import { resolveAiFeatureConfig } from "@/lib/ai/runtime-config";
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

const CV_BUILDER_BURST_LIMIT = 3 as const;
const CV_BUILDER_BURST_WINDOW_SECONDS = 60 as const;
const CV_BUILDER_DAILY_LIMIT = 10 as const;
const CV_BUILDER_DAILY_WINDOW_SECONDS = 86_400 as const;
const CV_BUILDER_INFLIGHT_LOCK_SECONDS = 65 as const;

export async function POST(req: Request) {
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

  const userId = auth.user.userId;

  const runtimeConfig = await timing.measure("ai.config", () =>
    resolveAiFeatureConfig("cv_builder"),
  );

  if (!runtimeConfig.isEnabled) {
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message:
        runtimeConfig.maintenanceMessage ??
        "Layanan AI CV Builder sedang dalam pemeliharaan sementara. Kamu tetap dapat mengedit atau mengunduh PDF secara manual (0 kredit).",
      requestId,
      timing,
    });
  }

  const bodyResult = await parseJsonBody(req, cvBuilderGenerateInputSchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const { clientRequestId, document: builderInput } = bodyResult.data;

  if (!hasMeaningfulBuilderContent(builderInput)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message:
        "Lengkapi Nama Lengkap serta minimal satu pengalaman, proyek, pendidikan, atau keahlian sebelum menyusun CV dengan AI.",
      requestId,
      timing,
    });
  }

  const totalInputChars = computeBuilderInputChars(builderInput);
  if (totalInputChars > MAX_BUILDER_INPUT_CHARS) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: `Total panjang catatan CV (${totalInputChars.toLocaleString("id-ID")} karakter) melebihi batas aman ${MAX_BUILDER_INPUT_CHARS.toLocaleString("id-ID")} karakter. Ringkas catatan yang tidak perlu lalu coba lagi.`,
      requestId,
      timing,
    });
  }

  const builderCreditCost = runtimeConfig.creditCost;
  const effectiveBurstLimit = runtimeConfig.burstLimitPerMin || CV_BUILDER_BURST_LIMIT;
  const effectiveDailyLimit = runtimeConfig.dailyQuotaLimit ?? CV_BUILDER_DAILY_LIMIT;

  let burstRl: CheckRateLimitResult;
  try {
    burstRl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:cv:builder:burst:${userId}`,
        limit: effectiveBurstLimit,
        windowSeconds: CV_BUILDER_BURST_WINDOW_SECONDS,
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

  if (!burstRl.allowed) {
    return rateLimitExceededResponse(
      burstRl,
      "Terlalu banyak permintaan AI CV Builder dalam waktu singkat. Silakan tunggu sebentar.",
      requestId,
    );
  }

  const lockBucketKey = `inflight:cv-builder:${userId}`;
  let lockToken: string | null;
  try {
    lockToken = await acquireInFlightLock(lockBucketKey, CV_BUILDER_INFLIGHT_LOCK_SECONDS);
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan AI CV Builder sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

  if (!lockToken) {
    return apiError({
      code: "ANALYSIS_IN_PROGRESS",
      status: 409,
      message: "Penyusunan CV dengan AI sedang diproses. Mohon tunggu hingga selesai.",
      requestId,
      timing,
    });
  }

  let reserved = false;
  const spendIdempotencyKey = `ai:cv_builder:${userId}:${requestId}`;
  let reservedBalanceSnapshot = 0;

  const refundReservedCredits = async (reason: string): Promise<number> => {
    if (!reserved || builderCreditCost <= 0) {
      return reservedBalanceSnapshot;
    }
    try {
      const refunded = await refundCreditsForAiAction({
        userId,
        amount: builderCreditCost,
        actionType: "cv_builder",
        originalIdempotencyKey: spendIdempotencyKey,
        description: `Refund otomatis AI CV Builder (${reason})`,
        referenceId: "cv_builder",
        metadataJson: {
          reason,
          ...(clientRequestId ? { clientRequestId } : {}),
        },
      });
      reserved = false;
      return refunded.balance;
    } catch {
      return reservedBalanceSnapshot;
    }
  };

  try {
    let dailyQuota: AiQuotaStatus;
    try {
      dailyQuota = await timing.measure("db.cv_builder.dailyQuota", () =>
        getAiUsageQuotaStatus({
          userId,
          actionType: "cv_builder",
          limit: effectiveDailyLimit,
          windowSeconds: CV_BUILDER_DAILY_WINDOW_SECONDS,
          includeStatuses: ["success", "error"],
        }),
      );
    } catch {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 503,
        message: "Layanan kuota harian AI CV Builder sementara tidak tersedia. Silakan coba lagi.",
        requestId,
        timing,
      });
    }

    if (dailyQuota.remaining <= 0) {
      return apiError({
        code: "RATE_LIMITED",
        status: 429,
        message:
          "Batas harian penyusunan CV dengan AI tercapai. Kamu tetap bisa menyunting atau mengunduh PDF secara manual (0 kredit).",
        requestId,
        timing,
        headers: buildBuilderQuotaHeaders(dailyQuota, CV_BUILDER_DAILY_WINDOW_SECONDS, {
          remainingOverride: 0,
          includeRetryAfter: true,
        }),
      });
    }

    if (builderCreditCost > 0) {
      const reservation = await timing.measure("db.credits.reserve", () =>
        reserveCreditsForAiAction({
          userId,
          amount: builderCreditCost,
          actionType: "cv_builder",
          description: builderInput.targetRole?.trim()
            ? `AI CV Builder · Target ${builderInput.targetRole.trim()}`
            : "AI CV Builder ATS",
          idempotencyKey: spendIdempotencyKey,
          referenceId: "cv_builder",
          metadataJson: {
            targetRole: builderInput.targetRole ?? null,
            language: builderInput.language,
            templateKey: builderInput.templateKey,
            ...(clientRequestId ? { clientRequestId } : {}),
          },
          assumeVerified: true,
        }),
      );

      if (!reservation.ok) {
        return apiError({
          code: "INSUFFICIENT_CREDITS",
          status: 402,
          message: `Kredit kamu (${reservation.balance} kredit) belum cukup untuk AI CV Builder yang membutuhkan ${reservation.required} kredit.`,
          requestId,
          timing,
          details: {
            required: reservation.required,
            balance: reservation.balance,
          },
        });
      }

      reserved = true;
      reservedBalanceSnapshot = reservation.balance;
    } else {
      reservedBalanceSnapshot = await getCreditBalanceForUser(userId, {
        assumeVerified: true,
      }).catch(() => 0);
    }

    const refundNoteSuffix =
      builderCreditCost > 0
        ? ` ${builderCreditCost} kredit telah dikembalikan otomatis ke dompetmu.`
        : "";

    const startedAt = Date.now();
    let aiResult: GenerateCvWithBuilderAiResult;
    try {
      aiResult = await timing.measure("ai.cv_builder.generate", () =>
        generateCvWithBuilderAi({
          document: builderInput,
          model: runtimeConfig.geminiModel,
          temperature: runtimeConfig.temperature,
          maxOutputTokens: runtimeConfig.maxOutputTokens,
          customGuidance: runtimeConfig.customGuidance,
        }),
      );
    } catch (err) {
      await recordAiUsageLog({
        userId,
        actionType: "cv_builder",
        status: "error",
        latencyMs: Math.max(0, Date.now() - startedAt),
        metadataJson: buildAiErrorMetadata(err, {
          reason: "cv_builder_ai_failed",
          language: builderInput.language,
        }),
      }).catch(() => undefined);

      const refundedBalance = await refundReservedCredits("ai_sibuk");
      return apiError({
        code: "AI_UNAVAILABLE",
        status: 503,
        message: `Layanan AI penyusun CV sedang mengalami gangguan sementara.${refundNoteSuffix}`,
        requestId,
        timing,
        details: {
          refunded: builderCreditCost > 0,
          creditBalance: refundedBalance,
        },
      });
    }

    const lintReport = lintCvBuilderDocument(aiResult.document);
    const parsedProfile = mapBuilderDocToParsedProfile(aiResult.document);
    const rawText = buildBuilderRawText(aiResult.document);
    const embeddingText = buildCvEmbeddingText(parsedProfile, aiResult.resolvedTargetRole);

    let embedding: number[];
    try {
      embedding = await timing.measure("ai.cv_builder.embed", () =>
        embedSingleText(embeddingText, {
          taskType: "RETRIEVAL_QUERY",
        }),
      );
      if (
        !Array.isArray(embedding) ||
        embedding.length === 0 ||
        embedding.every((val) => val === 0)
      ) {
        throw new Error("Invalid empty or zero embedding vector");
      }
    } catch (err) {
      await recordAiUsageLog({
        userId,
        actionType: "cv_builder",
        status: "error",
        latencyMs: Math.max(0, Date.now() - startedAt),
        metadataJson: buildAiErrorMetadata(err, {
          reason: "cv_builder_embedding_failed",
        }),
      }).catch(() => undefined);

      const refundedBalance = await refundReservedCredits("embedding_sibuk");
      return apiError({
        code: "AI_UNAVAILABLE",
        status: 503,
        message: `Layanan AI pencocokan CV sedang sibuk sementara.${refundNoteSuffix}`,
        requestId,
        timing,
        details: {
          refunded: builderCreditCost > 0,
          creditBalance: refundedBalance,
        },
      });
    }

    const labelTarget = aiResult.resolvedTargetRole.trim();
    const profileLabel = labelTarget
      ? `CV Builder ATS · ${labelTarget}`.slice(0, 80)
      : "CV Builder ATS";

    let saved: CvProfileClientDto;
    try {
      saved = await timing.measure("db.cv_builder.save", () =>
        saveBuilderCvProfile({
          userId,
          label: profileLabel,
          targetRole: aiResult.resolvedTargetRole,
          targetRoleSource: builderInput.targetRole?.trim()
            ? "user"
            : (parsedProfile.target_role_source ?? "auto_detected"),
          rawText,
          parsedJson: parsedProfile,
          reviewJson: lintReport.reviewJson,
          builderJson: aiResult.document,
          embedding,
        }),
      );
    } catch (err) {
      await recordAiUsageLog({
        userId,
        actionType: "cv_builder",
        status: "error",
        latencyMs: Math.max(0, Date.now() - startedAt),
        metadataJson: buildAiErrorMetadata(err, {
          reason: "cv_builder_db_save_failed",
        }),
      }).catch(() => undefined);

      const refundedBalance = await refundReservedCredits("gagal_simpan");
      return apiError({
        code: "INTERNAL_ERROR",
        status: 500,
        message: `Gagal menyimpan CV Builder ke profilmu.${refundNoteSuffix}`,
        requestId,
        timing,
        route: "/api/cv/builder/generate",
        cause: err,
        details: {
          refunded: builderCreditCost > 0,
          creditBalance: refundedBalance,
        },
      });
    }

    const latencyMs = Math.max(0, Date.now() - startedAt);
    await recordAiUsageLog({
      userId,
      actionType: "cv_builder",
      status: "success",
      latencyMs,
      metadataJson: {
        targetRole: aiResult.resolvedTargetRole,
        language: aiResult.document.language,
        templateKey: aiResult.document.templateKey,
        flaggedNeedsReviewCount: aiResult.flaggedNeedsReviewCount,
        suggestedSkillsCount: aiResult.suggestedSkillsCount,
        overallScore: lintReport.overallScore,
        ...(clientRequestId ? { clientRequestId } : {}),
      },
    }).catch(() => undefined);

    const referralRes = await tryCompleteReferralAfterCvReview(userId).catch(() => ({
      completed: false,
      inviteeCreditsAwarded: 0,
      inviteeBalance: undefined,
    }));

    const finalBalance =
      typeof referralRes.inviteeBalance === "number"
        ? referralRes.inviteeBalance
        : await getCreditBalanceForUser(userId, { assumeVerified: true }).catch(
            () => reservedBalanceSnapshot + (referralRes.inviteeCreditsAwarded ?? 0),
          );

    return apiSuccess(
      {
        cv: saved,
        builderDoc: saved.builderJson ?? aiResult.document,
        lintReport,
        resolvedTargetRole: aiResult.resolvedTargetRole,
        flaggedNeedsReviewCount: aiResult.flaggedNeedsReviewCount,
        suggestedSkillsCount: aiResult.suggestedSkillsCount,
        creditsCharged: builderCreditCost,
        creditBalance: finalBalance,
        referralRewarded: referralRes.completed,
        referralBonusCredits: referralRes.inviteeCreditsAwarded,
      },
      {
        status: 200,
        requestId,
        timing,
        headers: {
          ...burstRl.headers,
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (err) {
    const refundedBalance = await refundReservedCredits("error_tak_terduga");
    await recordAiUsageLog({
      userId,
      actionType: "cv_builder",
      status: "error",
      metadataJson: buildAiErrorMetadata(err, {
        reason: "cv_builder_unexpected_error",
      }),
    }).catch(() => undefined);

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Terjadi kesalahan saat menyusun CV Builder. Silakan coba lagi.",
      requestId,
      timing,
      route: "/api/cv/builder/generate",
      cause: err,
      details:
        builderCreditCost > 0 ? { refunded: true, creditBalance: refundedBalance } : undefined,
    });
  } finally {
    await releaseInFlightLock(lockBucketKey, lockToken).catch(() => undefined);
  }
}
