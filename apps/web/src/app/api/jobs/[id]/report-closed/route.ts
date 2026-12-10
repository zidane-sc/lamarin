import { isValidUuid, JOB_CLOSURE_REPORT_REASONS, submitJobClosureReport } from "@lamarin/db";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { getAuthSessionContext } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse, clientIpHash } from "@/lib/security";

export const dynamic = "force-dynamic";

const reportClosedSchema = z
  .object({
    reason: z.enum(JOB_CLOSURE_REPORT_REASONS).default("closed_on_portal"),
    note: z.string().trim().max(300, "Catatan maksimal 300 karakter.").nullable().optional(),
  })
  .strict();

export interface ReportClosedRouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(req: Request, context: ReportClosedRouteContext) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return apiError({
      code: "VALIDATION_ERROR",
      message: "ID lowongan tidak valid.",
      requestId,
      timing,
    });
  }

  let ipHash: string;
  try {
    ipHash = clientIpHash(req);
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      message: "Konfigurasi keamanan server belum lengkap.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:job-report:ip:${ipHash}`,
        limit: 10,
        windowSeconds: 900,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pelaporan sementara tidak tersedia. Silakan coba beberapa saat lagi.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak laporan dari jaringan ini. Silakan coba lagi dalam beberapa menit.",
      requestId,
    );
  }

  const parsed = await parseJsonBody(req, reportClosedSchema, {
    maxBytes: 4096,
    requestId,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  let userId: string | null = null;
  try {
    const session = await timing.measure("auth", () => getAuthSessionContext());
    userId = session?.userId ?? null;
  } catch {
    userId = null;
  }

  const reporterFingerprint = userId ? `user:${userId}` : `ip:${ipHash}`;

  try {
    const result = await timing.measure("db_insert", () =>
      submitJobClosureReport({
        jobId: id,
        reporterUserId: userId,
        reporterFingerprint,
        reason: parsed.data.reason,
        note: parsed.data.note ?? null,
      }),
    );

    if (!result.jobFound) {
      return apiError({
        code: "NOT_FOUND",
        message: "Lowongan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    if (result.autoArchived) {
      revalidateTag("jobs-catalog", { expire: 0 });
      revalidateTag("portal-status", { expire: 0 });
    }

    return apiSuccess(
      {
        reported: true,
        alreadyReported: result.alreadyReported,
        reportCount: result.reportCount,
        autoArchived: result.autoArchived,
        jobStatus: result.jobStatus,
      },
      {
        status: result.alreadyReported ? 200 : 201,
        requestId,
        timing,
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal mencatat laporan lowongan. Silakan coba beberapa saat lagi.",
      requestId,
      timing,
    });
  }
}
