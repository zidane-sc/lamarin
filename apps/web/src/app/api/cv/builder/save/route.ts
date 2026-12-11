import {
  buildBuilderRawText,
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
  recordAiUsageLog,
  saveBuilderCvProfile,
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

const MANUAL_SAVE_BURST_LIMIT = 10 as const;
const MANUAL_SAVE_BURST_WINDOW_SECONDS = 60 as const;
const REEMBED_LOCK_SECONDS = 30 as const;
const REEMBED_HOURLY_LIMIT = 15 as const;
const REEMBED_HOURLY_WINDOW_SECONDS = 3_600 as const;
const REEMBED_DAILY_LIMIT = 30 as const;
const REEMBED_DAILY_WINDOW_SECONDS = 86_400 as const;

const saveManualBuilderSchema = z
  .object({
    document: cvBuilderDocumentSchema,
  })
  .strict();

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

  const bodyResult = await parseJsonBody(req, saveManualBuilderSchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const userId = auth.user.userId;
  const doc = bodyResult.data.document;

  if (!hasMeaningfulBuilderContent(doc)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message:
        "Isi Nama Lengkap dan minimal satu bagian profil (pengalaman, proyek, pendidikan, atau skill) sebelum menyimpan.",
      requestId,
      timing,
    });
  }

  const totalInputChars = computeBuilderInputChars(doc);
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
        bucketKey: `api:cv:builder:save:${userId}`,
        limit: MANUAL_SAVE_BURST_LIMIT,
        windowSeconds: MANUAL_SAVE_BURST_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan penyimpanan CV dalam waktu singkat.",
      requestId,
    );
  }

  const lockBucketKey = `inflight:cv-patch:${userId}`;
  let lockToken: string | null;
  try {
    lockToken = await acquireInFlightLock(lockBucketKey, REEMBED_LOCK_SECONDS);
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan penyimpanan CV sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

  if (!lockToken) {
    return apiError({
      code: "ANALYSIS_IN_PROGRESS",
      status: 409,
      message: "Pembaruan CV sebelumnya masih diproses. Mohon tunggu sebentar.",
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
          limit: REEMBED_HOURLY_LIMIT,
          windowSeconds: REEMBED_HOURLY_WINDOW_SECONDS,
          includeStatuses: ["success", "error"],
        }),
      );
      dailyQuota = await timing.measure("db.cv_builder.reembedDaily", () =>
        getAiUsageQuotaStatus({
          userId,
          actionType: "cv_builder",
          operation: "cv_reembed",
          limit: REEMBED_DAILY_LIMIT,
          windowSeconds: REEMBED_DAILY_WINDOW_SECONDS,
          includeStatuses: ["success", "error"],
        }),
      );
    } catch {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 503,
        message: "Layanan kuota pembaruan profil sementara tidak tersedia. Silakan coba lagi.",
        requestId,
        timing,
      });
    }

    if (hourlyQuota.remaining <= 0) {
      return apiError({
        code: "RATE_LIMITED",
        status: 429,
        message:
          "Batas pembaruan embedding CV per jam tercapai (maksimal 15 kali/jam). Unduh PDF tetap dapat dilakukan langsung.",
        requestId,
        timing,
        headers: buildBuilderQuotaHeaders(hourlyQuota, REEMBED_HOURLY_WINDOW_SECONDS, {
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
          "Batas pembaruan embedding CV harian tercapai (maksimal 30 kali/hari). Unduh PDF tetap dapat dilakukan langsung.",
        requestId,
        timing,
        headers: buildBuilderQuotaHeaders(dailyQuota, REEMBED_DAILY_WINDOW_SECONDS, {
          remainingOverride: 0,
          includeRetryAfter: true,
        }),
      });
    }

    const lintReport = lintCvBuilderDocument(doc);
    const parsedProfile = mapBuilderDocToParsedProfile(doc);
    const rawText = buildBuilderRawText(doc);
    const resolvedTargetRole =
      doc.targetRole?.trim() ||
      parsedProfile.target_role_used ||
      doc.experiences[0]?.role.trim() ||
      null;
    const embeddingText = buildCvEmbeddingText(parsedProfile, resolvedTargetRole);

    const embedStartedAt = Date.now();
    let embedding: number[];
    try {
      embedding = await timing.measure("ai.cv_builder.manualEmbed", () =>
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
      await recordAiUsageLog({
        userId,
        actionType: "cv_builder",
        status: "success",
        latencyMs: Math.max(0, Date.now() - embedStartedAt),
        metadataJson: {
          operation: "cv_reembed",
          mode: "manual_save",
        },
      }).catch(() => undefined);
    } catch (err) {
      await recordAiUsageLog({
        userId,
        actionType: "cv_builder",
        status: "error",
        latencyMs: Math.max(0, Date.now() - embedStartedAt),
        metadataJson: buildAiErrorMetadata(err, {
          operation: "cv_reembed",
          mode: "manual_save",
          reason: "manual_save_embed_failed",
        }),
      }).catch(() => undefined);

      return apiError({
        code: "AI_UNAVAILABLE",
        status: 503,
        message:
          "Layanan pembaruan pencocokan lowongan sedang sibuk sementara. Kamu tetap bisa langsung menekan 'Unduh PDF ATS' di halaman ini.",
        requestId,
        timing,
      });
    }

    const profileLabel = resolvedTargetRole
      ? `CV Builder ATS · ${resolvedTargetRole}`.slice(0, 80)
      : "CV Builder ATS";

    const saved = await timing.measure("db.cv_builder.saveManual", () =>
      saveBuilderCvProfile({
        userId,
        label: profileLabel,
        targetRole: resolvedTargetRole,
        targetRoleSource: doc.targetRole?.trim() ? "user" : "auto_detected",
        rawText,
        parsedJson: parsedProfile,
        reviewJson: lintReport.reviewJson,
        builderJson: doc,
        embedding,
      }),
    );

    return apiSuccess(
      {
        cv: saved,
        builderDoc: saved.builderJson ?? doc,
        lintReport,
        creditsCharged: 0,
      },
      {
        status: 200,
        requestId,
        timing,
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
      message: "Gagal menyimpan draf CV Builder. Silakan coba lagi.",
      requestId,
      timing,
      route: "/api/cv/builder/save",
      cause: err,
    });
  } finally {
    await releaseInFlightLock(lockBucketKey, lockToken).catch(() => undefined);
  }
}
