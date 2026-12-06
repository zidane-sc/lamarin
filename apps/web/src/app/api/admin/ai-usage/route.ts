import { getGeminiKeyPoolFingerprints } from "@lamarin/ai";
import { getAdminAiUsageSummary } from "@lamarin/db";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ADMIN_AI_USAGE_GET_RATE_LIMIT = 60 as const;
const ADMIN_AI_USAGE_GET_WINDOW_SECONDS = 60 as const;

export async function GET() {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:ai-usage:get:${auth.user.userId}`,
        limit: ADMIN_AI_USAGE_GET_RATE_LIMIT,
        windowSeconds: ADMIN_AI_USAGE_GET_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan admin sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak permintaan monitoring AI admin. Silakan tunggu sebentar.",
      requestId,
    );
  }

  try {
    const poolKeySha8s = getGeminiKeyPoolFingerprints();
    const summary = await timing.measure("db_admin_ai_usage", () =>
      getAdminAiUsageSummary({ poolKeySha8s }),
    );

    return apiSuccess(
      { summary },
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
      message: "Gagal memuat ringkasan monitoring AI dan kuota kunci.",
      requestId,
      timing,
    });
  }
}
