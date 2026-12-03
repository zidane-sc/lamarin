import { computeJobMatchScore } from "@lamarin/ai";
import {
  batchUpsertJobMatchReviews,
  findTopVectorJobCandidatesForCv,
  getActiveCvProfileForUser,
  listSavedMatchesForCv,
} from "@lamarin/db";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";

export const dynamic = "force-dynamic";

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
          "Cache-Control": "no-store",
        },
      },
    );
  }

  if (!cv.isShareUnlocked) {
    return apiError({
      code: "SHARE_LOCKED",
      status: 403,
      message:
        "Bagikan ringkasan skor AI CV Review ke media sosial terlebih dahulu untuk membuka 30 rekomendasi lowongan paling cocok.",
      requestId,
      timing,
      headers: {
        "Cache-Control": "no-store",
      },
    });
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
    const candidateResult = await timing.measure("db.matches.vector", () =>
      findTopVectorJobCandidatesForCv({
        cvId: cv.id,
        userId,
        limit: 60,
      }),
    );

    const cvCity = cv.parsedProfile.preferred_city ?? cv.parsedProfile.identity?.location ?? null;

    const scoredRows = candidateResult.candidates
      .map((candidate) => {
        const computed = computeJobMatchScore({
          vectorDistance: candidate.vectorDistance,
          cvSkills: cv.parsedProfile.skills,
          jobRequiredSkills: candidate.requiredSkills,
          jobPreferredSkills: candidate.preferredSkills,
          cvCluster: cv.parsedProfile.inferred_clusters?.[0] ?? null,
          cvClusters: cv.parsedProfile.inferred_clusters,
          jobCluster: candidate.categoryCluster,
          cvCity,
          jobCity: candidate.city,
          jobWorkMode: candidate.workMode,
          cvYearsOfExperience: cv.parsedProfile.years_of_experience,
          jobExperienceLevel: candidate.experienceLevel,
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
        "Cache-Control": "no-store",
      },
    },
  );
}
