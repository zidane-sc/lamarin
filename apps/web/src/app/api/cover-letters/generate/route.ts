import { generateSmartCoverLetter, normalizeSkillToken } from "@lamarin/ai";
import {
  getActiveCvProfileForUser,
  getCvProfileByIdForUser,
  getJobDetailById,
  saveCoverLetterForUser,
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
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const COVER_LETTER_RATE_LIMIT = 60;
const COVER_LETTER_RATE_WINDOW_SECONDS = 60;

const generateCoverLetterSchema = z
  .object({
    jobId: z.string().uuid("ID lowongan tidak valid."),
    cvProfileId: z.string().uuid("ID profil CV tidak valid.").optional(),
    language: z.enum(["id", "en"]).default("id"),
    tone: z.enum(["formal", "semi-formal", "startup"]).default("semi-formal"),
    variantIndex: z.number().int().min(0).max(20).optional(),
    save: z.boolean().optional(),
  })
  .strict();

export async function POST(req: Request) {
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
        bucketKey: `api:cover_letters:generate:${userId}`,
        limit: COVER_LETTER_RATE_LIMIT,
        windowSeconds: COVER_LETTER_RATE_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatasan laju sementara tidak tersedia. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak permintaan pembuatan draf surat lamaran. Silakan tunggu sebentar.",
      requestId,
    );
  }

  const parsedBody = await parseJsonBody(req, generateCoverLetterSchema, {
    maxBytes: 8_192,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const { jobId, cvProfileId, language, tone, variantIndex, save } = parsedBody.data;

  try {
    const [job, selectedCv] = await timing.measure("db_context", () =>
      Promise.all([
        getJobDetailById(jobId),
        cvProfileId
          ? getCvProfileByIdForUser(userId, cvProfileId)
          : getActiveCvProfileForUser(userId),
      ]),
    );

    if (!job) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Lowongan tidak ditemukan.",
        requestId,
        timing,
      });
    }

    if (cvProfileId && !selectedCv) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Profil CV yang dipilih tidak ditemukan.",
        requestId,
        timing,
      });
    }

    const parsedProfile = selectedCv?.parsedProfile;
    const candidateName =
      parsedProfile?.identity?.full_name?.trim() || auth.user.fullName?.trim() || null;
    const targetRole =
      selectedCv?.targetRole?.trim() || parsedProfile?.target_role_used?.trim() || null;

    const primaryEducation = parsedProfile?.educations?.[0];
    const educationSummary = primaryEducation
      ? [primaryEducation.degree_major, primaryEducation.institution]
          .map((part) => part?.trim() ?? "")
          .filter((part) => part.length > 0)
          .join(", ") || null
      : null;

    const primaryExperience = parsedProfile?.work_experiences?.[0];
    const experienceHighlight = primaryExperience
      ? primaryExperience.role?.trim() && primaryExperience.company?.trim()
        ? `${primaryExperience.role.trim()} (${primaryExperience.company.trim()})`
        : primaryExperience.role?.trim() || primaryExperience.company?.trim() || null
      : parsedProfile?.headline?.trim() || null;

    const candidateSkills: string[] = [];
    const seenSkillKeys = new Set<string>();
    for (const rawSkill of [
      ...(parsedProfile?.skills ?? []),
      ...(parsedProfile?.work_experiences ?? []).flatMap((exp) => exp.skills ?? []),
    ]) {
      const trimmed = rawSkill.trim();
      if (!trimmed) {
        continue;
      }
      const key = normalizeSkillToken(trimmed) || trimmed.toLowerCase();
      if (!seenSkillKeys.has(key)) {
        seenSkillKeys.add(key);
        candidateSkills.push(trimmed);
      }
    }

    const stopTemplate = timing.start("template");
    const generated = generateSmartCoverLetter({
      language,
      tone,
      variantIndex,
      candidate: {
        name: candidateName,
        targetRole,
        educationSummary,
        experienceHighlight,
        skills: candidateSkills,
        yearsOfExperience: parsedProfile?.years_of_experience ?? null,
      },
      job: {
        title: job.title,
        companyName: job.companyName,
        city: job.city,
        workMode: job.workMode,
        employmentType: job.employmentType,
        requiredSkills: job.requiredSkills,
        preferredSkills: job.preferredSkills,
      },
    });
    stopTemplate();

    let savedId: string | null = null;
    if (save !== false) {
      const saved = await timing.measure("db_save", () =>
        saveCoverLetterForUser({
          userId,
          jobId,
          cvProfileId: selectedCv?.id ?? cvProfileId ?? null,
          tone,
          language,
          content: generated.content,
        }),
      );
      savedId = saved.id;
    }

    return apiSuccess(
      {
        content: generated.content,
        variantIndex: generated.variantIndex,
        totalVariants: generated.totalVariants,
        usedSkills: generated.usedSkills,
        language,
        tone,
        savedId,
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
  } catch (error) {
    if (error instanceof Error && error.message.includes("Referenced CV profile not found")) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Profil CV yang dipilih tidak ditemukan.",
        requestId,
        timing,
      });
    }

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menyusun draf surat lamaran. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
