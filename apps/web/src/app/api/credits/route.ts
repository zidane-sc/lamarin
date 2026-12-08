import { CREDIT_MISSIONS, CREDIT_PACKAGE_LIST, getCreditOverviewForUser } from "@lamarin/db";
import { resolveEffectiveAiCreditCosts } from "@/lib/ai/runtime-config";
import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { getMidtransPublicConfig } from "@/lib/payments/midtrans";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const CREDITS_GET_RATE_LIMIT = 60 as const;
const CREDITS_GET_WINDOW_SECONDS = 60 as const;

export async function GET() {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:credits:get:${auth.user.userId}`,
        limit: CREDITS_GET_RATE_LIMIT,
        windowSeconds: CREDITS_GET_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan data kredit. Silakan tunggu sebentar.",
      requestId,
    );
  }

  try {
    const [overview, costs] = await Promise.all([
      timing.measure("db.credits.overview", () =>
        getCreditOverviewForUser(auth.user.userId, { assumeVerified: true }),
      ),
      timing.measure("ai.costs", () => resolveEffectiveAiCreditCosts()),
    ]);

    return apiSuccess(
      {
        overview,
        packages: CREDIT_PACKAGE_LIST,
        costs,
        missionsConfig: CREDIT_MISSIONS,
        youtubeIntroUrl: process.env.NEXT_PUBLIC_YOUTUBE_INTRO_URL?.trim() || null,
        midtrans: getMidtransPublicConfig(),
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
      message: "Gagal memuat informasi dompet dan misi kredit.",
      requestId,
      timing,
    });
  }
}
