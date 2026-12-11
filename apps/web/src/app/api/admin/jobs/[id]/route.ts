import {
  deleteAdminJobById,
  getAdminJobDetailById,
  isValidUuid,
  type JobStatus,
  recordAdminAuditLog,
  updateAdminJobCuration,
  updateAdminJobFull,
} from "@lamarin/db";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import {
  buildManualJobSummaryShort,
  computeManualJobContentHash,
  parseCommaOrLineSkills,
  tryGenerateJobEmbedding,
} from "@/lib/admin/job-helpers";
import {
  serializeAdminJobFullDetail,
  serializeAdminJobItem,
  serializeAdminJobManageItem,
} from "@/lib/admin/types";
import { requireAdmin } from "@/lib/auth";
import {
  CATEGORY_CLUSTERS,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  WORK_MODES,
} from "@/lib/catalog/format";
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
import { assertSameOrigin, buildOriginErrorResponse, safeExternalUrl } from "@/lib/security";

export const dynamic = "force-dynamic";

const ADMIN_JOB_MUTATE_RATE_LIMIT = 60 as const;
const ADMIN_JOB_RATE_WINDOW_SECONDS = 60 as const;

const adminJobPatchSchema = z
  .object({
    isFeatured: z.boolean().optional(),
    status: z.enum(["active", "archived", "expired"]).optional(),
    sourcePortal: z
      .enum([
        "glints",
        "karirhub",
        "techinasia",
        "kalibrr",
        "dealls",
        "foundit",
        "pintarnya",
        "kitalulus",
        "jobstreet",
        "manual",
        "partner",
      ])
      .optional(),
    sourceUrl: z.string().trim().max(1000).optional().nullable(),
    title: z.string().trim().min(3).max(180).optional(),
    companyName: z.string().trim().min(2).max(160).optional(),
    companyLogoUrl: z.string().trim().max(1000).optional().nullable(),
    city: z.string().trim().max(100).optional().nullable(),
    locationRaw: z.string().trim().max(180).optional().nullable(),
    workMode: z.enum(WORK_MODES).optional(),
    employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
    categoryCluster: z.enum(CATEGORY_CLUSTERS).optional(),
    experienceLevel: z.enum(EXPERIENCE_LEVELS).optional(),
    salaryMin: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
    salaryMax: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
    salaryCurrency: z.enum(["IDR", "USD"]).optional(),
    summaryShort: z.string().trim().max(260).optional().nullable(),
    descriptionRaw: z.string().trim().min(20).max(25_000).optional(),
    requiredSkills: z.union([z.string().max(1000), z.array(z.string().max(60)).max(24)]).optional(),
    preferredSkills: z
      .union([z.string().max(1000), z.array(z.string().max(60)).max(24)])
      .optional(),
    reembed: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      typeof data.isFeatured === "boolean" ||
      data.status !== undefined ||
      data.sourcePortal !== undefined ||
      data.sourceUrl !== undefined ||
      data.title !== undefined ||
      data.companyName !== undefined ||
      data.companyLogoUrl !== undefined ||
      data.city !== undefined ||
      data.locationRaw !== undefined ||
      data.workMode !== undefined ||
      data.employmentType !== undefined ||
      data.categoryCluster !== undefined ||
      data.experienceLevel !== undefined ||
      data.salaryMin !== undefined ||
      data.salaryMax !== undefined ||
      data.salaryCurrency !== undefined ||
      data.summaryShort !== undefined ||
      data.descriptionRaw !== undefined ||
      data.requiredSkills !== undefined ||
      data.preferredSkills !== undefined ||
      data.reembed === true,
    {
      message: "Minimal satu kolom perubahan (isFeatured atau status) wajib dikirim.",
    },
  );

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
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
      message: "ID lowongan tidak valid.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:jobs:detail:${auth.user.userId}`,
        limit: 90,
        windowSeconds: ADMIN_JOB_RATE_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan detail lowongan. Tunggu sebentar.",
      requestId,
    );
  }

  try {
    const detail = await timing.measure("db_get_job_detail", () => getAdminJobDetailById(id));
    if (!detail) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Lowongan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    return apiSuccess(serializeAdminJobFullDetail(detail), {
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": "private, no-store",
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

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:admin:jobs:patch:${auth.user.userId}`,
        limit: ADMIN_JOB_MUTATE_RATE_LIMIT,
        windowSeconds: ADMIN_JOB_RATE_WINDOW_SECONDS,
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
      "Terlalu banyak pembaruan lowongan. Tunggu sebentar.",
      requestId,
    );
  }

  const parsedBody = await parseJsonBody(req, adminJobPatchSchema, {
    maxBytes: 64_000,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const data = parsedBody.data;
  const normalizedStatus: JobStatus | undefined =
    data.status === "expired" ? "archived" : data.status;

  const isCurationOnly =
    data.sourcePortal === undefined &&
    data.sourceUrl === undefined &&
    data.title === undefined &&
    data.companyName === undefined &&
    data.companyLogoUrl === undefined &&
    data.city === undefined &&
    data.locationRaw === undefined &&
    data.workMode === undefined &&
    data.employmentType === undefined &&
    data.categoryCluster === undefined &&
    data.experienceLevel === undefined &&
    data.salaryMin === undefined &&
    data.salaryMax === undefined &&
    data.salaryCurrency === undefined &&
    data.summaryShort === undefined &&
    data.descriptionRaw === undefined &&
    data.requiredSkills === undefined &&
    data.preferredSkills === undefined &&
    data.reembed === undefined;

  if (isCurationOnly) {
    try {
      const updated = await timing.measure("db_update_job", () =>
        updateAdminJobCuration({
          jobId: id,
          isFeatured: data.isFeatured,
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

      try {
        await recordAdminAuditLog({
          adminUserId: auth.user.userId,
          adminEmail: auth.user.email,
          action: "job.update",
          targetType: "job",
          targetId: updated.id,
          targetLabel: `${updated.title} — ${updated.companyName}`,
          summary: `Memperbarui kurasi lowongan "${updated.title}" (status=${updated.status}, unggulan=${String(updated.isFeatured)}).`,
          metadataJson: {
            isFeatured: data.isFeatured,
            status: normalizedStatus,
          },
        });
      } catch {
        // Best-effort audit logging
      }

      revalidateTag("jobs-catalog", { expire: 0 });
      if (normalizedStatus !== undefined) {
        revalidateTag("portal-status", { expire: 0 });
      }

      return apiSuccess(serializeAdminJobItem(updated), {
        requestId,
        timing,
        headers: {
          ...rl.headers,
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

  // Full job edit path
  try {
    const existing = await timing.measure("db_get_existing", () => getAdminJobDetailById(id));
    if (!existing) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Lowongan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    const effectivePortal = data.sourcePortal ?? existing.sourcePortal;
    let nextSourceUrl: string | undefined;
    if (data.sourceUrl !== undefined) {
      if (data.sourceUrl === null || data.sourceUrl.trim().length === 0) {
        if (effectivePortal !== "manual" && effectivePortal !== "partner") {
          return apiError({
            code: "VALIDATION_ERROR",
            status: 400,
            message: "URL lamaran wajib diisi untuk lowongan yang berasal dari portal eksternal.",
            requestId,
            timing,
          });
        }
        nextSourceUrl = `manual://lamarin/${existing.externalId}`;
      } else if (
        (effectivePortal === "manual" || effectivePortal === "partner") &&
        data.sourceUrl.trim() === existing.sourceUrl &&
        existing.sourceUrl.startsWith("manual://")
      ) {
        nextSourceUrl = existing.sourceUrl;
      } else {
        const safeUrl = safeExternalUrl(data.sourceUrl);
        if (!safeUrl) {
          return apiError({
            code: "VALIDATION_ERROR",
            status: 400,
            message: "URL lamaran harus menggunakan protokol http(s) publik yang valid.",
            requestId,
            timing,
          });
        }
        nextSourceUrl = safeUrl;
      }
    } else if (
      effectivePortal !== "manual" &&
      effectivePortal !== "partner" &&
      existing.sourceUrl.startsWith("manual://")
    ) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "URL lamaran eksternal wajib diisi saat mengubah sumber ke portal eksternal.",
        requestId,
        timing,
      });
    }

    let nextLogoUrl: string | null | undefined;
    if (data.companyLogoUrl !== undefined) {
      if (data.companyLogoUrl === null || data.companyLogoUrl.trim().length === 0) {
        nextLogoUrl = null;
      } else {
        const safeLogo = safeExternalUrl(data.companyLogoUrl);
        if (!safeLogo) {
          return apiError({
            code: "VALIDATION_ERROR",
            status: 400,
            message: "URL logo harus menggunakan protokol http(s) publik yang valid.",
            requestId,
            timing,
          });
        }
        nextLogoUrl = safeLogo;
      }
    }

    const nextTitle = data.title ?? existing.title;
    const nextCompany = data.companyName ?? existing.companyName;
    const nextWorkMode = data.workMode ?? existing.workMode;
    const nextEmploymentType = data.employmentType ?? existing.employmentType;
    const nextCluster = data.categoryCluster ?? existing.categoryCluster;
    const nextExp = data.experienceLevel ?? existing.experienceLevel;
    const nextCity = data.city !== undefined ? data.city?.trim() || null : existing.city;
    const nextSalaryMin = data.salaryMin !== undefined ? data.salaryMin : existing.salaryMin;
    const nextSalaryMax = data.salaryMax !== undefined ? data.salaryMax : existing.salaryMax;

    if (nextSalaryMin !== null && nextSalaryMax !== null && nextSalaryMax < nextSalaryMin) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Gaji maksimum tidak boleh lebih kecil dari gaji minimum.",
        requestId,
        timing,
      });
    }

    const nextDesc = data.descriptionRaw ?? existing.descriptionRaw;
    const nextReqSkills =
      data.requiredSkills !== undefined
        ? parseCommaOrLineSkills(data.requiredSkills)
        : existing.requiredSkills;
    const nextPrefSkills =
      data.preferredSkills !== undefined
        ? parseCommaOrLineSkills(data.preferredSkills)
        : existing.preferredSkills;

    const nextSummaryShort =
      data.summaryShort !== undefined
        ? buildManualJobSummaryShort({
            summaryShort: data.summaryShort,
            descriptionRaw: nextDesc,
            title: nextTitle,
            companyName: nextCompany,
            workMode: nextWorkMode,
            city: nextCity,
          })
        : undefined;

    const nextContentHash = computeManualJobContentHash({
      title: nextTitle,
      companyName: nextCompany,
      workMode: nextWorkMode,
      employmentType: nextEmploymentType,
      categoryCluster: nextCluster,
      experienceLevel: nextExp,
      city: nextCity,
      salaryMin: nextSalaryMin,
      salaryMax: nextSalaryMax,
      descriptionRaw: nextDesc,
      requiredSkills: nextReqSkills,
    });

    let nextEmbedding: number[] | null | undefined;
    let nextEmbeddingModel: string | undefined;
    let embeddingWarning: string | null = null;

    if (data.reembed) {
      const embedResult = await timing.measure("ai_reembed", () =>
        tryGenerateJobEmbedding({
          title: nextTitle,
          categoryCluster: nextCluster,
          workMode: nextWorkMode,
          employmentType: nextEmploymentType,
          experienceLevel: nextExp,
          city: nextCity,
          requiredSkills: nextReqSkills,
          preferredSkills: nextPrefSkills,
          summaryShort: nextSummaryShort ?? existing.summaryShort,
          descriptionText: nextDesc,
        }),
      );
      if (embedResult.embedding) {
        nextEmbedding = embedResult.embedding;
        nextEmbeddingModel = embedResult.embeddingModel;
      }
      embeddingWarning = embedResult.warning;
    }

    const updated = await timing.measure("db_update_job_full", () =>
      updateAdminJobFull({
        jobId: id,
        sourcePortal: data.sourcePortal,
        sourceUrl: nextSourceUrl,
        contentHash: nextContentHash,
        title: data.title,
        companyName: data.companyName,
        companyLogoUrl: nextLogoUrl,
        city: nextCity,
        locationRaw: data.locationRaw !== undefined ? data.locationRaw?.trim() || null : undefined,
        workMode: data.workMode,
        employmentType: data.employmentType,
        categoryCluster: data.categoryCluster,
        experienceLevel: data.experienceLevel,
        salaryMin: data.salaryMin,
        salaryMax: data.salaryMax,
        salaryCurrency: data.salaryCurrency,
        summaryShort: nextSummaryShort,
        descriptionRaw: data.descriptionRaw,
        requiredSkills: data.requiredSkills !== undefined ? nextReqSkills : undefined,
        preferredSkills: data.preferredSkills !== undefined ? nextPrefSkills : undefined,
        isFeatured: data.isFeatured,
        status: normalizedStatus,
        embedding: nextEmbedding,
        embeddingModel: nextEmbeddingModel,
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

    try {
      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "job.update",
        targetType: "job",
        targetId: updated.id,
        targetLabel: `${updated.title} — ${updated.companyName}`,
        summary: `Mengedit detail lowongan "${updated.title}" di ${updated.companyName}.`,
        metadataJson: {
          reembedded: Boolean(nextEmbedding),
          status: updated.status,
          isFeatured: updated.isFeatured,
        },
      });
    } catch {
      // Best-effort audit log
    }

    revalidateTag("jobs-catalog", { expire: 0 });
    revalidateTag("portal-status", { expire: 0 });

    return apiSuccess(
      {
        ...serializeAdminJobManageItem(updated),
        embeddingWarning,
      },
      {
        requestId,
        timing,
        headers: {
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (error) {
    const isUniqueConflict =
      error !== null && typeof error === "object" && "code" in error && error.code === "23505";
    if (isUniqueConflict) {
      return apiError({
        code: "CONFLICT",
        status: 409,
        message: "URL lamaran bentrok dengan lowongan lain yang sudah terdaftar.",
        requestId,
        timing,
      });
    }

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memperbarui data lowongan.",
      requestId,
      timing,
    });
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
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

  try {
    const deleted = await timing.measure("db_delete_job", () => deleteAdminJobById(id));
    if (!deleted) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Lowongan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    try {
      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "job.delete",
        targetType: "job",
        targetId: deleted.id,
        targetLabel: `${deleted.title} — ${deleted.companyName}`,
        summary: `Menghapus permanen lowongan "${deleted.title}" (${deleted.companyName}, sumber: ${deleted.sourcePortal}).`,
        metadataJson: { sourcePortal: deleted.sourcePortal },
      });
    } catch {
      // Best-effort audit log
    }

    revalidateTag("jobs-catalog", { expire: 0 });
    revalidateTag("portal-status", { expire: 0 });

    return apiSuccess(
      { deletedId: deleted.id },
      {
        requestId,
        timing,
        headers: {
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menghapus lowongan.",
      requestId,
      timing,
    });
  }
}
