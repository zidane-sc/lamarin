import { randomUUID } from "node:crypto";
import {
  createAdminManualJob,
  DEFAULT_ADMIN_JOBS_LIMIT,
  listAdminJobsFull,
  MAX_ADMIN_JOBS_LIMIT,
  recordAdminAuditLog,
} from "@lamarin/db";
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { formatAdminJobCsvRow, formatAdminJobsCsvHeaderRow } from "@/lib/admin/csv";
import {
  buildManualJobSummaryShort,
  computeManualJobContentHash,
  parseCommaOrLineSkills,
  tryGenerateJobEmbedding,
} from "@/lib/admin/job-helpers";
import {
  ADMIN_JOB_PORTAL_VALUES,
  ADMIN_JOB_STATUS_FILTER_VALUES,
  ADMIN_MANUAL_PORTAL_VALUES,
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

const ADMIN_JOBS_GET_RATE_LIMIT = 60 as const;
const ADMIN_JOBS_POST_RATE_LIMIT = 30 as const;
const ADMIN_JOBS_WINDOW_SECONDS = 60 as const;

const jobsListQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    portal: z.enum(ADMIN_JOB_PORTAL_VALUES).default("all"),
    cluster: z.enum(["all", ...CATEGORY_CLUSTERS]).default("all"),
    workMode: z.enum(["all", ...WORK_MODES]).default("all"),
    employmentType: z.enum(["all", ...EMPLOYMENT_TYPES]).default("all"),
    experienceLevel: z.enum(["all", ...EXPERIENCE_LEVELS]).default("all"),
    status: z.enum(ADMIN_JOB_STATUS_FILTER_VALUES).default("all"),
    isFeatured: z.enum(["all", "true", "false"]).default("all"),
    vectorStatus: z.enum(["all", "ready", "missing"]).default("all"),
    sort: z
      .enum(["last_seen_desc", "created_desc", "title_asc", "company_asc"])
      .default("last_seen_desc"),
    page: z.coerce.number().int().min(1).max(500).default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_ADMIN_JOBS_LIMIT)
      .default(DEFAULT_ADMIN_JOBS_LIMIT),
    format: z.enum(["json", "csv"]).default("json"),
    includeSummary: z.enum(["0", "1", "false", "true"]).default("1"),
  })
  .strict();

const createManualJobSchema = z
  .object({
    sourcePortal: z.enum(ADMIN_MANUAL_PORTAL_VALUES).default("manual"),
    sourceUrl: z.string().trim().max(1000).optional().nullable(),
    title: z.string().trim().min(3, "Judul posisi minimal 3 karakter.").max(180),
    companyName: z.string().trim().min(2, "Nama perusahaan minimal 2 karakter.").max(160),
    companyLogoUrl: z.string().trim().max(1000).optional().nullable(),
    city: z.string().trim().max(100).optional().nullable(),
    locationRaw: z.string().trim().max(180).optional().nullable(),
    workMode: z.enum(WORK_MODES),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    categoryCluster: z.enum(CATEGORY_CLUSTERS),
    experienceLevel: z.enum(EXPERIENCE_LEVELS),
    salaryMin: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
    salaryMax: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
    salaryCurrency: z.enum(["IDR", "USD"]).default("IDR"),
    summaryShort: z.string().trim().max(260).optional().nullable(),
    descriptionRaw: z
      .string()
      .trim()
      .min(20, "Deskripsi pekerjaan minimal 20 karakter.")
      .max(25_000),
    requiredSkills: z.union([z.string().max(1000), z.array(z.string().max(60)).max(24)]).optional(),
    preferredSkills: z
      .union([z.string().max(1000), z.array(z.string().max(60)).max(24)])
      .optional(),
    isFeatured: z.boolean().default(false),
    status: z.enum(["active", "archived"]).default("active"),
    generateEmbedding: z.boolean().default(true),
  })
  .strict()
  .refine(
    (data) =>
      data.salaryMin === null ||
      data.salaryMin === undefined ||
      data.salaryMax === null ||
      data.salaryMax === undefined ||
      data.salaryMax >= data.salaryMin,
    {
      message: "Gaji maksimum tidak boleh lebih kecil dari gaji minimum.",
      path: ["salaryMax"],
    },
  );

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
        bucketKey: `api:admin:jobs:get:${auth.user.userId}`,
        limit: ADMIN_JOBS_GET_RATE_LIMIT,
        windowSeconds: ADMIN_JOBS_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan daftar lowongan admin. Tunggu sebentar.",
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

  const parsed = jobsListQuerySchema.safeParse({
    q: getOptionalParam(searchParams, "q"),
    portal: getOptionalParam(searchParams, "portal"),
    cluster: getOptionalParam(searchParams, "cluster"),
    workMode: getOptionalParam(searchParams, "workMode"),
    employmentType: getOptionalParam(searchParams, "employmentType"),
    experienceLevel: getOptionalParam(searchParams, "experienceLevel"),
    status: getOptionalParam(searchParams, "status"),
    isFeatured: getOptionalParam(searchParams, "isFeatured"),
    vectorStatus: getOptionalParam(searchParams, "vectorStatus"),
    sort: getOptionalParam(searchParams, "sort"),
    page: getOptionalParam(searchParams, "page"),
    limit: getOptionalParam(searchParams, "limit"),
    format: getOptionalParam(searchParams, "format"),
  });

  if (!parsed.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: parsed.error.issues[0]?.message ?? "Parameter filter lowongan tidak valid.",
      requestId,
      timing,
    });
  }

  const q = parsed.data;
  const normalizedStatus = q.status === "expired" ? "archived" : q.status;
  const normalizedFeatured =
    q.isFeatured === "true" ? true : q.isFeatured === "false" ? false : null;

  try {
    if (q.format === "csv") {
      const firstBatch = await timing.measure("db_jobs_csv", () =>
        listAdminJobsFull({
          q: q.q,
          portal: q.portal,
          cluster: q.cluster,
          workMode: q.workMode,
          employmentType: q.employmentType,
          experienceLevel: q.experienceLevel,
          status: normalizedStatus,
          isFeatured: normalizedFeatured,
          vectorStatus: q.vectorStatus,
          sort: q.sort,
          page: 1,
          limit: MAX_ADMIN_JOBS_LIMIT,
        }),
      );

      const encoder = new TextEncoder();
      const maxBatches = 200;
      const isTruncated = firstBatch.totalPages > maxBatches;
      let sentFirst = false;
      let nextPage = 2;
      let done = 1 >= firstBatch.totalPages || firstBatch.items.length < MAX_ADMIN_JOBS_LIMIT;

      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            if (!sentFirst) {
              sentFirst = true;
              const headerLine = `\uFEFF${formatAdminJobsCsvHeaderRow()}\r\n`;
              const firstRows =
                firstBatch.items.length > 0
                  ? `${firstBatch.items.map((item) => formatAdminJobCsvRow(item)).join("\r\n")}\r\n`
                  : "";
              controller.enqueue(encoder.encode(`${headerLine}${firstRows}`));
              if (done) {
                controller.close();
              }
              return;
            }

            if (done || nextPage > maxBatches) {
              controller.close();
              return;
            }

            const batch = await listAdminJobsFull({
              q: q.q,
              portal: q.portal,
              cluster: q.cluster,
              workMode: q.workMode,
              employmentType: q.employmentType,
              experienceLevel: q.experienceLevel,
              status: normalizedStatus,
              isFeatured: normalizedFeatured,
              vectorStatus: q.vectorStatus,
              sort: q.sort,
              page: nextPage,
              limit: MAX_ADMIN_JOBS_LIMIT,
            });
            nextPage += 1;

            if (nextPage - 1 >= batch.totalPages || batch.items.length < MAX_ADMIN_JOBS_LIMIT) {
              done = true;
            }

            if (batch.items.length > 0) {
              const rowsText = `${batch.items.map((item) => formatAdminJobCsvRow(item)).join("\r\n")}\r\n`;
              controller.enqueue(encoder.encode(rowsText));
            }

            if (done || nextPage > maxBatches) {
              controller.close();
            }
          } catch (error) {
            controller.error(error);
          }
        },
      });

      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "admin.csv_export",
        targetType: "export",
        targetId: "jobs",
        targetLabel: "Ekspor CSV Lowongan",
        summary: `Mengekspor data lowongan ke CSV (total terfilter: ${firstBatch.totalCount} baris${isTruncated ? ", terpotong batas batch" : ""}).`,
        metadataJson: {
          dataset: "jobs",
          totalCount: firstBatch.totalCount,
          truncated: isTruncated,
          portal: q.portal,
          status: normalizedStatus,
        },
      }).catch(() => undefined);

      const dateStr = new Date().toISOString().slice(0, 10);
      const headers = new Headers({
        ...rl.headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="lamarin-jobs-${dateStr}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Export-Truncated": isTruncated ? "true" : "false",
        "X-Request-Id": requestId,
      });
      const timingHeader = timing.toHeaderValue();
      if (timingHeader) {
        headers.set("Server-Timing", timingHeader);
      }

      return new NextResponse(stream, {
        status: 200,
        headers,
      });
    }

    const includeSummary = q.includeSummary !== "0" && q.includeSummary !== "false";

    const result = await timing.measure("db_jobs_list", () =>
      listAdminJobsFull({
        q: q.q,
        portal: q.portal,
        cluster: q.cluster,
        workMode: q.workMode,
        employmentType: q.employmentType,
        experienceLevel: q.experienceLevel,
        status: normalizedStatus,
        isFeatured: normalizedFeatured,
        vectorStatus: q.vectorStatus,
        sort: q.sort,
        page: q.page,
        limit: q.limit,
        includeSummary,
      }),
    );

    return apiSuccess(
      {
        ...(includeSummary ? { summary: result.summary } : {}),
        items: result.items.map(serializeAdminJobManageItem),
        totalCount: result.totalCount,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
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
      message: "Gagal memuat daftar lowongan admin.",
      requestId,
      timing,
    });
  }
}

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
        bucketKey: `api:admin:jobs:post:${auth.user.userId}`,
        limit: ADMIN_JOBS_POST_RATE_LIMIT,
        windowSeconds: ADMIN_JOBS_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan pembuatan lowongan. Tunggu sebentar.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, createManualJobSchema, {
    maxBytes: 64_000,
    requestId,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const body = bodyResult.data;
  const externalId = `manual-${randomUUID()}`;

  let resolvedSourceUrl = `manual://lamarin/${externalId}`;
  if (body.sourceUrl && body.sourceUrl.trim().length > 0) {
    const safeUrl = safeExternalUrl(body.sourceUrl);
    if (!safeUrl) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "URL lamaran harus menggunakan protokol http(s) publik yang valid.",
        requestId,
        timing,
      });
    }
    resolvedSourceUrl = safeUrl;
  }

  let resolvedLogoUrl: string | null = null;
  if (body.companyLogoUrl && body.companyLogoUrl.trim().length > 0) {
    const safeLogo = safeExternalUrl(body.companyLogoUrl);
    if (!safeLogo) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "URL logo perusahaan harus menggunakan protokol http(s) publik yang valid.",
        requestId,
        timing,
      });
    }
    resolvedLogoUrl = safeLogo;
  }

  const requiredSkills = parseCommaOrLineSkills(body.requiredSkills);
  const preferredSkills = parseCommaOrLineSkills(body.preferredSkills);
  const city = body.city?.trim() || null;
  const locationRaw = body.locationRaw?.trim() || city;
  const salaryMin = body.salaryMin ?? null;
  const salaryMax = body.salaryMax ?? null;
  const summaryShort = buildManualJobSummaryShort({
    summaryShort: body.summaryShort,
    descriptionRaw: body.descriptionRaw,
    title: body.title,
    companyName: body.companyName,
    workMode: body.workMode,
    city,
  });

  const contentHash = computeManualJobContentHash({
    title: body.title,
    companyName: body.companyName,
    workMode: body.workMode,
    employmentType: body.employmentType,
    categoryCluster: body.categoryCluster,
    experienceLevel: body.experienceLevel,
    city,
    salaryMin,
    salaryMax,
    descriptionRaw: body.descriptionRaw,
    requiredSkills,
  });

  let embedding: number[] | null = null;
  let embeddingModel: string | undefined;
  let embeddingWarning: string | null = null;

  if (body.generateEmbedding) {
    const embedResult = await timing.measure("ai_embed", () =>
      tryGenerateJobEmbedding({
        title: body.title,
        categoryCluster: body.categoryCluster,
        workMode: body.workMode,
        employmentType: body.employmentType,
        experienceLevel: body.experienceLevel,
        city,
        requiredSkills,
        preferredSkills,
        summaryShort,
        descriptionText: body.descriptionRaw,
      }),
    );
    embedding = embedResult.embedding;
    embeddingModel = embedResult.embeddingModel;
    embeddingWarning = embedResult.warning;
  }

  try {
    const created = await timing.measure("db_create_job", () =>
      createAdminManualJob({
        sourcePortal: body.sourcePortal,
        externalId,
        sourceUrl: resolvedSourceUrl,
        contentHash,
        title: body.title,
        companyName: body.companyName,
        companyLogoUrl: resolvedLogoUrl,
        locationRaw,
        city,
        workMode: body.workMode,
        employmentType: body.employmentType,
        categoryCluster: body.categoryCluster,
        experienceLevel: body.experienceLevel,
        salaryMin,
        salaryMax,
        salaryCurrency: body.salaryCurrency,
        descriptionRaw: body.descriptionRaw,
        summaryShort,
        requiredSkills,
        preferredSkills,
        isFeatured: body.isFeatured,
        status: body.status,
        embedding,
        embeddingModel,
      }),
    );

    try {
      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "job.create",
        targetType: "job",
        targetId: created.id,
        targetLabel: `${created.title} — ${created.companyName}`,
        summary: `Menambahkan lowongan ${created.sourcePortal} "${created.title}" di ${created.companyName}.`,
        metadataJson: {
          sourcePortal: created.sourcePortal,
          status: created.status,
          isFeatured: created.isFeatured,
          hasEmbedding: created.hasEmbedding,
        },
      });
    } catch {
      // Best-effort audit logging
    }

    revalidateTag("jobs-catalog", { expire: 0 });
    revalidateTag("portal-status", { expire: 0 });

    return apiSuccess(
      {
        job: serializeAdminJobManageItem(created),
        embeddingWarning,
      },
      {
        status: 201,
        requestId,
        timing,
        headers: {
          ...rl.headers,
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
        message: "Lowongan dengan URL lamaran tersebut sudah terdaftar di katalog.",
        requestId,
        timing,
      });
    }

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menyimpan lowongan baru.",
      requestId,
      timing,
    });
  }
}
