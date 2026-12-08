import { findExistingCvDuplicateForUser, getCreditBalanceForUser } from "@lamarin/db";
import { z } from "zod";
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
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const CHECK_DUPLICATE_RATE_LIMIT = 30 as const;
const CHECK_DUPLICATE_WINDOW_SECONDS = 60 as const;

const checkDuplicateSchema = z
  .object({
    fileSha256: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[0-9a-f]{64}$/, "Hash SHA-256 PDF tidak valid."),
    targetRole: z.string().trim().max(120).optional().nullable(),
  })
  .strict();

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:cv:check-dup:${auth.user.userId}`,
        limit: CHECK_DUPLICATE_RATE_LIMIT,
        windowSeconds: CHECK_DUPLICATE_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak pemeriksaan berkas CV. Tunggu sebentar.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, checkDuplicateSchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  try {
    const [duplicate, creditBalance, runtimeConfig] = await Promise.all([
      timing.measure("db.cv.checkDuplicate", () =>
        findExistingCvDuplicateForUser(
          auth.user.userId,
          bodyResult.data.fileSha256,
          bodyResult.data.targetRole ?? undefined,
        ),
      ),
      timing.measure("db.credits.balance", () =>
        getCreditBalanceForUser(auth.user.userId, { assumeVerified: true }),
      ),
      timing.measure("ai.config", () => resolveAiFeatureConfig("cv_review")),
    ]);

    return apiSuccess(
      {
        exactMatch: duplicate.exactMatch,
        anySameFileMatch: duplicate.anySameFileMatch,
        creditBalance,
        requiredCredits: runtimeConfig.creditCost,
        isEnabled: runtimeConfig.isEnabled,
        maintenanceMessage: runtimeConfig.maintenanceMessage,
      },
      {
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memeriksa riwayat file CV.",
      requestId,
      timing,
    });
  }
}
