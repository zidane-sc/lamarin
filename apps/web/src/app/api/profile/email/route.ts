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
import { assertSameOrigin, buildOriginErrorResponse, getTrustedAppOrigin } from "@/lib/security";
import {
  createServerSupabaseClient,
  createStatelessAnonSupabaseClient,
  hasSupabasePublicEnv,
} from "@/lib/supabase/server";
import { changeEmailBodySchema } from "@/lib/validation/profile";

export const dynamic = "force-dynamic";

const EMAIL_CHANGE_RATE_LIMIT = 5 as const;
const EMAIL_CHANGE_WINDOW_SECONDS = 900 as const;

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

  const appOrigin = getTrustedAppOrigin(req);
  if (!appOrigin) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Konfigurasi domain aplikasi belum lengkap.",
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
        bucketKey: ["api:profile:email", userId].join(":"),
        limit: EMAIL_CHANGE_RATE_LIMIT,
        windowSeconds: EMAIL_CHANGE_WINDOW_SECONDS,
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
      "Terlalu banyak percobaan ubah alamat email. Tunggu beberapa menit sebelum mencoba lagi.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, changeEmailBodySchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const normalizedNewEmail = bodyResult.data.newEmail.trim().toLowerCase();
  const currentPassword = bodyResult.data.currentPassword;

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

    const currentEmail = (userData.user.email ?? auth.user.email).trim().toLowerCase();
    if (normalizedNewEmail === currentEmail) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Alamat email baru harus berbeda dari alamat email saat ini.",
        requestId,
        timing,
        headers: rl.headers,
      });
    }

    const providerInfo = extractAuthProviderInfo(userData.user);
    if (providerInfo.hasPasswordProvider) {
      if (!currentPassword || currentPassword.length === 0) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: "Kata sandi saat ini wajib diisi untuk mengganti alamat email.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }

      const verifierClient = createStatelessAnonSupabaseClient();
      const { error: signInError } = await timing.measure("auth.verifyCurrentPassword", () =>
        verifierClient.auth.signInWithPassword({
          email: currentEmail,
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
          message: "Kata sandi saat ini tidak cocok. Periksa kembali sebelum mengganti email.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }
    }

    const nextTarget = encodeURIComponent("/profile?email_change=updated");
    const emailRedirectTo = `${appOrigin}/auth/confirm?type=email_change&flow=email_change&next=${nextTarget}`;

    const { data: updateData, error: updateError } = await timing.measure("auth.updateEmail", () =>
      supabase.auth.updateUser({ email: normalizedNewEmail }, { emailRedirectTo }),
    );

    if (updateError) {
      const lowered = updateError.message.toLowerCase();
      if (
        lowered.includes("already registered") ||
        lowered.includes("already exists") ||
        lowered.includes("email_exists") ||
        lowered.includes("already been registered")
      ) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 409,
          message: "Alamat email baru tersebut sudah digunakan oleh akun lain.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }
      if (
        lowered.includes("too many requests") ||
        lowered.includes("rate limit") ||
        lowered.includes("security purposes")
      ) {
        return apiError({
          code: "RATE_LIMITED",
          status: 429,
          message:
            "Permintaan ubah alamat email terlalu sering. Tunggu sebentar sebelum mencoba lagi.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }
      if (lowered.includes("reauthentication") || lowered.includes("nonce")) {
        return apiError({
          code: "FORBIDDEN",
          status: 403,
          message:
            "Demi keamanan akunmu, silakan keluar lalu masuk kembali sebelum mengubah alamat email.",
          requestId,
          timing,
          headers: rl.headers,
        });
      }
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message:
          "Gagal mengirim tautan konfirmasi ke alamat email baru. Periksa email dan coba lagi.",
        requestId,
        timing,
        headers: rl.headers,
      });
    }

    const pendingEmail =
      typeof updateData.user?.new_email === "string" && updateData.user.new_email.trim().length > 0
        ? updateData.user.new_email.trim().toLowerCase()
        : normalizedNewEmail;

    return apiSuccess(
      {
        pendingEmail,
        message:
          "Tautan konfirmasi telah dikirim. Periksa inbox email lama dan email barumu untuk menyelesaikan perubahan.",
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
      message: "Terjadi kendala saat memproses permintaan ganti email. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
