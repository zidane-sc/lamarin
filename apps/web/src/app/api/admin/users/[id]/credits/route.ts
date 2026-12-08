import { adjustUserCreditsByAdmin, isValidUuid } from "@lamarin/db";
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

const adjustCreditsSchema = z
  .object({
    delta: z
      .number()
      .int("Perubahan kredit harus bilangan bulat.")
      .refine((v) => v !== 0, "Perubahan kredit tidak boleh 0.")
      .refine((v) => Math.abs(v) <= 10_000, "Perubahan maksimal ±10.000 kredit per transaksi."),
    reason: z
      .string()
      .trim()
      .min(4, "Alasan penyesuaian minimal 4 karakter.")
      .max(240, "Alasan penyesuaian maksimal 240 karakter."),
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
        bucketKey: `api:admin:users:credits:${auth.user.userId}`,
        limit: 40,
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
      "Terlalu banyak aksi penyesuaian kredit dalam waktu singkat.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, adjustCreditsSchema, {
    maxBytes: 4096,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  try {
    const result = await timing.measure("db_adjust_credits", () =>
      adjustUserCreditsByAdmin({
        targetUserId: id,
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        delta: bodyResult.data.delta,
        reason: bodyResult.data.reason,
      }),
    );

    if (!result.ok) {
      const status = result.reason === "NOT_FOUND" ? 404 : 400;
      const code = result.reason === "NOT_FOUND" ? "NOT_FOUND" : "VALIDATION_ERROR";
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
        userEmail: result.userEmail,
        previousBalance: result.previousBalance,
        newBalance: result.newBalance,
        delta: result.delta,
        transactionId: result.transactionId,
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
      message: "Gagal memperbarui saldo kredit pengguna.",
      requestId,
      timing,
    });
  }
}
