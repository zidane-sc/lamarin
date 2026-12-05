import {
  type AnalyzeCvResult,
  analyzeCvWithGemini,
  buildCvEmbeddingText,
  computeBufferSha256,
  type ExtractedPdfTextResult,
  embedSingleText,
  extractTextFromPdfBuffer,
  getCvPresetByKey,
  InvalidPdfError,
  MAX_CV_ANALYSIS_CHARS,
  MAX_CV_PDF_BYTES,
  MIN_EXTRACTED_PDF_CHARS,
  PdfOcrUnavailableError,
  sanitizeExtractedCvText,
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
import { z } from "zod";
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

const CV_REVIEW_DAILY_LIMIT = 10 as const;
const CV_REVIEW_DAILY_ATTEMPT_LIMIT = 15 as const;
const CV_REVIEW_WINDOW_SECONDS = 86_400 as const;
const CV_REVIEW_BURST_LIMIT = 5 as const;
const CV_REVIEW_BURST_WINDOW_SECONDS = 60 as const;
const CV_INFLIGHT_LOCK_SECONDS = 65 as const;
const MAX_CV_MULTIPART_BYTES = MAX_CV_PDF_BYTES + 65_536;
const MAX_UPLOAD_FILENAME_CHARS = 180;

const ALLOWED_PDF_MIME_TYPES: Record<string, true> = {
  "": true,
  "application/pdf": true,
  "application/x-pdf": true,
  "application/octet-stream": true,
};

function isNamedError(err: unknown, name: string): err is Error {
  return err instanceof Error && err.name === name;
}

function didAttemptOcr(err: unknown): boolean {
  if (err instanceof UnreadablePdfError) {
    return err.ocrAttempted === true;
  }
  return (
    typeof err === "object" && err !== null && "ocrAttempted" in err && err.ocrAttempted === true
  );
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function sanitizeUploadFileName(rawName: string | undefined): string {
  if (!rawName || typeof rawName !== "string") {
    return "cv.pdf";
  }

  const baseName = rawName.split(/[\\/]/).pop() ?? "";
  let cleaned = "";
  for (let i = 0; i < baseName.length; i += 1) {
    const code = baseName.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      continue;
    }
    cleaned += baseName[i];
  }

  const trimmed = cleaned.trim().slice(0, MAX_UPLOAD_FILENAME_CHARS);
  return trimmed.length > 0 ? trimmed : "cv.pdf";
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

const jsonAnalyzeSchema = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("preset"),
      presetKey: z.string().trim().min(1).max(60),
      targetRole: z.string().trim().max(120).optional().nullable(),
    })
    .strict(),
  z
    .object({
      mode: z.literal("text"),
      rawText: z.string().max(MAX_CV_ANALYSIS_CHARS * 2),
      targetRole: z.string().trim().max(120).optional().nullable(),
    })
    .strict(),
]);

async function handleJsonCvAnalyze(
  req: Request,
  userId: string,
  requestId: string,
  timing: ServerTiming,
) {
  const parsedBody = await parseJsonBody(req, jsonAnalyzeSchema, {
    maxBytes: 65_536,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const body = parsedBody.data;
  const rawTargetRole = body.targetRole?.trim() ?? "";
  if (rawTargetRole && hasControlCharacters(rawTargetRole)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Target peran mengandung karakter tidak valid.",
      requestId,
      timing,
    });
  }
  const targetRole = rawTargetRole.length > 0 ? rawTargetRole : undefined;

  let burstRl: CheckRateLimitResult;
  try {
    burstRl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:cv:analyze:burst:${userId}`,
        limit: CV_REVIEW_BURST_LIMIT,
        windowSeconds: CV_REVIEW_BURST_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan analisis CV dalam waktu singkat. Silakan tunggu sebentar.",
      requestId,
    );
  }

  const lockBucketKey = `inflight:cv:${userId}`;
  let lockToken: string | null;
  try {
    lockToken = await acquireInFlightLock(lockBucketKey, CV_INFLIGHT_LOCK_SECONDS);
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan analisis CV sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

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
    if (body.mode === "preset") {
      const preset = getCvPresetByKey(body.presetKey);
      if (!preset) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: "Contoh CV tidak dikenali.",
          requestId,
          timing,
        });
      }

      const resolvedTargetRole = targetRole ?? preset.targetRole;
      const presetSha256 = computeBufferSha256(new TextEncoder().encode(`preset:${preset.key}`));
      const cached = await timing.measure("db.cv.sha256", () =>
        findCvBySha256ForUser(userId, presetSha256, targetRole),
      );
      if (cached) {
        return apiSuccess(
          {
            cv: cached,
            cached: true,
            usedOcrFallback: false,
            usedFallbackAnalysis: false,
          },
          {
            status: 200,
            requestId,
            timing,
            headers: { "Cache-Control": "no-store" },
          },
        );
      }

      const parsedProfile = targetRole
        ? {
            ...preset.parsedProfile,
            target_role_used: targetRole,
            target_role_source: "user" as const,
          }
        : preset.parsedProfile;

      const embeddingText = buildCvEmbeddingText(parsedProfile, resolvedTargetRole);
      let embedding: number[];
      try {
        embedding = await timing.measure("ai.cv.embed", () =>
          embedSingleText(embeddingText, { taskType: "RETRIEVAL_QUERY" }),
        );
        if (
          !Array.isArray(embedding) ||
          embedding.length === 0 ||
          embedding.every((val) => val === 0)
        ) {
          throw new Error("Invalid empty or zero embedding vector");
        }
      } catch {
        return apiError({
          code: "AI_UNAVAILABLE",
          status: 503,
          message:
            "Layanan AI untuk pencocokan contoh CV sedang tidak tersedia. Silakan coba lagi sebentar lagi.",
          requestId,
          timing,
        });
      }

      const saved = await timing.measure("db.cv.save", () =>
        saveAnalyzedCvProfile({
          userId,
          label: preset.title,
          targetRole: resolvedTargetRole,
          targetRoleSource: targetRole ? "user" : preset.targetRoleSource,
          sourceType: "preset",
          presetKey: preset.key,
          storagePath: null,
          fileName: `${preset.key}.preset`,
          fileSizeBytes: new TextEncoder().encode(preset.rawText).byteLength,
          fileSha256: presetSha256,
          rawText: preset.rawText,
          parsedJson: parsedProfile,
          reviewJson: preset.review,
          embedding,
        }),
      );

      return apiSuccess(
        {
          cv: saved,
          cached: false,
          usedOcrFallback: false,
          usedFallbackAnalysis: false,
        },
        {
          status: 201,
          requestId,
          timing,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    // mode === "text"
    const sanitizedText = sanitizeExtractedCvText(body.rawText, MAX_CV_ANALYSIS_CHARS);
    if (sanitizedText.length < MIN_EXTRACTED_PDF_CHARS) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: `Teks CV minimal ${MIN_EXTRACTED_PDF_CHARS} karakter agar profil dan kecocokan dapat dianalisis akurat.`,
        requestId,
        timing,
      });
    }

    const textBytes = new TextEncoder().encode(sanitizedText);
    const textSha256 = computeBufferSha256(new TextEncoder().encode(`text:${sanitizedText}`));
    const cached = await timing.measure("db.cv.sha256", () =>
      findCvBySha256ForUser(userId, textSha256, targetRole),
    );
    if (cached) {
      return apiSuccess(
        {
          cv: cached,
          cached: true,
          usedOcrFallback: false,
          usedFallbackAnalysis: false,
        },
        {
          status: 200,
          requestId,
          timing,
          headers: { "Cache-Control": "no-store" },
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

    const attemptQuota = await timing.measure("db.cv.attemptQuota", () =>
      getAiUsageQuotaStatus({
        userId,
        actionType: "cv_review",
        limit: CV_REVIEW_DAILY_ATTEMPT_LIMIT,
        windowSeconds: CV_REVIEW_WINDOW_SECONDS,
        includeStatuses: ["success", "error"],
      }),
    );

    if (attemptQuota.remaining <= 0) {
      return apiError({
        code: "RATE_LIMITED",
        status: 429,
        message: "Batas percobaan analisis CV harian tercapai. Coba lagi besok.",
        requestId,
        timing,
        headers: buildDailyQuotaHeaders(attemptQuota, {
          remainingOverride: 0,
          includeRetryAfter: true,
        }),
      });
    }

    const startedAt = Date.now();
    let analysis: AnalyzeCvResult;
    try {
      analysis = await timing.measure("ai.cv.analyze", () =>
        analyzeCvWithGemini({
          rawText: sanitizedText,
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
            sourceType: "text",
            fileSha256: textSha256,
          },
        });
      } catch {
        // Best-effort log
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
        embedSingleText(embeddingText, { taskType: "RETRIEVAL_QUERY" }),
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
            sourceType: "text",
            fileSha256: textSha256,
          },
        });
      } catch {
        // Best-effort log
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

    const saved = await timing.measure("db.cv.save", () =>
      saveAnalyzedCvProfile({
        userId,
        targetRole: resolvedTargetRole,
        targetRoleSource: targetRole ? "user" : analysis.targetRoleSource,
        sourceType: "text",
        storagePath: null,
        fileName: "cv-tempel-teks.txt",
        fileSizeBytes: textBytes.byteLength,
        fileSha256: textSha256,
        rawText: sanitizedText,
        parsedJson: analysis.parsedProfile,
        reviewJson: analysis.review,
        embedding,
      }),
    );

    const latencyMs = Date.now() - startedAt;
    try {
      await recordAiUsageLog({
        userId,
        actionType: "cv_review",
        status: "success",
        latencyMs,
        metadataJson: {
          sourceType: "text",
          fileSha256: textSha256,
        },
      });
    } catch {
      // Best-effort usage log
    }

    return apiSuccess(
      {
        cv: saved,
        cached: false,
        usedOcrFallback: false,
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
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memproses analisis CV. Silakan coba lagi.",
      requestId,
      timing,
    });
  } finally {
    try {
      await releaseInFlightLock(lockBucketKey, lockToken);
    } catch {
      // Ignore lock release failure during cleanup
    }
  }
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

  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("application/json")) {
    return handleJsonCvAnalyze(req, userId, requestId, timing);
  }

  const rawContentLength = req.headers.get("content-length");
  if (rawContentLength) {
    const parsedLength = Number(rawContentLength);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_CV_MULTIPART_BYTES) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 413,
        message: "Ukuran file CV PDF maksimal 3 MB.",
        requestId,
        timing,
      });
    }
  }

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

  if (!Object.hasOwn(ALLOWED_PDF_MIME_TYPES, rawFile.type)) {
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
    if (hasControlCharacters(trimmed)) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Target peran mengandung karakter tidak valid.",
        requestId,
        timing,
      });
    }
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

  let burstRl: CheckRateLimitResult;
  try {
    burstRl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:cv:analyze:burst:${userId}`,
        limit: CV_REVIEW_BURST_LIMIT,
        windowSeconds: CV_REVIEW_BURST_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan analisis CV dalam waktu singkat. Silakan tunggu sebentar.",
      requestId,
    );
  }

  const fileSha256 = computeBufferSha256(bytes);
  const safeFileName = sanitizeUploadFileName(rawFile.name);
  const lockBucketKey = `inflight:cv:${userId}`;

  let lockToken: string | null;
  try {
    lockToken = await acquireInFlightLock(lockBucketKey, CV_INFLIGHT_LOCK_SECONDS);
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan analisis CV sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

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

    const attemptQuota = await timing.measure("db.cv.attemptQuota", () =>
      getAiUsageQuotaStatus({
        userId,
        actionType: "cv_review",
        limit: CV_REVIEW_DAILY_ATTEMPT_LIMIT,
        windowSeconds: CV_REVIEW_WINDOW_SECONDS,
        includeStatuses: ["success", "error"],
      }),
    );

    if (attemptQuota.remaining <= 0) {
      return apiError({
        code: "RATE_LIMITED",
        status: 429,
        message:
          "Batas percobaan analisis CV harian tercapai. Pastikan file PDF jelas lalu coba lagi besok.",
        requestId,
        timing,
        headers: buildDailyQuotaHeaders(attemptQuota, {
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
        if (didAttemptOcr(err)) {
          try {
            await recordAiUsageLog({
              userId,
              actionType: "cv_review",
              status: "error",
              latencyMs: Date.now() - startedAt,
              metadataJson: {
                reason: "ocr_unreadable",
                ocrAttempted: true,
                fileSha256,
              },
            });
          } catch {
            // Best-effort error log
          }
        }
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
          fileName: safeFileName,
          fileSizeBytes: bytes.byteLength,
          fileSha256,
          rawText: extracted.rawText,
          parsedJson: analysis.parsedProfile,
          reviewJson: analysis.review,
          embedding,
        }),
      );
    } catch {
      try {
        await recordAiUsageLog({
          userId,
          actionType: "cv_review",
          status: "error",
          latencyMs: Date.now() - startedAt,
          metadataJson: {
            reason: "cv_save_failed",
            usedOcrFallback: extracted.usedOcrFallback,
            fileSha256,
          },
        });
      } catch {
        // Best-effort error log
      }
      if (storagePath) {
        try {
          const admin = createAdminSupabaseClient();
          await admin.storage.from("cv-files").remove([storagePath]);
        } catch {
          // Best-effort orphan file cleanup
        }
      }
      return apiError({
        code: "INTERNAL_ERROR",
        status: 500,
        message: "Gagal menyimpan hasil analisis CV. Silakan coba lagi.",
        requestId,
        timing,
      });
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
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memproses analisis CV. Silakan coba lagi.",
      requestId,
      timing,
    });
  } finally {
    try {
      await releaseInFlightLock(lockBucketKey, lockToken);
    } catch {
      // Ignore lock release failure during cleanup
    }
  }
}
