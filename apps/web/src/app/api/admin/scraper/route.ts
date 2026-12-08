import {
  DEFAULT_ADMIN_RUNS_LIMIT,
  getPortalStatusSummary,
  InvalidCursorError,
  listAdminScrapeRuns,
  MAX_ADMIN_RUNS_LIMIT,
} from "@lamarin/db";
import { z } from "zod";
import { ADMIN_PORTAL_VALUES, ADMIN_RUN_STATUS_FILTER_VALUES } from "@/lib/admin/types";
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
    portal: z.enum(ADMIN_PORTAL_VALUES).default("all"),
    runsPortal: z.enum(ADMIN_PORTAL_VALUES).optional(),
    runStatus: z.enum(ADMIN_RUN_STATUS_FILTER_VALUES).default("all"),
    runsLimit: z.coerce.number().int().min(1).max(MAX_ADMIN_RUNS_LIMIT).optional(),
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
      "Terlalu banyak permintaan dasbor scraper. Silakan tunggu sebentar.",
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
    portal: getOptionalParam(searchParams, "portal"),
    runsPortal: getOptionalParam(searchParams, "runsPortal"),
    runStatus: getOptionalParam(searchParams, "runStatus"),
    runsLimit: getOptionalParam(searchParams, "runsLimit"),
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

  try {
    const [statusSummary, scrapeRuns] = await timing.measure("db_admin_dashboard", () =>
      Promise.all([
        getPortalStatusSummary(),
        listAdminScrapeRuns({
          portal: effectiveRunsPortal,
          status: query.runStatus,
          cursor: query.runsCursor ?? null,
          limit: query.runsLimit ?? DEFAULT_ADMIN_RUNS_LIMIT,
        }),
      ]),
    );

    return apiSuccess(
      {
        statusSummary,
        scrapeRuns,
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
