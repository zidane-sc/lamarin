import type {
  CvProfileClientDto,
  DeepMatchAdvice,
  JobDetailDto,
  JobMatchReviewDto,
  SavedJobMatchDto,
  VectorJobCandidateDto,
} from "@lamarin/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireVerifiedUser: vi.fn(),
  getActiveCvProfileForUser: vi.fn(),
  getCvProfileByIdForUser: vi.fn(),
  getCvStoragePathByIdForUser: vi.fn(),
  listUserCvStoragePaths: vi.fn(),
  findCvBySha256ForUser: vi.fn(),
  findExistingCvDuplicateForUser: vi.fn(),
  activateCvProfileByIdForUser: vi.fn(),
  saveAnalyzedCvProfile: vi.fn(),
  updateCvParsedProfileForUser: vi.fn(),
  unlockCvShareForUser: vi.fn(),
  deleteCvProfileForUser: vi.fn(),
  deleteAllUserCvData: vi.fn(),
  findTopVectorJobCandidatesForCv: vi.fn(),
  batchUpsertJobMatchReviews: vi.fn(),
  listSavedMatchesForCv: vi.fn(),
  getJobMatchReviewForUser: vi.fn(),
  getJobVectorSimilarityForCv: vi.fn(),
  getUserJobPreferences: vi.fn(),
  saveDeepMatchAdvice: vi.fn(),
  getJobDetailById: vi.fn(),
  getAiUsageQuotaStatus: vi.fn(),
  recordAiUsageLog: vi.fn(),
  getCreditBalanceForUser: vi.fn(),
  reserveCreditsForAiAction: vi.fn(),
  refundCreditsForAiAction: vi.fn(),
  tryCompleteReferralAfterCvReview: vi.fn(),
  claimAutoMissionForUser: vi.fn(),
  validatePdfMagicBytes: vi.fn(),
  computeBufferSha256: vi.fn(),
  extractTextFromPdfBuffer: vi.fn(),
  analyzeCvWithGemini: vi.fn(),
  buildCvEmbeddingText: vi.fn(),
  embedSingleText: vi.fn(),
  computeJobMatchScore: vi.fn(),
  generateDeepMatchAdvice: vi.fn(),
  checkRateLimit: vi.fn(),
  acquireInFlightLock: vi.fn(),
  releaseInFlightLock: vi.fn(),
  storageUpload: vi.fn(),
  storageDownload: vi.fn(),
  storageRemove: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireVerifiedUser: mocks.requireVerifiedUser,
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

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    storage: {
      from: () => ({
        upload: mocks.storageUpload,
        download: mocks.storageDownload,
        remove: mocks.storageRemove,
      }),
    },
  }),
}));

vi.mock("@lamarin/db", () => ({
  CREDIT_COSTS: {
    CV_REVIEW: 25,
    NL_SEARCH: 5,
    DEEP_MATCH: 3,
    CV_REEMBED: 0,
    COVER_LETTER: 0,
  },
  isValidUuid: (val: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val),
  getActiveCvProfileForUser: mocks.getActiveCvProfileForUser,
  getCvProfileByIdForUser: mocks.getCvProfileByIdForUser,
  getCvStoragePathByIdForUser: mocks.getCvStoragePathByIdForUser,
  listUserCvStoragePaths: mocks.listUserCvStoragePaths,
  findCvBySha256ForUser: mocks.findCvBySha256ForUser,
  findExistingCvDuplicateForUser: mocks.findExistingCvDuplicateForUser,
  activateCvProfileByIdForUser: mocks.activateCvProfileByIdForUser,
  saveAnalyzedCvProfile: mocks.saveAnalyzedCvProfile,
  updateCvParsedProfileForUser: mocks.updateCvParsedProfileForUser,
  unlockCvShareForUser: mocks.unlockCvShareForUser,
  deleteCvProfileForUser: mocks.deleteCvProfileForUser,
  deleteAllUserCvData: mocks.deleteAllUserCvData,
  findTopVectorJobCandidatesForCv: mocks.findTopVectorJobCandidatesForCv,
  batchUpsertJobMatchReviews: mocks.batchUpsertJobMatchReviews,
  listSavedMatchesForCv: mocks.listSavedMatchesForCv,
  getJobMatchReviewForUser: mocks.getJobMatchReviewForUser,
  getJobVectorSimilarityForCv: mocks.getJobVectorSimilarityForCv,
  getUserJobPreferences: mocks.getUserJobPreferences,
  saveDeepMatchAdvice: mocks.saveDeepMatchAdvice,
  getJobDetailById: mocks.getJobDetailById,
  getAiUsageQuotaStatus: mocks.getAiUsageQuotaStatus,
  recordAiUsageLog: mocks.recordAiUsageLog,
  getCreditBalanceForUser: mocks.getCreditBalanceForUser,
  reserveCreditsForAiAction: mocks.reserveCreditsForAiAction,
  refundCreditsForAiAction: mocks.refundCreditsForAiAction,
  tryCompleteReferralAfterCvReview: mocks.tryCompleteReferralAfterCvReview,
  claimAutoMissionForUser: mocks.claimAutoMissionForUser,
}));

vi.mock("@lamarin/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lamarin/ai")>();
  class InvalidPdfError extends Error {
    constructor(message = "Invalid PDF") {
      super(message);
      this.name = "InvalidPdfError";
    }
  }
  class UnreadablePdfError extends Error {
    public readonly ocrAttempted: boolean;

    constructor(message = "Unreadable PDF", options?: { ocrAttempted?: boolean }) {
      super(message);
      this.name = "UnreadablePdfError";
      this.ocrAttempted = options?.ocrAttempted ?? false;
    }
  }
  class PdfOcrUnavailableError extends Error {
    constructor(message = "OCR AI unavailable") {
      super(message);
      this.name = "PdfOcrUnavailableError";
    }
  }
  return {
    MAX_CV_PDF_BYTES: 3 * 1024 * 1024,
    InvalidPdfError,
    UnreadablePdfError,
    PdfOcrUnavailableError,
    extractSafeErrorDetails: actual.extractSafeErrorDetails,
    validatePdfMagicBytes: mocks.validatePdfMagicBytes,
    computeBufferSha256: mocks.computeBufferSha256,
    extractTextFromPdfBuffer: mocks.extractTextFromPdfBuffer,
    analyzeCvWithGemini: mocks.analyzeCvWithGemini,
    buildCvEmbeddingText: mocks.buildCvEmbeddingText,
    embedSingleText: mocks.embedSingleText,
    computeJobMatchScore: mocks.computeJobMatchScore,
    generateDeepMatchAdvice: mocks.generateDeepMatchAdvice,
  };
});

import { PdfOcrUnavailableError, UnreadablePdfError } from "@lamarin/ai";
import { DELETE as deleteAccountCvData } from "@/app/api/account/cv-data/route";
import { GET as getCvFile } from "@/app/api/cv/[id]/file/route";
import { DELETE as deleteCvById, PATCH as patchCvById } from "@/app/api/cv/[id]/route";
import { POST as postUnlockShare } from "@/app/api/cv/[id]/unlock-share/route";
import { POST as postAnalyzeCv } from "@/app/api/cv/analyze/route";
import { GET as getActiveCv } from "@/app/api/cv/route";
import { POST as postDeepReview } from "@/app/api/matches/[jobId]/deep-review/route";
import { GET as getMatches } from "@/app/api/matches/route";
import { apiError } from "@/lib/http/response";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CV_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID_1 = "33333333-3333-4333-8333-333333333333";
const JOB_ID_2 = "44444444-4444-4444-8444-444444444444";

function makeLockedCvDto(overrides: Partial<CvProfileClientDto> = {}): CvProfileClientDto {
  const now = new Date("2026-12-01T10:00:00.000Z");
  return {
    id: CV_ID,
    label: "CV Utama",
    targetRole: "Frontend Engineer",
    targetRoleSource: "user",
    sourceType: "pdf",
    fileName: "budi-cv.pdf",
    fileSizeBytes: 120_000,
    isActive: true,
    isShareUnlocked: false,
    shareUnlockedAt: null,
    shareChannel: null,
    rawText: "Budi Santoso - Frontend Engineer - React TypeScript Next.js",
    parsedProfile: {
      identity: {
        full_name: "Budi Santoso",
        email: "budi@example.com",
        phone: "+6281234567890",
        location: "Jakarta",
      },
      headline: "Frontend Engineer",
      summary: "Berpengalaman 3 tahun membangun aplikasi web React dan TypeScript.",
      skills: ["React", "TypeScript", "Next.js", "Tailwind CSS"],
      years_of_experience: 3,
      primary_industry: "Technology",
      preferred_city: "Jakarta",
      inferred_level: "mid",
      inferred_clusters: ["software-it"],
      work_experiences: [],
      educations: [],
    },
    overallScore: 82,
    readinessLabel: "Siap Melamar",
    generalReview: ["Struktur pengalaman kerja sudah jelas dan terukur."],
    sectionScores: {
      profile_contact: 85,
      work_experience: 82,
      education_achievements: 78,
      skills_target_fit: 83,
    },
    profileContactSection: {
      score: 85,
      positives: ["Email dan lokasi tercantum jelas."],
      strengths: ["Email dan lokasi tercantum jelas."],
      improvements: ["Tambahkan tautan portofolio aktif."],
    },
    topPriorities: ["Tambahkan tautan portofolio aktif."],
    sections: null,
    rewrites: [],
    lockedSectionsSummary: {
      work_experience: {
        score: 82,
        positivesCount: 2,
        strengthsCount: 2,
        improvementsCount: 1,
        totalTipsCount: 3,
      },
      education_achievements: {
        score: 78,
        positivesCount: 1,
        strengthsCount: 1,
        improvementsCount: 1,
        totalTipsCount: 2,
      },
      skills_target_fit: {
        score: 83,
        positivesCount: 2,
        strengthsCount: 2,
        improvementsCount: 1,
        totalTipsCount: 3,
      },
    },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeUnlockedCvDto(overrides: Partial<CvProfileClientDto> = {}): CvProfileClientDto {
  return makeLockedCvDto({
    isShareUnlocked: true,
    shareUnlockedAt: new Date("2026-12-01T11:00:00.000Z"),
    shareChannel: "linkedin",
    sections: {
      profile_contact: {
        score: 85,
        positives: ["Email dan lokasi tercantum jelas."],
        strengths: ["Email dan lokasi tercantum jelas."],
        improvements: ["Tambahkan tautan portofolio aktif."],
      },
      work_experience: {
        score: 82,
        positives: ["Menggunakan kata kerja aktif."],
        strengths: ["Menggunakan kata kerja aktif."],
        improvements: ["Sertakan metrik performa Core Web Vitals."],
      },
      education_achievements: {
        score: 78,
        positives: ["Pendidikan relevan."],
        strengths: ["Pendidikan relevan."],
        improvements: ["Tambahkan sertifikasi atau proyek unggulan."],
      },
      skills_target_fit: {
        score: 83,
        positives: ["Stack modern relevan dengan target peran."],
        strengths: ["Stack modern relevan dengan target peran."],
        improvements: ["Kelompokkan keahlian berdasarkan level."],
      },
    },
    rewrites: [
      {
        section: "work_experience",
        before: "Membuat dashboard admin.",
        after: "Merancang dashboard analitik dengan Next.js yang mempercepat waktu muat 35%.",
        rationale: "Menambahkan dampak terukur.",
      },
    ],
    lockedSectionsSummary: null,
    ...overrides,
  });
}

function makeSameOriginHeaders(extra: Record<string, string> = {}) {
  return {
    origin: "http://localhost:3000",
    host: "localhost:3000",
    ...extra,
  };
}

function makePdfFile(content = "%PDF-1.4 mock content", name = "cv.pdf", type = "application/pdf") {
  return new File([content], name, { type });
}

function makeDeepAdvice(): DeepMatchAdvice {
  return {
    why_fit: ["Pengalaman React dan TypeScript sesuai kebutuhan tim."],
    biggest_gap: "Belum memiliki pengalaman produksi dengan GraphQL.",
    cv_highlights: ["Tonjolkan proyek migrasi Next.js App Router."],
    interview_questions: ["Bagaimana cara mengelola state asinkron dan caching di React?"],
  };
}

describe("M4 CV & Job Matches API routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";

    mocks.requireVerifiedUser.mockResolvedValue({
      ok: true,
      user: {
        userId: USER_ID,
        email: "budi@example.com",
        emailConfirmedAt: "2026-12-01T09:00:00.000Z",
        isVerified: true,
        role: "user",
        fullName: "Budi Santoso",
        avatarUrl: null,
      },
    });

    mocks.checkRateLimit.mockResolvedValue({
      allowed: true,
      limit: 3,
      remaining: 2,
      resetAt: new Date(Date.now() + 3600_000),
      retryAfterSeconds: 0,
      headers: {
        "X-RateLimit-Limit": "3",
        "X-RateLimit-Remaining": "2",
        "X-RateLimit-Reset": "1800000000",
      },
    });
    mocks.getAiUsageQuotaStatus.mockImplementation(async ({ limit }: { limit: number }) => ({
      used: 0,
      limit,
      remaining: limit,
      resetAt: new Date(Date.now() + 86_400_000).toISOString(),
    }));
    mocks.getCreditBalanceForUser.mockResolvedValue(25);
    mocks.reserveCreditsForAiAction.mockImplementation(async ({ amount }: { amount: number }) => ({
      ok: true,
      balance: Math.max(0, 25 - amount),
      required: amount,
      alreadyProcessed: false,
    }));
    mocks.refundCreditsForAiAction.mockResolvedValue({
      ok: true,
      balance: 25,
      alreadyProcessed: false,
    });
    mocks.tryCompleteReferralAfterCvReview.mockResolvedValue({
      completed: false,
      inviteeCreditsAwarded: 0,
    });
    mocks.claimAutoMissionForUser.mockResolvedValue({
      ok: true,
      alreadyClaimed: false,
      creditsAwarded: 5,
      balance: 30,
    });
    mocks.getJobVectorSimilarityForCv.mockResolvedValue(0.76);
    mocks.getUserJobPreferences.mockResolvedValue(null);
    mocks.listUserCvStoragePaths.mockResolvedValue([]);
    mocks.acquireInFlightLock.mockResolvedValue("lock-token-1");
    mocks.releaseInFlightLock.mockResolvedValue(undefined);
    mocks.validatePdfMagicBytes.mockReturnValue(true);
    mocks.computeBufferSha256.mockReturnValue("sha256-hash-1");
    mocks.findCvBySha256ForUser.mockResolvedValue(null);
    mocks.findExistingCvDuplicateForUser.mockResolvedValue({
      exactMatch: null,
      samePdfDifferentRole: null,
    });
    mocks.activateCvProfileByIdForUser.mockResolvedValue(null);
    mocks.extractTextFromPdfBuffer.mockResolvedValue({
      rawText: "Budi Santoso Frontend Engineer React TypeScript",
      pageCount: 1,
      usedOcrFallback: false,
      charCount: 47,
    });
    mocks.analyzeCvWithGemini.mockResolvedValue({
      parsedProfile: makeLockedCvDto().parsedProfile,
      review: {
        overall_score: 82,
        readiness_label: "Siap Melamar",
        general_review: ["Struktur pengalaman kerja sudah jelas dan terukur."],
        sections: makeUnlockedCvDto().sections,
        rewrite_suggestions: makeUnlockedCvDto().rewrites,
      },
      resolvedTargetRole: "Frontend Engineer",
      targetRoleSource: "user",
      usedFallback: false,
    });
    mocks.buildCvEmbeddingText.mockImplementation(
      (profile: { skills?: string[]; headline?: string | null }, role?: string | null) =>
        `${role ?? ""}|${profile.headline ?? ""}|${(profile.skills ?? []).join(",")}`,
    );
    mocks.embedSingleText.mockResolvedValue(Array.from({ length: 768 }, () => 0.05));
    mocks.computeJobMatchScore.mockReturnValue({
      overallScore: 80,
      vectorScore: 82,
      skillScore: 78,
      fitScore: 80,
      matchedSkills: ["React"],
      missingSkills: [],
      matchLabel: "Cocok",
    });
    mocks.storageUpload.mockResolvedValue({ data: { path: `${USER_ID}/mock.pdf` }, error: null });
    mocks.storageRemove.mockResolvedValue({ data: [{ name: "mock.pdf" }], error: null });
    mocks.saveAnalyzedCvProfile.mockResolvedValue(makeLockedCvDto());
    mocks.recordAiUsageLog.mockResolvedValue(undefined);
  });

  it("GET /api/cv returns active CV DTO for verified user", async () => {
    const activeCv = makeLockedCvDto();
    mocks.getActiveCvProfileForUser.mockResolvedValue(activeCv);

    const res = await getActiveCv();
    const json = (await res.json()) as { data: CvProfileClientDto };

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(json.data.id).toBe(CV_ID);
    expect(json.data.sections).toBeNull();
  });

  it("POST /api/cv/analyze returns 400 when magic bytes are not a valid PDF", async () => {
    mocks.validatePdfMagicBytes.mockReturnValue(false);

    const formData = new FormData();
    formData.append("file", makePdfFile("not a real pdf", "fake.pdf", "application/pdf"));

    const req = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders(),
      body: formData,
    });

    const res = await postAnalyzeCv(req);
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(mocks.extractTextFromPdfBuffer).not.toHaveBeenCalled();
  });

  it("POST /api/cv/analyze returns 400 when file size exceeds 3 MB", async () => {
    const oversizedBytes = new Uint8Array(3 * 1024 * 1024 + 1);
    oversizedBytes.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const bigFile = new File([oversizedBytes], "oversized.pdf", { type: "application/pdf" });

    const formData = new FormData();
    formData.append("file", bigFile);

    const req = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders(),
      body: formData,
    });

    const res = await postAnalyzeCv(req);
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(mocks.findExistingCvDuplicateForUser).not.toHaveBeenCalled();
  });

  it("POST /api/cv/analyze returns 200 on SHA-256 cache hit with zero LLM calls and zero credits charged", async () => {
    const cachedCv = makeLockedCvDto();
    mocks.findExistingCvDuplicateForUser.mockResolvedValue({
      exactMatch: cachedCv,
      samePdfDifferentRole: null,
    });
    mocks.getCreditBalanceForUser.mockResolvedValue(20);

    const formData = new FormData();
    formData.append("file", makePdfFile());
    formData.append("targetRole", "Frontend Engineer");

    const req = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders(),
      body: formData,
    });

    const res = await postAnalyzeCv(req);
    const json = (await res.json()) as {
      data: {
        cv: CvProfileClientDto;
        cached: boolean;
        usedOcrFallback: boolean;
        creditsCharged: number;
        creditBalance: number;
      };
    };

    expect(res.status).toBe(200);
    expect(json.data.cached).toBe(true);
    expect(json.data.usedOcrFallback).toBe(false);
    expect(json.data.creditsCharged).toBe(0);
    expect(json.data.creditBalance).toBe(20);
    expect(json.data.cv.id).toBe(CV_ID);
    expect(mocks.acquireInFlightLock).toHaveBeenCalledWith(`inflight:cv:${USER_ID}`, 65);
    expect(mocks.reserveCreditsForAiAction).not.toHaveBeenCalled();
    expect(mocks.recordAiUsageLog).not.toHaveBeenCalled();
    expect(mocks.extractTextFromPdfBuffer).not.toHaveBeenCalled();
    expect(mocks.analyzeCvWithGemini).not.toHaveBeenCalled();
    expect(mocks.embedSingleText).not.toHaveBeenCalled();
    expect(mocks.releaseInFlightLock).toHaveBeenCalledWith(
      `inflight:cv:${USER_ID}`,
      "lock-token-1",
    );
  });

  it("POST /api/cv/analyze returns 409 ANALYSIS_IN_PROGRESS when in-flight lock is busy", async () => {
    mocks.acquireInFlightLock.mockResolvedValue(null);

    const formData = new FormData();
    formData.append("file", makePdfFile());

    const req = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders(),
      body: formData,
    });

    const res = await postAnalyzeCv(req);
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(409);
    expect(json.error.code).toBe("ANALYSIS_IN_PROGRESS");
    expect(mocks.getAiUsageQuotaStatus).not.toHaveBeenCalled();
    expect(mocks.reserveCreditsForAiAction).not.toHaveBeenCalled();
    expect(mocks.extractTextFromPdfBuffer).not.toHaveBeenCalled();
  });

  it("POST /api/cv/analyze returns 402 INSUFFICIENT_CREDITS when wallet balance is below 25 credits", async () => {
    mocks.reserveCreditsForAiAction.mockResolvedValueOnce({
      ok: false,
      balance: 20,
      required: 25,
    });

    const formData = new FormData();
    formData.append("file", makePdfFile());

    const req = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders(),
      body: formData,
    });

    const res = await postAnalyzeCv(req);
    const json = (await res.json()) as {
      error: { code: string; details?: { required: number; balance: number } };
    };

    expect(res.status).toBe(402);
    expect(json.error.code).toBe("INSUFFICIENT_CREDITS");
    expect(json.error.details).toEqual({
      required: 25,
      balance: 20,
    });
    expect(mocks.extractTextFromPdfBuffer).not.toHaveBeenCalled();
    expect(mocks.analyzeCvWithGemini).not.toHaveBeenCalled();
  });

  it("POST /api/cv/analyze returns 429 RATE_LIMITED when daily 15/24h failed-attempt quota is exhausted", async () => {
    mocks.getAiUsageQuotaStatus.mockResolvedValue({
      used: 15,
      limit: 15,
      remaining: 0,
      resetAt: new Date(Date.now() + 3600_000).toISOString(),
    });

    const formData = new FormData();
    formData.append("file", makePdfFile());

    const req = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders(),
      body: formData,
    });

    const res = await postAnalyzeCv(req);
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(429);
    expect(json.error.code).toBe("RATE_LIMITED");
    expect(res.headers.get("X-RateLimit-Limit")).toBe("15");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(mocks.reserveCreditsForAiAction).not.toHaveBeenCalled();
    expect(mocks.extractTextFromPdfBuffer).not.toHaveBeenCalled();
  });

  it("POST /api/cv/analyze returns 422 on unreadable PDF with auto-refund and maps OCR outage to 503 with auto-refund", async () => {
    mocks.extractTextFromPdfBuffer.mockRejectedValueOnce(new UnreadablePdfError());

    const formData1 = new FormData();
    formData1.append("file", makePdfFile());
    const res422 = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: formData1,
      }),
    );
    const json422 = (await res422.json()) as {
      error: { details?: { refunded: boolean; creditBalance: number } };
    };

    expect(res422.status).toBe(422);
    expect(json422.error.details).toEqual({ refunded: true, creditBalance: 25 });
    expect(mocks.refundCreditsForAiAction).toHaveBeenCalledTimes(1);
    expect(mocks.recordAiUsageLog).not.toHaveBeenCalled();

    mocks.extractTextFromPdfBuffer.mockRejectedValueOnce(new PdfOcrUnavailableError());
    const formData2 = new FormData();
    formData2.append("file", makePdfFile());
    const res503 = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: formData2,
      }),
    );
    const json503 = (await res503.json()) as {
      error: { code: string; details?: { refunded: boolean; creditBalance: number } };
    };

    expect(res503.status).toBe(503);
    expect(json503.error.code).toBe("AI_UNAVAILABLE");
    expect(json503.error.details).toEqual({ refunded: true, creditBalance: 25 });
    expect(mocks.refundCreditsForAiAction).toHaveBeenCalledTimes(2);
    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "error",
        actionType: "cv_review",
        metadataJson: expect.objectContaining({
          reason: "ocr_unavailable",
          errorName: "PdfOcrUnavailableError",
        }),
      }),
    );
  });

  it("POST /api/cv/analyze returns 201 with RETRIEVAL_QUERY embedding, charges 25 credits, checks referral hook, and releases lock", async () => {
    mocks.tryCompleteReferralAfterCvReview.mockResolvedValueOnce({
      completed: true,
      inviteeCreditsAwarded: 5,
      inviteeBalance: 5,
    });

    const formData = new FormData();
    formData.append("file", makePdfFile());
    formData.append("targetRole", "Frontend Engineer");

    const req = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders(),
      body: formData,
    });

    const res = await postAnalyzeCv(req);
    const json = (await res.json()) as {
      data: {
        cv: CvProfileClientDto;
        cached: boolean;
        usedOcrFallback: boolean;
        creditsCharged: number;
        creditBalance: number;
        referralRewarded: boolean;
        referralBonusCredits: number;
      };
    };

    expect(res.status).toBe(201);
    expect(json.data.cached).toBe(false);
    expect(json.data.cv.isShareUnlocked).toBe(false);
    expect(json.data.cv.sections).toBeNull();
    expect(json.data.cv.rewrites).toEqual([]);
    expect(json.data.creditsCharged).toBe(25);
    expect(json.data.creditBalance).toBe(5);
    expect(json.data.referralRewarded).toBe(true);
    expect(json.data.referralBonusCredits).toBe(5);
    expect(mocks.getAiUsageQuotaStatus).toHaveBeenCalledWith({
      userId: USER_ID,
      actionType: "cv_review",
      limit: 15,
      windowSeconds: 86_400,
      includeStatuses: ["error"],
    });
    expect(mocks.reserveCreditsForAiAction).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        amount: 25,
        actionType: "cv_review",
      }),
    );
    expect(mocks.embedSingleText).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ taskType: "RETRIEVAL_QUERY" }),
    );
    expect(mocks.saveAnalyzedCvProfile).toHaveBeenCalledTimes(1);
    expect(mocks.tryCompleteReferralAfterCvReview).toHaveBeenCalledWith(USER_ID);
    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID, actionType: "cv_review", status: "success" }),
    );
    expect(mocks.releaseInFlightLock).toHaveBeenCalledWith(
      `inflight:cv:${USER_ID}`,
      "lock-token-1",
    );
  });

  it("POST /api/cv/analyze returns 503 with auto-refund when Gemini fails upstream, and cleans up orphaned storage + auto-refunds on DB save error", async () => {
    mocks.analyzeCvWithGemini.mockRejectedValueOnce(new Error("503 UNAVAILABLE"));
    const formData1 = new FormData();
    formData1.append("file", makePdfFile());
    const res503 = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: formData1,
      }),
    );
    const json503 = (await res503.json()) as {
      error: { details?: { refunded: boolean; creditBalance: number } };
    };
    expect(res503.status).toBe(503);
    expect(json503.error.details).toEqual({ refunded: true, creditBalance: 25 });
    expect(mocks.refundCreditsForAiAction).toHaveBeenCalledTimes(1);
    expect(mocks.saveAnalyzedCvProfile).not.toHaveBeenCalled();
    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "error",
        actionType: "cv_review",
        metadataJson: expect.objectContaining({
          reason: "cv_analysis_failed",
          errorMessage: "503 UNAVAILABLE",
          errorName: "Error",
        }),
      }),
    );

    vi.clearAllMocks();
    mocks.requireVerifiedUser.mockResolvedValue({
      ok: true,
      user: {
        userId: USER_ID,
        email: "budi@example.com",
        emailConfirmedAt: "2026-12-01T09:00:00.000Z",
        isVerified: true,
        role: "user",
        fullName: "Budi Santoso",
        avatarUrl: null,
      },
    });
    mocks.checkRateLimit.mockResolvedValue({
      allowed: true,
      limit: 5,
      remaining: 4,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 0,
      headers: {
        "X-RateLimit-Limit": "5",
        "X-RateLimit-Remaining": "4",
        "X-RateLimit-Reset": "1800000000",
      },
    });
    mocks.acquireInFlightLock.mockResolvedValue("lock-token-2");
    mocks.releaseInFlightLock.mockResolvedValue(undefined);
    mocks.validatePdfMagicBytes.mockReturnValue(true);
    mocks.computeBufferSha256.mockReturnValue("sha256-hash-2");
    mocks.findExistingCvDuplicateForUser.mockResolvedValue({
      exactMatch: null,
      samePdfDifferentRole: null,
    });
    mocks.getAiUsageQuotaStatus.mockResolvedValue({
      used: 0,
      limit: 15,
      remaining: 15,
      resetAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    mocks.reserveCreditsForAiAction.mockResolvedValue({
      ok: true,
      balance: 0,
      required: 25,
      alreadyProcessed: false,
    });
    mocks.refundCreditsForAiAction.mockResolvedValue({
      ok: true,
      balance: 25,
      alreadyProcessed: false,
    });
    mocks.extractTextFromPdfBuffer.mockResolvedValue({
      rawText: "Budi Santoso Frontend Engineer React TypeScript",
      pageCount: 1,
      usedOcrFallback: false,
      charCount: 47,
    });
    mocks.analyzeCvWithGemini.mockResolvedValue({
      parsedProfile: makeLockedCvDto().parsedProfile,
      review: {
        overall_score: 82,
        readiness_label: "Siap Melamar",
        general_review: ["Bagus."],
        sections: makeUnlockedCvDto().sections,
        rewrite_suggestions: [],
      },
      resolvedTargetRole: "Frontend Engineer",
      targetRoleSource: "user",
      usedFallback: false,
    });
    mocks.buildCvEmbeddingText.mockReturnValue("Frontend Engineer");
    mocks.embedSingleText.mockResolvedValue(Array.from({ length: 768 }, () => 0.05));
    mocks.storageUpload.mockResolvedValue({ data: { path: `${USER_ID}/orphan.pdf` }, error: null });
    mocks.storageRemove.mockResolvedValue({ data: [{ name: "orphan.pdf" }], error: null });
    mocks.saveAnalyzedCvProfile.mockRejectedValueOnce(new Error("DB insert error"));

    const formData2 = new FormData();
    formData2.append("file", makePdfFile());
    const dbErrRes = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: formData2,
      }),
    );
    const dbErrJson = (await dbErrRes.json()) as {
      error: { code: string; details?: { refunded: boolean; creditBalance: number } };
    };
    expect(dbErrRes.status).toBe(500);
    expect(dbErrJson.error.code).toBe("INTERNAL_ERROR");
    expect(dbErrJson.error.details).toEqual({ refunded: true, creditBalance: 25 });
    expect(mocks.refundCreditsForAiAction).toHaveBeenCalledTimes(1);

    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        actionType: "cv_review",
        status: "error",
        metadataJson: expect.objectContaining({ reason: "cv_save_failed" }),
      }),
    );
    expect(mocks.storageRemove).toHaveBeenCalledWith([
      expect.stringMatching(new RegExp(`^${USER_ID}/.*\\.pdf$`)),
    ]);
    expect(mocks.releaseInFlightLock).toHaveBeenCalledWith(
      `inflight:cv:${USER_ID}`,
      "lock-token-2",
    );
  });

  it("POST /api/cv/analyze rejects targetRole containing NUL or control characters before invoking AI or DB", async () => {
    const formData = new FormData();
    formData.append("file", makePdfFile());
    formData.append("targetRole", "Backend Engineer\u0000");

    const res = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: formData,
      }),
    );
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(mocks.extractTextFromPdfBuffer).not.toHaveBeenCalled();
    expect(mocks.analyzeCvWithGemini).not.toHaveBeenCalled();
    expect(mocks.embedSingleText).not.toHaveBeenCalled();
    expect(mocks.saveAnalyzedCvProfile).not.toHaveBeenCalled();
  });

  it("PATCH /api/cv/[id] preserves non-active CV fields and re-embeds with RETRIEVAL_QUERY when targetRole changes", async () => {
    const inactiveCv = makeLockedCvDto({
      isActive: false,
      parsedProfile: {
        ...makeLockedCvDto().parsedProfile,
        work_experiences: [
          {
            company: "PT Lama",
            role: "Frontend Intern",
            industry: "Tech",
            start_date: "2024-01",
            end_date: "2024-06",
            skills: ["React"],
            description: "Membangun UI",
          },
        ],
      },
    });
    const updatedCv = makeLockedCvDto({
      isActive: false,
      targetRole: "Fullstack Engineer",
      parsedProfile: {
        ...inactiveCv.parsedProfile,
        target_role_used: "Fullstack Engineer",
      },
    });
    mocks.getCvProfileByIdForUser.mockResolvedValue(inactiveCv);
    mocks.updateCvParsedProfileForUser.mockResolvedValue(updatedCv);

    const req = new Request(`http://localhost:3000/api/cv/${CV_ID}`, {
      method: "PATCH",
      headers: makeSameOriginHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({
        targetRole: "Fullstack Engineer",
      }),
    });

    const res = await patchCvById(req, { params: Promise.resolve({ id: CV_ID }) });
    const json = (await res.json()) as { data: CvProfileClientDto };

    expect(res.status).toBe(200);
    expect(json.data.targetRole).toBe("Fullstack Engineer");
    expect(mocks.getCvProfileByIdForUser).toHaveBeenCalledWith(USER_ID, CV_ID);
    expect(mocks.buildCvEmbeddingText).toHaveBeenCalledWith(
      expect.objectContaining({
        target_role_used: "Fullstack Engineer",
        work_experiences: inactiveCv.parsedProfile.work_experiences,
      }),
      "Fullstack Engineer",
    );
    expect(mocks.embedSingleText).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ taskType: "RETRIEVAL_QUERY" }),
    );
    expect(mocks.updateCvParsedProfileForUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        cvId: CV_ID,
        targetRole: "Fullstack Engineer",
        embedding: expect.any(Array),
      }),
    );
  });

  it("POST /api/cv/[id]/unlock-share returns 400 on invalid channel", async () => {
    const req = new Request(`http://localhost:3000/api/cv/${CV_ID}/unlock-share`, {
      method: "POST",
      headers: makeSameOriginHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({ channel: "instagram" }),
    });

    const res = await postUnlockShare(req, { params: Promise.resolve({ id: CV_ID }) });
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(mocks.unlockCvShareForUser).not.toHaveBeenCalled();
  });

  it("POST /api/cv/[id]/unlock-share returns 200 with full unlocked sections, rewrites, and share mission bonus", async () => {
    const unlocked = makeUnlockedCvDto();
    mocks.unlockCvShareForUser.mockResolvedValue(unlocked);
    mocks.claimAutoMissionForUser.mockResolvedValueOnce({
      ok: true,
      alreadyClaimed: false,
      creditsAwarded: 5,
      balance: 30,
    });

    const req = new Request(`http://localhost:3000/api/cv/${CV_ID}/unlock-share`, {
      method: "POST",
      headers: makeSameOriginHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({ channel: "linkedin" }),
    });

    const res = await postUnlockShare(req, { params: Promise.resolve({ id: CV_ID }) });
    const json = (await res.json()) as {
      data: CvProfileClientDto & { shareMissionBonus?: number; creditBalance?: number };
    };

    expect(res.status).toBe(200);
    expect(json.data.isShareUnlocked).toBe(true);
    expect(json.data.sections?.profile_contact).toBeDefined();
    expect(json.data.sections?.work_experience).toBeDefined();
    expect(json.data.sections?.education_achievements).toBeDefined();
    expect(json.data.sections?.skills_target_fit).toBeDefined();
    expect(json.data.rewrites.length).toBeGreaterThan(0);
    expect(json.data.shareMissionBonus).toBe(5);
    expect(json.data.creditBalance).toBe(30);
    expect(mocks.claimAutoMissionForUser).toHaveBeenCalledWith({
      userId: USER_ID,
      missionKey: "share_cv_score",
      assumeVerified: true,
    });
  });

  it("GET /api/matches returns 403 EMAIL_NOT_VERIFIED when user is unverified", async () => {
    mocks.requireVerifiedUser.mockResolvedValue({
      ok: false,
      response: apiError({
        code: "EMAIL_NOT_VERIFIED",
        status: 403,
        message: "Verifikasi email terlebih dahulu.",
      }),
    });

    const req = new Request("http://localhost:3000/api/matches");
    const res = await getMatches(req);
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(403);
    expect(json.error.code).toBe("EMAIL_NOT_VERIFIED");
    expect(mocks.getActiveCvProfileForUser).not.toHaveBeenCalled();
  });

  it("GET /api/matches returns matches immediately even when shareUnlockedAt is null", async () => {
    mocks.getActiveCvProfileForUser.mockResolvedValue(makeLockedCvDto());
    mocks.listSavedMatchesForCv.mockResolvedValue([]);
    mocks.findTopVectorJobCandidatesForCv.mockResolvedValue({
      locked: false,
      cvFound: true,
      cv: null,
      candidates: [],
      usedVectorSearch: true,
    });

    const req = new Request("http://localhost:3000/api/matches");
    const res = await getMatches(req);
    const json = (await res.json()) as {
      data: { locked: boolean; items: SavedJobMatchDto[] };
    };

    expect(res.status).toBe(200);
    expect(json.data.locked).toBe(false);
    expect(mocks.findTopVectorJobCandidatesForCv).toHaveBeenCalledTimes(1);
  });

  it("POST /api/cv/analyze rejects JSON, multipart paste/preset payloads, and non-PDF uploads and enforces PDF file upload only", async () => {
    const presetReq = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ mode: "preset", presetKey: "frontend-intern" }),
    });
    const presetRes = await postAnalyzeCv(presetReq);
    const presetJson = (await presetRes.json()) as { error: { code: string } };
    expect(presetRes.status).toBe(400);
    expect(presetJson.error.code).toBe("VALIDATION_ERROR");

    const textReq = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        mode: "text",
        rawText:
          "Budi Santoso - Frontend Engineer berpengalaman React, Next.js, TypeScript, Tailwind CSS, serta REST API.",
      }),
    });
    const textRes = await postAnalyzeCv(textReq);
    const textJson = (await textRes.json()) as { error: { code: string } };
    expect(textRes.status).toBe(400);
    expect(textJson.error.code).toBe("VALIDATION_ERROR");

    const multipartTextForm = new FormData();
    multipartTextForm.append(
      "rawText",
      "Budi Santoso - Frontend Engineer berpengalaman React, Next.js, TypeScript.",
    );
    const multipartTextRes = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: multipartTextForm,
      }),
    );
    const multipartTextJson = (await multipartTextRes.json()) as { error: { code: string } };
    expect(multipartTextRes.status).toBe(400);
    expect(multipartTextJson.error.code).toBe("VALIDATION_ERROR");

    const multipartPresetWithFileForm = new FormData();
    multipartPresetWithFileForm.append("file", makePdfFile());
    multipartPresetWithFileForm.append("presetKey", "frontend-intern");
    const multipartPresetRes = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: multipartPresetWithFileForm,
      }),
    );
    const multipartPresetJson = (await multipartPresetRes.json()) as { error: { code: string } };
    expect(multipartPresetRes.status).toBe(400);
    expect(multipartPresetJson.error.code).toBe("VALIDATION_ERROR");

    const nonPdfForm = new FormData();
    nonPdfForm.append(
      "file",
      new File(["Plain text CV content"], "cv.txt", { type: "text/plain" }),
    );
    const nonPdfRes = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: nonPdfForm,
      }),
    );
    const nonPdfJson = (await nonPdfRes.json()) as { error: { code: string } };
    expect(nonPdfRes.status).toBe(400);
    expect(nonPdfJson.error.code).toBe("VALIDATION_ERROR");

    expect(mocks.analyzeCvWithGemini).not.toHaveBeenCalled();
    expect(mocks.embedSingleText).not.toHaveBeenCalled();
    expect(mocks.saveAnalyzedCvProfile).not.toHaveBeenCalled();
  });

  it("GET /api/matches scores vector candidates and batch-upserts once when unlocked", async () => {
    const unlockedCv = makeUnlockedCvDto();
    mocks.getActiveCvProfileForUser.mockResolvedValue(unlockedCv);

    const candidateA: VectorJobCandidateDto = {
      id: JOB_ID_1,
      sourcePortal: "glints",
      sourceUrl: "https://glints.com/job-1",
      title: "Senior Frontend Engineer",
      companyName: "PT Teknologi Nusantara",
      companyLogoUrl: null,
      locationRaw: "Jakarta Selatan",
      city: "Jakarta",
      workMode: "hybrid",
      employmentType: "full_time",
      categoryCluster: "software-it",
      experienceLevel: "mid",
      salaryMin: 15_000_000,
      salaryMax: 22_000_000,
      salaryCurrency: "IDR",
      summaryShort: "Membangun UI modern dengan React dan TypeScript.",
      requiredSkills: ["React", "TypeScript"],
      preferredSkills: ["Next.js"],
      isFeatured: false,
      status: "active",
      postedAt: new Date("2026-12-01T00:00:00.000Z"),
      lastSeenAt: new Date("2026-12-02T00:00:00.000Z"),
      vectorDistance: 0.18,
    };

    const candidateB: VectorJobCandidateDto = {
      ...candidateA,
      id: JOB_ID_2,
      title: "Backend Engineer",
      requiredSkills: ["Go", "PostgreSQL"],
      preferredSkills: [],
      vectorDistance: 0.35,
    };

    const savedMatches: SavedJobMatchDto[] = [
      {
        ...candidateA,
        matchSummary: {
          overallScore: 91,
          matchedSkills: ["React", "TypeScript"],
          missingSkills: [],
        },
        vectorScore: 88,
        skillScore: 95,
        fitScore: 90,
        deepAdviceJson: null,
        matchCreatedAt: new Date("2026-12-02T00:00:00.000Z"),
      },
      {
        ...candidateB,
        matchSummary: {
          overallScore: 62,
          matchedSkills: [],
          missingSkills: ["Go", "PostgreSQL"],
        },
        vectorScore: 65,
        skillScore: 40,
        fitScore: 80,
        deepAdviceJson: null,
        matchCreatedAt: new Date("2026-12-02T00:00:00.000Z"),
      },
    ];

    mocks.listSavedMatchesForCv.mockResolvedValueOnce([]).mockResolvedValueOnce(savedMatches);
    mocks.findTopVectorJobCandidatesForCv.mockResolvedValue({
      locked: false,
      cvFound: true,
      cv: null,
      candidates: [candidateB, candidateA],
      usedVectorSearch: true,
    });
    mocks.computeJobMatchScore.mockImplementation((input: { jobRequiredSkills: string[] }) =>
      input.jobRequiredSkills.includes("React")
        ? {
            overallScore: 91,
            vectorScore: 88,
            skillScore: 95,
            fitScore: 90,
            matchedSkills: ["React", "TypeScript"],
            missingSkills: [],
            matchLabel: "Sangat Cocok",
          }
        : {
            overallScore: 62,
            vectorScore: 65,
            skillScore: 40,
            fitScore: 80,
            matchedSkills: [],
            missingSkills: ["Go", "PostgreSQL"],
            matchLabel: "Cukup Cocok",
          },
    );
    mocks.batchUpsertJobMatchReviews.mockResolvedValue([]);

    const req = new Request("http://localhost:3000/api/matches");
    const res = await getMatches(req);
    const json = (await res.json()) as {
      data: {
        cvId: string;
        locked: boolean;
        total: number;
        items: SavedJobMatchDto[];
      };
    };

    expect(res.status).toBe(200);
    expect(json.data.locked).toBe(false);
    expect(json.data.total).toBe(2);
    expect(mocks.batchUpsertJobMatchReviews).toHaveBeenCalledTimes(1);
    const upsertedRows = mocks.batchUpsertJobMatchReviews.mock.calls[0]?.[0] as Array<{
      jobId: string;
      overallScore: number;
    }>;
    expect(upsertedRows[0]?.jobId).toBe(JOB_ID_1);
    expect(upsertedRows[0]?.overallScore).toBe(91);
  });

  it("POST /api/matches/[jobId]/deep-review returns 200 cached: true with 0 credits charged without calling LLM on cache hit", async () => {
    mocks.getActiveCvProfileForUser.mockResolvedValue(makeUnlockedCvDto());
    mocks.getCreditBalanceForUser.mockResolvedValue(20);
    const existingReview: JobMatchReviewDto = {
      id: "77777777-7777-4777-8777-777777777777",
      userId: USER_ID,
      cvProfileId: CV_ID,
      jobId: JOB_ID_1,
      overallScore: 88,
      vectorScore: 85,
      skillScore: 90,
      fitScore: 89,
      matchedSkills: ["React"],
      missingSkills: ["GraphQL"],
      deepAdviceJson: makeDeepAdvice(),
      createdAt: new Date("2026-12-01T12:00:00.000Z"),
    };
    mocks.getJobMatchReviewForUser.mockResolvedValue(existingReview);

    const req = new Request(`http://localhost:3000/api/matches/${JOB_ID_1}/deep-review`, {
      method: "POST",
      headers: makeSameOriginHeaders(),
    });

    const res = await postDeepReview(req, { params: Promise.resolve({ jobId: JOB_ID_1 }) });
    const json = (await res.json()) as {
      data: {
        cached: boolean;
        advice: DeepMatchAdvice;
        creditsCharged: number;
        creditBalance: number;
      };
    };

    expect(res.status).toBe(200);
    expect(json.data.cached).toBe(true);
    expect(json.data.creditsCharged).toBe(0);
    expect(json.data.creditBalance).toBe(20);
    expect(json.data.advice.biggest_gap).toBe(existingReview.deepAdviceJson?.biggest_gap);
    expect(mocks.generateDeepMatchAdvice).not.toHaveBeenCalled();
    expect(mocks.reserveCreditsForAiAction).not.toHaveBeenCalled();
  });

  it("POST /api/matches/[jobId]/deep-review checks 404 before credit reservation, enforces 402 insufficient credits, uses real similarity, and auto-refunds on 503", async () => {
    mocks.getActiveCvProfileForUser.mockResolvedValue(makeUnlockedCvDto());
    mocks.getJobMatchReviewForUser.mockResolvedValue(null);
    mocks.getJobDetailById.mockResolvedValueOnce(null);

    const res404 = await postDeepReview(
      new Request(`http://localhost:3000/api/matches/${JOB_ID_1}/deep-review`, {
        method: "POST",
        headers: makeSameOriginHeaders(),
      }),
      { params: Promise.resolve({ jobId: JOB_ID_1 }) },
    );
    expect(res404.status).toBe(404);
    expect(mocks.reserveCreditsForAiAction).not.toHaveBeenCalled();

    const jobDetail: JobDetailDto = {
      id: JOB_ID_1,
      sourcePortal: "glints",
      externalId: "ext-1",
      sourceUrl: "https://glints.com/job-1",
      title: "Frontend Engineer",
      companyName: "PT Inovasi Digital",
      companyLogoUrl: null,
      locationRaw: "Jakarta",
      city: "Jakarta",
      workMode: "hybrid",
      employmentType: "full_time",
      categoryCluster: "software-it",
      experienceLevel: "mid",
      salaryMin: 15_000_000,
      salaryMax: 20_000_000,
      salaryCurrency: "IDR",
      descriptionRaw: "Mengembangkan aplikasi web modern.",
      summaryShort: "Mengembangkan aplikasi web modern.",
      requiredSkills: ["React", "TypeScript", "GraphQL"],
      preferredSkills: [],
      requirementsJson: {},
      isFeatured: false,
      status: "active",
      postedAt: new Date("2026-12-01T00:00:00.000Z"),
      lastSeenAt: new Date("2026-12-02T00:00:00.000Z"),
      scrapedAt: new Date("2026-12-02T00:00:00.000Z"),
      createdAt: new Date("2026-12-01T00:00:00.000Z"),
      updatedAt: new Date("2026-12-02T00:00:00.000Z"),
      userContext: {
        matchReview: null,
        savedApplication: null,
        latestCoverLetter: null,
      },
    };
    mocks.getJobDetailById.mockResolvedValue(jobDetail);
    mocks.reserveCreditsForAiAction.mockResolvedValueOnce({
      ok: false,
      balance: 2,
      required: 3,
    });

    const res402 = await postDeepReview(
      new Request(`http://localhost:3000/api/matches/${JOB_ID_1}/deep-review`, {
        method: "POST",
        headers: makeSameOriginHeaders(),
      }),
      { params: Promise.resolve({ jobId: JOB_ID_1 }) },
    );
    const json402 = (await res402.json()) as {
      error: { code: string; details?: { required: number; balance: number } };
    };
    expect(res402.status).toBe(402);
    expect(json402.error.code).toBe("INSUFFICIENT_CREDITS");
    expect(json402.error.details).toEqual({ required: 3, balance: 2 });
    expect(mocks.generateDeepMatchAdvice).not.toHaveBeenCalled();

    mocks.getJobVectorSimilarityForCv.mockResolvedValue(0.83);
    mocks.computeJobMatchScore.mockReturnValue({
      overallScore: 84,
      vectorScore: 92,
      skillScore: 85,
      fitScore: 90,
      matchedSkills: ["React", "TypeScript"],
      missingSkills: ["GraphQL"],
      matchLabel: "Sangat Cocok",
    });
    mocks.generateDeepMatchAdvice.mockRejectedValueOnce(new Error("503 UNAVAILABLE"));

    const res503 = await postDeepReview(
      new Request(`http://localhost:3000/api/matches/${JOB_ID_1}/deep-review`, {
        method: "POST",
        headers: makeSameOriginHeaders(),
      }),
      { params: Promise.resolve({ jobId: JOB_ID_1 }) },
    );
    const json503 = (await res503.json()) as {
      error: { details?: { refunded: boolean; creditBalance: number } };
    };
    expect(res503.status).toBe(503);
    expect(json503.error.details).toEqual({ refunded: true, creditBalance: 25 });
    expect(mocks.refundCreditsForAiAction).toHaveBeenCalledTimes(1);
    expect(mocks.saveDeepMatchAdvice).not.toHaveBeenCalled();
    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({ status: "error", actionType: "deep_match" }),
    );
  });

  it("POST /api/matches/[jobId]/deep-review reserves 3 credits, generates and saves advice on cache miss using real vector similarity", async () => {
    mocks.getActiveCvProfileForUser.mockResolvedValue(makeUnlockedCvDto());
    mocks.getJobMatchReviewForUser.mockResolvedValue(null);
    const jobDetail: JobDetailDto = {
      id: JOB_ID_1,
      sourcePortal: "glints",
      externalId: "ext-1",
      sourceUrl: "https://glints.com/job-1",
      title: "Frontend Engineer",
      companyName: "PT Inovasi Digital",
      companyLogoUrl: null,
      locationRaw: "Jakarta",
      city: "Jakarta",
      workMode: "hybrid",
      employmentType: "full_time",
      categoryCluster: "software-it",
      experienceLevel: "mid",
      salaryMin: 15_000_000,
      salaryMax: 20_000_000,
      salaryCurrency: "IDR",
      descriptionRaw: "Mengembangkan aplikasi web modern.",
      summaryShort: "Mengembangkan aplikasi web modern.",
      requiredSkills: ["React", "TypeScript", "GraphQL"],
      preferredSkills: [],
      requirementsJson: {},
      isFeatured: false,
      status: "active",
      postedAt: new Date("2026-12-01T00:00:00.000Z"),
      lastSeenAt: new Date("2026-12-02T00:00:00.000Z"),
      scrapedAt: new Date("2026-12-02T00:00:00.000Z"),
      createdAt: new Date("2026-12-01T00:00:00.000Z"),
      updatedAt: new Date("2026-12-02T00:00:00.000Z"),
      userContext: {
        matchReview: null,
        savedApplication: null,
        latestCoverLetter: null,
      },
    };
    mocks.getJobDetailById.mockResolvedValue(jobDetail);
    mocks.getJobVectorSimilarityForCv.mockResolvedValue(0.81);
    mocks.computeJobMatchScore.mockReturnValue({
      overallScore: 84,
      vectorScore: 91,
      skillScore: 85,
      fitScore: 90,
      matchedSkills: ["React", "TypeScript"],
      missingSkills: ["GraphQL"],
      matchLabel: "Sangat Cocok",
    });
    const advice = makeDeepAdvice();
    mocks.generateDeepMatchAdvice.mockResolvedValue(advice);
    mocks.saveDeepMatchAdvice.mockResolvedValue({
      id: "88888888-8888-4888-8888-888888888888",
      userId: USER_ID,
      cvProfileId: CV_ID,
      jobId: JOB_ID_1,
      overallScore: 84,
      vectorScore: 91,
      skillScore: 85,
      fitScore: 90,
      matchedSkills: ["React", "TypeScript"],
      missingSkills: ["GraphQL"],
      deepAdviceJson: advice,
      createdAt: new Date("2026-12-02T00:00:00.000Z"),
    });

    const req = new Request(`http://localhost:3000/api/matches/${JOB_ID_1}/deep-review`, {
      method: "POST",
      headers: makeSameOriginHeaders(),
    });

    const res = await postDeepReview(req, { params: Promise.resolve({ jobId: JOB_ID_1 }) });
    const json = (await res.json()) as {
      data: {
        cached: boolean;
        advice: DeepMatchAdvice;
        scores: { overallScore: number };
        creditsCharged: number;
        creditBalance: number;
      };
    };

    expect(res.status).toBe(200);
    expect(json.data.cached).toBe(false);
    expect(json.data.creditsCharged).toBe(3);
    expect(json.data.creditBalance).toBe(22);
    expect(json.data.scores.overallScore).toBe(84);
    expect(json.data.advice.why_fit).toEqual(advice.why_fit);
    expect(mocks.reserveCreditsForAiAction).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        amount: 3,
        actionType: "deep_match",
      }),
    );
    expect(mocks.computeJobMatchScore).toHaveBeenCalledWith(
      expect.objectContaining({ vectorSimilarity: 0.81 }),
    );
    expect(mocks.generateDeepMatchAdvice).toHaveBeenCalledTimes(1);
    expect(mocks.saveDeepMatchAdvice).toHaveBeenCalledTimes(1);
    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID, actionType: "deep_match", status: "success" }),
    );
  });

  it("POST /api/matches/[jobId]/deep-review returns 403 EMAIL_NOT_VERIFIED when unverified", async () => {
    mocks.requireVerifiedUser.mockResolvedValue({
      ok: false,
      response: apiError({
        code: "EMAIL_NOT_VERIFIED",
        status: 403,
        message: "Verifikasi email terlebih dahulu.",
      }),
    });

    const req = new Request(`http://localhost:3000/api/matches/${JOB_ID_1}/deep-review`, {
      method: "POST",
      headers: makeSameOriginHeaders(),
    });

    const res = await postDeepReview(req, { params: Promise.resolve({ jobId: JOB_ID_1 }) });
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(403);
    expect(json.error.code).toBe("EMAIL_NOT_VERIFIED");
    expect(mocks.generateDeepMatchAdvice).not.toHaveBeenCalled();
  });

  it("DELETE /api/account/cv-data removes storage files BEFORE deleting DB rows and aborts with 500 on storage failure", async () => {
    mocks.listUserCvStoragePaths.mockResolvedValue([`${USER_ID}/cv-1.pdf`, `${USER_ID}/cv-2.pdf`]);
    mocks.storageRemove.mockResolvedValueOnce({
      data: null,
      error: { name: "StorageError", message: "boom" },
    });

    const resErr = await deleteAccountCvData(
      new Request("http://localhost:3000/api/account/cv-data", {
        method: "DELETE",
        headers: makeSameOriginHeaders(),
      }),
    );
    expect(resErr.status).toBe(500);
    expect(mocks.deleteAllUserCvData).not.toHaveBeenCalled();

    mocks.storageRemove.mockResolvedValueOnce({
      data: [{ name: "cv-1.pdf" }, { name: "cv-2.pdf" }],
      error: null,
    });
    mocks.deleteAllUserCvData.mockResolvedValue({
      deletedCvCount: 2,
      deletedStoragePaths: [`${USER_ID}/cv-1.pdf`, `${USER_ID}/cv-2.pdf`],
    });

    const req = new Request("http://localhost:3000/api/account/cv-data", {
      method: "DELETE",
      headers: makeSameOriginHeaders(),
    });

    const res = await deleteAccountCvData(req);
    const json = (await res.json()) as {
      data: { deletedCvCount: number; deletedStorageFilesCount: number };
    };

    expect(res.status).toBe(200);
    expect(json.data.deletedCvCount).toBe(2);
    expect(json.data.deletedStorageFilesCount).toBe(2);
    expect(mocks.listUserCvStoragePaths).toHaveBeenCalledWith(USER_ID);
    expect(mocks.storageRemove).toHaveBeenCalledWith([
      `${USER_ID}/cv-1.pdf`,
      `${USER_ID}/cv-2.pdf`,
    ]);
    expect(mocks.deleteAllUserCvData).toHaveBeenCalledWith(USER_ID);
  });

  it("POST /api/cv/analyze returns 503 AI_UNAVAILABLE when embedding fails and never saves a zero vector", async () => {
    mocks.embedSingleText.mockRejectedValue(new Error("GEMINI_API_KEY missing"));

    const formData = new FormData();
    formData.append("file", makePdfFile());

    const req = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders(),
      body: formData,
    });

    const res = await postAnalyzeCv(req);
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(503);
    expect(json.error.code).toBe("AI_UNAVAILABLE");
    expect(mocks.saveAnalyzedCvProfile).not.toHaveBeenCalled();
    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "error",
        actionType: "cv_review",
        metadataJson: expect.objectContaining({
          reason: "cv_embedding_failed",
          errorMessage: "GEMINI_API_KEY missing",
        }),
      }),
    );
    expect(mocks.releaseInFlightLock).toHaveBeenCalledWith(
      `inflight:cv:${USER_ID}`,
      "lock-token-1",
    );
  });

  it("DELETE /api/cv/[id] acquires inflight lock, removes storage before deleting DB row, and fails closed if storage removal errors", async () => {
    mocks.getCvStoragePathByIdForUser.mockResolvedValue({
      id: CV_ID,
      storagePath: `${USER_ID}/cv-active.pdf`,
    });
    mocks.deleteCvProfileForUser.mockResolvedValue({
      id: CV_ID,
      storagePath: `${USER_ID}/cv-active.pdf`,
    });

    // When storage removal fails, DB record MUST NOT be deleted (no orphaned PDFs)
    mocks.storageRemove.mockResolvedValueOnce({
      data: null,
      error: { message: "storage timeout" },
    });
    const storageErrRes = await deleteCvById(
      new Request(`http://localhost:3000/api/cv/${CV_ID}`, {
        method: "DELETE",
        headers: makeSameOriginHeaders(),
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(storageErrRes.status).toBe(500);
    expect(mocks.deleteCvProfileForUser).not.toHaveBeenCalled();
    expect(mocks.releaseInFlightLock).toHaveBeenCalledWith(
      `inflight:cv:${USER_ID}`,
      "lock-token-1",
    );

    // When storage removal succeeds, DB record is deleted and lock is released
    const callOrder: string[] = [];
    mocks.storageRemove.mockImplementationOnce(async () => {
      callOrder.push("storage");
      return { data: [{ name: "cv-active.pdf" }], error: null };
    });
    mocks.deleteCvProfileForUser.mockImplementationOnce(async () => {
      callOrder.push("db");
      return { id: CV_ID, storagePath: `${USER_ID}/cv-active.pdf` };
    });

    const req = new Request(`http://localhost:3000/api/cv/${CV_ID}`, {
      method: "DELETE",
      headers: makeSameOriginHeaders(),
    });

    const res = await deleteCvById(req, { params: Promise.resolve({ id: CV_ID }) });
    const json = (await res.json()) as { data: { deletedId: string } };

    expect(res.status).toBe(200);
    expect(json.data.deletedId).toBe(CV_ID);
    expect(callOrder).toEqual(["storage", "db"]);
    expect(mocks.storageRemove).toHaveBeenCalledWith([`${USER_ID}/cv-active.pdf`]);
    expect(mocks.deleteCvProfileForUser).toHaveBeenCalledWith({
      userId: USER_ID,
      cvId: CV_ID,
    });
    expect(mocks.acquireInFlightLock).toHaveBeenCalledWith(`inflight:cv:${USER_ID}`, 30);
  });

  it("PATCH /api/cv/[id] enforces hourly/daily cv_reembed AI usage quotas (429) and records AI usage logs", async () => {
    mocks.getCvProfileByIdForUser.mockResolvedValue(makeLockedCvDto());
    mocks.updateCvParsedProfileForUser.mockResolvedValue(
      makeLockedCvDto({ targetRole: "Backend Engineer" }),
    );

    // Exhausted hourly cv_reembed quota blocks embedSingleText with 429
    mocks.getAiUsageQuotaStatus.mockResolvedValueOnce({
      used: 15,
      limit: 15,
      remaining: 0,
      resetAt: new Date(Date.now() + 1800_000).toISOString(),
    });
    mocks.getAiUsageQuotaStatus.mockResolvedValueOnce({
      used: 15,
      limit: 30,
      remaining: 15,
      resetAt: new Date(Date.now() + 86_400_000).toISOString(),
    });

    const quotaRes = await patchCvById(
      new Request(`http://localhost:3000/api/cv/${CV_ID}`, {
        method: "PATCH",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ targetRole: "Backend Engineer" }),
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );

    expect(quotaRes.status).toBe(429);
    expect(quotaRes.headers.get("X-RateLimit-Limit")).toBe("15");
    expect(quotaRes.headers.get("Retry-After")).toBeTruthy();
    expect(mocks.embedSingleText).not.toHaveBeenCalled();
    expect(mocks.releaseInFlightLock).toHaveBeenCalledWith(
      `inflight:cv-patch:${USER_ID}`,
      "lock-token-1",
    );

    // Successful re-embed logs cv_reembed usage into ai_usage_logs and returns reembed meta
    const okRes = await patchCvById(
      new Request(`http://localhost:3000/api/cv/${CV_ID}`, {
        method: "PATCH",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ targetRole: "Backend Engineer" }),
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      meta?: { reembedAttempted?: boolean; embeddingUpdated?: boolean; embeddingWarning?: string };
    };
    expect(okJson.meta?.reembedAttempted).toBe(true);
    expect(okJson.meta?.embeddingUpdated).toBe(true);
    expect(okJson.meta?.embeddingWarning).toBeUndefined();
    expect(mocks.getAiUsageQuotaStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        actionType: "cv_review",
        operation: "cv_reembed",
        limit: 15,
        windowSeconds: 3600,
      }),
    );
    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        actionType: "cv_review",
        status: "success",
        metadataJson: expect.objectContaining({ operation: "cv_reembed", cvId: CV_ID }),
      }),
    );

    // When Gemini fails during re-embed, profile still saves with warning meta
    mocks.embedSingleText.mockRejectedValueOnce(new Error("503 Gemini busy"));
    const warnRes = await patchCvById(
      new Request(`http://localhost:3000/api/cv/${CV_ID}`, {
        method: "PATCH",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ targetRole: "Platform Engineer" }),
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(warnRes.status).toBe(200);
    const warnJson = (await warnRes.json()) as {
      meta?: { reembedAttempted?: boolean; embeddingUpdated?: boolean; embeddingWarning?: string };
    };
    expect(warnJson.meta?.reembedAttempted).toBe(true);
    expect(warnJson.meta?.embeddingUpdated).toBe(false);
    expect(warnJson.meta?.embeddingWarning).toBeTruthy();
  });

  it("POST /api/cv/analyze rejects oversized Content-Length (413), prototype MIME names (400), and sanitizes fileName", async () => {
    const oversizedReq = new Request("http://localhost:3000/api/cv/analyze", {
      method: "POST",
      headers: makeSameOriginHeaders({
        "content-length": String(4 * 1024 * 1024),
      }),
      body: "stub",
    });
    const oversizedRes = await postAnalyzeCv(oversizedReq);
    expect(oversizedRes.status).toBe(413);

    const protoMimeForm = new FormData();
    protoMimeForm.append("file", makePdfFile("%PDF-1.4\nhello", "cv.pdf", "constructor"));
    const protoRes = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: protoMimeForm,
      }),
    );
    expect(protoRes.status).toBe(400);

    const dirtyNameForm = new FormData();
    dirtyNameForm.append(
      "file",
      makePdfFile("%PDF-1.4\nhello", "../../evil\x00\nresume.pdf", "application/pdf"),
    );
    const okRes = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: dirtyNameForm,
      }),
    );
    expect(okRes.status).toBe(201);
    expect(mocks.saveAnalyzedCvProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        fileName: "evilresume.pdf",
      }),
    );
  });

  it("POST /api/cv/analyze enforces burst rate limit (429), daily attempt quota (429), and logs OCR unreadable errors", async () => {
    mocks.checkRateLimit.mockResolvedValueOnce({
      allowed: false,
      limit: 5,
      remaining: 0,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 45,
      headers: {
        "X-RateLimit-Limit": "5",
        "X-RateLimit-Remaining": "0",
        "Retry-After": "45",
      },
    });
    const burstForm = new FormData();
    burstForm.append("file", makePdfFile());
    const burstRes = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: burstForm,
      }),
    );
    expect(burstRes.status).toBe(429);

    mocks.getAiUsageQuotaStatus.mockImplementation(
      async ({ limit, includeStatuses }: { limit: number; includeStatuses?: string[] }) => ({
        used: includeStatuses?.includes("error") ? limit : 0,
        limit,
        remaining: includeStatuses?.includes("error") ? 0 : limit,
        resetAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    );
    const attemptForm = new FormData();
    attemptForm.append("file", makePdfFile());
    const attemptRes = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: attemptForm,
      }),
    );
    expect(attemptRes.status).toBe(429);

    mocks.getAiUsageQuotaStatus.mockImplementation(async ({ limit }: { limit: number }) => ({
      used: 0,
      limit,
      remaining: limit,
      resetAt: new Date(Date.now() + 86_400_000).toISOString(),
    }));
    mocks.extractTextFromPdfBuffer.mockRejectedValueOnce(
      new UnreadablePdfError("Buram", { ocrAttempted: true }),
    );
    const ocrErrForm = new FormData();
    ocrErrForm.append("file", makePdfFile());
    const ocrErrRes = await postAnalyzeCv(
      new Request("http://localhost:3000/api/cv/analyze", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: ocrErrForm,
      }),
    );
    expect(ocrErrRes.status).toBe(422);
    expect(mocks.recordAiUsageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        actionType: "cv_review",
        status: "error",
        metadataJson: expect.objectContaining({
          reason: "ocr_unreadable",
          ocrAttempted: true,
        }),
      }),
    );
  });

  it("PATCH /api/cv/[id] skips re-embedding when canonical text is unchanged and enforces rate limit & lock", async () => {
    const existingCv = makeLockedCvDto({ targetRole: "Frontend Engineer" });
    mocks.getCvProfileByIdForUser.mockResolvedValue(existingCv);
    mocks.updateCvParsedProfileForUser.mockResolvedValue(existingCv);

    const sameRoleRes = await patchCvById(
      new Request(`http://localhost:3000/api/cv/${CV_ID}`, {
        method: "PATCH",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ targetRole: "Frontend Engineer" }),
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(sameRoleRes.status).toBe(200);
    expect(mocks.embedSingleText).not.toHaveBeenCalled();

    mocks.checkRateLimit.mockResolvedValueOnce({
      allowed: false,
      limit: 10,
      remaining: 0,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 30,
      headers: { "X-RateLimit-Limit": "10", "X-RateLimit-Remaining": "0", "Retry-After": "30" },
    });
    const rateLimitedRes = await patchCvById(
      new Request(`http://localhost:3000/api/cv/${CV_ID}`, {
        method: "PATCH",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ targetRole: "Backend Engineer" }),
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(rateLimitedRes.status).toBe(429);

    mocks.acquireInFlightLock.mockResolvedValueOnce(null);
    const lockedRes = await patchCvById(
      new Request(`http://localhost:3000/api/cv/${CV_ID}`, {
        method: "PATCH",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ targetRole: "Backend Engineer" }),
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(lockedRes.status).toBe(409);
    expect(mocks.embedSingleText).not.toHaveBeenCalled();
  });

  it("GET /api/matches?refresh=1 enforces refresh rate limit (429) and in-flight lock (409)", async () => {
    mocks.getActiveCvProfileForUser.mockResolvedValue(makeUnlockedCvDto());
    mocks.listSavedMatchesForCv.mockResolvedValue([]);

    mocks.checkRateLimit
      .mockResolvedValueOnce({
        allowed: true,
        limit: 60,
        remaining: 59,
        resetAt: new Date(Date.now() + 60_000),
        retryAfterSeconds: 0,
        headers: { "X-RateLimit-Limit": "60", "X-RateLimit-Remaining": "59" },
      })
      .mockResolvedValueOnce({
        allowed: false,
        limit: 6,
        remaining: 0,
        resetAt: new Date(Date.now() + 60_000),
        retryAfterSeconds: 50,
        headers: { "X-RateLimit-Limit": "6", "X-RateLimit-Remaining": "0", "Retry-After": "50" },
      });

    const rlRes = await getMatches(
      new Request("http://localhost:3000/api/matches?refresh=1", { method: "GET" }),
    );
    expect(rlRes.status).toBe(429);

    mocks.acquireInFlightLock.mockResolvedValueOnce(null);
    const lockRes = await getMatches(
      new Request("http://localhost:3000/api/matches?refresh=1", { method: "GET" }),
    );
    expect(lockRes.status).toBe(409);
    expect(mocks.findTopVectorJobCandidatesForCv).not.toHaveBeenCalled();
  });

  it("POST /api/matches/[jobId]/deep-review enforces burst rate limit (429) and in-flight lock (409) against TOCTOU bypass", async () => {
    mocks.getActiveCvProfileForUser.mockResolvedValue(makeUnlockedCvDto());
    mocks.getJobMatchReviewForUser.mockResolvedValue(null);

    mocks.checkRateLimit.mockResolvedValueOnce({
      allowed: false,
      limit: 5,
      remaining: 0,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 40,
      headers: { "X-RateLimit-Limit": "5", "X-RateLimit-Remaining": "0", "Retry-After": "40" },
    });
    const rlRes = await postDeepReview(
      new Request(`http://localhost:3000/api/matches/${JOB_ID_1}/deep-review`, {
        method: "POST",
        headers: makeSameOriginHeaders(),
      }),
      { params: Promise.resolve({ jobId: JOB_ID_1 }) },
    );
    expect(rlRes.status).toBe(429);

    mocks.acquireInFlightLock.mockResolvedValueOnce(null);
    const lockRes = await postDeepReview(
      new Request(`http://localhost:3000/api/matches/${JOB_ID_1}/deep-review`, {
        method: "POST",
        headers: makeSameOriginHeaders(),
      }),
      { params: Promise.resolve({ jobId: JOB_ID_1 }) },
    );
    expect(lockRes.status).toBe(409);
    expect(mocks.generateDeepMatchAdvice).not.toHaveBeenCalled();
    expect(mocks.acquireInFlightLock).toHaveBeenCalledWith(`inflight:deep-match:${USER_ID}`, 65);
  });

  it("DELETE /api/account/cv-data removes >100 storage objects in batches of 100", async () => {
    const paths = Array.from({ length: 150 }, (_, idx) => `${USER_ID}/cv-${idx}.pdf`);
    mocks.listUserCvStoragePaths.mockResolvedValue(paths);
    mocks.storageRemove.mockImplementation(async (batch: string[]) => ({
      data: batch.map((name) => ({ name })),
      error: null,
    }));
    mocks.deleteAllUserCvData.mockResolvedValue({
      deletedCvCount: 150,
      deletedStoragePaths: paths,
    });

    const res = await deleteAccountCvData(
      new Request("http://localhost:3000/api/account/cv-data", {
        method: "DELETE",
        headers: makeSameOriginHeaders(),
      }),
    );
    const json = (await res.json()) as {
      data: { deletedCvCount: number; deletedStorageFilesCount: number };
    };

    expect(res.status).toBe(200);
    expect(json.data.deletedStorageFilesCount).toBe(150);
    expect(mocks.storageRemove).toHaveBeenCalledTimes(2);
    expect(mocks.storageRemove.mock.calls[0]?.[0]).toHaveLength(100);
    expect(mocks.storageRemove.mock.calls[1]?.[0]).toHaveLength(50);
    expect(mocks.acquireInFlightLock).toHaveBeenCalledWith(`inflight:cv:${USER_ID}`, 30);
    expect(mocks.releaseInFlightLock).toHaveBeenCalledWith(
      `inflight:cv:${USER_ID}`,
      "lock-token-1",
    );

    // Concurrent upload/delete lock returns 409 ANALYSIS_IN_PROGRESS
    mocks.acquireInFlightLock.mockResolvedValueOnce(null);
    const lockedRes = await deleteAccountCvData(
      new Request("http://localhost:3000/api/account/cv-data", {
        method: "DELETE",
        headers: makeSameOriginHeaders(),
      }),
    );
    expect(lockedRes.status).toBe(409);
  });

  it("GET /api/matches?refresh=1 applies saved user job preferences (city, workMode, clusters) over CV defaults", async () => {
    mocks.getActiveCvProfileForUser.mockResolvedValue(makeUnlockedCvDto());
    mocks.getUserJobPreferences.mockResolvedValue({
      preferredCity: "Bandung",
      preferredWorkMode: "remote",
      preferredClusters: ["uiux-design"],
      preferredRoles: ["Product Designer"],
      preferredEmploymentTypes: ["full_time"],
      preferredExperienceLevels: ["junior"],
      preferredSalaryMin: 7_000_000,
      preferSalaryDisclosed: false,
    });
    mocks.findTopVectorJobCandidatesForCv.mockResolvedValue({
      locked: false,
      cvFound: true,
      usedVectorSearch: true,
      candidates: [
        {
          id: JOB_ID_1,
          sourcePortal: "glints",
          sourceUrl: "https://glints.com/id/jobs/uiux-bandung",
          title: "Product Designer",
          companyName: "Studio Desain",
          companyLogoUrl: null,
          locationRaw: "Bandung",
          city: "Bandung",
          workMode: "remote",
          employmentType: "full_time",
          categoryCluster: "uiux-design",
          experienceLevel: "junior",
          salaryMin: 7_000_000,
          salaryMax: 10_000_000,
          salaryCurrency: "IDR",
          summaryShort: "Mendesain antarmuka produk web.",
          requiredSkills: ["React", "TypeScript"],
          preferredSkills: [],
          isFeatured: false,
          status: "active",
          postedAt: new Date("2026-12-01T00:00:00.000Z"),
          lastSeenAt: new Date("2026-12-01T00:00:00.000Z"),
          vectorDistance: 0.25,
        },
      ],
    });
    mocks.batchUpsertJobMatchReviews.mockResolvedValue([
      {
        id: "review-pref-1",
        jobId: JOB_ID_1,
      },
    ]);
    mocks.listSavedMatchesForCv.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const res = await getMatches(new Request("http://localhost:3000/api/matches?refresh=1"));

    expect(res.status).toBe(200);
    expect(mocks.getUserJobPreferences).toHaveBeenCalledWith(USER_ID);
    expect(mocks.computeJobMatchScore).toHaveBeenCalledWith(
      expect.objectContaining({
        cvCity: "Bandung",
        cvPreferredWorkMode: "remote",
        cvCluster: "uiux-design",
        cvClusters: ["uiux-design"],
        cvPreferredRoles: ["Product Designer"],
        cvPreferredEmploymentTypes: ["full_time"],
        cvPreferredExperienceLevels: ["junior"],
        jobTitle: "Product Designer",
        jobEmploymentType: "full_time",
      }),
    );
    expect(mocks.batchUpsertJobMatchReviews).toHaveBeenCalledTimes(1);
  });

  describe("GET /api/cv/[id]/file", () => {
    it("blocks unauthenticated/unverified callers, invalid UUIDs, rate limits, and cross-user paths", async () => {
      mocks.requireVerifiedUser.mockResolvedValueOnce({
        ok: false,
        response: apiError({
          code: "EMAIL_NOT_VERIFIED",
          status: 403,
          message: "Verifikasi email terlebih dahulu.",
        }),
      });
      const unverifiedRes = await getCvFile(
        new Request(`http://localhost:3000/api/cv/${CV_ID}/file`),
        { params: Promise.resolve({ id: CV_ID }) },
      );
      expect(unverifiedRes.status).toBe(403);
      expect(mocks.storageDownload).not.toHaveBeenCalled();

      const badIdRes = await getCvFile(
        new Request("http://localhost:3000/api/cv/not-a-uuid/file"),
        { params: Promise.resolve({ id: "not-a-uuid" }) },
      );
      expect(badIdRes.status).toBe(400);

      mocks.checkRateLimit.mockResolvedValueOnce({
        allowed: false,
        limit: 60,
        remaining: 0,
        resetAt: new Date(Date.now() + 60_000),
        retryAfterSeconds: 60,
        headers: {
          "X-RateLimit-Limit": "60",
          "X-RateLimit-Remaining": "0",
          "Retry-After": "60",
        },
      });
      const rlRes = await getCvFile(new Request(`http://localhost:3000/api/cv/${CV_ID}/file`), {
        params: Promise.resolve({ id: CV_ID }),
      });
      expect(rlRes.status).toBe(429);

      mocks.getCvStoragePathByIdForUser.mockResolvedValueOnce({
        id: CV_ID,
        storagePath: "99999999-9999-4999-8999-999999999999/other.pdf",
        fileName: "other.pdf",
      });
      const forbiddenRes = await getCvFile(
        new Request(`http://localhost:3000/api/cv/${CV_ID}/file`),
        { params: Promise.resolve({ id: CV_ID }) },
      );
      expect(forbiddenRes.status).toBe(403);
      expect(mocks.storageDownload).not.toHaveBeenCalled();
    });

    it("returns 404 when storagePath or storage object is missing, and streams PDF inline or as attachment", async () => {
      mocks.getCvStoragePathByIdForUser.mockResolvedValueOnce({
        id: CV_ID,
        storagePath: null,
        fileName: "old.pdf",
      });
      const missingMetaRes = await getCvFile(
        new Request(`http://localhost:3000/api/cv/${CV_ID}/file`),
        { params: Promise.resolve({ id: CV_ID }) },
      );
      expect(missingMetaRes.status).toBe(404);

      mocks.getCvStoragePathByIdForUser.mockResolvedValueOnce({
        id: CV_ID,
        storagePath: `${USER_ID}/cv-active.pdf`,
        fileName: "CV Budi 2026.pdf",
      });
      mocks.storageDownload.mockResolvedValueOnce({
        data: null,
        error: { message: "Object not found" },
      });
      const missingObjRes = await getCvFile(
        new Request(`http://localhost:3000/api/cv/${CV_ID}/file`),
        { params: Promise.resolve({ id: CV_ID }) },
      );
      expect(missingObjRes.status).toBe(404);

      const pdfBytes = new TextEncoder().encode("%PDF-1.7 sample pdf content");
      mocks.getCvStoragePathByIdForUser.mockResolvedValueOnce({
        id: CV_ID,
        storagePath: `${USER_ID}/cv-active.pdf`,
        fileName: "CV Budi 2026.pdf",
      });
      mocks.storageDownload.mockResolvedValueOnce({
        data: new Blob([pdfBytes], { type: "application/pdf" }),
        error: null,
      });

      const inlineRes = await getCvFile(new Request(`http://localhost:3000/api/cv/${CV_ID}/file`), {
        params: Promise.resolve({ id: CV_ID }),
      });
      expect(inlineRes.status).toBe(200);
      expect(inlineRes.headers.get("Content-Type")).toBe("application/pdf");
      expect(inlineRes.headers.get("Content-Disposition")).toContain("inline;");
      expect(inlineRes.headers.get("Content-Disposition")).toContain('filename="CV Budi 2026.pdf"');
      expect(inlineRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(inlineRes.headers.get("Cache-Control")).toBe("private, no-store");
      expect(new Uint8Array(await inlineRes.arrayBuffer())).toEqual(pdfBytes);

      mocks.getCvStoragePathByIdForUser.mockResolvedValueOnce({
        id: CV_ID,
        storagePath: `${USER_ID}/cv-active.pdf`,
        fileName: 'CV "Budi"\r\n.pdf',
      });
      mocks.storageDownload.mockResolvedValueOnce({
        data: new Blob([pdfBytes], { type: "application/pdf" }),
        error: null,
      });
      const downloadRes = await getCvFile(
        new Request(`http://localhost:3000/api/cv/${CV_ID}/file?download=1`),
        { params: Promise.resolve({ id: CV_ID }) },
      );
      expect(downloadRes.status).toBe(200);
      expect(downloadRes.headers.get("Content-Disposition")).toMatch(/^attachment; /);
      expect(downloadRes.headers.get("Content-Disposition")).not.toContain("\r");
      expect(downloadRes.headers.get("Content-Disposition")).not.toContain("\n");
    });
  });
});
