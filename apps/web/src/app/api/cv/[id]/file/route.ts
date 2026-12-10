import { getCvStoragePathByIdForUser, isValidUuid } from "@lamarin/db";
import { NextResponse } from "next/server";
import { requireVerifiedUser } from "@/lib/auth";
import { buildPdfContentDisposition } from "@/lib/cv/file-disposition";
import { apiError, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const CV_FILE_GET_RATE_LIMIT = 60 as const;
const CV_FILE_GET_WINDOW_SECONDS = 60 as const;

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(req: Request, context: RouteContext) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID CV tidak valid.",
      requestId,
      timing,
    });
  }

  const userId = auth.user.userId;

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:cv:file:${userId}`,
        limit: CV_FILE_GET_RATE_LIMIT,
        windowSeconds: CV_FILE_GET_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak permintaan pratinjau file PDF CV. Silakan tunggu sebentar.",
      requestId,
    );
  }

  try {
    const target = await timing.measure("db.cv.storageInfo", () =>
      getCvStoragePathByIdForUser(userId, id),
    );

    if (!target?.storagePath) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "File PDF untuk profil CV ini tidak ditemukan.",
        requestId,
        timing,
      });
    }

    const normalizedPath = target.storagePath.trim();
    if (!normalizedPath.startsWith(`${userId}/`) || normalizedPath.includes("..")) {
      return apiError({
        code: "FORBIDDEN",
        status: 403,
        message: "Akses ke file PDF CV ditolak.",
        requestId,
        timing,
      });
    }

    const admin = createAdminSupabaseClient();
    const { data, error } = await timing.measure("storage.download", () =>
      admin.storage.from("cv-files").download(normalizedPath),
    );

    if (error || !data) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "File PDF CV tidak ditemukan di penyimpanan privat.",
        requestId,
        timing,
      });
    }

    const url = new URL(req.url);
    const asDownload = url.searchParams.get("download") === "1";
    const arrayBuffer = await data.arrayBuffer();

    const headers = new Headers(rl.headers);
    headers.set("Content-Type", "application/pdf");
    headers.set(
      "Content-Disposition",
      buildPdfContentDisposition(target.fileName, asDownload ? "attachment" : "inline"),
    );
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Request-Id", requestId);
    const timingHeader = timing.toHeaderValue();
    if (timingHeader) {
      headers.set("Server-Timing", timingHeader);
    }

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers,
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat file PDF CV. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
