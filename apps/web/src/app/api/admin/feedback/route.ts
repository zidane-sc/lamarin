import {
  DEFAULT_ADMIN_FEEDBACK_LIMIT,
  getAdminFeedbackSummary,
  InvalidCursorError,
  type ListAdminFeedbackResult,
  listAdminFeedback,
  MAX_ADMIN_FEEDBACK_LIMIT,
  recordAdminAuditLog,
} from "@lamarin/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { formatFeedbackCsvHeaderRow, formatFeedbackCsvRow } from "@/lib/admin/csv";
import { serializeAdminFeedbackItem } from "@/lib/admin/types";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";

export const dynamic = "force-dynamic";

const CSV_EXPORT_BATCH_SIZE = 100;
const MAX_CSV_BATCHES = 500;

const feedbackQuerySchema = z
  .object({
    format: z.enum(["json", "csv"]).default("json"),
    cursor: z.string().trim().min(1).max(512).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_ADMIN_FEEDBACK_LIMIT).optional(),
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

  const parsedQuery = feedbackQuerySchema.safeParse({
    format: getOptionalParam(searchParams, "format"),
    cursor: getOptionalParam(searchParams, "cursor"),
    limit: getOptionalParam(searchParams, "limit"),
  });

  if (!parsedQuery.success) {
    const flattened = parsedQuery.error.flatten();
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter query masukan tidak valid.",
      requestId,
      timing,
      details: {
        formErrors: flattened.formErrors,
        fieldErrors: flattened.fieldErrors,
      },
    });
  }

  const query = parsedQuery.data;

  if (query.format === "csv") {
    const initialCursor = query.cursor ?? null;
    let firstPage: ListAdminFeedbackResult;
    try {
      firstPage = await timing.measure("db_admin_feedback_csv", () =>
        listAdminFeedback({
          cursor: initialCursor,
          limit: CSV_EXPORT_BATCH_SIZE,
        }),
      );
    } catch (error) {
      if (error instanceof InvalidCursorError) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 400,
          message: "Cursor halaman masukan tidak valid atau sudah kedaluwarsa.",
          requestId,
          timing,
        });
      }

      return apiError({
        code: "INTERNAL_ERROR",
        status: 500,
        message: "Gagal mengekspor daftar masukan ke CSV.",
        requestId,
        timing,
      });
    }

    const encoder = new TextEncoder();
    let initialChunkSent = false;
    let cursor: string | null =
      firstPage.hasNextPage && firstPage.nextCursor && firstPage.nextCursor !== initialCursor
        ? firstPage.nextCursor
        : null;
    let batchCount = 1;
    let done = !firstPage.hasNextPage || !cursor;

    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          if (!initialChunkSent) {
            initialChunkSent = true;
            const headerText = `\uFEFF${formatFeedbackCsvHeaderRow()}\r\n`;
            const firstRowsText =
              firstPage.items.length > 0
                ? `${firstPage.items.map((item) => formatFeedbackCsvRow(item)).join("\r\n")}\r\n`
                : "";
            controller.enqueue(encoder.encode(`${headerText}${firstRowsText}`));
            if (done) {
              controller.close();
            }
            return;
          }

          while (!done) {
            if (batchCount >= MAX_CSV_BATCHES) {
              done = true;
              controller.close();
              return;
            }

            batchCount += 1;
            const page = await listAdminFeedback({
              cursor,
              limit: CSV_EXPORT_BATCH_SIZE,
            });

            if (!page.hasNextPage || !page.nextCursor || page.nextCursor === cursor) {
              done = true;
            } else {
              cursor = page.nextCursor;
            }

            if (page.items.length > 0) {
              const chunkText = `${page.items.map((item) => formatFeedbackCsvRow(item)).join("\r\n")}\r\n`;
              controller.enqueue(encoder.encode(chunkText));
              if (done) {
                controller.close();
              }
              return;
            }

            if (done) {
              controller.close();
              return;
            }
          }

          controller.close();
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
      targetId: "feedback",
      targetLabel: "Ekspor CSV Masukan Pameran",
      summary: "Mengekspor data masukan pameran ke CSV.",
      metadataJson: {
        dataset: "feedback",
        firstBatchCount: firstPage.items.length,
        hasMore: firstPage.hasNextPage,
      },
    }).catch(() => undefined);

    const headers = new Headers({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="lamarin-feedback.csv"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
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

  try {
    const [summary, feedbackPage] = await timing.measure("db_admin_feedback", () =>
      Promise.all([
        getAdminFeedbackSummary(),
        listAdminFeedback({
          cursor: query.cursor ?? null,
          limit: query.limit ?? DEFAULT_ADMIN_FEEDBACK_LIMIT,
        }),
      ]),
    );

    return apiSuccess(
      {
        summary,
        items: feedbackPage.items.map(serializeAdminFeedbackItem),
        nextCursor: feedbackPage.nextCursor,
        hasNextPage: feedbackPage.hasNextPage,
      },
      {
        requestId,
        timing,
        headers: {
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (error) {
    if (error instanceof InvalidCursorError) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Cursor halaman masukan tidak valid atau sudah kedaluwarsa.",
        requestId,
        timing,
      });
    }

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat daftar masukan pameran.",
      requestId,
      timing,
    });
  }
}
