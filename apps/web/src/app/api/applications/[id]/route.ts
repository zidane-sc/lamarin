import {
  deleteSavedApplicationForUser,
  isValidUuid,
  updateSavedApplicationForUser,
} from "@lamarin/db";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth";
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

const TRACKER_MUTATION_RATE_LIMIT = 60;
const TRACKER_MUTATION_WINDOW_SECONDS = 60;

const APPLICATION_STATUS_VALUES = ["saved", "applied", "interview", "offer", "rejected"] as const;

const patchApplicationSchema = z
  .object({
    status: z.enum(APPLICATION_STATUS_VALUES).optional(),
    notes: z.string().max(2000, "Catatan maksimal 2000 karakter.").nullable().optional(),
  })
  .strict()
  .refine((data) => data.status !== undefined || data.notes !== undefined, {
    message: "Minimal satu kolom pembaruan (status atau catatan) harus diisi.",
  });

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:applications:${auth.user.userId}`,
        limit: TRACKER_MUTATION_RATE_LIMIT,
        windowSeconds: TRACKER_MUTATION_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatasan laju sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak pembaruan pada pelacak lamaran. Silakan tunggu sebentar.",
      requestId,
    );
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID lamaran tidak valid.",
      requestId,
      timing,
    });
  }

  const parsedBody = await parseJsonBody(req, patchApplicationSchema, {
    maxBytes: 16_384,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const normalizedNotes =
    parsedBody.data.notes === undefined
      ? undefined
      : parsedBody.data.notes === null
        ? ""
        : parsedBody.data.notes;

  try {
    const updated = await timing.measure("db_update", () =>
      updateSavedApplicationForUser({
        userId: auth.user.userId,
        applicationId: id,
        status: parsedBody.data.status,
        notes: normalizedNotes,
      }),
    );

    if (!updated) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Lamaran tersimpan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    return apiSuccess(updated, {
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memperbarui status lamaran.",
      requestId,
      timing,
    });
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:applications:${auth.user.userId}`,
        limit: TRACKER_MUTATION_RATE_LIMIT,
        windowSeconds: TRACKER_MUTATION_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatasan laju sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak pembaruan pada pelacak lamaran. Silakan tunggu sebentar.",
      requestId,
    );
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID lamaran tidak valid.",
      requestId,
      timing,
    });
  }

  try {
    const deleted = await timing.measure("db_delete", () =>
      deleteSavedApplicationForUser({
        userId: auth.user.userId,
        applicationId: id,
      }),
    );

    if (!deleted) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Lamaran tersimpan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    return apiSuccess(
      { deleted: true },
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
      message: "Gagal menghapus lamaran tersimpan.",
      requestId,
      timing,
    });
  }
}
