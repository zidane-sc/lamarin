import { checkDbHealth } from "@lamarin/db";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { clientIpHash } from "@/lib/security";

export const dynamic = "force-dynamic";

const HEALTH_RATE_LIMIT = 60 as const;
const HEALTH_RATE_WINDOW_SECONDS = 60 as const;

export async function GET(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  let rl: CheckRateLimitResult | null = null;
  try {
    const ipHash = clientIpHash(req);
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:health:ip:${ipHash}`,
        limit: HEALTH_RATE_LIMIT,
        windowSeconds: HEALTH_RATE_WINDOW_SECONDS,
      }),
    );
  } catch {
    // Allow health check to proceed so a database outage still returns structured 503 health telemetry.
    rl = null;
  }

  if (rl && !rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak permintaan pemeriksaan kesehatan. Silakan tunggu sebentar.",
      requestId,
    );
  }

  const health = await timing.measure("db_health", () => checkDbHealth(), "PostgreSQL & pgvector");

  const isProduction = process.env.NODE_ENV === "production";
  const sanitizedError =
    !isProduction && health.error
      ? health.error.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted]")
      : undefined;

  const safeDb = isProduction
    ? {
        ok: health.ok,
        latencyMs: health.latencyMs,
      }
    : {
        ok: health.ok,
        pgvectorVersion: health.pgvectorVersion,
        supportsIterativeScan: health.supportsIterativeScan,
        latencyMs: health.latencyMs,
        ...(sanitizedError ? { error: sanitizedError } : {}),
      };

  const timestamp = new Date().toISOString();

  if (!health.ok) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Koneksi basis data tidak tersedia.",
      requestId,
      timing,
      route: "/api/health",
      cause: health.error,
      details: {
        ok: false,
        db: safeDb,
        timestamp,
      },
    });
  }

  return apiSuccess(
    {
      ok: true,
      db: safeDb,
      timestamp,
    },
    {
      status: 200,
      requestId,
      timing,
      headers: {
        ...(rl ? rl.headers : {}),
        "Cache-Control": "no-store",
      },
    },
  );
}
