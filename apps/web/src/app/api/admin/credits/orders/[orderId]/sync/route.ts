import {
  getAdminCreditOrderByOrderId,
  recordAdminAuditLog,
  settleCreditOrderFromMidtrans,
} from "@lamarin/db";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { fetchMidtransTransactionStatus, getMidtransServerKey } from "@/lib/payments/midtrans";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const ADMIN_ORDER_SYNC_RATE_LIMIT = 30 as const;
const ADMIN_ORDER_SYNC_WINDOW_SECONDS = 60 as const;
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

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const { orderId } = await context.params;
  if (!ORDER_ID_PATTERN.test(orderId)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Format order ID tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "credits", "orders", "sync", auth.user.userId].join(":"),
        limit: ADMIN_ORDER_SYNC_RATE_LIMIT,
        windowSeconds: ADMIN_ORDER_SYNC_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan sinkronisasi status Midtrans. Tunggu sebentar.",
      requestId,
    );
  }

  try {
    const existingOrder = await timing.measure("db.admin.credits.order", () =>
      getAdminCreditOrderByOrderId(orderId),
    );

    if (!existingOrder) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Pesanan top-up kredit tidak ditemukan.",
        requestId,
        timing,
      });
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
      fetchMidtransTransactionStatus(existingOrder.orderId),
    );

    if (!remoteStatus.found) {
      return apiSuccess(
        {
          order: existingOrder,
          synced: false,
          alreadyPaid: existingOrder.status === "paid",
          creditsGranted: 0,
          creditsReversed: 0,
          walletBalance: null,
          statusMessage:
            "Transaksi belum tercatat di Midtrans (pembeli mungkin belum memilih metode pembayaran di Snap).",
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
        message: "Ketidakcocokan ID pesanan dari gateway Midtrans.",
        requestId,
        timing,
      });
    }

    const settled = await timing.measure("db.admin.credits.settle", () =>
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
        message: "Nominal pembayaran dari Midtrans tidak sesuai dengan paket pesanan.",
        requestId,
        timing,
      });
    }

    await recordAdminAuditLog({
      adminUserId: auth.user.userId,
      adminEmail: auth.user.email,
      action: "credit.order_sync",
      targetType: "credit_order",
      targetId: existingOrder.orderId,
      targetLabel: `${existingOrder.userEmail} · ${existingOrder.orderId}`,
      summary: `Sinkronisasi manual Midtrans untuk ${existingOrder.orderId}: status ${existingOrder.status} -> ${settled.order.status}`,
      metadataJson: {
        previousStatus: existingOrder.status,
        newStatus: settled.order.status,
        transactionStatus: remoteStatus.data.transaction_status,
        creditsGranted: settled.creditsGranted,
        creditsReversed: settled.creditsReversed ?? 0,
      },
    }).catch(() => undefined);

    return apiSuccess(
      {
        order: settled.order,
        synced: true,
        alreadyPaid: settled.alreadyPaid,
        creditsGranted: settled.creditsGranted,
        creditsReversed: settled.creditsReversed ?? 0,
        walletBalance: settled.walletBalance,
        statusMessage:
          settled.creditsGranted > 0
            ? `Pembayaran terkonfirmasi! +${settled.creditsGranted} kredit ditambahkan ke dompet pengguna.`
            : (settled.creditsReversed ?? 0) > 0
              ? `Status refund terdeteksi. ${settled.creditsReversed} kredit ditarik kembali.`
              : `Status pesanan disinkronkan: ${settled.order.status}.`,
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
      message: "Gagal menyinkronkan status pesanan dengan gateway Midtrans.",
      requestId,
      timing,
    });
  }
}
