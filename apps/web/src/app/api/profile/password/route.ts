import { requireVerifiedUser } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import { extractAuthProviderInfo } from "@/lib/profile/overview";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";
import {
  createServerSupabaseClient,
  createStatelessAnonSupabaseClient,
  hasSupabasePublicEnv,
} from "@/lib/supabase/server";
import { MIN_PASSWORD_LENGTH } from "@/lib/validation/auth";
import { changePasswordBodySchema } from "@/lib/validation/profile";

export const dynamic = "force-dynamic";

const PASSWORD_CHANGE_RATE_LIMIT = 5 as const;
const PASSWORD_CHANGE_WINDOW_SECONDS = 900 as const;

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
        bucketKey: ["api:profile:password", userId].join(":"),
        limit: PASSWORD_CHANGE_RATE_LIMIT,
        windowSeconds: PASSWORD_CHANGE_WINDOW_SECONDS,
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

  const bodyResult = await parseJsonBody(req, changePasswordBodySchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const { currentPassword, newPassword } = bodyResult.data;

  try {
    const supabase = await createServerSupabaseClient();
    const { data: userData, error: userError } = await timing.measure("auth.getUser", () =>
      supabase.auth.getUser(),
    );

    if (userError || !userData.user) {
      return apiError({
        code: "UNAUTHENTICATED",
        status: 401,
        message: "Sesi akun tidak ditemukan. Silakan masuk kembali.",
        requestId,
        timing,
        headers: rl.headers,
      });
    }

    const providerInfo = extractAuthProviderInfo(userData.user);
    const hadPasswordProvider = providerInfo.hasPasswordProvider;

    if (hadPasswordProvider) {
      if (!currentPassword || currentPassword.length === 0) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: "Kata sandi saat ini wajib diisi untuk mengubah kata sandi.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }

      if (currentPassword === newPassword) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: "Kata sandi baru harus berbeda dari kata sandi saat ini.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }

      const verifyEmail = (userData.user.email ?? auth.user.email).trim();
      const verifierClient = createStatelessAnonSupabaseClient();
      const { error: signInError } = await timing.measure("auth.verifyCurrentPassword", () =>
        verifierClient.auth.signInWithPassword({
          email: verifyEmail,
          password: currentPassword,
        }),
      );

      if (signInError) {
        const lowered = signInError.message.toLowerCase();
        if (lowered.includes("too many requests") || lowered.includes("rate limit")) {
          return apiError({
            code: "RATE_LIMITED",
            status: 429,
            message:
              "Terlalu banyak percobaan verifikasi kata sandi. Tunggu beberapa saat sebelum mencoba lagi.",
            requestId,
            timing,
            headers: rl.headers,
          });
        }
        return apiError({
          code: "FORBIDDEN",
          status: 403,
          message: "Kata sandi saat ini tidak cocok. Periksa kembali atau gunakan Lupa Kata Sandi.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }
    }

    const { error: updateError } = await timing.measure("auth.updatePassword", () =>
      supabase.auth.updateUser({
        password: newPassword,
      }),
    );

    if (updateError) {
      const lowered = updateError.message.toLowerCase();
      if (lowered.includes("different from the old password") || lowered.includes("same")) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: "Kata sandi baru harus berbeda dari kata sandi sebelumnya.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }
      if (
        lowered.includes("reauthentication") ||
        lowered.includes("nonce") ||
        lowered.includes("session")
      ) {
        return apiError({
          code: "FORBIDDEN",
          status: 403,
          message:
            "Demi keamanan sesi akunmu, silakan keluar lalu masuk kembali sebelum memperbarui kata sandi.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }
      if (lowered.includes("too many requests") || lowered.includes("rate limit")) {
        return apiError({
          code: "RATE_LIMITED",
          status: 429,
          message:
            "Permintaan ubah kata sandi terlalu sering. Tunggu beberapa saat lalu coba lagi.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }
      if (lowered.includes("password")) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: `Kata sandi baru harus terdiri dari minimal ${MIN_PASSWORD_LENGTH} karakter yang aman.`,
          requestId,
          timing,
          headers: rl.headers,
        });
      }
      return apiError({
        code: "INTERNAL_ERROR",
        status: 500,
        message: "Gagal memperbarui kata sandi. Silakan coba lagi.",
        requestId,
        timing,
        headers: rl.headers,
      });
    }

    let otherSessionsRevoked = false;
    try {
      const { error: signOutError } = await timing.measure("auth.revokeOtherSessions", () =>
        supabase.auth.signOut({ scope: "others" }),
      );
      otherSessionsRevoked = !signOutError;
    } catch {
      otherSessionsRevoked = false;
    }

    return apiSuccess(
      {
        updated: true,
        hadPasswordProvider,
        hasPasswordProvider: true,
        otherSessionsRevoked,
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
      message: "Terjadi kendala saat memperbarui kata sandi. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
