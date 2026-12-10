import { randomBytes } from "node:crypto";
import {
  CREDIT_PACKAGE_KEYS,
  CREDIT_PACKAGES,
  createCreditOrder,
  markCreditOrderFailedInit,
  updateCreditOrderSnapSession,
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
  createMidtransSnapTransaction,
  getMidtransClientKey,
  getMidtransSnapScriptUrl,
  hasMidtransConfig,
  isMidtransProduction,
} from "@/lib/payments/midtrans";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse, getTrustedAppOrigin } from "@/lib/security";

export const dynamic = "force-dynamic";

const CREATE_ORDER_RATE_LIMIT = 10 as const;
const CREATE_ORDER_WINDOW_SECONDS = 300 as const;

const createOrderSchema = z
  .object({
    packageKey: z.enum(CREDIT_PACKAGE_KEYS),
  })
  .strict();

function generateMidtransOrderId(): string {
  const rand = randomBytes(3).toString("hex").toUpperCase();
  return `LMR-${Date.now()}-${rand}`;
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

  if (!hasMidtransConfig()) {
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message: "Gerbang pembayaran Midtrans belum dikonfigurasi di server.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:credits:orders:${auth.user.userId}`,
        limit: CREATE_ORDER_RATE_LIMIT,
        windowSeconds: CREATE_ORDER_WINDOW_SECONDS,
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
      "Terlalu banyak pembuatan transaksi top-up dalam waktu singkat. Coba sebentar lagi.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, createOrderSchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const pkg = CREDIT_PACKAGES[bodyResult.data.packageKey];
  const orderId = generateMidtransOrderId();
  const expiryDurationMs = pkg.allowsVirtualAccount ? 24 * 3600 * 1000 : 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + expiryDurationMs);
  const appOrigin = getTrustedAppOrigin(req);

  try {
    await timing.measure("db.credits.createOrder", () =>
      createCreditOrder({
        orderId,
        userId: auth.user.userId,
        packageKey: pkg.key,
        creditsAmount: pkg.credits,
        grossAmountIdr: pkg.priceIdr,
        expiresAt,
      }),
    );
  } catch (err) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menyiapkan pesanan top-up. Silakan coba lagi.",
      requestId,
      timing,
      route: "/api/credits/orders",
      cause: err,
    });
  }

  try {
    const snap = await timing.measure("midtrans.snap", () =>
      createMidtransSnapTransaction({
        orderId,
        pkg,
        customerEmail: auth.user.email,
        customerName: auth.user.fullName,
        appOrigin,
      }),
    );

    const updatedOrder = await timing.measure("db.credits.updateSnap", () =>
      updateCreditOrderSnapSession({
        orderId,
        snapToken: snap.token,
        redirectUrl: snap.redirectUrl,
      }),
    );

    return apiSuccess(
      {
        order: updatedOrder,
        snapToken: snap.token,
        redirectUrl: snap.redirectUrl,
        clientKey: getMidtransClientKey(),
        snapScriptUrl: getMidtransSnapScriptUrl(),
        isProduction: isMidtransProduction(),
      },
      {
        status: 201,
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (err) {
    await markCreditOrderFailedInit(orderId).catch(() => undefined);
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 502,
      message: "Gagal terhubung ke layanan pembayaran Midtrans. Silakan coba lagi sebentar.",
      requestId,
      timing,
      route: "/api/credits/orders",
      cause: err,
    });
  }
}
