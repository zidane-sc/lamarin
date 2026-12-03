import type * as AiModule from "@lamarin/ai";
import type * as DbModule from "@lamarin/db";
import type {
  CvProfileClientDto,
  JobDetailDto,
  SavedApplicationRecordDto,
  TrackerApplicationDto,
} from "@lamarin/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, PATCH } from "@/app/api/applications/[id]/route";
import { GET, POST as POST_APPLICATION } from "@/app/api/applications/route";
import { POST as POST_COVER_LETTER } from "@/app/api/cover-letters/generate/route";
import type * as RateLimitModule from "@/lib/rate-limit";

const {
  getSupabaseUserMock,
  getUserProfileRoleMock,
  checkRateLimitMock,
  getJobDetailByIdMock,
  getActiveCvProfileForUserMock,
  getCvProfileByIdForUserMock,
  saveCoverLetterForUserMock,
  listSavedApplicationsForUserMock,
  upsertSavedApplicationMock,
  updateSavedApplicationForUserMock,
  deleteSavedApplicationForUserMock,
  analyzeCvWithGeminiMock,
  embedSingleTextMock,
  generateDeepMatchAdviceMock,
} = vi.hoisted(() => ({
  getSupabaseUserMock: vi.fn(),
  getUserProfileRoleMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  getJobDetailByIdMock: vi.fn(),
  getActiveCvProfileForUserMock: vi.fn(),
  getCvProfileByIdForUserMock: vi.fn(),
  saveCoverLetterForUserMock: vi.fn(),
  listSavedApplicationsForUserMock: vi.fn(),
  upsertSavedApplicationMock: vi.fn(),
  updateSavedApplicationForUserMock: vi.fn(),
  deleteSavedApplicationForUserMock: vi.fn(),
  analyzeCvWithGeminiMock: vi.fn(),
  embedSingleTextMock: vi.fn(),
  generateDeepMatchAdviceMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  hasSupabasePublicEnv: () => true,
  createServerSupabaseClient: async () => ({
    auth: {
      getUser: getSupabaseUserMock,
    },
  }),
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof RateLimitModule>();
  return {
    ...actual,
    checkRateLimit: checkRateLimitMock,
  };
});

vi.mock("@lamarin/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof AiModule>();
  return {
    ...actual,
    analyzeCvWithGemini: analyzeCvWithGeminiMock,
    embedSingleText: embedSingleTextMock,
    generateDeepMatchAdvice: generateDeepMatchAdviceMock,
  };
});

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    getUserProfileRole: getUserProfileRoleMock,
    getJobDetailById: getJobDetailByIdMock,
    getActiveCvProfileForUser: getActiveCvProfileForUserMock,
    getCvProfileByIdForUser: getCvProfileByIdForUserMock,
    saveCoverLetterForUser: saveCoverLetterForUserMock,
    listSavedApplicationsForUser: listSavedApplicationsForUserMock,
    upsertSavedApplication: upsertSavedApplicationMock,
    updateSavedApplicationForUser: updateSavedApplicationForUserMock,
    deleteSavedApplicationForUser: deleteSavedApplicationForUserMock,
  };
});

const USER_ID = "11111111-1111-4111-8111-111111111111";
const JOB_ID = "22222222-2222-4222-8222-222222222222";
const APP_ID = "33333333-3333-4333-8333-333333333333";
const CV_ID = "44444444-4444-4444-8444-444444444444";
const ALT_CV_ID = "66666666-6666-4666-8666-666666666666";

const ALLOWED_M5_RL = {
  allowed: true,
  hits: 1,
  limit: 60,
  remaining: 59,
  resetAt: new Date("2026-12-03T12:01:00.000Z"),
  retryAfterSeconds: 0,
  headers: {
    "X-RateLimit-Limit": "60",
    "X-RateLimit-Remaining": "59",
    "X-RateLimit-Reset": "1796299260",
  },
};

const BLOCKED_M5_RL = {
  allowed: false,
  hits: 61,
  limit: 60,
  remaining: 0,
  resetAt: new Date("2026-12-03T12:01:00.000Z"),
  retryAfterSeconds: 45,
  headers: {
    "X-RateLimit-Limit": "60",
    "X-RateLimit-Remaining": "0",
    "X-RateLimit-Reset": "1796299260",
    "Retry-After": "45",
  },
};

const SAMPLE_JOB: JobDetailDto = {
  id: JOB_ID,
  sourcePortal: "glints",
  externalId: "glints-job-1001",
  sourceUrl: "https://glints.com/id/opportunities/jobs/example",
  title: "Frontend Engineer Intern",
  companyName: "PT Teknologi Nusantara",
  companyLogoUrl: null,
  locationRaw: "Jakarta Selatan",
  city: "Jakarta",
  workMode: "hybrid",
  employmentType: "internship",
  categoryCluster: "software-it",
  experienceLevel: "intern",
  salaryMin: 4_000_000,
  salaryMax: 6_000_000,
  salaryCurrency: "IDR",
  descriptionRaw: "Deskripsi peran Frontend Engineer Intern.",
  summaryShort: "Membangun antarmuka aplikasi web modern bersama tim produk.",
  requiredSkills: ["TypeScript", "React", "Next.js"],
  preferredSkills: ["Tailwind CSS"],
  requirementsJson: {},
  isFeatured: false,
  status: "active",
  postedAt: new Date("2026-12-01T00:00:00.000Z"),
  lastSeenAt: new Date("2026-12-03T00:00:00.000Z"),
  scrapedAt: new Date("2026-12-03T00:00:00.000Z"),
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
  updatedAt: new Date("2026-12-03T00:00:00.000Z"),
  userContext: null,
};

const SAMPLE_CV: CvProfileClientDto = {
  id: CV_ID,
  label: "CV Frontend",
  fileName: "cv-nadia.pdf",
  fileSizeBytes: 120_000,
  sourceType: "pdf",
  targetRole: "Frontend Engineer",
  targetRoleSource: "user",
  isActive: true,
  isShareUnlocked: false,
  shareUnlockedAt: null,
  shareChannel: null,
  rawText: "Nadia Putri - Frontend Engineer React TypeScript Next.js",
  parsedProfile: {
    identity: {
      full_name: "Nadia Putri",
      email: "nadia@example.com",
      phone: "08123456789",
      location: "Jakarta",
    },
    headline: "Frontend Developer React & TypeScript",
    target_role_used: "Frontend Engineer",
    target_role_source: "user",
    primary_industry: "Technology",
    educations: [
      {
        institution: "Universitas Indonesia",
        degree_major: "S1 Ilmu Komputer",
        start_year: "2022",
        end_year: "2026",
        achievements: "IPK 3.85",
      },
    ],
    work_experiences: [
      {
        company: "Studio Digital",
        role: "Frontend Intern",
        industry: "Software",
        start_date: "2025-06",
        end_date: "2025-09",
        skills: ["React", "TypeScript"],
        description: "Mengembangkan komponen dashboard React dan mempercepat rendering tabel.",
      },
    ],
    skills: ["TypeScript", "React", "Next.js", "Tailwind CSS"],
    years_of_experience: 1,
    summary: "CV solid untuk posisi Frontend Engineer tingkat awal.",
  },
  overallScore: 84,
  readinessLabel: "Siap Melamar",
  generalReview: ["Pengalaman magang relevan dengan React dan TypeScript."],
  sectionScores: {
    profile_contact: 85,
    work_experience: 82,
    education_achievements: 86,
    skills_target_fit: 84,
  },
  profileContactSection: {
    score: 85,
    positives: ["Identitas lengkap dan kontak mudah dihubungi."],
    strengths: ["Identitas lengkap dan kontak mudah dihubungi."],
    improvements: [],
  },
  topPriorities: ["Sertakan tautan portofolio aplikasi web."],
  sections: null,
  rewrites: [],
  lockedSectionsSummary: null,
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
  updatedAt: new Date("2026-12-02T00:00:00.000Z"),
};

const SAMPLE_APPLICATION_RECORD: SavedApplicationRecordDto = {
  id: APP_ID,
  userId: USER_ID,
  jobId: JOB_ID,
  status: "saved",
  notes: "",
  appliedAt: null,
  createdAt: new Date("2026-12-02T10:00:00.000Z"),
  updatedAt: new Date("2026-12-02T10:00:00.000Z"),
};

const SAMPLE_APPLICATION: TrackerApplicationDto = {
  ...SAMPLE_APPLICATION_RECORD,
  jobTitle: SAMPLE_JOB.title,
  companyName: SAMPLE_JOB.companyName,
  companyLogoUrl: null,
  sourcePortal: SAMPLE_JOB.sourcePortal,
  sourceUrl: SAMPLE_JOB.sourceUrl,
  locationRaw: SAMPLE_JOB.locationRaw,
  city: SAMPLE_JOB.city,
  workMode: SAMPLE_JOB.workMode,
  employmentType: SAMPLE_JOB.employmentType,
  categoryCluster: SAMPLE_JOB.categoryCluster,
  jobStatus: "active",
  matchOverallScore: 86,
  hasCoverLetter: false,
};

function setVerifiedSession() {
  getSupabaseUserMock.mockResolvedValue({
    data: {
      user: {
        id: USER_ID,
        email: "nadia@example.com",
        email_confirmed_at: "2026-12-01T00:00:00.000Z",
        user_metadata: { full_name: "Nadia Putri" },
      },
    },
    error: null,
  });
  getUserProfileRoleMock.mockResolvedValue({ role: "user" });
}

function setUnverifiedSession() {
  getSupabaseUserMock.mockResolvedValue({
    data: {
      user: {
        id: USER_ID,
        email: "nadia@example.com",
        email_confirmed_at: null,
        user_metadata: { full_name: "Nadia Putri" },
      },
    },
    error: null,
  });
  getUserProfileRoleMock.mockResolvedValue({ role: "user" });
}

function setGuestSession() {
  getSupabaseUserMock.mockResolvedValue({
    data: { user: null },
    error: null,
  });
}

function buildJsonRequest(
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown,
  origin = "http://localhost:3000",
): Request {
  const headers: Record<string, string> = {
    host: "localhost:3000",
  };
  if (origin) {
    headers.origin = origin;
  }
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }

  return new Request(`http://localhost:3000${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function buildGetRequest(path: string): Request {
  return new Request(`http://localhost:3000${path}`, {
    method: "GET",
    headers: { host: "localhost:3000" },
  });
}

describe("M5 cover-letters & applications API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");

    setVerifiedSession();
    checkRateLimitMock.mockResolvedValue(ALLOWED_M5_RL);
    getJobDetailByIdMock.mockResolvedValue(SAMPLE_JOB);
    getActiveCvProfileForUserMock.mockResolvedValue(SAMPLE_CV);
    getCvProfileByIdForUserMock.mockResolvedValue({
      ...SAMPLE_CV,
      id: ALT_CV_ID,
      targetRole: "Product Engineer",
    });
    saveCoverLetterForUserMock.mockResolvedValue({
      id: "55555555-5555-4555-8555-555555555555",
      userId: USER_ID,
      jobId: JOB_ID,
      cvProfileId: CV_ID,
      tone: "semi-formal",
      language: "id",
      content: "Tersimpan",
      createdAt: new Date("2026-12-03T00:00:00.000Z"),
      updatedAt: new Date("2026-12-03T00:00:00.000Z"),
    });
    listSavedApplicationsForUserMock.mockResolvedValue({
      items: [SAMPLE_APPLICATION],
      nextCursor: "cursor-next-1",
      hasNextPage: true,
      statusCounts: {
        saved: 1,
        applied: 2,
        interview: 1,
        offer: 0,
        rejected: 0,
      },
      totalAll: 4,
    });
    upsertSavedApplicationMock.mockResolvedValue(SAMPLE_APPLICATION_RECORD);
    updateSavedApplicationForUserMock.mockResolvedValue({
      ...SAMPLE_APPLICATION_RECORD,
      status: "applied",
      notes: "Dikirim via portal Glints",
      appliedAt: new Date("2026-12-03T01:00:00.000Z"),
    });
    deleteSavedApplicationForUserMock.mockResolvedValue({ id: APP_ID });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("POST /api/cover-letters/generate", () => {
    it("returns 401 UNAUTHENTICATED when no user session exists", async () => {
      setGuestSession();

      const res = await POST_COVER_LETTER(
        buildJsonRequest("/api/cover-letters/generate", "POST", {
          jobId: JOB_ID,
          language: "id",
          tone: "semi-formal",
        }),
      );
      const json = (await res.json()) as { error: { code: string } };

      expect(res.status).toBe(401);
      expect(json.error.code).toBe("UNAUTHENTICATED");
      expect(getJobDetailByIdMock).not.toHaveBeenCalled();
    });

    it("returns 403 EMAIL_NOT_VERIFIED when user email is not confirmed", async () => {
      setUnverifiedSession();

      const res = await POST_COVER_LETTER(
        buildJsonRequest("/api/cover-letters/generate", "POST", {
          jobId: JOB_ID,
          language: "id",
          tone: "semi-formal",
        }),
      );
      const json = (await res.json()) as { error: { code: string } };

      expect(res.status).toBe(403);
      expect(json.error.code).toBe("EMAIL_NOT_VERIFIED");
      expect(getJobDetailByIdMock).not.toHaveBeenCalled();
    });

    it("returns 403 INVALID_ORIGIN when Origin header does not match trusted app origin", async () => {
      const res = await POST_COVER_LETTER(
        buildJsonRequest(
          "/api/cover-letters/generate",
          "POST",
          {
            jobId: JOB_ID,
            language: "id",
            tone: "semi-formal",
          },
          "https://evil.example.com",
        ),
      );
      const json = (await res.json()) as { error: { code: string } };

      expect(res.status).toBe(403);
      expect(json.error.code).toBe("INVALID_ORIGIN");
      expect(getSupabaseUserMock).not.toHaveBeenCalled();
    });

    it("returns 400 VALIDATION_ERROR for invalid tone or language", async () => {
      const invalidToneRes = await POST_COVER_LETTER(
        buildJsonRequest("/api/cover-letters/generate", "POST", {
          jobId: JOB_ID,
          language: "id",
          tone: "casual",
        }),
      );
      const invalidToneJson = (await invalidToneRes.json()) as { error: { code: string } };
      expect(invalidToneRes.status).toBe(400);
      expect(invalidToneJson.error.code).toBe("VALIDATION_ERROR");

      const invalidLangRes = await POST_COVER_LETTER(
        buildJsonRequest("/api/cover-letters/generate", "POST", {
          jobId: JOB_ID,
          language: "jp",
          tone: "formal",
        }),
      );
      const invalidLangJson = (await invalidLangRes.json()) as { error: { code: string } };
      expect(invalidLangRes.status).toBe(400);
      expect(invalidLangJson.error.code).toBe("VALIDATION_ERROR");
      expect(getJobDetailByIdMock).not.toHaveBeenCalled();
    });

    it("generates deterministic Smart Template across tones, languages, and variants with 0 LLM calls", async () => {
      const languages = ["id", "en"] as const;
      const tones = ["semi-formal", "formal", "startup"] as const;

      for (const language of languages) {
        for (const tone of tones) {
          for (const variantIndex of [0, 1, 2]) {
            const res = await POST_COVER_LETTER(
              buildJsonRequest("/api/cover-letters/generate", "POST", {
                jobId: JOB_ID,
                language,
                tone,
                variantIndex,
                save: false,
              }),
            );
            const json = (await res.json()) as {
              data: {
                content: string;
                variantIndex: number;
                totalVariants: number;
                usedSkills: string[];
                language: string;
                tone: string;
                savedId: string | null;
              };
            };

            expect(res.status).toBe(200);
            expect(json.data.language).toBe(language);
            expect(json.data.tone).toBe(tone);
            expect(json.data.variantIndex).toBe(variantIndex);
            expect(json.data.totalVariants).toBe(3);
            expect(json.data.savedId).toBeNull();
            expect(json.data.content).toContain("PT Teknologi Nusantara");
            expect(json.data.content).toContain("Frontend Engineer Intern");
            expect(json.data.usedSkills).toEqual(["TypeScript", "React", "Next.js"]);
          }
        }
      }

      expect(saveCoverLetterForUserMock).not.toHaveBeenCalled();
      expect(analyzeCvWithGeminiMock).not.toHaveBeenCalled();
      expect(embedSingleTextMock).not.toHaveBeenCalled();
      expect(generateDeepMatchAdviceMock).not.toHaveBeenCalled();
    });

    it("persists generated draft when save is true", async () => {
      const res = await POST_COVER_LETTER(
        buildJsonRequest("/api/cover-letters/generate", "POST", {
          jobId: JOB_ID,
          language: "en",
          tone: "formal",
          variantIndex: 1,
          save: true,
        }),
      );
      const json = (await res.json()) as {
        data: { savedId: string | null; content: string; variantIndex: number };
      };

      expect(res.status).toBe(200);
      expect(json.data.savedId).toBe("55555555-5555-4555-8555-555555555555");
      expect(json.data.variantIndex).toBe(1);
      expect(saveCoverLetterForUserMock).toHaveBeenCalledTimes(1);
      expect(saveCoverLetterForUserMock).toHaveBeenCalledWith({
        userId: USER_ID,
        jobId: JOB_ID,
        cvProfileId: CV_ID,
        tone: "formal",
        language: "en",
        content: json.data.content,
      });
      expect(analyzeCvWithGeminiMock).not.toHaveBeenCalled();
      expect(embedSingleTextMock).not.toHaveBeenCalled();
      expect(generateDeepMatchAdviceMock).not.toHaveBeenCalled();
    });

    it("supports explicit cvProfileId ownership lookup and returns 404 when unowned/missing", async () => {
      const okRes = await POST_COVER_LETTER(
        buildJsonRequest("/api/cover-letters/generate", "POST", {
          jobId: JOB_ID,
          cvProfileId: ALT_CV_ID,
          language: "id",
          tone: "semi-formal",
          save: true,
        }),
      );
      expect(okRes.status).toBe(200);
      expect(getCvProfileByIdForUserMock).toHaveBeenCalledWith(USER_ID, ALT_CV_ID);
      expect(getActiveCvProfileForUserMock).not.toHaveBeenCalled();
      expect(saveCoverLetterForUserMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: USER_ID,
          jobId: JOB_ID,
          cvProfileId: ALT_CV_ID,
        }),
      );

      getCvProfileByIdForUserMock.mockResolvedValueOnce(null);
      const missingRes = await POST_COVER_LETTER(
        buildJsonRequest("/api/cover-letters/generate", "POST", {
          jobId: JOB_ID,
          cvProfileId: ALT_CV_ID,
          language: "id",
          tone: "semi-formal",
        }),
      );
      const missingJson = (await missingRes.json()) as { error: { code: string } };
      expect(missingRes.status).toBe(404);
      expect(missingJson.error.code).toBe("NOT_FOUND");
    });

    it("returns 404 NOT_FOUND when job is missing and 429 RATE_LIMITED when throttled", async () => {
      getJobDetailByIdMock.mockResolvedValueOnce(null);
      const missingJobRes = await POST_COVER_LETTER(
        buildJsonRequest("/api/cover-letters/generate", "POST", {
          jobId: JOB_ID,
          language: "id",
          tone: "semi-formal",
        }),
      );
      expect(missingJobRes.status).toBe(404);

      checkRateLimitMock.mockResolvedValueOnce(BLOCKED_M5_RL);
      const rlRes = await POST_COVER_LETTER(
        buildJsonRequest("/api/cover-letters/generate", "POST", {
          jobId: JOB_ID,
          language: "id",
          tone: "semi-formal",
        }),
      );
      const rlJson = (await rlRes.json()) as { error: { code: string } };
      expect(rlRes.status).toBe(429);
      expect(rlJson.error.code).toBe("RATE_LIMITED");
      expect(rlRes.headers.get("Retry-After")).toBe("45");
    });
  });

  describe("GET & POST /api/applications", () => {
    it("returns 403 EMAIL_NOT_VERIFIED for unverified users on GET and POST", async () => {
      setUnverifiedSession();

      const getRes = await GET(buildGetRequest("/api/applications"));
      const getJson = (await getRes.json()) as { error: { code: string } };
      expect(getRes.status).toBe(403);
      expect(getJson.error.code).toBe("EMAIL_NOT_VERIFIED");

      const postRes = await POST_APPLICATION(
        buildJsonRequest("/api/applications", "POST", {
          jobId: JOB_ID,
          status: "saved",
        }),
      );
      const postJson = (await postRes.json()) as { error: { code: string } };
      expect(postRes.status).toBe(403);
      expect(postJson.error.code).toBe("EMAIL_NOT_VERIFIED");
    });

    it("calls listSavedApplicationsForUser once on GET and returns items with nextCursor", async () => {
      const res = await GET(buildGetRequest("/api/applications?status=saved&limit=25"));
      const json = (await res.json()) as {
        data: Array<{ id: string; jobId: string; status: string }>;
        meta: { nextCursor: string | null; hasNextPage: boolean };
      };

      expect(res.status).toBe(200);
      expect(listSavedApplicationsForUserMock).toHaveBeenCalledTimes(1);
      expect(listSavedApplicationsForUserMock).toHaveBeenCalledWith({
        userId: USER_ID,
        status: "saved",
        cursor: undefined,
        limit: 25,
      });
      expect(json.data).toHaveLength(1);
      expect(json.data[0]?.id).toBe(APP_ID);
      expect(json.meta.nextCursor).toBe("cursor-next-1");
      expect(json.meta.hasNextPage).toBe(true);
    });

    it("saves job on valid POST with 201 and rejects invalid jobId with 400", async () => {
      const badRes = await POST_APPLICATION(
        buildJsonRequest("/api/applications", "POST", {
          jobId: "not-a-uuid",
          status: "saved",
        }),
      );
      const badJson = (await badRes.json()) as { error: { code: string } };
      expect(badRes.status).toBe(400);
      expect(badJson.error.code).toBe("VALIDATION_ERROR");
      expect(upsertSavedApplicationMock).not.toHaveBeenCalled();

      const okRes = await POST_APPLICATION(
        buildJsonRequest("/api/applications", "POST", {
          jobId: JOB_ID,
          status: "saved",
          notes: "Menarik untuk dilamar minggu ini",
        }),
      );
      const okJson = (await okRes.json()) as {
        data: { id: string; jobId: string; status: string };
      };

      expect(okRes.status).toBe(201);
      expect(upsertSavedApplicationMock).toHaveBeenCalledTimes(1);
      expect(upsertSavedApplicationMock).toHaveBeenCalledWith({
        userId: USER_ID,
        jobId: JOB_ID,
        status: "saved",
        notes: "Menarik untuk dilamar minggu ini",
      });
      expect(okJson.data.id).toBe(APP_ID);
    });
  });

  describe("PATCH & DELETE /api/applications/[id]", () => {
    it("returns 400 VALIDATION_ERROR when PATCH body is empty", async () => {
      const res = await PATCH(buildJsonRequest(`/api/applications/${APP_ID}`, "PATCH", {}), {
        params: Promise.resolve({ id: APP_ID }),
      });
      const json = (await res.json()) as { error: { code: string } };

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("VALIDATION_ERROR");
      expect(updateSavedApplicationForUserMock).not.toHaveBeenCalled();
    });

    it("returns 404 NOT_FOUND when PATCH or DELETE targets non-owned/missing application", async () => {
      updateSavedApplicationForUserMock.mockResolvedValueOnce(null);
      deleteSavedApplicationForUserMock.mockResolvedValueOnce(null);

      const patchRes = await PATCH(
        buildJsonRequest(`/api/applications/${APP_ID}`, "PATCH", {
          status: "interview",
        }),
        { params: Promise.resolve({ id: APP_ID }) },
      );
      const patchJson = (await patchRes.json()) as { error: { code: string } };
      expect(patchRes.status).toBe(404);
      expect(patchJson.error.code).toBe("NOT_FOUND");

      const deleteRes = await DELETE(buildJsonRequest(`/api/applications/${APP_ID}`, "DELETE"), {
        params: Promise.resolve({ id: APP_ID }),
      });
      const deleteJson = (await deleteRes.json()) as { error: { code: string } };
      expect(deleteRes.status).toBe(404);
      expect(deleteJson.error.code).toBe("NOT_FOUND");
    });

    it("updates status and notes with 200 and deletes application with 200", async () => {
      const patchRes = await PATCH(
        buildJsonRequest(`/api/applications/${APP_ID}`, "PATCH", {
          status: "applied",
          notes: "Dikirim via portal Glints",
        }),
        { params: Promise.resolve({ id: APP_ID }) },
      );
      const patchJson = (await patchRes.json()) as {
        data: { id: string; status: string; notes: string };
      };

      expect(patchRes.status).toBe(200);
      expect(updateSavedApplicationForUserMock).toHaveBeenCalledWith({
        userId: USER_ID,
        applicationId: APP_ID,
        status: "applied",
        notes: "Dikirim via portal Glints",
      });
      expect(patchJson.data.status).toBe("applied");
      expect(patchJson.data.notes).toBe("Dikirim via portal Glints");

      const deleteRes = await DELETE(buildJsonRequest(`/api/applications/${APP_ID}`, "DELETE"), {
        params: Promise.resolve({ id: APP_ID }),
      });
      const deleteJson = (await deleteRes.json()) as { data: { deleted: boolean } };

      expect(deleteRes.status).toBe(200);
      expect(deleteSavedApplicationForUserMock).toHaveBeenCalledWith({
        userId: USER_ID,
        applicationId: APP_ID,
      });
      expect(deleteJson.data.deleted).toBe(true);
    });
  });
});
