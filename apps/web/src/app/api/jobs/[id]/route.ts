import { getActiveCvRefForUser, getJobDetailById, isValidUuid } from "@lamarin/db";
import { getAuthSessionContext } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rate-limit";
import { clientIpHash, hasSupabaseAuthCookie } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  try {
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "ID lowongan tidak valid.",
        requestId,
        timing,
      });
    }

    const ipHash = clientIpHash(req);
    const rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:job-detail:ip:${ipHash}`,
        limit: 120,
        windowSeconds: 60,
      }),
    );

    if (!rl.allowed) {
      return rateLimitExceededResponse(
        rl,
        "Terlalu banyak permintaan detail lowongan. Silakan tunggu sebentar.",
        requestId,
      );
    }

    const hasAuthCookie = hasSupabaseAuthCookie(req);
    const session = hasAuthCookie
      ? await timing.measure("auth", () => getAuthSessionContext())
      : null;
    let activeCvId: string | null = null;
    let isCvShareUnlocked = false;

    if (session?.isVerified) {
      const cvRef = await timing.measure("cvref", () => getActiveCvRefForUser(session.userId));
      if (cvRef) {
        activeCvId = cvRef.id;
        isCvShareUnlocked = true;
      }
    }

    const detail = await timing.measure("db_job_detail", () =>
      getJobDetailById(
        id,
        session?.isVerified
          ? {
              userId: session.userId,
              activeCvId,
              isCvShareUnlocked,
            }
          : null,
      ),
    );

    if (!detail) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Lowongan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    const cacheControl =
      session || hasSupabaseAuthCookie(req)
        ? "private, no-store"
        : "public, s-maxage=60, stale-while-revalidate=300";

    return apiSuccess(detail, {
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": cacheControl,
        Vary: "Cookie",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat detail lowongan.",
      requestId,
      timing,
    });
  }
}
