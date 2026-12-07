import { computeJobMatchScore } from "@lamarin/ai";
import {
  batchUpsertJobMatchReviews,
  claimAutoMissionForUser,
  findTopVectorJobCandidatesForCv,
  getActiveCvProfileForUser,
  getUserJobPreferences,
  updateUserProfileSettings,
} from "@lamarin/db";
import { requireVerifiedUser } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import { resolveMatchPreferences } from "@/lib/matches/preferences";
import { getProfileOverviewForSession } from "@/lib/profile/overview";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";
import { patchProfileBodySchema } from "@/lib/validation/profile";

export const dynamic = "force-dynamic";

const PROFILE_GET_RATE_LIMIT = 60 as const;
const PROFILE_PATCH_RATE_LIMIT = 30 as const;
const PROFILE_RATE_WINDOW_SECONDS = 300 as const;

function arraysEqual(a: readonly string[] | undefined, b: readonly string[]): boolean {
  const safeA = a ?? [];
  if (safeA.length !== b.length) {
    return false;
  }
  return safeA.every((item, idx) => item === b[idx]);
}

function areMatchingPreferencesEqual(
  prev: {
    preferredCity: string | null;
    preferredWorkMode: string | null;
    preferredClusters: readonly string[];
    preferredRoles?: readonly string[];
    preferredEmploymentTypes?: readonly string[];
    preferredExperienceLevels?: readonly string[];
  } | null,
  next: {
    preferredCity: string | null;
    preferredWorkMode: string | null;
    preferredClusters: readonly string[];
    preferredRoles: readonly string[];
    preferredEmploymentTypes: readonly string[];
    preferredExperienceLevels: readonly string[];
  },
): boolean {
  if (!prev) {
    return false;
  }
  if ((prev.preferredCity ?? null) !== (next.preferredCity ?? null)) {
    return false;
  }
  if ((prev.preferredWorkMode ?? null) !== (next.preferredWorkMode ?? null)) {
    return false;
  }
  if (!arraysEqual(prev.preferredClusters, next.preferredClusters)) {
    return false;
  }
  if (!arraysEqual(prev.preferredRoles, next.preferredRoles)) {
    return false;
  }
  if (!arraysEqual(prev.preferredEmploymentTypes, next.preferredEmploymentTypes)) {
    return false;
  }
  return arraysEqual(prev.preferredExperienceLevels, next.preferredExperienceLevels);
}

export async function GET() {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const userId = auth.user.userId;

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api:profile:get", userId].join(":"),
        limit: PROFILE_GET_RATE_LIMIT,
        windowSeconds: PROFILE_RATE_WINDOW_SECONDS,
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
      "Terlalu banyak permintaan profil. Tunggu beberapa saat lalu coba lagi.",
      requestId,
    );
  }

  try {
    const overview = await timing.measure("db.profile.overview", () =>
      getProfileOverviewForSession(auth.user),
    );

    return apiSuccess(overview, {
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
      message: "Gagal memuat data profil akun. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}

export async function PATCH(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const userId = auth.user.userId;

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api:profile:patch", userId].join(":"),
        limit: PROFILE_PATCH_RATE_LIMIT,
        windowSeconds: PROFILE_RATE_WINDOW_SECONDS,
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
      "Terlalu banyak perubahan profil dalam waktu singkat. Tunggu sebentar lalu coba lagi.",
      requestId,
    );
  }

  const bodyResult = await parseJsonBody(req, patchProfileBodySchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const payload = bodyResult.data;
  const matchingPreferencesSubmitted =
    payload.preferredCity !== undefined ||
    payload.preferredWorkMode !== undefined ||
    payload.preferredClusters !== undefined ||
    payload.preferredRoles !== undefined ||
    payload.preferredEmploymentTypes !== undefined ||
    payload.preferredExperienceLevels !== undefined;

  try {
    const previousPrefs = matchingPreferencesSubmitted
      ? await timing.measure("db.profile.prevPrefs", () =>
          getUserJobPreferences(userId).catch(() => null),
        )
      : null;

    if (payload.fullName !== undefined && hasSupabasePublicEnv()) {
      try {
        const supabase = await createServerSupabaseClient();
        const normalizedMetaName =
          typeof payload.fullName === "string" && payload.fullName.trim().length > 0
            ? payload.fullName.trim()
            : null;
        await timing.measure("auth.metadataSync", () =>
          supabase.auth.updateUser({
            data:
              normalizedMetaName === null
                ? { full_name: null, name: null }
                : { full_name: normalizedMetaName },
          }),
        );
      } catch {
        // Best-effort metadata sync; DB profile table remains source of truth.
      }
    }

    const updated = await timing.measure("db.profile.patch", () =>
      updateUserProfileSettings({
        userId,
        ...(payload.fullName !== undefined ? { fullName: payload.fullName } : {}),
        ...(payload.preferredCity !== undefined ? { preferredCity: payload.preferredCity } : {}),
        ...(payload.preferredWorkMode !== undefined
          ? { preferredWorkMode: payload.preferredWorkMode }
          : {}),
        ...(payload.preferredClusters !== undefined
          ? { preferredClusters: payload.preferredClusters }
          : {}),
        ...(payload.preferredRoles !== undefined ? { preferredRoles: payload.preferredRoles } : {}),
        ...(payload.preferredEmploymentTypes !== undefined
          ? { preferredEmploymentTypes: payload.preferredEmploymentTypes }
          : {}),
        ...(payload.preferredExperienceLevels !== undefined
          ? { preferredExperienceLevels: payload.preferredExperienceLevels }
          : {}),
        ...(payload.preferredSalaryMin !== undefined
          ? { preferredSalaryMin: payload.preferredSalaryMin }
          : {}),
        ...(payload.preferSalaryDisclosed !== undefined
          ? { preferSalaryDisclosed: payload.preferSalaryDisclosed }
          : {}),
      }),
    );

    if (!updated) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Profil akun tidak ditemukan.",
        requestId,
        timing,
      });
    }

    let matchesRecalculated = false;
    const preferencesChanged =
      matchingPreferencesSubmitted &&
      !areMatchingPreferencesEqual(previousPrefs, {
        preferredCity: updated.preferredCity,
        preferredWorkMode: updated.preferredWorkMode,
        preferredClusters: updated.preferredClusters,
        preferredRoles: updated.preferredRoles,
        preferredEmploymentTypes: updated.preferredEmploymentTypes,
        preferredExperienceLevels: updated.preferredExperienceLevels,
      });

    if (preferencesChanged) {
      try {
        const activeCv = await timing.measure("db.cv.active", () =>
          getActiveCvProfileForUser(userId),
        );
        if (activeCv) {
          const candidateResult = await timing.measure("db.matches.vector", () =>
            findTopVectorJobCandidatesForCv({
              cvId: activeCv.id,
              userId,
              limit: 60,
            }),
          );
          if (candidateResult.cvFound && candidateResult.candidates.length > 0) {
            const matchPrefs = resolveMatchPreferences(activeCv.parsedProfile, {
              preferredCity: updated.preferredCity,
              preferredWorkMode: updated.preferredWorkMode,
              preferredClusters: updated.preferredClusters,
              preferredRoles: updated.preferredRoles,
              preferredEmploymentTypes: updated.preferredEmploymentTypes,
              preferredExperienceLevels: updated.preferredExperienceLevels,
              preferredSalaryMin: updated.preferredSalaryMin,
              preferSalaryDisclosed: updated.preferSalaryDisclosed,
            });
            const scoredRows = candidateResult.candidates.map((candidate) => {
              const computed = computeJobMatchScore({
                vectorDistance: candidate.vectorDistance,
                cvSkills: activeCv.parsedProfile.skills,
                jobRequiredSkills: candidate.requiredSkills,
                jobPreferredSkills: candidate.preferredSkills,
                cvCluster: matchPrefs.clusters[0] ?? null,
                cvClusters: matchPrefs.clusters,
                jobCluster: candidate.categoryCluster,
                cvCity: matchPrefs.city,
                jobCity: candidate.city,
                jobWorkMode: candidate.workMode,
                cvPreferredWorkMode: matchPrefs.preferredWorkMode,
                cvYearsOfExperience: activeCv.parsedProfile.years_of_experience,
                jobExperienceLevel: candidate.experienceLevel,
                cvPreferredRoles: matchPrefs.preferredRoles,
                cvPreferredEmploymentTypes: matchPrefs.preferredEmploymentTypes,
                cvPreferredExperienceLevels: matchPrefs.preferredExperienceLevels,
                jobTitle: candidate.title,
                jobEmploymentType: candidate.employmentType,
              });
              return {
                userId,
                cvProfileId: activeCv.id,
                jobId: candidate.id,
                overallScore: computed.overallScore,
                vectorScore: computed.vectorScore,
                skillScore: computed.skillScore,
                fitScore: computed.fitScore,
                matchedSkills: computed.matchedSkills,
                missingSkills: computed.missingSkills,
              };
            });

            await timing.measure("db.matches.upsert", () => batchUpsertJobMatchReviews(scoredRows));
            matchesRecalculated = true;
          }
        }
      } catch {
        // Best-effort match recalculation; never fail profile save.
        matchesRecalculated = false;
      }
    }

    const profileMission =
      typeof claimAutoMissionForUser === "function"
        ? await claimAutoMissionForUser({
            userId,
            missionKey: "complete_profile",
            assumeVerified: true,
          }).catch(() => null)
        : null;

    const profileMissionBonus =
      profileMission?.ok && !profileMission.alreadyClaimed ? profileMission.creditsAwarded : 0;

    return apiSuccess(
      {
        profile: {
          id: updated.id,
          email: auth.user.email || updated.email,
          fullName: updated.fullName,
          avatarUrl: updated.avatarUrl ?? auth.user.avatarUrl,
          emailVerifiedAt: updated.emailVerifiedAt
            ? updated.emailVerifiedAt.toISOString()
            : auth.user.emailConfirmedAt,
          role: updated.role,
          preferredCity: updated.preferredCity,
          preferredWorkMode: updated.preferredWorkMode,
          preferredClusters: updated.preferredClusters,
          preferredRoles: updated.preferredRoles,
          preferredEmploymentTypes: updated.preferredEmploymentTypes,
          preferredExperienceLevels: updated.preferredExperienceLevels,
          preferredSalaryMin: updated.preferredSalaryMin,
          preferSalaryDisclosed: updated.preferSalaryDisclosed,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
        matchesRecalculated,
        profileMissionBonus,
        ...(profileMission?.ok ? { creditBalance: profileMission.balance } : {}),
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
      message: "Gagal menyimpan pengaturan profil. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
