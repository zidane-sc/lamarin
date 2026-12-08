import { CREDIT_PACKAGE_KEYS, listAdminCreditOrders, recordAdminAuditLog } from "@lamarin/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { formatAdminOrderCsvRow, formatAdminOrdersCsvHeaderRow } from "@/lib/admin/csv";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ordersQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    status: z
      .enum(["all", "created", "pending", "paid", "failed", "expired", "canceled", "refunded"])
      .default("all"),
    packageKey: z.enum(["all", ...CREDIT_PACKAGE_KEYS]).default("all"),
    page: z.coerce.number().int().min(1).max(500).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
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
        bucketKey: `api:admin:credits:orders:${auth.user.userId}`,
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
      "Terlalu banyak permintaan daftar transaksi top-up.",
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

  const parsed = ordersQuerySchema.safeParse({
    q: getOptionalParam(searchParams, "q"),
    status: getOptionalParam(searchParams, "status"),
    packageKey: getOptionalParam(searchParams, "packageKey"),
    page: getOptionalParam(searchParams, "page"),
    limit: getOptionalParam(searchParams, "limit"),
    format: getOptionalParam(searchParams, "format"),
  });

  if (!parsed.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter filter order tidak valid.",
      requestId,
      timing,
    });
  }

  const query = parsed.data;

  try {
    if (query.format === "csv") {
      const firstBatch = await timing.measure("db_orders_csv", () =>
        listAdminCreditOrders({
          q: query.q,
          status: query.status,
          packageKey: query.packageKey,
          page: 1,
          limit: 100,
        }),
      );

      const encoder = new TextEncoder();
      const maxBatches = 100;
      const isTruncated = firstBatch.totalPages > maxBatches;
      let sentFirst = false;
      let nextPage = 2;
      let done = 1 >= firstBatch.totalPages || firstBatch.items.length < 100;

      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            if (!sentFirst) {
              sentFirst = true;
              const headerLine = `\uFEFF${formatAdminOrdersCsvHeaderRow()}\r\n`;
              const firstRows =
                firstBatch.items.length > 0
                  ? `${firstBatch.items.map((item) => formatAdminOrderCsvRow(item)).join("\r\n")}\r\n`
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

            const batch = await listAdminCreditOrders({
              q: query.q,
              status: query.status,
              packageKey: query.packageKey,
              page: nextPage,
              limit: 100,
            });
            nextPage += 1;

            if (nextPage - 1 >= batch.totalPages || batch.items.length < 100) {
              done = true;
            }

            if (batch.items.length > 0) {
              const rowsText = `${batch.items.map((item) => formatAdminOrderCsvRow(item)).join("\r\n")}\r\n`;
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
        targetId: "credit_orders",
        targetLabel: "Ekspor CSV Order Kredit",
        summary: `Mengekspor data order top-up Midtrans ke CSV (total terfilter: ${firstBatch.totalCount} baris${isTruncated ? ", terpotong batas batch" : ""}).`,
        metadataJson: {
          dataset: "credit_orders",
          totalCount: firstBatch.totalCount,
          truncated: isTruncated,
          status: query.status,
          packageKey: query.packageKey,
        },
      }).catch(() => undefined);

      const dateStr = new Date().toISOString().slice(0, 10);
      const headers = new Headers({
        ...rl.headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="lamarin-credit-orders-${dateStr}.csv"`,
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

    const result = await timing.measure("db_orders_list", () =>
      listAdminCreditOrders({
        q: query.q,
        status: query.status,
        packageKey: query.packageKey,
        page: query.page,
        limit: query.limit,
      }),
    );

    return apiSuccess(result, {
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
      message: "Gagal memuat daftar pesanan top-up kredit.",
      requestId,
      timing,
    });
  }
}
