import { applyReferralCodeForUser } from "@lamarin/db";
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

const REFERRAL_APPLY_RATE_LIMIT = 10 as const;
const REFERRAL_APPLY_WINDOW_SECONDS = 300 as const;

const applyReferralSchema = z
  .object({
    referralCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^LMR-[A-Z0-9]{6,10}$/, "Format kode referral tidak valid (contoh: LMR-AB12CD)."),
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
        bucketKey: `api:credits:referral:${auth.user.userId}`,
        limit: REFERRAL_APPLY_RATE_LIMIT,
        windowSeconds: REFERRAL_APPLY_WINDOW_SECONDS,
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
      "Terlalu banyak percobaan kode referral. Tunggu beberapa menit sebelum mencoba lagi.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, applyReferralSchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  try {
    const result = await timing.measure("db.credits.applyReferral", () =>
      applyReferralCodeForUser({
        inviteeUserId: auth.user.userId,
        inviteeEmail: auth.user.email,
        referralCode: bodyResult.data.referralCode,
      }),
    );

    if (!result.ok) {
      const status =
        result.reason === "INVALID_REFERRAL_CODE" || result.reason === "SELF_REFERRAL" ? 400 : 409;
      return apiError({
        code: status === 400 ? "VALIDATION_ERROR" : "CONFLICT",
        status,
        message: result.message,
        requestId,
        timing,
        details: { reason: result.reason },
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      });
    }

    return apiSuccess(result, {
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menerapkan kode referral. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
