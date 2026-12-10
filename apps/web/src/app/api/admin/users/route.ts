import {
  DEFAULT_ADMIN_USERS_LIMIT,
  listAdminUsers,
  MAX_ADMIN_USERS_LIMIT,
  recordAdminAuditLog,
} from "@lamarin/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { formatAdminUserCsvRow, formatAdminUsersCsvHeaderRow } from "@/lib/admin/csv";
import { toIsoTimestamp, toIsoTimestampOrNull } from "@/lib/admin/types";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ADMIN_USERS_RATE_LIMIT = 60 as const;
const ADMIN_USERS_WINDOW_SECONDS = 60 as const;

const usersQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    verified: z.enum(["all", "verified", "unverified"]).default("all"),
    role: z.enum(["all", "user", "admin"]).default("all"),
    hasCv: z.enum(["all", "yes", "no"]).default("all"),
    sort: z.enum(["newest", "credits_desc", "spent_desc", "apps_desc"]).default("newest"),
    page: z.coerce.number().int().min(1).max(500).default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_ADMIN_USERS_LIMIT)
      .default(DEFAULT_ADMIN_USERS_LIMIT),
    format: z.enum(["json", "csv"]).default("json"),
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
        bucketKey: `api:admin:users:get:${auth.user.userId}`,
        limit: ADMIN_USERS_RATE_LIMIT,
        windowSeconds: ADMIN_USERS_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan daftar pengguna admin. Tunggu sebentar.",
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

  const parsed = usersQuerySchema.safeParse({
    q: getOptionalParam(searchParams, "q"),
    verified: getOptionalParam(searchParams, "verified"),
    role: getOptionalParam(searchParams, "role"),
    hasCv: getOptionalParam(searchParams, "hasCv"),
    sort: getOptionalParam(searchParams, "sort"),
    page: getOptionalParam(searchParams, "page"),
    limit: getOptionalParam(searchParams, "limit"),
    format: getOptionalParam(searchParams, "format"),
  });

  if (!parsed.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter filter pengguna tidak valid.",
      requestId,
      timing,
    });
  }

  const query = parsed.data;

  try {
    if (query.format === "csv") {
      const firstBatch = await timing.measure("db_users_csv", () =>
        listAdminUsers({
          q: query.q,
          verified: query.verified,
          role: query.role,
          hasCv: query.hasCv,
          sort: query.sort,
          page: 1,
          limit: MAX_ADMIN_USERS_LIMIT,
        }),
      );

      const encoder = new TextEncoder();
      const maxBatches = 100;
      const isTruncated = firstBatch.totalPages > maxBatches;
      let sentFirst = false;
      let nextPage = 2;
      let done = 1 >= firstBatch.totalPages || firstBatch.items.length < MAX_ADMIN_USERS_LIMIT;

      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            if (!sentFirst) {
              sentFirst = true;
              const headerLine = `\uFEFF${formatAdminUsersCsvHeaderRow()}\r\n`;
              const firstRows =
                firstBatch.items.length > 0
                  ? `${firstBatch.items.map((item) => formatAdminUserCsvRow(item)).join("\r\n")}\r\n`
                  : "";
              controller.enqueue(encoder.encode(`${headerLine}${firstRows}`));
              if (done) {
                controller.close();
              }
              return;
            }

            if (done || nextPage > maxBatches) {
              controller.close();
              return;
            }

            const batch = await listAdminUsers({
              q: query.q,
              verified: query.verified,
              role: query.role,
              hasCv: query.hasCv,
              sort: query.sort,
              page: nextPage,
              limit: MAX_ADMIN_USERS_LIMIT,
            });
            nextPage += 1;

            if (nextPage - 1 >= batch.totalPages || batch.items.length < MAX_ADMIN_USERS_LIMIT) {
              done = true;
            }

            if (batch.items.length > 0) {
              const rowsText = `${batch.items.map((item) => formatAdminUserCsvRow(item)).join("\r\n")}\r\n`;
              controller.enqueue(encoder.encode(rowsText));
            }

            if (done || nextPage > maxBatches) {
              controller.close();
            }
          } catch (error) {
            controller.error(error);
          }
        },
      });

      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "admin.csv_export",
        targetType: "export",
        targetId: "users",
        targetLabel: "Ekspor CSV Pengguna",
        summary: `Mengekspor direktori pengguna ke CSV (total terfilter: ${firstBatch.totalCount} baris${isTruncated ? ", terpotong batas batch" : ""}).`,
        metadataJson: {
          dataset: "users",
          totalCount: firstBatch.totalCount,
          truncated: isTruncated,
          verified: query.verified,
          role: query.role,
        },
      }).catch(() => undefined);

      const dateStr = new Date().toISOString().slice(0, 10);
      const headers = new Headers({
        ...rl.headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="lamarin-users-${dateStr}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Export-Truncated": isTruncated ? "true" : "false",
        "X-Request-Id": requestId,
      });
      const timingHeader = timing.toHeaderValue();
      if (timingHeader) {
        headers.set("Server-Timing", timingHeader);
      }

      return new NextResponse(stream, {
        status: 200,
        headers,
      });
    }

    const result = await timing.measure("db_users_list", () =>
      listAdminUsers({
        q: query.q,
        verified: query.verified,
        role: query.role,
        hasCv: query.hasCv,
        sort: query.sort,
        page: query.page,
        limit: query.limit,
      }),
    );

    return apiSuccess(
      {
        summary: result.summary,
        items: result.items.map((item) => ({
          ...item,
          emailVerifiedAt: toIsoTimestampOrNull(item.emailVerifiedAt),
          createdAt: toIsoTimestamp(item.createdAt),
          updatedAt: toIsoTimestamp(item.updatedAt),
        })),
        totalCount: result.totalCount,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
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
      message: "Gagal memuat daftar pengguna.",
      requestId,
      timing,
    });
  }
}
