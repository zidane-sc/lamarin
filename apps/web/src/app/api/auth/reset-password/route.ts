import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth";
import {
  buildAuthCookieOptions,
  hasValidRecoverySession,
  isSecureCookieContext,
  RECOVERY_PROOF_COOKIE_NAME,
} from "@/lib/auth/tokens";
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
import { assertSameOrigin, buildOriginErrorResponse, getTrustedAppOrigin } from "@/lib/security";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";
import { MIN_PASSWORD_LENGTH } from "@/lib/validation/auth";

export const dynamic = "force-dynamic";

const RESET_PASSWORD_RATE_LIMIT = 5 as const;
const RESET_PASSWORD_WINDOW_SECONDS = 900 as const;

const resetPasswordBodySchema = z
  .object({
    password: z
      .string()
      .min(
        MIN_PASSWORD_LENGTH,
        `Kata sandi baru minimal harus terdiri dari ${MIN_PASSWORD_LENGTH} karakter.`,
      )
      .max(128, "Kata sandi maksimal 128 karakter."),
  })
  .strict();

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

  const auth = await requireVerifiedUser(requestId);
  if (!auth.ok) {
    return auth.response;
  }

  const userId = auth.user.userId;

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:auth:reset-password:${userId}`,
        limit: RESET_PASSWORD_RATE_LIMIT,
        windowSeconds: RESET_PASSWORD_WINDOW_SECONDS,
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
      "Terlalu banyak percobaan ubah kata sandi. Tunggu beberapa menit sebelum mencoba lagi.",
      requestId,
    );
  }

  const hasRecovery = await timing.measure("auth.recoveryProof", () =>
    hasValidRecoverySession(userId),
  );
  if (!hasRecovery) {
    return apiError({
      code: "FORBIDDEN",
      status: 403,
      message:
        "Sesi pemulihan kata sandi tidak ditemukan atau sudah kedaluwarsa. Minta tautan baru.",
      requestId,
      timing,
    });
  }

  const bodyResult = await parseJsonBody(req, resetPasswordBodySchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await timing.measure("auth.updatePassword", () =>
      supabase.auth.updateUser({
        password: bodyResult.data.password,
      }),
    );

    if (error) {
      const lowered = error.message.toLowerCase();
      if (lowered.includes("session") || lowered.includes("authenticated")) {
        return apiError({
          code: "FORBIDDEN",
          status: 403,
          message: "Sesi atur ulang kata sandi tidak ditemukan atau tautan sudah kedaluwarsa.",
          requestId,
          timing,
        });
      }
      if (lowered.includes("different from the old password") || lowered.includes("same")) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: "Kata sandi baru harus berbeda dari kata sandi sebelumnya.",
          requestId,
          timing,
        });
      }
      if (lowered.includes("password")) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: `Kata sandi baru harus terdiri dari minimal ${MIN_PASSWORD_LENGTH} karakter yang aman.`,
          requestId,
          timing,
        });
      }
      return apiError({
        code: "INTERNAL_ERROR",
        status: 500,
        message: "Gagal memperbarui kata sandi. Silakan coba lagi.",
        requestId,
        timing,
      });
    }

    let otherSessionsRevoked = false;
    try {
      const { error: signOutError } = await timing.measure("auth.revokeOtherSessions", () =>
        supabase.auth.signOut({ scope: "others" }),
      );
      if (signOutError) {
        console.warn("[auth/reset-password] failed to revoke other sessions", {
          requestId,
          userId,
        });
      } else {
        otherSessionsRevoked = true;
      }
    } catch {
      console.warn("[auth/reset-password] error revoking other sessions", {
        requestId,
        userId,
      });
    }

    const response = apiSuccess(
      {
        updated: true,
        otherSessionsRevoked,
      },
      {
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "no-store",
        },
      },
    );

    const secureCookies = isSecureCookieContext(getTrustedAppOrigin(req));
    response.cookies.set(RECOVERY_PROOF_COOKIE_NAME, "", buildAuthCookieOptions(secureCookies, 0));
    return response;
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Terjadi gangguan koneksi saat menyimpan kata sandi baru.",
      requestId,
      timing,
    });
  }
}
