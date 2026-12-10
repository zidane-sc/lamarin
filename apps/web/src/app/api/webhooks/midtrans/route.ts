import { settleCreditOrderFromMidtrans } from "@lamarin/db";
import { z } from "zod";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  getMidtransWebhookSecretKey,
  verifyMidtransNotificationSignature,
} from "@/lib/payments/midtrans";

export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BYTES = 65_536;

// Use looseObject() per Midtrans webhook spec so newly introduced fields never break ingestion.
const midtransNotificationSchema = z.looseObject({
  order_id: z.string().trim().min(1).max(100),
  status_code: z.string().trim().min(1).max(20),
  gross_amount: z.union([z.string().trim().min(1).max(40), z.number().refine(Number.isFinite)]),
  signature_key: z.string().trim().min(1).max(256),
  transaction_status: z.string().trim().min(1).max(50),
  fraud_status: z.string().trim().max(50).optional().nullable(),
  transaction_id: z.string().trim().max(120).optional().nullable(),
  payment_type: z.string().trim().max(60).optional().nullable(),
});

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const webhookSecretKey = getMidtransWebhookSecretKey();
  if (!webhookSecretKey) {
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message: "Konfigurasi webhook pembayaran belum tersedia.",
      requestId,
      timing,
    });
  }

  const rawContentLength = req.headers.get("content-length");
  if (rawContentLength) {
    const parsedLength = Number(rawContentLength);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_WEBHOOK_BYTES) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 413,
        message: "Payload notifikasi melebihi batas ukuran.",
        requestId,
        timing,
      });
    }
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Gagal membaca payload webhook.",
      requestId,
      timing,
    });
  }

  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BYTES) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 413,
      message: "Payload notifikasi melebihi batas ukuran.",
      requestId,
      timing,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Payload JSON webhook tidak valid.",
      requestId,
      timing,
    });
  }

  const parsed = midtransNotificationSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Field wajib notifikasi Midtrans tidak lengkap.",
      requestId,
      timing,
    });
  }

  const payload = parsed.data;
  const grossAmountStr =
    typeof payload.gross_amount === "number" ? String(payload.gross_amount) : payload.gross_amount;

  const isSignatureValid = verifyMidtransNotificationSignature({
    orderId: payload.order_id,
    statusCode: payload.status_code,
    grossAmount: grossAmountStr,
    signatureKey: payload.signature_key,
    serverKey: webhookSecretKey,
  });

  if (!isSignatureValid) {
    return apiError({
      code: "FORBIDDEN",
      status: 403,
      message: "Tanda tangan webhook Midtrans tidak valid.",
      requestId,
      timing,
    });
  }

  try {
    const settled = await timing.measure("db.credits.webhookSettle", () =>
      settleCreditOrderFromMidtrans({
        orderId: payload.order_id,
        transactionStatus: payload.transaction_status,
        fraudStatus: payload.fraud_status ?? null,
        midtransTransactionId: payload.transaction_id ?? null,
        paymentType: payload.payment_type ?? null,
        grossAmountRaw: grossAmountStr,
        rawNotification: payload,
      }),
    );

    if (!settled.found) {
      return apiSuccess(
        {
          received: true,
          ignored: "order_not_found",
        },
        {
          requestId,
          timing,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    if (settled.amountMismatch) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Nominal transaksi tidak cocok dengan pesanan.",
        requestId,
        timing,
      });
    }

    return apiSuccess(
      {
        received: true,
        orderId: settled.order.orderId,
        status: settled.order.status,
        creditsGranted: settled.creditsGranted,
      },
      {
        requestId,
        timing,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (err) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memproses notifikasi pembayaran.",
      requestId,
      timing,
      route: "/api/webhooks/midtrans",
      cause: err,
    });
  }
}
