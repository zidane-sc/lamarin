import { listAdminCreditTransactions } from "@lamarin/db";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const txQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    txType: z
      .enum([
        "all",
        "mission_reward",
        "daily_checkin",
        "referral_inviter",
        "referral_invitee",
        "topup_purchase",
        "topup_refund",
        "ai_spend",
        "ai_refund",
        "admin_adjustment",
      ])
      .default("all"),
    page: z.coerce.number().int().min(1).max(500).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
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
        bucketKey: `api:admin:credits:transactions:${auth.user.userId}`,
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
    return rateLimitExceededResponse(rl, "Terlalu banyak permintaan mutasi kredit.", requestId);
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

  const parsed = txQuerySchema.safeParse({
    q: getOptionalParam(searchParams, "q"),
    txType: getOptionalParam(searchParams, "txType"),
    page: getOptionalParam(searchParams, "page"),
    limit: getOptionalParam(searchParams, "limit"),
  });

  if (!parsed.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter filter mutasi kredit tidak valid.",
      requestId,
      timing,
    });
  }

  try {
    const result = await timing.measure("db_credit_tx", () =>
      listAdminCreditTransactions(parsed.data),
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
      message: "Gagal memuat daftar mutasi kredit global.",
      requestId,
      timing,
    });
  }
}
