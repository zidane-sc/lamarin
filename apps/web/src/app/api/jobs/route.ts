import {
  getActiveCvRefForUser,
  getSavedApplicationsByJobIds,
  InvalidCursorError,
  listActiveJobs,
} from "@lamarin/db";
import { getAuthSessionContext } from "@/lib/auth";
import {
  getCachedPublicCatalogJobs,
  InvalidCatalogQueryError,
  parseCatalogSearchParams,
} from "@/lib/catalog/query";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { buildUserOrIpBucket, checkRateLimit, rateLimitExceededResponse } from "@/lib/rate-limit";
import { clientIpHash, hasSupabaseAuthCookie } from "@/lib/security";

export const dynamic = "force-dynamic";

const USER_JOBS_RATE_LIMIT = 120;
const GUEST_JOBS_RATE_LIMIT = 300;
const JOBS_RATE_WINDOW_SECONDS = 60;

export async function GET(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  try {
    const ipHash = clientIpHash(req);
    const hasAuthCookie = hasSupabaseAuthCookie(req);
    const session = hasAuthCookie
      ? await timing.measure("auth", () => getAuthSessionContext())
      : null;

    const rlTarget = buildUserOrIpBucket("api:jobs", session?.userId, ipHash, {
      user: USER_JOBS_RATE_LIMIT,
      guestIp: GUEST_JOBS_RATE_LIMIT,
    });
    const rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        ...rlTarget,
        windowSeconds: JOBS_RATE_WINDOW_SECONDS,
      }),
    );

    if (!rl.allowed) {
      return rateLimitExceededResponse(
        rl,
        "Terlalu banyak permintaan katalog. Silakan tunggu sebentar sebelum mencoba lagi.",
        requestId,
      );
    }

    const url = new URL(req.url);
    const parsedQuery = parseCatalogSearchParams(url.searchParams, { strict: true });

    let activeCvId: string | null = null;
    if (session?.isVerified) {
      const cvRef = await timing.measure("cvref", () => getActiveCvRefForUser(session.userId));
      if (cvRef) {
        activeCvId = cvRef.id;
      }
    }

    const jobsQueryInput = {
      q: parsedQuery.q,
      roles: parsedQuery.roles,
      cluster: parsedQuery.cluster,
      employmentTypes: parsedQuery.employmentTypes,
      experienceLevels: parsedQuery.experienceLevels,
      workModes: parsedQuery.workModes,
      sourcePortals: parsedQuery.sourcePortals,
      city: parsedQuery.city,
      featuredOnly: parsedQuery.featuredOnly,
      hasSalaryOnly: parsedQuery.hasSalaryOnly,
      postedWithinDays: parsedQuery.postedWithinDays,
      sort: parsedQuery.sort,
      cursor: parsedQuery.cursor,
      limit: parsedQuery.limit,
      diversifyCompanies: true,
      activeCvId,
      activeCvUserId: activeCvId && session?.isVerified ? session.userId : null,
    };

    const result = await timing.measure("db_jobs", () =>
      session || hasAuthCookie
        ? listActiveJobs(jobsQueryInput)
        : getCachedPublicCatalogJobs(jobsQueryInput),
    );

    const savedJobMap =
      session?.isVerified && result.items.length > 0
        ? await timing.measure("db_saved", () =>
            getSavedApplicationsByJobIds(
              session.userId,
              result.items.map((item) => item.id),
            ),
          )
        : {};

    const cacheControl =
      session || hasSupabaseAuthCookie(req)
        ? "private, no-store"
        : "public, s-maxage=30, stale-while-revalidate=60";

    return apiSuccess(result.items, {
      requestId,
      timing,
      meta: {
        nextCursor: result.nextCursor,
        hasNextPage: result.hasNextPage,
        personalized: Boolean(activeCvId),
        savedJobMap,
      },
      headers: {
        ...rl.headers,
        "Cache-Control": cacheControl,
        Vary: "Cookie",
      },
    });
  } catch (error) {
    if (error instanceof InvalidCatalogQueryError) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: error.message,
        details: error.details,
        requestId,
        timing,
      });
    }

    if (error instanceof InvalidCursorError) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Cursor halaman tidak valid atau sudah kedaluwarsa.",
        requestId,
        timing,
      });
    }

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat daftar lowongan saat ini.",
      requestId,
      timing,
      route: "/api/jobs",
      cause: error,
    });
  }
}
