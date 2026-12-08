import { isValidUuid, updateUserRoleByAdmin } from "@lamarin/db";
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

export const dynamic = "force-dynamic";

const updateRoleSchema = z
  .object({
    role: z.enum(["user", "admin"]),
    reason: z.string().trim().min(4, "Alasan perubahan peran minimal 4 karakter.").max(240),
  })
  .strict();

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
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
        bucketKey: `api:admin:users:role:${auth.user.userId}`,
        limit: 20,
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
      "Terlalu banyak aksi perubahan peran dalam waktu singkat.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, updateRoleSchema, {
    maxBytes: 4096,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  try {
    const result = await timing.measure("db_update_role", () =>
      updateUserRoleByAdmin({
        targetUserId: id,
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        nextRole: bodyResult.data.role,
        reason: bodyResult.data.reason,
      }),
    );

    if (!result.ok) {
      const status =
        result.reason === "NOT_FOUND"
          ? 404
          : result.reason === "SELF_DEMOTION_FORBIDDEN" || result.reason === "LAST_ADMIN_PROTECTED"
            ? 409
            : 400;
      const code =
        result.reason === "NOT_FOUND"
          ? "NOT_FOUND"
          : result.reason === "SELF_DEMOTION_FORBIDDEN" || result.reason === "LAST_ADMIN_PROTECTED"
            ? "CONFLICT"
            : "VALIDATION_ERROR";
      return apiError({
        code,
        status,
        message: result.message,
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      });
    }

    return apiSuccess(
      {
        userId: result.userId,
        email: result.email,
        previousRole: result.previousRole,
        role: result.role,
        unchanged: result.unchanged,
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
      message: "Gagal memperbarui peran pengguna.",
      requestId,
      timing,
    });
  }
}
