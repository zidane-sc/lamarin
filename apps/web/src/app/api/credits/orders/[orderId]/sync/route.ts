import { getCreditOrderForUser, settleCreditOrderFromMidtrans } from "@lamarin/db";
import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { fetchMidtransTransactionStatus, getMidtransServerKey } from "@/lib/payments/midtrans";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const SYNC_ORDER_RATE_LIMIT = 30 as const;
const SYNC_ORDER_WINDOW_SECONDS = 60 as const;
const ORDER_ID_PATTERN = /^[A-Za-z0-9._-]{6,100}$/;

type RouteContext = {
  params: Promise<{ orderId: string }>;
};

export async function POST(req: Request, context: RouteContext) {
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

  const { orderId } = await context.params;
  if (!ORDER_ID_PATTERN.test(orderId)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Format ID pesanan tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:credits:order-sync:${auth.user.userId}`,
        limit: SYNC_ORDER_RATE_LIMIT,
        windowSeconds: SYNC_ORDER_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak permintaan sinkronisasi status pembayaran. Tunggu sebentar.",
      requestId,
    );
  }

  try {
    const existingOrder = await timing.measure("db.credits.order", () =>
      getCreditOrderForUser(orderId, auth.user.userId),
    );

    if (!existingOrder) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Pesanan top-up tidak ditemukan.",
        requestId,
        timing,
      });
    }

    if (existingOrder.status === "paid") {
      return apiSuccess(
        {
          order: existingOrder,
          synced: true,
          alreadyPaid: true,
          creditsGranted: 0,
          walletBalance: null,
          statusMessage: "Pembayaran telah terkonfirmasi dan kredit sudah masuk.",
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
    }

    if (!getMidtransServerKey()) {
      return apiError({
        code: "AI_UNAVAILABLE",
        status: 503,
        message: "Konfigurasi Midtrans Server Key belum tersedia.",
        requestId,
        timing,
      });
    }

    const remoteStatus = await timing.measure("midtrans.status", () =>
      fetchMidtransTransactionStatus(orderId),
    );

    if (!remoteStatus.found) {
      return apiSuccess(
        {
          order: existingOrder,
          synced: false,
          alreadyPaid: false,
          creditsGranted: 0,
          walletBalance: null,
          statusMessage:
            "Metode pembayaran belum dipilih di jendela Midtrans. Selesaikan pembayaran terlebih dahulu.",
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
    }

    if (remoteStatus.data.order_id !== existingOrder.orderId) {
      return apiError({
        code: "CONFLICT",
        status: 409,
        message: "Ketidakcocokan ID pesanan dari gateway pembayaran.",
        requestId,
        timing,
      });
    }

    const settled = await timing.measure("db.credits.settle", () =>
      settleCreditOrderFromMidtrans({
        orderId: existingOrder.orderId,
        transactionStatus: remoteStatus.data.transaction_status,
        fraudStatus: remoteStatus.data.fraud_status ?? null,
        midtransTransactionId: remoteStatus.data.transaction_id ?? null,
        paymentType: remoteStatus.data.payment_type ?? null,
        grossAmountRaw: remoteStatus.data.gross_amount ?? null,
        rawNotification: remoteStatus.data,
      }),
    );

    if (!settled.found) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Pesanan top-up tidak ditemukan.",
        requestId,
        timing,
      });
    }

    if (settled.amountMismatch) {
      return apiError({
        code: "CONFLICT",
        status: 409,
        message: "Nominal pembayaran dari gateway tidak sesuai dengan nilai paket.",
        requestId,
        timing,
      });
    }

    return apiSuccess(
      {
        order: settled.order,
        synced: true,
        alreadyPaid: settled.alreadyPaid,
        creditsGranted: settled.creditsGranted,
        walletBalance: settled.walletBalance,
        statusMessage:
          settled.order.status === "paid"
            ? settled.creditsGranted > 0
              ? `Pembayaran berhasil! +${settled.creditsGranted} kredit ditambahkan ke saldomu.`
              : "Pembayaran terkonfirmasi dan kredit sudah ditambahkan."
            : settled.order.status === "pending"
              ? "Menunggu penyelesaian pembayaran dari penyedia kanal bayar."
              : "Status transaksi diperbarui.",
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
  } catch (err) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memeriksa status pembayaran Midtrans. Silakan coba lagi.",
      requestId,
      timing,
      route: "/api/credits/orders/[orderId]/sync",
      cause: err,
    });
  }
}
