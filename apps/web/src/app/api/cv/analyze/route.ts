import {
  type AnalyzeCvResult,
  analyzeCvWithGemini,
  buildCvEmbeddingText,
  computeBufferSha256,
  type ExtractedPdfTextResult,
  embedSingleText,
  extractTextFromPdfBuffer,
  InvalidPdfError,
  MAX_CV_PDF_BYTES,
  PdfOcrUnavailableError,
  UnreadablePdfError,
  validatePdfMagicBytes,
} from "@lamarin/ai";
import {
  type AiQuotaStatus,
  type CvProfileClientDto,
  findCvBySha256ForUser,
  getAiUsageQuotaStatus,
  recordAiUsageLog,
  saveAnalyzedCvProfile,
} from "@lamarin/db";
import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { acquireInFlightLock, releaseInFlightLock } from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CV_REVIEW_DAILY_LIMIT = 10 as const;
const CV_REVIEW_WINDOW_SECONDS = 86_400 as const;

const ALLOWED_PDF_MIME_TYPES: Record<string, true> = {
  "": true,
  "application/pdf": true,
  "application/x-pdf": true,
  "application/octet-stream": true,
};

function isNamedError(err: unknown, name: string): err is Error {
  return err instanceof Error && err.name === name;
}

function buildDailyQuotaHeaders(
  quota: AiQuotaStatus,
  options: { remainingOverride?: number; includeRetryAfter?: boolean } = {},
): Record<string, string> {
  const parsedResetMs = Date.parse(quota.resetAt);
  const nowMs = Date.now();
  const effectiveResetMs = Number.isFinite(parsedResetMs)
    ? parsedResetMs
    : nowMs + CV_REVIEW_WINDOW_SECONDS * 1000;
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

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Body permintaan harus berupa multipart/form-data yang valid.",
      requestId,
      timing,
    });
  }

  const rawFile = formData.get("file");
  if (!(rawFile instanceof File)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "File CV berformat PDF wajib dilampirkan.",
      requestId,
      timing,
    });
  }

  if (rawFile.size <= 0) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "File CV PDF tidak boleh kosong.",
      requestId,
      timing,
    });
  }

  if (rawFile.size > MAX_CV_PDF_BYTES) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Ukuran file CV PDF maksimal 3 MB.",
      requestId,
      timing,
    });
  }

  if (!ALLOWED_PDF_MIME_TYPES[rawFile.type]) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Hanya file CV berformat PDF yang didukung.",
      requestId,
      timing,
    });
  }

  const rawTargetRole = formData.get("targetRole");
  let targetRole: string | undefined;
  if (rawTargetRole !== null) {
    if (typeof rawTargetRole !== "string") {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Target peran harus berupa teks.",
        requestId,
        timing,
      });
    }
    const trimmed = rawTargetRole.trim();
    if (trimmed.length > 120) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Target peran maksimal 120 karakter.",
        requestId,
        timing,
      });
    }
    if (trimmed.length > 0) {
      targetRole = trimmed;
    }
  }

  const bytes = new Uint8Array(await rawFile.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_CV_PDF_BYTES) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message:
        bytes.byteLength === 0
          ? "File CV PDF tidak boleh kosong."
          : "Ukuran file CV PDF maksimal 3 MB.",
      requestId,
      timing,
    });
  }

  if (!validatePdfMagicBytes(bytes)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "File yang diunggah bukan dokumen PDF yang valid.",
      requestId,
      timing,
    });
  }

  const fileSha256 = computeBufferSha256(bytes);
  const lockBucketKey = `inflight:cv:${userId}`;
  const lockToken = await acquireInFlightLock(lockBucketKey, 45);

  if (!lockToken) {
    return apiError({
      code: "ANALYSIS_IN_PROGRESS",
      status: 409,
      message: "Analisis CV sedang diproses. Mohon tunggu hingga proses sebelumnya selesai.",
      requestId,
      timing,
    });
  }

  try {
    const cached = await timing.measure("db.cv.sha256", () =>
      findCvBySha256ForUser(userId, fileSha256, targetRole),
    );
    if (cached) {
      return apiSuccess(
        {
          cv: cached,
          cached: true,
          usedOcrFallback: false,
        },
        {
          status: 200,
          requestId,
          timing,
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    }

    const quota = await timing.measure("db.cv.quota", () =>
      getAiUsageQuotaStatus({
        userId,
        actionType: "cv_review",
        limit: CV_REVIEW_DAILY_LIMIT,
        windowSeconds: CV_REVIEW_WINDOW_SECONDS,
      }),
    );

    if (quota.remaining <= 0) {
      return apiError({
        code: "RATE_LIMITED",
        status: 429,
        message: "Batas analisis CV harian tercapai (maksimal 10 kali per hari). Coba lagi besok.",
        requestId,
        timing,
        headers: buildDailyQuotaHeaders(quota, {
          remainingOverride: 0,
          includeRetryAfter: true,
        }),
      });
    }

    const startedAt = Date.now();

    let extracted: ExtractedPdfTextResult;
    try {
      extracted = await timing.measure("pdf.extract", () =>
        extractTextFromPdfBuffer(bytes, {
          allowGeminiOcr: Boolean(
            process.env.GEMINI_API_KEY?.trim() || process.env.GEMINI_API_KEYS?.trim(),
          ),
        }),
      );
    } catch (err) {
      if (err instanceof InvalidPdfError || isNamedError(err, "InvalidPdfError")) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: err instanceof Error && err.message ? err.message : "Dokumen PDF tidak valid.",
          requestId,
          timing,
        });
      }
      if (err instanceof UnreadablePdfError || isNamedError(err, "UnreadablePdfError")) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 422,
          message:
            err instanceof Error && err.message
              ? err.message
              : "Teks PDF tidak dapat dibaca. Pastikan PDF tidak terkunci atau terlalu buram.",
          requestId,
          timing,
        });
      }
      if (err instanceof PdfOcrUnavailableError || isNamedError(err, "PdfOcrUnavailableError")) {
        try {
          await recordAiUsageLog({
            userId,
            actionType: "cv_review",
            status: "error",
            latencyMs: Date.now() - startedAt,
            metadataJson: {
              reason: "ocr_unavailable",
              fileSha256,
            },
          });
        } catch {
          // Best-effort error log
        }
        return apiError({
          code: "AI_UNAVAILABLE",
          status: 503,
          message:
            err instanceof Error && err.message
              ? err.message
              : "Layanan AI untuk membaca PDF hasil pindai sedang tidak tersedia. Silakan coba lagi sebentar lagi.",
          requestId,
          timing,
        });
      }
      throw err;
    }

    let analysis: AnalyzeCvResult;
    try {
      analysis = await timing.measure("ai.cv.analyze", () =>
        analyzeCvWithGemini({
          rawText: extracted.rawText,
          targetRole,
          allowFallback: false,
        }),
      );
      if (analysis.usedFallback) {
        throw new Error("Fallback CV analysis cannot be cached");
      }
    } catch {
      try {
        await recordAiUsageLog({
          userId,
          actionType: "cv_review",
          status: "error",
          latencyMs: Date.now() - startedAt,
          metadataJson: {
            reason: "cv_analysis_failed",
            usedOcrFallback: extracted.usedOcrFallback,
            fileSha256,
          },
        });
      } catch {
        // Best-effort error log
      }
      return apiError({
        code: "AI_UNAVAILABLE",
        status: 503,
        message:
          "Layanan AI CV Review sedang tidak tersedia sementara. Silakan coba lagi sebentar lagi.",
        requestId,
        timing,
      });
    }

    const resolvedTargetRole = targetRole ?? analysis.resolvedTargetRole;
    const embeddingText = buildCvEmbeddingText(analysis.parsedProfile, resolvedTargetRole);
    let embedding: number[];
    try {
      embedding = await timing.measure("ai.cv.embed", () =>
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
    } catch {
      try {
        await recordAiUsageLog({
          userId,
          actionType: "cv_review",
          status: "error",
          latencyMs: Date.now() - startedAt,
          metadataJson: {
            reason: "cv_embedding_failed",
            usedOcrFallback: extracted.usedOcrFallback,
            fileSha256,
          },
        });
      } catch {
        // Best-effort error log
      }
      return apiError({
        code: "AI_UNAVAILABLE",
        status: 503,
        message:
          "Layanan AI untuk pencocokan CV sedang tidak tersedia. Silakan coba lagi sebentar lagi.",
        requestId,
        timing,
      });
    }

    let storagePath: string | null = null;
    try {
      const admin = createAdminSupabaseClient();
      const candidatePath = `${userId}/${crypto.randomUUID()}.pdf`;
      const { error: uploadError } = await admin.storage
        .from("cv-files")
        .upload(candidatePath, bytes, {
          contentType: "application/pdf",
          upsert: false,
        });
      if (!uploadError) {
        storagePath = candidatePath;
      }
    } catch {
      storagePath = null;
    }

    let saved: CvProfileClientDto;
    try {
      saved = await timing.measure("db.cv.save", () =>
        saveAnalyzedCvProfile({
          userId,
          targetRole: resolvedTargetRole,
          targetRoleSource: targetRole ? "user" : analysis.targetRoleSource,
          sourceType: "pdf",
          storagePath,
          fileName: rawFile.name || "cv.pdf",
          fileSizeBytes: bytes.byteLength,
          fileSha256,
          rawText: extracted.rawText,
          parsedJson: analysis.parsedProfile,
          reviewJson: analysis.review,
          embedding,
        }),
      );
    } catch (saveErr) {
      if (storagePath) {
        try {
          const admin = createAdminSupabaseClient();
          await admin.storage.from("cv-files").remove([storagePath]);
        } catch {
          // Best-effort orphan file cleanup
        }
      }
      throw saveErr;
    }

    const latencyMs = Date.now() - startedAt;
    try {
      await recordAiUsageLog({
        userId,
        actionType: "cv_review",
        status: "success",
        latencyMs,
        metadataJson: {
          usedOcrFallback: extracted.usedOcrFallback,
          fileSha256,
        },
      });
    } catch {
      // Best-effort usage audit log
    }

    return apiSuccess(
      {
        cv: saved,
        cached: false,
        usedOcrFallback: extracted.usedOcrFallback,
        usedFallbackAnalysis: false,
      },
      {
        status: 201,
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
    try {
      await releaseInFlightLock(lockBucketKey, lockToken);
    } catch {
      // Ignore lock release failure during cleanup
    }
  }
}
