import { getCachedCatalogFacets } from "@/lib/catalog/query";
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
        bucketKey: `api:jobs:facets:ip:${ipHash}`,
        limit: 120,
        windowSeconds: 60,
      }),
    );

    if (!rl.allowed) {
      return rateLimitExceededResponse(
        rl,
        "Terlalu banyak permintaan statistik katalog. Coba lagi sebentar.",
        requestId,
      );
    }

    const facets = await timing.measure("facets", () => getCachedCatalogFacets());

    return apiSuccess(facets, {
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
      message: "Gagal memuat ringkasan filter katalog.",
      requestId,
      timing,
    });
  }
}
