import { activateCvProfileByIdForUser, getCreditBalanceForUser, isValidUuid } from "@lamarin/db";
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
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const ACTIVATE_CV_RATE_LIMIT = 30 as const;
const ACTIVATE_CV_WINDOW_SECONDS = 60 as const;

const activateCvSchema = z
  .object({
    cvId: z.string().trim().min(1),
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
        bucketKey: `api:cv:activate:${auth.user.userId}`,
        limit: ACTIVATE_CV_RATE_LIMIT,
        windowSeconds: ACTIVATE_CV_WINDOW_SECONDS,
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
      "Terlalu banyak pergantian CV aktif. Silakan tunggu sebentar.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, activateCvSchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  if (!isValidUuid(bodyResult.data.cvId)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID CV tidak valid.",
      requestId,
      timing,
    });
  }

  try {
    const [cv, creditBalance] = await Promise.all([
      timing.measure("db.cv.activate", () =>
        activateCvProfileByIdForUser(auth.user.userId, bodyResult.data.cvId),
      ),
      timing.measure("db.credits.balance", () =>
        getCreditBalanceForUser(auth.user.userId, { assumeVerified: true }),
      ),
    ]);

    if (!cv) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Hasil analisis CV sebelumnya tidak ditemukan.",
        requestId,
        timing,
      });
    }

    return apiSuccess(
      {
        cv,
        cached: true,
        usedExisting: true,
        creditsCharged: 0,
        creditBalance,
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
      message: "Gagal memuat hasil analisis CV sebelumnya.",
      requestId,
      timing,
    });
  }
}
