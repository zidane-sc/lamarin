import {
  getAdminUserAuthTarget,
  isValidUuid,
  recordAdminAuditLog,
  revokeUserAuthSessionsByAdmin,
  syncUserEmailVerifiedByAdmin,
} from "@lamarin/db";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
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
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const authModerateSchema = z
  .object({
    action: z.enum(["verify_email", "ban", "unban", "revoke_sessions"]),
    banDuration: z.enum(["24h", "168h", "720h", "876000h"]).default("720h"),
    reason: z
      .string()
      .trim()
      .min(4, "Alasan moderasi akun minimal 4 karakter.")
      .max(240, "Alasan moderasi akun maksimal 240 karakter."),
  })
  .strict();

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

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
        bucketKey: `api:admin:users:auth:${auth.user.userId}`,
        limit: 30,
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
      "Terlalu banyak aksi moderasi akun dalam waktu singkat.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, authModerateSchema, {
    maxBytes: 4096,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const { action, banDuration, reason } = bodyResult.data;

  const target = await timing.measure("db_target", () => getAdminUserAuthTarget(id));
  if (!target) {
    return apiError({
      code: "NOT_FOUND",
      status: 404,
      message: "Pengguna tidak ditemukan.",
      requestId,
      timing,
    });
  }

  if (target.id === auth.user.userId && (action === "ban" || action === "revoke_sessions")) {
    return apiError({
      code: "CONFLICT",
      status: 409,
      message: "Kamu tidak dapat menangguhkan atau mencabut sesi akun milikmu sendiri.",
      requestId,
      timing,
    });
  }

  if (action === "ban" && target.role === "admin") {
    return apiError({
      code: "CONFLICT",
      status: 409,
      message: "Turunkan peran admin ke user terlebih dahulu sebelum menangguhkan akun.",
      requestId,
      timing,
    });
  }

  try {
    if (action === "revoke_sessions") {
      const revoked = await timing.measure("db_revoke_sessions", () =>
        revokeUserAuthSessionsByAdmin(target.id),
      );

      if (!revoked.ok) {
        return apiError({
          code: "AI_UNAVAILABLE",
          status: 503,
          message: revoked.message,
          requestId,
          timing,
        });
      }

      try {
        await recordAdminAuditLog({
          adminUserId: auth.user.userId,
          adminEmail: auth.user.email,
          action: "user.auth_moderate",
          targetType: "user",
          targetId: target.id,
          targetLabel: target.email,
          summary: `Mencabut ${revoked.revokedCount} sesi aktif untuk ${target.email}. Alasan: ${reason}`,
          metadataJson: { action, revokedCount: revoked.revokedCount, reason },
        });
      } catch {
        // Best-effort audit logging
      }

      return apiSuccess(
        {
          action,
          userId: target.id,
          revokedCount: revoked.revokedCount,
          message: `Berhasil mencabut ${revoked.revokedCount} sesi aktif milik ${target.email}.`,
        },
        {
          requestId,
          timing,
          headers: { ...rl.headers, "Cache-Control": "private, no-store" },
        },
      );
    }

    const adminSupabase = createAdminSupabaseClient();

    if (action === "verify_email") {
      const { data, error } = await timing.measure("supabase_verify", () =>
        adminSupabase.auth.admin.updateUserById(target.id, {
          email_confirm: true,
        }),
      );

      if (error || !data.user) {
        return apiError({
          code: "AI_UNAVAILABLE",
          status: 503,
          message: error?.message ?? "Supabase Admin gagal memverifikasi email akun.",
          requestId,
          timing,
        });
      }

      const confirmedAt = data.user.email_confirmed_at
        ? new Date(data.user.email_confirmed_at)
        : new Date();
      await syncUserEmailVerifiedByAdmin(target.id, confirmedAt);

      try {
        await recordAdminAuditLog({
          adminUserId: auth.user.userId,
          adminEmail: auth.user.email,
          action: "user.auth_moderate",
          targetType: "user",
          targetId: target.id,
          targetLabel: target.email,
          summary: `Memverifikasi email ${target.email} secara manual via Supabase Admin. Alasan: ${reason}`,
          metadataJson: {
            action,
            emailConfirmedAt: confirmedAt.toISOString(),
            reason,
          },
        });
      } catch {
        // Best-effort audit log
      }

      return apiSuccess(
        {
          action,
          userId: target.id,
          emailConfirmedAt: confirmedAt.toISOString(),
          message: `Email ${target.email} berhasil diverifikasi secara manual.`,
        },
        {
          requestId,
          timing,
          headers: { ...rl.headers, "Cache-Control": "private, no-store" },
        },
      );
    }

    if (action === "ban") {
      const { data, error } = await timing.measure("supabase_ban", () =>
        adminSupabase.auth.admin.updateUserById(target.id, {
          ban_duration: banDuration,
        }),
      );

      if (error || !data.user) {
        return apiError({
          code: "AI_UNAVAILABLE",
          status: 503,
          message: error?.message ?? "Supabase Admin gagal menangguhkan akun.",
          requestId,
          timing,
        });
      }

      // Also clear active sessions best-effort
      await revokeUserAuthSessionsByAdmin(target.id);

      try {
        await recordAdminAuditLog({
          adminUserId: auth.user.userId,
          adminEmail: auth.user.email,
          action: "user.auth_moderate",
          targetType: "user",
          targetId: target.id,
          targetLabel: target.email,
          summary: `Menangguhkan akun ${target.email} (durasi ${banDuration}). Alasan: ${reason}`,
          metadataJson: {
            action,
            banDuration,
            bannedUntil: data.user.banned_until ?? null,
            reason,
          },
        });
      } catch {
        // Best-effort audit log
      }

      return apiSuccess(
        {
          action,
          userId: target.id,
          bannedUntil: data.user.banned_until ?? null,
          message: `Akun ${target.email} telah ditangguhkan (${banDuration}).`,
        },
        {
          requestId,
          timing,
          headers: { ...rl.headers, "Cache-Control": "private, no-store" },
        },
      );
    }

    // unban
    const { data, error } = await timing.measure("supabase_unban", () =>
      adminSupabase.auth.admin.updateUserById(target.id, {
        ban_duration: "none",
      }),
    );

    if (error || !data.user) {
      return apiError({
        code: "AI_UNAVAILABLE",
        status: 503,
        message: error?.message ?? "Supabase Admin gagal mencabut penangguhan akun.",
        requestId,
        timing,
      });
    }

    try {
      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "user.auth_moderate",
        targetType: "user",
        targetId: target.id,
        targetLabel: target.email,
        summary: `Mencabut penangguhan akun ${target.email}. Alasan: ${reason}`,
        metadataJson: { action, reason },
      });
    } catch {
      // Best-effort audit log
    }

    return apiSuccess(
      {
        action,
        userId: target.id,
        bannedUntil: null,
        message: `Penangguhan akun ${target.email} berhasil dicabut.`,
      },
      {
        requestId,
        timing,
        headers: { ...rl.headers, "Cache-Control": "private, no-store" },
      },
    );
  } catch {
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message: "Konfigurasi atau layanan Supabase Admin sedang tidak tersedia.",
      requestId,
      timing,
    });
  }
}
