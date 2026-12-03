import { buildCvEmbeddingText, embedSingleText } from "@lamarin/ai";
import {
  type CvParsedProfile,
  deleteCvProfileForUser,
  getCvProfileByIdForUser,
  isValidUuid,
  type TargetRoleSource,
  updateCvParsedProfileForUser,
} from "@lamarin/db";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const categoryClusterEnum = z.enum([
  "software-it",
  "data-analytics",
  "uiux-design",
  "digital-marketing",
  "product-ops",
  "finance-admin",
]);

const identitySchema = z
  .object({
    full_name: z.string().trim().max(160).nullable().optional(),
    email: z.string().trim().max(160).nullable().optional(),
    phone: z.string().trim().max(60).nullable().optional(),
    location: z.string().trim().max(160).nullable().optional(),
  })
  .strict();

const workExperienceSchema = z
  .object({
    company: z.string().trim().max(160).nullable().optional(),
    role: z.string().trim().max(160).nullable().optional(),
    industry: z.string().trim().max(120).nullable().optional(),
    start_date: z.string().trim().max(60).nullable().optional(),
    end_date: z.string().trim().max(60).nullable().optional(),
    skills: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

const educationSchema = z
  .object({
    institution: z.string().trim().max(160).nullable().optional(),
    degree_major: z.string().trim().max(160).nullable().optional(),
    start_year: z.string().trim().max(20).nullable().optional(),
    end_year: z.string().trim().max(20).nullable().optional(),
    achievements: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

const parsedProfilePatchSchema = z
  .object({
    identity: identitySchema.optional(),
    headline: z.string().trim().max(200).nullable().optional(),
    summary: z.string().trim().max(2000).nullable().optional(),
    skills: z.array(z.string().trim().min(1).max(80)).max(80).optional(),
    years_of_experience: z.number().min(0).max(60).nullable().optional(),
    primary_industry: z.string().trim().max(120).nullable().optional(),
    preferred_city: z.string().trim().max(120).nullable().optional(),
    inferred_clusters: z.array(categoryClusterEnum).max(6).optional(),
    inferred_level: z.enum(["intern", "fresh_grad", "junior", "mid"]).nullable().optional(),
    work_experiences: z.array(workExperienceSchema).max(30).optional(),
    educations: z.array(educationSchema).max(15).optional(),
  })
  .strict();

const patchCvBodySchema = z
  .object({
    parsedProfile: parsedProfilePatchSchema.optional(),
    targetRole: z.string().trim().max(120).nullable().optional(),
  })
  .strict()
  .refine((val) => val.parsedProfile !== undefined || val.targetRole !== undefined, {
    message: "Minimal satu field (parsedProfile atau targetRole) wajib diisi.",
  });

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(req: Request, context: RouteContext) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await requireVerifiedUser(requestId);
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

  const bodyResult = await parseJsonBody(req, patchCvBodySchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const userId = auth.user.userId;
  const { parsedProfile, targetRole } = bodyResult.data;

  const existing = await timing.measure("db.cv.byId", () => getCvProfileByIdForUser(userId, id));
  if (!existing) {
    return apiError({
      code: "NOT_FOUND",
      status: 404,
      message: "Profil CV tidak ditemukan.",
      requestId,
      timing,
    });
  }

  const normalizedTargetRole =
    targetRole === undefined ? undefined : targetRole && targetRole.length > 0 ? targetRole : null;

  const effectiveTargetRoleSource: TargetRoleSource =
    normalizedTargetRole === undefined
      ? existing.targetRoleSource
      : normalizedTargetRole
        ? "user"
        : "auto_detected";

  const baseParsed = existing.parsedProfile;
  const mergedWorkExperiences = parsedProfile?.work_experiences ?? baseParsed.work_experiences;
  const mergedHeadline =
    parsedProfile?.headline !== undefined ? parsedProfile.headline : baseParsed.headline;

  const effectiveTargetRole =
    normalizedTargetRole === undefined
      ? (existing.targetRole ?? baseParsed.target_role_used ?? null)
      : (normalizedTargetRole ?? mergedHeadline ?? mergedWorkExperiences?.[0]?.role ?? null);

  const mergedProfile: CvParsedProfile = {
    ...baseParsed,
    ...(parsedProfile ?? {}),
    skills: parsedProfile?.skills ?? baseParsed.skills,
    identity: parsedProfile?.identity
      ? {
          ...baseParsed.identity,
          ...parsedProfile.identity,
        }
      : baseParsed.identity,
    work_experiences: mergedWorkExperiences,
    educations: parsedProfile?.educations ?? baseParsed.educations,
    target_role_used: effectiveTargetRole,
    target_role_source: effectiveTargetRoleSource,
  };

  let updatedEmbedding: number[] | undefined;
  const hasParsedChange = parsedProfile !== undefined;
  const hasTargetRoleChange =
    normalizedTargetRole !== undefined && normalizedTargetRole !== existing.targetRole;

  if (hasParsedChange || hasTargetRoleChange) {
    try {
      const embeddingText = buildCvEmbeddingText(mergedProfile, effectiveTargetRole);
      const vector = await timing.measure("ai.cv.reembed", () =>
        embedSingleText(embeddingText, {
          taskType: "RETRIEVAL_QUERY",
        }),
      );
      if (Array.isArray(vector) && vector.length > 0 && !vector.every((val) => val === 0)) {
        updatedEmbedding = vector;
      }
    } catch {
      // Skip embedding update cleanly if Gemini is temporarily unavailable
    }
  }

  const updated = await timing.measure("db.cv.update", () =>
    updateCvParsedProfileForUser({
      userId,
      cvId: id,
      parsedProfile: mergedProfile,
      targetRole: normalizedTargetRole,
      targetRoleSource: normalizedTargetRole !== undefined ? effectiveTargetRoleSource : undefined,
      embedding: updatedEmbedding,
    }),
  );

  if (!updated) {
    return apiError({
      code: "NOT_FOUND",
      status: 404,
      message: "Profil CV tidak ditemukan.",
      requestId,
      timing,
    });
  }

  return apiSuccess(updated, {
    requestId,
    timing,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function DELETE(req: Request, context: RouteContext) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await requireVerifiedUser(requestId);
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

  const deleted = await timing.measure("db.cv.delete", () =>
    deleteCvProfileForUser({
      userId: auth.user.userId,
      cvId: id,
    }),
  );

  if (!deleted) {
    return apiError({
      code: "NOT_FOUND",
      status: 404,
      message: "Profil CV tidak ditemukan.",
      requestId,
      timing,
    });
  }

  if (deleted.storagePath) {
    try {
      const admin = createAdminSupabaseClient();
      await admin.storage.from("cv-files").remove([deleted.storagePath]);
    } catch {
      // Best-effort storage deletion
    }
  }

  return apiSuccess(
    {
      deletedId: id,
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
