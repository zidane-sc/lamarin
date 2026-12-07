import { getAdminMissionSubmissionById, isValidUuid } from "@lamarin/db";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { apiError, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const ADMIN_PROOF_GET_RATE_LIMIT = 60 as const;
const ADMIN_PROOF_GET_WINDOW_SECONDS = 60 as const;

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_req: Request, context: RouteContext) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID pengajuan tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:credits:proof:${auth.user.userId}`,
        limit: ADMIN_PROOF_GET_RATE_LIMIT,
        windowSeconds: ADMIN_PROOF_GET_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan pratinjau screenshot. Tunggu sebentar.",
      requestId,
    );
  }

  try {
    const submission = await timing.measure("db.admin.submission", () =>
      getAdminMissionSubmissionById(id),
    );
    if (!submission) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Pengajuan bukti misi tidak ditemukan.",
        requestId,
        timing,
      });
    }

    const adminSupabase = createAdminSupabaseClient();
    const { data, error } = await timing.measure("storage.download", () =>
      adminSupabase.storage.from("mission-proofs").download(submission.proofStoragePath),
    );

    if (error || !data) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "File screenshot bukti tidak ditemukan di penyimpanan.",
        requestId,
        timing,
      });
    }

    const arrayBuffer = await data.arrayBuffer();
    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        ...rl.headers,
        "Content-Type": submission.proofMimeType,
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "X-Request-Id": requestId,
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat screenshot bukti misi.",
      requestId,
      timing,
    });
  }
}
