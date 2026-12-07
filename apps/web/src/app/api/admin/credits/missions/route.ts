import { listAdminMissionSubmissions, type MissionSubmissionStatus } from "@lamarin/db";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ADMIN_CREDITS_GET_RATE_LIMIT = 60 as const;
const ADMIN_CREDITS_GET_WINDOW_SECONDS = 60 as const;

function parseStatusFilter(raw: string | null): MissionSubmissionStatus | "all" {
  if (raw === "pending" || raw === "approved" || raw === "rejected") {
    return raw;
  }
  return "all";
}

function parseLimit(raw: string | null): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return 25;
  }
  return Math.max(1, Math.min(100, Math.trunc(num)));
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
        bucketKey: `api:admin:credits:get:${auth.user.userId}`,
        limit: ADMIN_CREDITS_GET_RATE_LIMIT,
        windowSeconds: ADMIN_CREDITS_GET_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan antrean verifikasi admin. Tunggu sebentar.",
      requestId,
    );
  }

  const url = new URL(req.url);
  const status = parseStatusFilter(url.searchParams.get("status"));
  const limit = parseLimit(url.searchParams.get("limit"));

  try {
    const queue = await timing.measure("db.admin.creditsQueue", () =>
      listAdminMissionSubmissions({ status, limit }),
    );

    return apiSuccess(queue, {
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
      message: "Gagal memuat antrean verifikasi bukti misi dan transaksi top-up.",
      requestId,
      timing,
    });
  }
}
