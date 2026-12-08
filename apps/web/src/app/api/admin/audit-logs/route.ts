import {
  ADMIN_AUDIT_ACTIONS,
  ADMIN_AUDIT_TARGET_TYPES,
  InvalidCursorError,
  listAdminAuditLogs,
} from "@lamarin/db";
import { z } from "zod";
import { serializeAdminAuditLogItem } from "@/lib/admin/types";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const auditLogsQuerySchema = z
  .object({
    action: z.enum(["all", ...ADMIN_AUDIT_ACTIONS]).default("all"),
    targetType: z.enum(["all", ...ADMIN_AUDIT_TARGET_TYPES]).default("all"),
    q: z.string().trim().max(120).optional(),
    cursor: z.string().trim().min(1).max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  })
  .strict();

function getOptionalParam(searchParams: URLSearchParams, key: string): string | undefined {
  const value = searchParams.get(key);
  if (value === null) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export async function GET(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:audit-logs:get:${auth.user.userId}`,
        limit: 60,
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
      "Terlalu banyak permintaan log audit admin. Tunggu sebentar.",
      requestId,
    );
  }

  let searchParams: URLSearchParams;
  try {
    searchParams = new URL(req.url).searchParams;
  } catch {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "URL permintaan tidak valid.",
      requestId,
      timing,
    });
  }

  const parsed = auditLogsQuerySchema.safeParse({
    action: getOptionalParam(searchParams, "action"),
    targetType: getOptionalParam(searchParams, "targetType"),
    q: getOptionalParam(searchParams, "q"),
    cursor: getOptionalParam(searchParams, "cursor"),
    limit: getOptionalParam(searchParams, "limit"),
  });

  if (!parsed.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter filter log audit tidak valid.",
      requestId,
      timing,
    });
  }

  try {
    const page = await timing.measure("db_audit_logs", () => listAdminAuditLogs(parsed.data));

    return apiSuccess(
      {
        items: page.items.map(serializeAdminAuditLogItem),
        nextCursor: page.nextCursor,
        hasNextPage: page.hasNextPage,
        tableMissing: Boolean(page.tableMissing),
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
  } catch (error) {
    if (error instanceof InvalidCursorError) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Cursor halaman audit log tidak valid atau kedaluwarsa.",
        requestId,
        timing,
      });
    }

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat catatan audit admin.",
      requestId,
      timing,
    });
  }
}
