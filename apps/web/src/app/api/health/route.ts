import { checkDbHealth } from "@lamarin/db";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";

export const dynamic = "force-dynamic";

export async function GET() {
  const requestId = generateRequestId();
  const timing = new ServerTiming();
  const health = await timing.measure("db_health", () => checkDbHealth(), "PostgreSQL & pgvector");

  const isProduction = process.env.NODE_ENV === "production";
  const sanitizedError =
    !isProduction && health.error
      ? health.error.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted]")
      : undefined;

  const safeDb = {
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
        "Cache-Control": "no-store",
      },
    },
  );
}
