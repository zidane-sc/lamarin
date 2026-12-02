import { z } from "zod";
import { apiError, apiSuccess, generateRequestId, parseJsonBody } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import {
  assertSameOrigin,
  buildOriginErrorResponse,
  clientIpHash,
  getRateLimitSalt,
  getTrustedAppOrigin,
  hashValueWithSalt,
} from "@/lib/security";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";
import { isValidEmail } from "@/lib/validation/auth";

export const dynamic = "force-dynamic";

const resendVerificationSchema = z
  .object({
    email: z
      .string()
      .trim()
      .max(254, "Format email maksimal 254 karakter.")
      .refine(isValidEmail, { message: "Format email tidak valid." }),
  })
  .strict();

export async function POST(req: Request) {
  const requestId = generateRequestId();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const parsed = await parseJsonBody(req, resendVerificationSchema, {
    maxBytes: 4096,
    requestId,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();

  let rateLimitSalt: string;
  let ipHash: string;
  try {
    rateLimitSalt = getRateLimitSalt();
    ipHash = clientIpHash(req);
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      message: "Konfigurasi keamanan server belum lengkap.",
      requestId,
    });
  }

  const emailHash = hashValueWithSalt(normalizedEmail, rateLimitSalt);

  let emailLimit: CheckRateLimitResult;
  try {
    const ipLimit = await checkRateLimit({
      bucketKey: `resend-verification:ip:${ipHash}`,
      limit: 10,
      windowSeconds: 900,
    });
    if (!ipLimit.allowed) {
      return rateLimitExceededResponse(
        ipLimit,
        "Terlalu banyak permintaan dari jaringan ini. Coba lagi beberapa menit lagi.",
        requestId,
      );
    }

    emailLimit = await checkRateLimit({
      bucketKey: `resend-verification:email:${emailHash}`,
      limit: 1,
      windowSeconds: 60,
    });
    if (!emailLimit.allowed) {
      return rateLimitExceededResponse(
        emailLimit,
        "Email verifikasi baru saja dikirim. Tunggu 1 menit sebelum meminta ulang.",
        requestId,
      );
    }
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan verifikasi sementara tidak tersedia. Coba lagi beberapa saat.",
      requestId,
    });
  }

  if (!hasSupabasePublicEnv()) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan autentikasi belum dikonfigurasi.",
      requestId,
    });
  }

  const appOrigin = getTrustedAppOrigin(req);
  if (!appOrigin) {
    return apiError({
      code: "INTERNAL_ERROR",
      message: "Konfigurasi domain aplikasi belum lengkap.",
      requestId,
    });
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: normalizedEmail,
      options: {
        emailRedirectTo: `${appOrigin}/auth/confirm?next=/cv`,
      },
    });

    if (error?.status === 429) {
      return apiError({
        code: "RATE_LIMITED",
        status: 429,
        message: "Terlalu banyak permintaan pengiriman email. Coba lagi beberapa saat.",
        requestId,
      });
    }

    if (error?.status && error.status >= 500) {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 503,
        message: "Layanan pengiriman email sementara mengalami gangguan.",
        requestId,
      });
    }

    return apiSuccess(
      { sent: true },
      {
        requestId,
        headers: {
          ...emailLimit.headers,
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pengiriman email sementara tidak dapat dijangkau.",
      requestId,
    });
  }
}
