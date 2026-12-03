import {
  InvalidCursorError,
  listSavedApplicationsForUser,
  MAX_TRACKER_PAGE_SIZE,
  upsertSavedApplication,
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

const listApplicationsQuerySchema = z
  .object({
    status: z.enum(APPLICATION_STATUS_VALUES).optional(),
    cursor: z
      .string()
      .trim()
      .min(1, "Cursor tidak valid.")
      .max(512, "Cursor terlalu panjang.")
      .optional(),
    limit: z.coerce
      .number({ message: "Limit harus berupa angka." })
      .int("Limit harus berupa bilangan bulat.")
      .min(1, "Limit minimal 1.")
      .max(MAX_TRACKER_PAGE_SIZE, `Limit maksimal ${MAX_TRACKER_PAGE_SIZE}.`)
      .optional(),
  })
  .strict();

const createApplicationSchema = z
  .object({
    jobId: z.string().uuid("ID lowongan tidak valid."),
    status: z.enum(APPLICATION_STATUS_VALUES).default("saved"),
    notes: z.string().max(2000, "Catatan maksimal 2000 karakter.").optional(),
  })
  .strict();

function isForeignKeyViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  if ("code" in error && error.code === "23503") {
    return true;
  }
  if (
    "cause" in error &&
    error.cause &&
    typeof error.cause === "object" &&
    "code" in error.cause &&
    error.cause.code === "23503"
  ) {
    return true;
  }
  return false;
}

export async function GET(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(req.url);
  const rawStatus = url.searchParams.get("status");
  const rawCursor = url.searchParams.get("cursor");
  const rawLimit = url.searchParams.get("limit");

  const parsedQuery = listApplicationsQuerySchema.safeParse({
    status: rawStatus && rawStatus.trim().length > 0 ? rawStatus.trim() : undefined,
    cursor: rawCursor && rawCursor.trim().length > 0 ? rawCursor.trim() : undefined,
    limit: rawLimit && rawLimit.trim().length > 0 ? rawLimit.trim() : undefined,
  });

  if (!parsedQuery.success) {
    const flattened = parsedQuery.error.flatten();
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter pencarian pelacak tidak valid.",
      requestId,
      timing,
      details: {
        formErrors: flattened.formErrors,
        fieldErrors: flattened.fieldErrors,
      },
    });
  }

  try {
    const result = await timing.measure("db_tracker", () =>
      listSavedApplicationsForUser({
        userId: auth.user.userId,
        status: parsedQuery.data.status,
        cursor: parsedQuery.data.cursor,
        limit: parsedQuery.data.limit,
      }),
    );

    return apiSuccess(result.items, {
      meta: {
        nextCursor: result.nextCursor,
        hasNextPage: result.hasNextPage,
        statusCounts: result.statusCounts,
        totalAll: result.totalAll,
      },
      requestId,
      timing,
      headers: {
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof InvalidCursorError) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Cursor halaman tidak valid atau kedaluwarsa.",
        requestId,
        timing,
      });
    }

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat daftar lamaran tersimpan.",
      requestId,
      timing,
    });
  }
}

export async function POST(req: Request) {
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

  const parsedBody = await parseJsonBody(req, createApplicationSchema, {
    maxBytes: 16_384,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  try {
    const saved = await timing.measure("db_upsert", () =>
      upsertSavedApplication({
        userId: auth.user.userId,
        jobId: parsedBody.data.jobId,
        status: parsedBody.data.status,
        notes: parsedBody.data.notes,
      }),
    );

    return apiSuccess(saved, {
      status: 201,
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Lowongan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menyimpan lamaran ke Tracker.",
      requestId,
      timing,
    });
  }
}
