import { computeJobMatchScore } from "@lamarin/ai";
import {
  batchUpsertJobMatchReviews,
  findTopVectorJobCandidatesForCv,
  getActiveCvProfileForUser,
  getUserJobPreferences,
  listSavedMatchesForCv,
} from "@lamarin/db";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import { resolveMatchPreferences } from "@/lib/matches/preferences";
import {
  acquireInFlightLock,
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
  releaseInFlightLock,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const MATCHES_READ_RATE_LIMIT = 60 as const;
const MATCHES_REFRESH_RATE_LIMIT = 6 as const;
const MATCHES_RATE_WINDOW_SECONDS = 60 as const;
const MATCHES_REFRESH_LOCK_SECONDS = 15 as const;

const matchesQuerySchema = z
  .object({
    cluster: z
      .enum([
        "software-it",
        "data-analytics",
        "uiux-design",
        "digital-marketing",
        "product-ops",
        "finance-admin",
      ])
      .optional(),
    workMode: z.enum(["remote", "hybrid", "onsite"]).optional(),
    employmentType: z
      .enum(["full_time", "contract", "internship", "part_time", "freelance"])
      .optional(),
    city: z.string().trim().min(1).max(80).optional(),
    limit: z.coerce.number().int().min(1).max(60).default(30),
    refresh: z.enum(["1", "true", "0", "false"]).optional(),
  })
  .strict();

export async function GET(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await requireVerifiedUser(requestId);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(req.url);
  const rawQuery: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    rawQuery[key] = value;
  }

  const parsedQuery = matchesQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter pencarian kecocokan lowongan tidak valid.",
      details: parsedQuery.error.flatten().fieldErrors,
      requestId,
      timing,
    });
  }

  const { cluster, workMode, employmentType, city, limit, refresh } = parsedQuery.data;
  const shouldRefresh = refresh === "1" || refresh === "true";
  const userId = auth.user.userId;

  let readRl: CheckRateLimitResult;
  try {
    readRl = await timing.measure("ratelimit.read", () =>
      checkRateLimit({
        bucketKey: `api:matches:read:${userId}`,
        limit: MATCHES_READ_RATE_LIMIT,
        windowSeconds: MATCHES_RATE_WINDOW_SECONDS,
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

  if (!readRl.allowed) {
    return rateLimitExceededResponse(
      readRl,
      "Terlalu banyak permintaan kecocokan lowongan. Silakan tunggu sebentar.",
      requestId,
    );
  }

  if (shouldRefresh) {
    let refreshRl: CheckRateLimitResult;
    try {
      refreshRl = await timing.measure("ratelimit.refresh", () =>
        checkRateLimit({
          bucketKey: `api:matches:refresh:${userId}`,
          limit: MATCHES_REFRESH_RATE_LIMIT,
          windowSeconds: MATCHES_RATE_WINDOW_SECONDS,
        }),
      );
    } catch {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 503,
        message: "Layanan pembatas pembaruan kecocokan sementara tidak tersedia.",
        requestId,
        timing,
      });
    }

    if (!refreshRl.allowed) {
      return rateLimitExceededResponse(
        refreshRl,
        "Terlalu sering menyegarkan rekomendasi lowongan. Silakan tunggu sebentar.",
        requestId,
      );
    }
  }

  try {
    const cv = await timing.measure("db.cv.active", () => getActiveCvProfileForUser(userId));

    if (!cv) {
      return apiSuccess(
        {
          cv: null,
          locked: false,
          items: [],
          total: 0,
        },
        {
          requestId,
          timing,
          headers: {
            ...readRl.headers,
            "Cache-Control": "no-store",
          },
        },
      );
    }

    const hasNarrowingFilter = Boolean(cluster || workMode || employmentType || city);

    let items = await timing.measure("db.matches.list", () =>
      listSavedMatchesForCv({
        userId,
        cvId: cv.id,
        limit,
        cluster,
        workMode,
        employmentType,
        city,
      }),
    );

    if ((items.length === 0 && !hasNarrowingFilter) || shouldRefresh) {
      const lockBucketKey = `inflight:matches-refresh:${userId}`;
      let lockToken: string | null;
      try {
        lockToken = await acquireInFlightLock(lockBucketKey, MATCHES_REFRESH_LOCK_SECONDS);
      } catch {
        return apiError({
          code: "INTERNAL_ERROR",
          status: 503,
          message: "Layanan pencocokan lowongan sementara tidak tersedia. Silakan coba lagi.",
          requestId,
          timing,
        });
      }

      if (!lockToken) {
        return apiError({
          code: "ANALYSIS_IN_PROGRESS",
          status: 409,
          message:
            "Pembaruan kecocokan lowongan sedang diproses. Mohon tunggu hingga proses sebelumnya selesai.",
          requestId,
          timing,
        });
      }

      try {
        const [candidateResult, userPrefs] = await Promise.all([
          timing.measure("db.matches.vector", () =>
            findTopVectorJobCandidatesForCv({
              cvId: cv.id,
              userId,
              limit: 60,
            }),
          ),
          timing.measure("db.profile.prefs", () => getUserJobPreferences(userId).catch(() => null)),
        ]);

        const matchPrefs = resolveMatchPreferences(cv.parsedProfile, userPrefs);

        const scoredRows = candidateResult.candidates
          .map((candidate) => {
            const computed = computeJobMatchScore({
              vectorDistance: candidate.vectorDistance,
              cvSkills: cv.parsedProfile.skills,
              jobRequiredSkills: candidate.requiredSkills,
              jobPreferredSkills: candidate.preferredSkills,
              cvCluster: matchPrefs.clusters[0] ?? null,
              cvClusters: matchPrefs.clusters,
              jobCluster: candidate.categoryCluster,
              cvCity: matchPrefs.city,
              jobCity: candidate.city,
              jobWorkMode: candidate.workMode,
              cvPreferredWorkMode: matchPrefs.preferredWorkMode,
              cvYearsOfExperience: cv.parsedProfile.years_of_experience,
              jobExperienceLevel: candidate.experienceLevel,
              cvPreferredRoles: matchPrefs.preferredRoles,
              cvPreferredEmploymentTypes: matchPrefs.preferredEmploymentTypes,
              cvPreferredExperienceLevels: matchPrefs.preferredExperienceLevels,
              jobTitle: candidate.title,
              jobEmploymentType: candidate.employmentType,
            });

            return {
              userId,
              cvProfileId: cv.id,
              jobId: candidate.id,
              overallScore: computed.overallScore,
              vectorScore: computed.vectorScore,
              skillScore: computed.skillScore,
              fitScore: computed.fitScore,
              matchedSkills: computed.matchedSkills,
              missingSkills: computed.missingSkills,
            };
          })
          .sort((a, b) => b.overallScore - a.overallScore)
          .slice(0, 30);

        if (scoredRows.length > 0) {
          await timing.measure("db.matches.upsert", () => batchUpsertJobMatchReviews(scoredRows));
        }

        items = await timing.measure("db.matches.relist", () =>
          listSavedMatchesForCv({
            userId,
            cvId: cv.id,
            limit,
            cluster,
            workMode,
            employmentType,
            city,
          }),
        );
      } finally {
        await releaseInFlightLock(lockBucketKey, lockToken).catch(() => undefined);
      }
    }

    return apiSuccess(
      {
        cvId: cv.id,
        targetRole: cv.targetRole,
        locked: false,
        total: items.length,
        items,
      },
      {
        requestId,
        timing,
        headers: {
          ...readRl.headers,
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat rekomendasi lowongan yang cocok. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
