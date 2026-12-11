import { getCachedPortalStatus } from "@/lib/catalog/query";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rate-limit";
import { clientIpHash } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  try {
    const ipHash = clientIpHash(req);
    const rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:status:ip:${ipHash}`,
        limit: 120,
        windowSeconds: 60,
      }),
    );

    if (!rl.allowed) {
      return rateLimitExceededResponse(
        rl,
        "Terlalu banyak permintaan halaman status. Silakan tunggu sebentar.",
        requestId,
      );
    }

    const summary = await timing.measure("status", () => getCachedPortalStatus());

    return apiSuccess(summary, {
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        "CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat status sinkronisasi portal.",
      requestId,
      timing,
    });
  }
}
