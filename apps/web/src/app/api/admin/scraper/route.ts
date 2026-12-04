import {
  DEFAULT_ADMIN_JOBS_LIMIT,
  DEFAULT_ADMIN_RUNS_LIMIT,
  getAdminFeedbackSummary,
  getPortalStatusSummary,
  InvalidCursorError,
  type JobStatus,
  listAdminJobsForCuration,
  listAdminScrapeRuns,
  MAX_ADMIN_JOBS_LIMIT,
  MAX_ADMIN_RUNS_LIMIT,
} from "@lamarin/db";
import { z } from "zod";
import {
  ADMIN_JOB_STATUS_FILTER_VALUES,
  ADMIN_PORTAL_VALUES,
  ADMIN_RUN_STATUS_FILTER_VALUES,
  serializeAdminJobItem,
} from "@/lib/admin/types";
import { requireAdmin } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ADMIN_SCRAPER_GET_RATE_LIMIT = 60 as const;
const ADMIN_SCRAPER_GET_WINDOW_SECONDS = 60 as const;

const scraperQuerySchema = z
  .object({
    runsCursor: z.string().trim().min(1).max(512).optional(),
    jobsCursor: z.string().trim().min(1).max(512).optional(),
    portal: z.enum(ADMIN_PORTAL_VALUES).default("all"),
    runsPortal: z.enum(ADMIN_PORTAL_VALUES).optional(),
    jobsPortal: z.enum(ADMIN_PORTAL_VALUES).optional(),
    jobStatus: z.enum(ADMIN_JOB_STATUS_FILTER_VALUES).default("all"),
    runStatus: z.enum(ADMIN_RUN_STATUS_FILTER_VALUES).default("all"),
    isFeatured: z.enum(["all", "true", "false"]).default("all"),
    q: z.string().trim().max(120).optional(),
    runsLimit: z.coerce.number().int().min(1).max(MAX_ADMIN_RUNS_LIMIT).optional(),
    jobsLimit: z.coerce.number().int().min(1).max(MAX_ADMIN_JOBS_LIMIT).optional(),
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
        bucketKey: `api:admin:scraper:get:${auth.user.userId}`,
        limit: ADMIN_SCRAPER_GET_RATE_LIMIT,
        windowSeconds: ADMIN_SCRAPER_GET_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan dasbor admin. Silakan tunggu sebentar.",
      requestId,
    );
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

  const parsedQuery = scraperQuerySchema.safeParse({
    runsCursor: getOptionalParam(searchParams, "runsCursor"),
    jobsCursor: getOptionalParam(searchParams, "jobsCursor"),
    portal: getOptionalParam(searchParams, "portal"),
    runsPortal: getOptionalParam(searchParams, "runsPortal"),
    jobsPortal: getOptionalParam(searchParams, "jobsPortal"),
    jobStatus: getOptionalParam(searchParams, "jobStatus"),
    runStatus: getOptionalParam(searchParams, "runStatus"),
    isFeatured: getOptionalParam(searchParams, "isFeatured"),
    q: getOptionalParam(searchParams, "q"),
    runsLimit: getOptionalParam(searchParams, "runsLimit"),
    jobsLimit: getOptionalParam(searchParams, "jobsLimit"),
  });

  if (!parsedQuery.success) {
    const flattened = parsedQuery.error.flatten();
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter query admin tidak sesuai ketentuan.",
      requestId,
      timing,
      details: {
        formErrors: flattened.formErrors,
        fieldErrors: flattened.fieldErrors,
      },
    });
  }

  const query = parsedQuery.data;
  const effectiveRunsPortal = query.runsPortal ?? query.portal;
  const effectiveJobsPortal = query.jobsPortal ?? query.portal;
  const normalizedJobStatus: JobStatus | "all" =
    query.jobStatus === "expired" ? "archived" : query.jobStatus;
  const parsedIsFeatured =
    query.isFeatured === "true" ? true : query.isFeatured === "false" ? false : null;

  try {
    const [statusSummary, scrapeRuns, curationJobsResult, feedbackSummary] = await timing.measure(
      "db_admin_dashboard",
      () =>
        Promise.all([
          getPortalStatusSummary(),
          listAdminScrapeRuns({
            portal: effectiveRunsPortal,
            status: query.runStatus,
            cursor: query.runsCursor ?? null,
            limit: query.runsLimit ?? DEFAULT_ADMIN_RUNS_LIMIT,
          }),
          listAdminJobsForCuration({
            q: query.q ?? null,
            portal: effectiveJobsPortal,
            status: normalizedJobStatus,
            isFeatured: parsedIsFeatured,
            cursor: query.jobsCursor ?? null,
            limit: query.jobsLimit ?? DEFAULT_ADMIN_JOBS_LIMIT,
          }),
          getAdminFeedbackSummary(),
        ]),
    );

    return apiSuccess(
      {
        statusSummary,
        scrapeRuns,
        curationJobs: {
          items: curationJobsResult.items.map(serializeAdminJobItem),
          nextCursor: curationJobsResult.nextCursor,
          hasNextPage: curationJobsResult.hasNextPage,
        },
        feedbackSummary,
      },
      {
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (error) {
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
      message: "Gagal memuat data dasbor admin sinkronisasi.",
      requestId,
      timing,
    });
  }
}
