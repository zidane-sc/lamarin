import { isValidUuid, type JobStatus, updateAdminJobCuration } from "@lamarin/db";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { serializeAdminJobItem } from "@/lib/admin/types";
import { requireAdmin } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const adminJobPatchSchema = z
  .object({
    isFeatured: z.boolean().optional(),
    status: z.enum(["active", "archived", "expired"]).optional(),
  })
  .strict()
  .refine((data) => typeof data.isFeatured === "boolean" || data.status !== undefined, {
    message: "Minimal satu kolom perubahan (isFeatured atau status) wajib dikirim.",
  });

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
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

  const parsedBody = await parseJsonBody(req, adminJobPatchSchema, {
    maxBytes: 8_192,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const normalizedStatus: JobStatus | undefined =
    parsedBody.data.status === "expired" ? "archived" : parsedBody.data.status;

  try {
    const updated = await timing.measure("db_update_job", () =>
      updateAdminJobCuration({
        jobId: id,
        isFeatured: parsedBody.data.isFeatured,
        status: normalizedStatus,
      }),
    );

    if (!updated) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Lowongan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    revalidateTag("jobs-catalog", { expire: 0 });
    if (normalizedStatus !== undefined) {
      revalidateTag("portal-status", { expire: 0 });
    }

    return apiSuccess(serializeAdminJobItem(updated), {
      requestId,
      timing,
      headers: {
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memperbarui status kurasi lowongan.",
      requestId,
      timing,
    });
  }
}
