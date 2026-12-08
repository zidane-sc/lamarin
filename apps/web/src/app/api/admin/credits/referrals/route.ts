import { listAdminCreditReferrals } from "@lamarin/db";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const referralsQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    status: z.enum(["all", "pending", "rewarded", "rejected"]).default("all"),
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
        bucketKey: `api:admin:credits:referrals:${auth.user.userId}`,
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
    return rateLimitExceededResponse(rl, "Terlalu banyak permintaan daftar referral.", requestId);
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

  const parsed = referralsQuerySchema.safeParse({
    q: getOptionalParam(searchParams, "q"),
    status: getOptionalParam(searchParams, "status"),
    page: getOptionalParam(searchParams, "page"),
    limit: getOptionalParam(searchParams, "limit"),
  });

  if (!parsed.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter filter referral tidak valid.",
      requestId,
      timing,
    });
  }

  try {
    const result = await timing.measure("db_referrals", () =>
      listAdminCreditReferrals(parsed.data),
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
      message: "Gagal memuat daftar referral pengguna.",
      requestId,
      timing,
    });
  }
}
