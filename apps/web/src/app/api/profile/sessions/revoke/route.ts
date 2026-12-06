import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const REVOKE_SESSIONS_RATE_LIMIT = 10 as const;
const REVOKE_SESSIONS_WINDOW_SECONDS = 300 as const;

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  if (!hasSupabasePublicEnv()) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan autentikasi sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const userId = auth.user.userId;

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api:profile:revoke-sessions", userId].join(":"),
        limit: REVOKE_SESSIONS_RATE_LIMIT,
        windowSeconds: REVOKE_SESSIONS_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan keluar sesi lain. Tunggu sebentar lalu coba lagi.",
      requestId,
    );
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await timing.measure("auth.revokeOtherSessions", () =>
      supabase.auth.signOut({ scope: "others" }),
    );

    if (error) {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 500,
        message: "Gagal mengeluarkan sesi di perangkat lain. Silakan coba lagi.",
        requestId,
        timing,
        headers: rl.headers,
      });
    }

    return apiSuccess(
      {
        revoked: true,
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
      message: "Terjadi kendala saat mengeluarkan sesi di perangkat lain. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
