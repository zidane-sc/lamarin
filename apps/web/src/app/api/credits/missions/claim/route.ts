import { claimAutoMissionForUser } from "@lamarin/db";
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

const MISSION_CLAIM_RATE_LIMIT = 20 as const;
const MISSION_CLAIM_WINDOW_SECONDS = 60 as const;

const claimMissionSchema = z
  .object({
    missionKey: z.enum(["complete_profile", "share_cv_score"]),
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
        bucketKey: `api:credits:mission-claim:${auth.user.userId}`,
        limit: MISSION_CLAIM_RATE_LIMIT,
        windowSeconds: MISSION_CLAIM_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan klaim misi. Silakan tunggu sebentar.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, claimMissionSchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  try {
    const result = await timing.measure("db.credits.claimMission", () =>
      claimAutoMissionForUser({
        userId: auth.user.userId,
        missionKey: bodyResult.data.missionKey,
        assumeVerified: true,
      }),
    );

    if (!result.ok) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: result.message,
        requestId,
        timing,
        details: {
          reason: result.reason,
          balance: result.balance,
        },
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
      message: "Gagal memproses klaim misi kredit. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
