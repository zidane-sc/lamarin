import { getAdminUserDetail, isValidUuid } from "@lamarin/db";
import type { AdminUserAuthStatusDto } from "@/lib/admin/types";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function fetchSupabaseAuthStatusBestEffort(userId: string): Promise<AdminUserAuthStatusDto> {
  try {
    const adminSupabase = createAdminSupabaseClient();
    const { data, error } = await adminSupabase.auth.admin.getUserById(userId);
    if (error || !data.user) {
      return {
        available: false,
        bannedUntil: null,
        isBanned: false,
        lastSignInAt: null,
        emailConfirmedAt: null,
        providers: [],
      };
    }

    const u = data.user;
    const bannedUntil =
      typeof u.banned_until === "string" && u.banned_until.trim().length > 0
        ? u.banned_until
        : null;
    const bannedMs = bannedUntil ? Date.parse(bannedUntil) : Number.NaN;
    const isBanned = Number.isFinite(bannedMs) && bannedMs > Date.now();
    const providersRaw = u.app_metadata?.providers;
    const providers = Array.isArray(providersRaw)
      ? providersRaw.filter((p): p is string => typeof p === "string")
      : typeof u.app_metadata?.provider === "string"
        ? [u.app_metadata.provider]
        : [];

    return {
      available: true,
      bannedUntil,
      isBanned,
      lastSignInAt: u.last_sign_in_at ?? null,
      emailConfirmedAt: u.email_confirmed_at ?? null,
      providers,
    };
  } catch {
    return {
      available: false,
      bannedUntil: null,
      isBanned: false,
      lastSignInAt: null,
      emailConfirmedAt: null,
      providers: [],
    };
  }
}

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID pengguna tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:users:detail:${auth.user.userId}`,
        limit: 90,
        windowSeconds: 60,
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
      "Terlalu banyak permintaan detail pengguna. Tunggu sebentar.",
      requestId,
    );
  }

  try {
    const [detail, authStatus] = await timing.measure("db_user_detail", () =>
      Promise.all([getAdminUserDetail(id), fetchSupabaseAuthStatusBestEffort(id)]),
    );
    if (!detail) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Pengguna tidak ditemukan.",
        requestId,
        timing,
      });
    }

    return apiSuccess(
      { detail, authStatus },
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
      message: "Gagal memuat detail lengkap pengguna.",
      requestId,
      timing,
    });
  }
}
