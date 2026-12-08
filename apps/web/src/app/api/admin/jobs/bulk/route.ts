import { bulkDeleteAdminJobs, bulkUpdateAdminJobs, recordAdminAuditLog } from "@lamarin/db";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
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
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const ADMIN_JOBS_BULK_RATE_LIMIT = 30 as const;
const ADMIN_JOBS_BULK_WINDOW_SECONDS = 60 as const;

const bulkJobsSchema = z
  .object({
    jobIds: z.array(z.string().uuid()).min(1, "Pilih minimal 1 lowongan.").max(50),
    action: z.enum(["archive", "activate", "feature", "unfeature", "delete"]),
  })
  .strict();

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:jobs:bulk:${auth.user.userId}`,
        limit: ADMIN_JOBS_BULK_RATE_LIMIT,
        windowSeconds: ADMIN_JOBS_BULK_WINDOW_SECONDS,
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
      "Terlalu banyak aksi massal lowongan. Tunggu sebentar.",
      requestId,
    );
  }

  const parsedBody = await parseJsonBody(req, bulkJobsSchema, {
    maxBytes: 16_384,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const { jobIds, action } = parsedBody.data;

  try {
    if (action === "delete") {
      const deleted = await timing.measure("db_bulk_delete_jobs", () =>
        bulkDeleteAdminJobs(jobIds),
      );

      try {
        await recordAdminAuditLog({
          adminUserId: auth.user.userId,
          adminEmail: auth.user.email,
          action: "job.bulk_delete",
          targetType: "job",
          targetId: deleted.deletedIds[0] ?? "bulk",
          targetLabel: `${deleted.deletedCount} lowongan`,
          summary: `Menghapus permanen ${deleted.deletedCount} lowongan secara massal.`,
          metadataJson: { action, deletedCount: deleted.deletedCount, jobIds: deleted.deletedIds },
        });
      } catch {
        // Best-effort audit log
      }

      revalidateTag("jobs-catalog", { expire: 0 });
      revalidateTag("portal-status", { expire: 0 });

      return apiSuccess(
        {
          action,
          affectedCount: deleted.deletedCount,
          affectedIds: deleted.deletedIds,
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
    }

    const updated = await timing.measure("db_bulk_update_jobs", () =>
      bulkUpdateAdminJobs({ jobIds, action }),
    );

    try {
      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "job.bulk_update",
        targetType: "job",
        targetId: updated.updatedIds[0] ?? "bulk",
        targetLabel: `${updated.affectedCount} lowongan`,
        summary: `Menjalankan aksi massal "${action}" pada ${updated.affectedCount} lowongan.`,
        metadataJson: { action, affectedCount: updated.affectedCount, jobIds: updated.updatedIds },
      });
    } catch {
      // Best-effort audit log
    }

    revalidateTag("jobs-catalog", { expire: 0 });
    if (action === "archive" || action === "activate") {
      revalidateTag("portal-status", { expire: 0 });
    }

    return apiSuccess(
      {
        action,
        affectedCount: updated.affectedCount,
        affectedIds: updated.updatedIds,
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
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menjalankan aksi massal pada lowongan.",
      requestId,
      timing,
    });
  }
}
