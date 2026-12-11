import { buildInitialBuilderDoc, type CvBuilderLintReport } from "@lamarin/ai";
import type { CvBuilderDocument, CvProfileClientDto } from "@lamarin/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiError } from "@/lib/http/response";

const mocks = vi.hoisted(() => ({
  requireVerifiedUser: vi.fn(),
  resolveAiFeatureConfig: vi.fn(),
  checkRateLimit: vi.fn(),
  acquireInFlightLock: vi.fn(),
  releaseInFlightLock: vi.fn(),
  getAiUsageQuotaStatus: vi.fn(),
  recordAiUsageLog: vi.fn(),
  reserveCreditsForAiAction: vi.fn(),
  refundCreditsForAiAction: vi.fn(),
  tryCompleteReferralAfterCvReview: vi.fn(),
  getCreditBalanceForUser: vi.fn(),
  generateCvWithBuilderAi: vi.fn(),
  embedSingleText: vi.fn(),
  saveBuilderCvProfile: vi.fn(),
  getCvProfileByIdForUser: vi.fn(),
  updateBuilderCvProfileForUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireVerifiedUser: mocks.requireVerifiedUser,
}));

vi.mock("@/lib/ai/runtime-config", () => ({
  resolveAiFeatureConfig: mocks.resolveAiFeatureConfig,
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mocks.checkRateLimit,
  acquireInFlightLock: mocks.acquireInFlightLock,
  releaseInFlightLock: mocks.releaseInFlightLock,
  rateLimitExceededResponse: (
    result: { limit: number; remaining: number; resetAt: Date; retryAfterSeconds: number },
    message: string,
    requestId?: string,
  ) =>
    apiError({
      code: "RATE_LIMITED",
      status: 429,
      message,
      requestId,
      headers: {
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "Retry-After": String(result.retryAfterSeconds),
      },
    }),
}));

vi.mock("@lamarin/ai", async () => {
  const actual = await vi.importActual<typeof import("@lamarin/ai")>("@lamarin/ai");
  return {
    ...actual,
    generateCvWithBuilderAi: mocks.generateCvWithBuilderAi,
    embedSingleText: mocks.embedSingleText,
  };
});

vi.mock("@lamarin/db", () => ({
  CREDIT_COSTS: {
    CV_REVIEW: 25,
    CV_BUILDER: 35,
    NL_SEARCH: 5,
    DEEP_MATCH: 3,
    CV_REEMBED: 0,
    COVER_LETTER: 0,
  },
  isValidUuid: (val: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val),
  getAiUsageQuotaStatus: mocks.getAiUsageQuotaStatus,
  recordAiUsageLog: mocks.recordAiUsageLog,
  reserveCreditsForAiAction: mocks.reserveCreditsForAiAction,
  refundCreditsForAiAction: mocks.refundCreditsForAiAction,
  tryCompleteReferralAfterCvReview: mocks.tryCompleteReferralAfterCvReview,
  getCreditBalanceForUser: mocks.getCreditBalanceForUser,
  saveBuilderCvProfile: mocks.saveBuilderCvProfile,
  getCvProfileByIdForUser: mocks.getCvProfileByIdForUser,
  updateBuilderCvProfileForUser: mocks.updateBuilderCvProfileForUser,
}));

import { PATCH as patchBuilderCv } from "@/app/api/cv/builder/[id]/route";
import { POST as postGenerateBuilder } from "@/app/api/cv/builder/generate/route";
import { POST as postSaveManualBuilder } from "@/app/api/cv/builder/save/route";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CV_ID = "22222222-2222-4222-8222-222222222222";
const VECTOR_768 = Array.from({ length: 768 }, (_, idx) => (idx === 0 ? 1 : 0));

function makePopulatedBuilderDoc(overrides: Partial<CvBuilderDocument> = {}): CvBuilderDocument {
  const base = buildInitialBuilderDoc({
    profileDefaults: {
      fullName: "Raka Pratama",
      email: "raka@lamarin.id",
      preferredCity: "Jakarta Selatan",
      preferredRole: "Backend Engineer",
    },
  });
  return {
    ...base,
    identity: {
      ...base.identity,
      phone: "081234567890",
    },
    experiences: [
      {
        id: "exp_1",
        company: "PT Nusantara Tech",
        role: "Backend Engineer Intern",
        location: "Jakarta",
        startDate: "Jan 2025",
        endDate: "Jun 2025",
        isCurrent: false,
        entryType: "internship",
        toolsUsed: ["TypeScript", "PostgreSQL"],
        rawNotes: "Membangun API tracker lamaran kerja memakai TypeScript dan PostgreSQL.",
        bullets: [
          {
            id: "exp_1_b1",
            text: "Membangun API tracker lamaran kerja menggunakan TypeScript dan PostgreSQL.",
            provenance: "ai_grounded",
            verifiedByUser: true,
          },
        ],
      },
    ],
    educations: [
      {
        id: "edu_1",
        institution: "Universitas Bina Sarana Informatika",
        degreeMajor: "S1 Sistem Informasi",
        location: "Bekasi",
        startYear: "2023",
        endYear: "2027",
        gpa: "3.85",
        showGpa: true,
        achievements: "Cum Laude",
      },
    ],
    skills: {
      technical: ["TypeScript", "SQL"],
      tools: ["PostgreSQL", "Docker"],
      softOrDomain: ["Problem Solving"],
      languages: ["Indonesia", "English"],
      suggestedFromAi: [],
    },
    ...overrides,
  };
}

function makeCvClientDto(
  doc: CvBuilderDocument,
  sourceType: "builder" | "pdf" = "builder",
): CvProfileClientDto {
  return {
    id: CV_ID,
    label: "CV Builder ATS · Backend Engineer",
    fileName: null,
    fileSizeBytes: null,
    hasStoredFile: false,
    sourceType,
    targetRole: doc.targetRole,
    targetRoleSource: "user",
    isActive: true,
    isShareUnlocked: false,
    shareUnlockedAt: null,
    shareChannel: null,
    rawText: "Raka Pratama\nBackend Engineer",
    parsedProfile: {
      target_role_used: doc.targetRole,
      target_role_source: "user",
      skills: [...doc.skills.technical, ...doc.skills.tools],
      headline: doc.targetRole,
      summary: doc.summary.text || null,
      work_experiences: [],
      educations: [],
    },
    builderJson: doc,
    overallScore: 86,
    readinessLabel: "Siap Melamar",
    generalReview: ["Siap digunakan."],
    sectionScores: {
      profile_contact: 90,
      work_experience: 85,
      education_achievements: 85,
      skills_target_fit: 84,
    },
    profileContactSection: {
      score: 90,
      positives: ["Kontak lengkap"],
      strengths: ["Kontak lengkap"],
      improvements: [],
    },
    topPriorities: [],
    sections: null,
    rewrites: [],
    lockedSectionsSummary: null,
    createdAt: new Date("2026-12-12T00:00:00.000Z"),
    updatedAt: new Date("2026-12-12T00:00:00.000Z"),
  };
}

function makeRequest(url: string, method: string, body: unknown, origin = "http://localhost:3000") {
  return new Request(url, {
    method,
    headers: {
      host: "localhost:3000",
      origin,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("CV Builder API routes (/api/cv/builder/*)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireVerifiedUser.mockResolvedValue({
      ok: true,
      user: { userId: USER_ID, email: "raka@lamarin.id", role: "user", isVerified: true },
    });
    mocks.resolveAiFeatureConfig.mockResolvedValue({
      featureKey: "cv_builder",
      isEnabled: true,
      creditCost: 35,
      geminiModel: null,
      temperature: 0.15,
      maxOutputTokens: 3200,
      burstLimitPerMin: 3,
      dailyQuotaLimit: 10,
      maintenanceMessage: null,
      customGuidance: null,
      updatedByUserId: null,
      updatedAt: new Date(0),
    });
    mocks.checkRateLimit.mockResolvedValue({
      allowed: true,
      limit: 3,
      remaining: 2,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 60,
      headers: {
        "X-RateLimit-Limit": "3",
        "X-RateLimit-Remaining": "2",
        "X-RateLimit-Reset": String(Math.ceil((Date.now() + 60_000) / 1000)),
      },
    });
    mocks.acquireInFlightLock.mockResolvedValue("lock-token-1");
    mocks.releaseInFlightLock.mockResolvedValue(undefined);
    mocks.getAiUsageQuotaStatus.mockResolvedValue({
      used: 0,
      limit: 10,
      remaining: 10,
      resetAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    mocks.recordAiUsageLog.mockResolvedValue(undefined);
    mocks.reserveCreditsForAiAction.mockResolvedValue({
      ok: true,
      alreadyReserved: false,
      balance: 65,
      transactionId: "tx-reserve-1",
    });
    mocks.refundCreditsForAiAction.mockResolvedValue({
      ok: true,
      alreadyRefunded: false,
      balance: 100,
      transactionId: "tx-refund-1",
    });
    mocks.tryCompleteReferralAfterCvReview.mockResolvedValue({
      completed: false,
      inviteeCreditsAwarded: 0,
    });
    mocks.getCreditBalanceForUser.mockResolvedValue(65);
    mocks.embedSingleText.mockResolvedValue(VECTOR_768);
  });

  it("rejects cross-origin CSRF, unauthenticated users, and maintenance mode", async () => {
    const doc = makePopulatedBuilderDoc();

    const csrfRes = await postGenerateBuilder(
      makeRequest(
        "http://localhost:3000/api/cv/builder/generate",
        "POST",
        { document: doc },
        "https://evil.example.com",
      ),
    );
    expect(csrfRes.status).toBe(403);

    mocks.requireVerifiedUser.mockResolvedValueOnce({
      ok: false,
      response: apiError({ code: "UNAUTHENTICATED", status: 401, message: "Belum login" }),
    });
    const unauthRes = await postGenerateBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/generate", "POST", { document: doc }),
    );
    expect(unauthRes.status).toBe(401);

    mocks.resolveAiFeatureConfig.mockResolvedValueOnce({
      featureKey: "cv_builder",
      isEnabled: false,
      creditCost: 35,
      geminiModel: null,
      temperature: 0.15,
      maxOutputTokens: 3200,
      burstLimitPerMin: 3,
      dailyQuotaLimit: 10,
      maintenanceMessage: "AI Builder maintenance sementara.",
      customGuidance: null,
      updatedByUserId: null,
      updatedAt: new Date(0),
    });
    const maintRes = await postGenerateBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/generate", "POST", { document: doc }),
    );
    expect(maintRes.status).toBe(503);
    expect((await maintRes.json()).error.message).toContain("maintenance sementara");
  });

  it("enforces empty input validation, in-flight lock (409), daily quota (429), and insufficient credits (402)", async () => {
    const emptyBase = buildInitialBuilderDoc({
      profileDefaults: {
        fullName: "Raka Pratama",
        email: "raka@lamarin.id",
      },
    });
    const emptyDoc: CvBuilderDocument = {
      ...emptyBase,
      experiences: [],
      projects: [],
      educations: [],
      skills: {
        technical: [],
        tools: [],
        softOrDomain: [],
        languages: [],
        suggestedFromAi: [],
      },
    };
    const emptyRes = await postGenerateBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/generate", "POST", { document: emptyDoc }),
    );
    expect(emptyRes.status).toBe(400);

    const doc = makePopulatedBuilderDoc();

    mocks.acquireInFlightLock.mockResolvedValueOnce(null);
    const lockRes = await postGenerateBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/generate", "POST", { document: doc }),
    );
    expect(lockRes.status).toBe(409);

    mocks.getAiUsageQuotaStatus.mockResolvedValueOnce({
      used: 10,
      limit: 10,
      remaining: 0,
      resetAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    const quotaRes = await postGenerateBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/generate", "POST", { document: doc }),
    );
    expect(quotaRes.status).toBe(429);

    mocks.reserveCreditsForAiAction.mockResolvedValueOnce({
      ok: false,
      reason: "INSUFFICIENT_CREDITS",
      balance: 20,
      required: 35,
    });
    const poorRes = await postGenerateBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/generate", "POST", { document: doc }),
    );
    expect(poorRes.status).toBe(402);
    expect((await poorRes.json()).error.details).toMatchObject({ required: 35, balance: 20 });
  });

  it("auto-refunds 35 credits when Gemini AI fails or embedding fails and releases lock", async () => {
    const doc = makePopulatedBuilderDoc();
    mocks.generateCvWithBuilderAi.mockRejectedValueOnce(new Error("Gemini 503 timeout"));

    const aiErrRes = await postGenerateBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/generate", "POST", {
        clientRequestId: "req_12345678",
        document: doc,
      }),
    );
    expect(aiErrRes.status).toBe(503);
    const aiErrBody = (await aiErrRes.json()) as {
      error: { details: { refunded: boolean; creditBalance: number } };
    };
    expect(aiErrBody.error.details).toEqual({ refunded: true, creditBalance: 100 });
    expect(mocks.refundCreditsForAiAction).toHaveBeenCalledTimes(1);
    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID, actionType: "cv_builder", status: "error" }),
    );
    expect(mocks.releaseInFlightLock).toHaveBeenCalledTimes(1);

    // Next test: Gemini succeeds, embedding fails -> must still auto-refund!
    mocks.generateCvWithBuilderAi.mockResolvedValueOnce({
      document: doc,
      resolvedTargetRole: "Backend Engineer",
      flaggedNeedsReviewCount: 0,
      suggestedSkillsCount: 0,
    });
    mocks.embedSingleText.mockRejectedValueOnce(new Error("Embed down"));

    const embedErrRes = await postGenerateBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/generate", "POST", { document: doc }),
    );
    expect(embedErrRes.status).toBe(503);
    expect(mocks.refundCreditsForAiAction).toHaveBeenCalledTimes(2);
    expect(mocks.releaseInFlightLock).toHaveBeenCalledTimes(2);
  });

  it("generates CV with Gemini, embeds with RETRIEVAL_QUERY, persists cv_profiles, and deducts 35 credits on success", async () => {
    const doc = makePopulatedBuilderDoc();
    const generatedDoc: CvBuilderDocument = {
      ...doc,
      summary: {
        text: "Mahasiswa Sistem Informasi berpengalaman membangun API tracker lamaran kerja menggunakan TypeScript dan PostgreSQL.",
        provenance: "ai_grounded",
        visible: true,
      },
      lastAiGeneratedAt: "2026-12-12T04:00:00.000Z",
    };

    mocks.generateCvWithBuilderAi.mockResolvedValueOnce({
      document: generatedDoc,
      resolvedTargetRole: "Backend Engineer",
      flaggedNeedsReviewCount: 0,
      suggestedSkillsCount: 1,
    });
    mocks.saveBuilderCvProfile.mockResolvedValueOnce(makeCvClientDto(generatedDoc));

    const okRes = await postGenerateBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/generate", "POST", {
        clientRequestId: "req_abcdefgh",
        document: doc,
      }),
    );

    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      data: {
        cv: CvProfileClientDto;
        builderDoc: CvBuilderDocument;
        lintReport: CvBuilderLintReport;
        creditsCharged: number;
        creditBalance: number;
      };
    };
    expect(body.data.creditsCharged).toBe(35);
    expect(body.data.creditBalance).toBe(65);
    expect(body.data.cv.sourceType).toBe("builder");
    expect(body.data.lintReport.overallScore).toBeGreaterThan(50);
    expect(mocks.embedSingleText).toHaveBeenCalledWith(expect.any(String), {
      taskType: "RETRIEVAL_QUERY",
    });
    expect(mocks.saveBuilderCvProfile).toHaveBeenCalledTimes(1);
    expect(mocks.refundCreditsForAiAction).not.toHaveBeenCalled();
  });

  it("supports 0-credit manual save at POST /api/cv/builder/save", async () => {
    const doc = makePopulatedBuilderDoc();
    mocks.saveBuilderCvProfile.mockResolvedValueOnce(makeCvClientDto(doc));

    const res = await postSaveManualBuilder(
      makeRequest("http://localhost:3000/api/cv/builder/save", "POST", { document: doc }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { creditsCharged: number } };
    expect(body.data.creditsCharged).toBe(0);
    expect(mocks.reserveCreditsForAiAction).not.toHaveBeenCalled();
    expect(mocks.generateCvWithBuilderAi).not.toHaveBeenCalled();
    expect(mocks.embedSingleText).toHaveBeenCalledTimes(1);
  });

  it("PATCH /api/cv/builder/[id] skips embedding on layout-only edits and re-embeds at 0 credits when text changes", async () => {
    const doc = makePopulatedBuilderDoc();
    mocks.getCvProfileByIdForUser.mockResolvedValue(makeCvClientDto(doc, "builder"));

    // 1. Visual/template-only edit -> ZERO embedSingleText call, ZERO invalidateMatches
    const templateEdited: CvBuilderDocument = {
      ...doc,
      templateKey: "fresh-grad-project",
      density: "compact",
      sectionOrder: ["summary", "education", "experience", "projects", "skills", "certifications"],
    };
    mocks.updateBuilderCvProfileForUser.mockResolvedValueOnce(
      makeCvClientDto(templateEdited, "builder"),
    );

    const visualPatchRes = await patchBuilderCv(
      makeRequest(`http://localhost:3000/api/cv/builder/${CV_ID}`, "PATCH", {
        document: templateEdited,
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );

    expect(visualPatchRes.status).toBe(200);
    expect(mocks.embedSingleText).not.toHaveBeenCalled();
    expect(mocks.updateBuilderCvProfileForUser).toHaveBeenCalledWith(
      expect.objectContaining({
        embedding: undefined,
        invalidateMatches: false,
      }),
    );

    // 2. Skill/content edit -> calls embedSingleText (RETRIEVAL_QUERY) at 0 credits & invalidates matches
    const skillEdited: CvBuilderDocument = {
      ...doc,
      skills: {
        ...doc.skills,
        technical: ["TypeScript", "SQL", "Redis"],
      },
    };
    mocks.updateBuilderCvProfileForUser.mockResolvedValueOnce(
      makeCvClientDto(skillEdited, "builder"),
    );

    const semanticPatchRes = await patchBuilderCv(
      makeRequest(`http://localhost:3000/api/cv/builder/${CV_ID}`, "PATCH", {
        document: skillEdited,
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );

    expect(semanticPatchRes.status).toBe(200);
    expect(mocks.embedSingleText).toHaveBeenCalledTimes(1);
    expect(mocks.updateBuilderCvProfileForUser).toHaveBeenLastCalledWith(
      expect.objectContaining({
        embedding: VECTOR_768,
        invalidateMatches: true,
      }),
    );
    expect(mocks.reserveCreditsForAiAction).not.toHaveBeenCalled();

    // 3. Reject patching non-builder PDF CV
    mocks.getCvProfileByIdForUser.mockResolvedValueOnce(makeCvClientDto(doc, "pdf"));
    const rejectPdfRes = await patchBuilderCv(
      makeRequest(`http://localhost:3000/api/cv/builder/${CV_ID}`, "PATCH", {
        document: templateEdited,
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(rejectPdfRes.status).toBe(400);
  });
});
