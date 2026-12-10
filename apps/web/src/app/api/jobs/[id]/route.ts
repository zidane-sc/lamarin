import { getActiveCvRefForUser, getJobDetailById, isValidUuid } from "@lamarin/db";
import { getAuthSessionContext } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { buildUserOrIpBucket, checkRateLimit, rateLimitExceededResponse } from "@/lib/rate-limit";
import { clientIpHash, hasSupabaseAuthCookie } from "@/lib/security";

export const dynamic = "force-dynamic";

const USER_JOB_DETAIL_RATE_LIMIT = 120;
const GUEST_JOB_DETAIL_RATE_LIMIT = 300;
const JOB_DETAIL_RATE_WINDOW_SECONDS = 60;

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
    const hasAuthCookie = hasSupabaseAuthCookie(req);
    const session = hasAuthCookie
      ? await timing.measure("auth", () => getAuthSessionContext())
      : null;

    const rlTarget = buildUserOrIpBucket("api:job-detail", session?.userId, ipHash, {
      user: USER_JOB_DETAIL_RATE_LIMIT,
      guestIp: GUEST_JOB_DETAIL_RATE_LIMIT,
    });
    const rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        ...rlTarget,
        windowSeconds: JOB_DETAIL_RATE_WINDOW_SECONDS,
      }),
    );

    if (!rl.allowed) {
      return rateLimitExceededResponse(
        rl,
        "Terlalu banyak permintaan detail lowongan. Silakan tunggu sebentar.",
        requestId,
      );
    }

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
