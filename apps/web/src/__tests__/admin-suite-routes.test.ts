import type * as AiModule from "@lamarin/ai";
import type * as DbModule from "@lamarin/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GET as getAdminAiConfigs,
  PATCH as patchAdminAiConfig,
} from "@/app/api/admin/ai-usage/configs/route";
import {
  DELETE as deleteAdminAiCvReview,
  GET as getAdminAiCvReviewDetail,
  PATCH as patchAdminAiCvReview,
} from "@/app/api/admin/ai-usage/cv-reviews/[id]/route";
import { GET as getAdminAiCvReviews } from "@/app/api/admin/ai-usage/cv-reviews/route";
import {
  GET as getAdminDeepReviewDetail,
  DELETE as resetSingleAdminDeepReview,
} from "@/app/api/admin/ai-usage/deep-reviews/[id]/route";
import {
  POST as bulkResetAdminDeepReviews,
  GET as getAdminDeepReviews,
} from "@/app/api/admin/ai-usage/deep-reviews/route";
import { GET as getAdminAiLogs } from "@/app/api/admin/ai-usage/logs/route";
import {
  DELETE as deleteAdminSearchCacheEntry,
  GET as getAdminSearchCache,
  POST as maintainAdminSearchCache,
} from "@/app/api/admin/ai-usage/search-cache/route";
import { POST as runAdminSearchPlayground } from "@/app/api/admin/ai-usage/search-playground/route";
import { GET as getAdminAnalytics } from "@/app/api/admin/analytics/route";
import { GET as getAdminAuditLogs } from "@/app/api/admin/audit-logs/route";
import { POST as syncAdminCreditOrder } from "@/app/api/admin/credits/orders/[orderId]/sync/route";
import { GET as getAdminCreditOrders } from "@/app/api/admin/credits/orders/route";
import { GET as getAdminCreditReferrals } from "@/app/api/admin/credits/referrals/route";
import { GET as getAdminCreditTransactions } from "@/app/api/admin/credits/transactions/route";
import { DELETE as deleteAdminFeedback } from "@/app/api/admin/feedback/[id]/route";
import { POST as reembedSingleJob } from "@/app/api/admin/jobs/[id]/reembed/route";
import {
  DELETE as deleteAdminJob,
  GET as getAdminJobDetail,
  PATCH as patchAdminJob,
} from "@/app/api/admin/jobs/[id]/route";
import { POST as bulkAdminJobs } from "@/app/api/admin/jobs/bulk/route";
import { POST as reembedMissingJobs } from "@/app/api/admin/jobs/reembed-missing/route";
import { POST as createAdminJob, GET as getAdminJobs } from "@/app/api/admin/jobs/route";
import { POST as moderateUserAuth } from "@/app/api/admin/users/[id]/auth/route";
import { POST as adjustUserCredits } from "@/app/api/admin/users/[id]/credits/route";
import { PATCH as updateUserRole } from "@/app/api/admin/users/[id]/role/route";
import { GET as getAdminUserDetail } from "@/app/api/admin/users/[id]/route";
import { GET as getAdminUsers } from "@/app/api/admin/users/route";
import {
  formatAdminJobCsvRow,
  formatAdminOrderCsvRow,
  formatAdminUserCsvRow,
} from "@/lib/admin/csv";
import type * as RateLimitModule from "@/lib/rate-limit";

const {
  getSupabaseUserMock,
  getUserProfileRoleMock,
  checkRateLimitMock,
  revalidateTagMock,
  embedSingleTextMock,
  embedTextsMock,
  getAdminAnalyticsDashboardMock,
  listAdminJobsFullMock,
  getAdminJobDetailByIdMock,
  createAdminManualJobMock,
  updateAdminJobFullMock,
  deleteAdminJobByIdMock,
  bulkUpdateAdminJobsMock,
  bulkDeleteAdminJobsMock,
  updateAdminJobEmbeddingMock,
  updateAdminJobEmbeddingsBatchMock,
  listAdminJobsMissingEmbeddingMock,
  listAdminUsersMock,
  getAdminUserDetailMock,
  adjustUserCreditsByAdminMock,
  updateUserRoleByAdminMock,
  getAdminUserAuthTargetMock,
  syncUserEmailVerifiedByAdminMock,
  revokeUserAuthSessionsByAdminMock,
  listAdminCreditOrdersMock,
  getAdminCreditOrderByOrderIdMock,
  settleCreditOrderFromMidtransMock,
  getMidtransServerKeyMock,
  fetchMidtransTransactionStatusMock,
  listAdminCreditTransactionsMock,
  listAdminCreditReferralsMock,
  deleteAdminFeedbackByIdMock,
  listAdminAuditLogsMock,
  recordAdminAuditLogMock,
  listAiFeatureConfigsMock,
  updateAiFeatureConfigMock,
  listAdminCvReviewsMock,
  getAdminCvReviewDetailMock,
  unlockAdminCvShareMock,
  getAdminCvForReembedMock,
  updateAdminCvEmbeddingMock,
  deleteAdminCvProfileMock,
  listAdminDeepMatchReviewsMock,
  getAdminDeepMatchDetailMock,
  resetAdminDeepMatchAdviceMock,
  listAdminQueryEmbeddingCacheMock,
  deleteAdminQueryCacheEntryMock,
  purgeAdminQueryCacheMock,
  cleanupOldGeminiKeyEventsMock,
  cleanupOldAiUsageLogsMock,
  listAdminAiUsageLogsMock,
  parseNaturalLanguageQueryMock,
  embedSearchQueryWithCacheMock,
  checkDbHealthMock,
  hybridSearchJobsMock,
  supabaseAdminUpdateUserByIdMock,
  supabaseAdminGetUserByIdMock,
  supabaseStorageRemoveMock,
} = vi.hoisted(() => ({
  getSupabaseUserMock: vi.fn(),
  getUserProfileRoleMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  revalidateTagMock: vi.fn(),
  embedSingleTextMock: vi.fn(),
  embedTextsMock: vi.fn(),
  getAdminAnalyticsDashboardMock: vi.fn(),
  listAdminJobsFullMock: vi.fn(),
  getAdminJobDetailByIdMock: vi.fn(),
  createAdminManualJobMock: vi.fn(),
  updateAdminJobFullMock: vi.fn(),
  deleteAdminJobByIdMock: vi.fn(),
  bulkUpdateAdminJobsMock: vi.fn(),
  bulkDeleteAdminJobsMock: vi.fn(),
  updateAdminJobEmbeddingMock: vi.fn(),
  updateAdminJobEmbeddingsBatchMock: vi.fn(),
  listAdminJobsMissingEmbeddingMock: vi.fn(),
  listAdminUsersMock: vi.fn(),
  getAdminUserDetailMock: vi.fn(),
  adjustUserCreditsByAdminMock: vi.fn(),
  updateUserRoleByAdminMock: vi.fn(),
  getAdminUserAuthTargetMock: vi.fn(),
  syncUserEmailVerifiedByAdminMock: vi.fn(),
  revokeUserAuthSessionsByAdminMock: vi.fn(),
  listAdminCreditOrdersMock: vi.fn(),
  getAdminCreditOrderByOrderIdMock: vi.fn(),
  settleCreditOrderFromMidtransMock: vi.fn(),
  getMidtransServerKeyMock: vi.fn(),
  fetchMidtransTransactionStatusMock: vi.fn(),
  listAdminCreditTransactionsMock: vi.fn(),
  listAdminCreditReferralsMock: vi.fn(),
  deleteAdminFeedbackByIdMock: vi.fn(),
  listAdminAuditLogsMock: vi.fn(),
  recordAdminAuditLogMock: vi.fn(),
  listAiFeatureConfigsMock: vi.fn(),
  updateAiFeatureConfigMock: vi.fn(),
  listAdminCvReviewsMock: vi.fn(),
  getAdminCvReviewDetailMock: vi.fn(),
  unlockAdminCvShareMock: vi.fn(),
  getAdminCvForReembedMock: vi.fn(),
  updateAdminCvEmbeddingMock: vi.fn(),
  deleteAdminCvProfileMock: vi.fn(),
  listAdminDeepMatchReviewsMock: vi.fn(),
  getAdminDeepMatchDetailMock: vi.fn(),
  resetAdminDeepMatchAdviceMock: vi.fn(),
  listAdminQueryEmbeddingCacheMock: vi.fn(),
  deleteAdminQueryCacheEntryMock: vi.fn(),
  purgeAdminQueryCacheMock: vi.fn(),
  cleanupOldGeminiKeyEventsMock: vi.fn(),
  cleanupOldAiUsageLogsMock: vi.fn(),
  listAdminAiUsageLogsMock: vi.fn(),
  parseNaturalLanguageQueryMock: vi.fn(),
  embedSearchQueryWithCacheMock: vi.fn(),
  checkDbHealthMock: vi.fn(),
  hybridSearchJobsMock: vi.fn(),
  supabaseAdminUpdateUserByIdMock: vi.fn(),
  supabaseAdminGetUserByIdMock: vi.fn(),
  supabaseStorageRemoveMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: revalidateTagMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  hasSupabasePublicEnv: () => true,
  createServerSupabaseClient: async () => ({
    auth: {
      getUser: getSupabaseUserMock,
    },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    auth: {
      admin: {
        getUserById: supabaseAdminGetUserByIdMock,
        updateUserById: supabaseAdminUpdateUserByIdMock,
      },
    },
    storage: {
      from: () => ({
        remove: supabaseStorageRemoveMock,
      }),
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
    embedSingleText: embedSingleTextMock,
    embedTexts: embedTextsMock,
    parseNaturalLanguageQuery: parseNaturalLanguageQueryMock,
    embedSearchQueryWithCache: embedSearchQueryWithCacheMock,
  };
});

vi.mock("@/lib/payments/midtrans", () => ({
  getMidtransServerKey: getMidtransServerKeyMock,
  fetchMidtransTransactionStatus: fetchMidtransTransactionStatusMock,
}));

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    getUserProfileRole: getUserProfileRoleMock,
    getAdminAnalyticsDashboard: getAdminAnalyticsDashboardMock,
    listAdminJobsFull: listAdminJobsFullMock,
    getAdminJobDetailById: getAdminJobDetailByIdMock,
    createAdminManualJob: createAdminManualJobMock,
    updateAdminJobFull: updateAdminJobFullMock,
    deleteAdminJobById: deleteAdminJobByIdMock,
    bulkUpdateAdminJobs: bulkUpdateAdminJobsMock,
    bulkDeleteAdminJobs: bulkDeleteAdminJobsMock,
    updateAdminJobEmbedding: updateAdminJobEmbeddingMock,
    updateAdminJobEmbeddingsBatch: updateAdminJobEmbeddingsBatchMock,
    listAdminJobsMissingEmbedding: listAdminJobsMissingEmbeddingMock,
    listAdminUsers: listAdminUsersMock,
    getAdminUserDetail: getAdminUserDetailMock,
    adjustUserCreditsByAdmin: adjustUserCreditsByAdminMock,
    updateUserRoleByAdmin: updateUserRoleByAdminMock,
    getAdminUserAuthTarget: getAdminUserAuthTargetMock,
    syncUserEmailVerifiedByAdmin: syncUserEmailVerifiedByAdminMock,
    revokeUserAuthSessionsByAdmin: revokeUserAuthSessionsByAdminMock,
    listAdminCreditOrders: listAdminCreditOrdersMock,
    getAdminCreditOrderByOrderId: getAdminCreditOrderByOrderIdMock,
    settleCreditOrderFromMidtrans: settleCreditOrderFromMidtransMock,
    listAdminCreditTransactions: listAdminCreditTransactionsMock,
    listAdminCreditReferrals: listAdminCreditReferralsMock,
    deleteAdminFeedbackById: deleteAdminFeedbackByIdMock,
    listAdminAuditLogs: listAdminAuditLogsMock,
    recordAdminAuditLog: recordAdminAuditLogMock,
    listAiFeatureConfigs: listAiFeatureConfigsMock,
    updateAiFeatureConfig: updateAiFeatureConfigMock,
    listAdminCvReviews: listAdminCvReviewsMock,
    getAdminCvReviewDetail: getAdminCvReviewDetailMock,
    unlockAdminCvShare: unlockAdminCvShareMock,
    getAdminCvForReembed: getAdminCvForReembedMock,
    updateAdminCvEmbedding: updateAdminCvEmbeddingMock,
    deleteAdminCvProfile: deleteAdminCvProfileMock,
    listAdminDeepMatchReviews: listAdminDeepMatchReviewsMock,
    getAdminDeepMatchDetail: getAdminDeepMatchDetailMock,
    resetAdminDeepMatchAdvice: resetAdminDeepMatchAdviceMock,
    listAdminQueryEmbeddingCache: listAdminQueryEmbeddingCacheMock,
    deleteAdminQueryCacheEntry: deleteAdminQueryCacheEntryMock,
    purgeAdminQueryCache: purgeAdminQueryCacheMock,
    cleanupOldGeminiKeyEvents: cleanupOldGeminiKeyEventsMock,
    cleanupOldAiUsageLogs: cleanupOldAiUsageLogsMock,
    listAdminAiUsageLogs: listAdminAiUsageLogsMock,
    checkDbHealth: checkDbHealthMock,
    hybridSearchJobs: hybridSearchJobsMock,
  };
});

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID = "33333333-3333-4333-8333-333333333333";
const FEEDBACK_ID = "44444444-4444-4444-8444-444444444444";
const CV_ID = "55555555-5555-4555-8555-555555555555";
const REVIEW_ID = "66666666-6666-4666-8666-666666666666";

const ALLOWED_RL = {
  allowed: true,
  hits: 1,
  limit: 60,
  remaining: 59,
  resetAt: new Date("2026-12-08T12:00:00.000Z"),
  retryAfterSeconds: 0,
  headers: {
    "X-RateLimit-Limit": "60",
    "X-RateLimit-Remaining": "59",
    "X-RateLimit-Reset": "1796731200",
  },
};

function mockAdminAuth(role: "admin" | "user" = "admin", userId = ADMIN_ID) {
  getSupabaseUserMock.mockResolvedValue({
    data: {
      user: {
        id: userId,
        email: role === "admin" ? "admin@lamarin.id" : "user@lamarin.id",
        email_confirmed_at: "2026-12-01T00:00:00.000Z",
        user_metadata: { full_name: "Admin Tester" },
      },
    },
    error: null,
  });
  getUserProfileRoleMock.mockResolvedValue({
    id: userId,
    role,
  });
}

function sameOriginReq(
  url: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Request {
  const headers = new Headers({
    host: "localhost:3000",
    origin: "http://localhost:3000",
    ...init.headers,
  });
  if (init.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new Request(url, {
    method: init.method ?? "GET",
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

const SAMPLE_JOB_MANAGE: DbModule.AdminJobManageItemDto = {
  id: JOB_ID,
  sourcePortal: "manual",
  externalId: "manual-1",
  sourceUrl: "manual://lamarin/manual-1",
  title: "=Backend Intern",
  companyName: "PT Karya",
  companyLogoUrl: null,
  locationRaw: "Jakarta",
  city: "Jakarta",
  workMode: "remote",
  employmentType: "internship",
  categoryCluster: "software-it",
  experienceLevel: "fresh_grad",
  salaryMin: 4_000_000,
  salaryMax: 6_000_000,
  salaryCurrency: "IDR",
  summaryShort: "Ringkasan",
  requiredSkills: ["Golang"],
  preferredSkills: [],
  isFeatured: true,
  status: "active",
  hasEmbedding: true,
  embeddingModel: "gemini-embedding-001:768:v1",
  savedCount: 3,
  matchCount: 5,
  postedAt: new Date("2026-12-08T01:00:00.000Z"),
  lastSeenAt: new Date("2026-12-08T01:00:00.000Z"),
  scrapedAt: new Date("2026-12-08T01:00:00.000Z"),
  createdAt: new Date("2026-12-08T01:00:00.000Z"),
  updatedAt: new Date("2026-12-08T01:00:00.000Z"),
};

describe("Admin Suite API Routes & Extended CSV Export Guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    mockAdminAuth("admin", ADMIN_ID);
    checkRateLimitMock.mockResolvedValue(ALLOWED_RL);
    recordAdminAuditLogMock.mockResolvedValue("audit-id");
    embedSingleTextMock.mockResolvedValue(Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0)));
    embedTextsMock.mockResolvedValue([Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0))]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("neutralizes formula-injection payloads in Jobs, Users, and Orders CSV rows", () => {
    expect(formatAdminJobCsvRow(SAMPLE_JOB_MANAGE)).toContain("'=Backend Intern");

    const userRow = formatAdminUserCsvRow({
      id: USER_ID,
      email: "user@kampus.ac.id",
      fullName: "+cmd()",
      avatarUrl: null,
      emailVerifiedAt: null,
      role: "user",
      preferredCity: "@Jakarta",
      preferredWorkMode: "remote",
      creditBalance: 20,
      lifetimeEarned: 20,
      lifetimeSpent: 0,
      referralCode: "@SUM(1,2)",
      cvCount: 0,
      activeCvScore: null,
      savedAppsCount: 0,
      coverLettersCount: 0,
      aiCalls30d: 0,
      paidOrdersCount: 0,
      totalSpentIdr: 0,
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    });
    expect(userRow).toContain("'+cmd()");
    expect(userRow).toContain('"\'@SUM(1,2)"');

    const orderRow = formatAdminOrderCsvRow({
      id: "ord-uuid",
      orderId: "LMR-ORD-1",
      userId: USER_ID,
      userEmail: "user@kampus.ac.id",
      userFullName: "=SUM(1,2)",
      packageKey: "starter",
      packageName: "Paket Starter",
      creditsAmount: 30,
      grossAmountIdr: 15_000,
      status: "paid",
      paymentType: "qris",
      midtransTransactionId: "mt-1",
      paidAt: new Date("2026-12-08T01:00:00.000Z"),
      createdAt: new Date("2026-12-08T00:55:00.000Z"),
    });
    expect(orderRow).toContain("'=SUM(1,2)");
  });

  it("GET /api/admin/analytics validates days (7|30) and returns analytics", async () => {
    const badRes = await getAdminAnalytics(
      sameOriginReq("http://localhost:3000/api/admin/analytics?days=99"),
    );
    expect(badRes.status).toBe(400);

    getAdminAnalyticsDashboardMock.mockResolvedValue({ rangeDays: 7, generatedAt: "2026-12-08" });
    const okRes = await getAdminAnalytics(
      sameOriginReq("http://localhost:3000/api/admin/analytics?days=7"),
    );
    expect(okRes.status).toBe(200);
    expect(getAdminAnalyticsDashboardMock).toHaveBeenCalledWith(7);
  });

  it("GET & POST /api/admin/jobs handle CSV streaming and manual job creation with embedding fallback warning", async () => {
    listAdminJobsFullMock.mockResolvedValue({
      summary: {
        totalJobs: 1,
        activeJobs: 1,
        archivedJobs: 0,
        featuredJobs: 1,
        vectorReadyJobs: 1,
        manualJobs: 1,
      },
      items: [SAMPLE_JOB_MANAGE],
      totalCount: 1,
      page: 1,
      pageSize: 100,
      totalPages: 1,
    });

    const csvRes = await getAdminJobs(
      sameOriginReq("http://localhost:3000/api/admin/jobs?format=csv"),
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(csvRes.headers.get("X-Export-Truncated")).toBe("false");
    const csvText = await csvRes.text();
    expect(csvText).toContain("'=Backend Intern");
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "admin.csv_export", targetId: "jobs" }),
    );

    // Simulate AI outage during create -> job still created with embeddingWarning
    embedSingleTextMock.mockRejectedValueOnce(new Error("Gemini quota exhausted"));
    createAdminManualJobMock.mockResolvedValue({ ...SAMPLE_JOB_MANAGE, hasEmbedding: false });

    const createRes = await createAdminJob(
      sameOriginReq("http://localhost:3000/api/admin/jobs", {
        method: "POST",
        body: {
          sourcePortal: "manual",
          title: "Backend Intern",
          companyName: "PT Karya",
          workMode: "remote",
          employmentType: "internship",
          categoryCluster: "software-it",
          experienceLevel: "fresh_grad",
          descriptionRaw:
            "Tanggung jawab membangun API layanan backend dengan Golang dan PostgreSQL.",
          generateEmbedding: true,
        },
      }),
    );
    expect(createRes.status).toBe(201);
    const body = await createRes.json();
    expect(body.data.embeddingWarning).toBeTruthy();
    expect(revalidateTagMock).toHaveBeenCalledWith("jobs-catalog", { expire: 0 });
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "job.create", targetId: JOB_ID }),
    );
  });

  it("GET / PATCH / DELETE /api/admin/jobs/[id], bulk, and reembed routes work with audit logging", async () => {
    getAdminJobDetailByIdMock.mockResolvedValue({
      ...SAMPLE_JOB_MANAGE,
      descriptionRaw: "Full job description text with more than 20 characters.",
      contentHash: "hash123",
      coverLetterCount: 1,
      applicationStatusBreakdown: { saved: 1, applied: 1, interview: 1, offer: 0, rejected: 0 },
    });

    const detailRes = await getAdminJobDetail(
      sameOriginReq(`http://localhost:3000/api/admin/jobs/${JOB_ID}`),
      { params: Promise.resolve({ id: JOB_ID }) },
    );
    expect(detailRes.status).toBe(200);

    updateAdminJobFullMock.mockResolvedValue({ ...SAMPLE_JOB_MANAGE, title: "Senior Backend" });
    const fullEditRes = await patchAdminJob(
      sameOriginReq(`http://localhost:3000/api/admin/jobs/${JOB_ID}`, {
        method: "PATCH",
        body: { title: "Senior Backend" },
      }),
      { params: Promise.resolve({ id: JOB_ID }) },
    );
    expect(fullEditRes.status).toBe(200);
    expect(updateAdminJobFullMock).toHaveBeenCalled();

    deleteAdminJobByIdMock.mockResolvedValue({
      id: JOB_ID,
      title: "Backend Intern",
      companyName: "PT Karya",
      sourcePortal: "manual",
    });
    const delRes = await deleteAdminJob(
      sameOriginReq(`http://localhost:3000/api/admin/jobs/${JOB_ID}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: JOB_ID }) },
    );
    expect(delRes.status).toBe(200);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "job.delete", targetId: JOB_ID }),
    );

    bulkUpdateAdminJobsMock.mockResolvedValue({ affectedCount: 1, updatedIds: [JOB_ID] });
    const bulkRes = await bulkAdminJobs(
      sameOriginReq("http://localhost:3000/api/admin/jobs/bulk", {
        method: "POST",
        body: { jobIds: [JOB_ID], action: "archive" },
      }),
    );
    expect(bulkRes.status).toBe(200);

    updateAdminJobEmbeddingMock.mockResolvedValue(true);
    const reembedRes = await reembedSingleJob(
      sameOriginReq(`http://localhost:3000/api/admin/jobs/${JOB_ID}/reembed`, { method: "POST" }),
      { params: Promise.resolve({ id: JOB_ID }) },
    );
    expect(reembedRes.status).toBe(200);

    listAdminJobsMissingEmbeddingMock.mockResolvedValue([
      {
        id: JOB_ID,
        title: "Backend Intern",
        companyName: "PT Karya",
        categoryCluster: "software-it",
        workMode: "remote",
        employmentType: "internship",
        experienceLevel: "fresh_grad",
        city: "Jakarta",
        summaryShort: "Ringkas",
        requiredSkills: ["Golang"],
        preferredSkills: [],
        descriptionRaw: "Full description",
      },
    ]);
    updateAdminJobEmbeddingsBatchMock.mockResolvedValueOnce(1);
    const batchReembedRes = await reembedMissingJobs(
      sameOriginReq("http://localhost:3000/api/admin/jobs/reembed-missing", {
        method: "POST",
        body: { limit: 10 },
      }),
    );
    expect(batchReembedRes.status).toBe(200);
    expect((await batchReembedRes.json()).data.indexedCount).toBe(1);
    expect(updateAdminJobEmbeddingsBatchMock).toHaveBeenCalledTimes(1);
    expect(revalidateTagMock).toHaveBeenCalledWith("jobs-catalog", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("portal-status", { expire: 0 });
  });

  it("Admin Users routes handle list, 360 detail, credit adjustment, role update, and auth moderation", async () => {
    listAdminUsersMock.mockResolvedValue({
      summary: {
        totalUsers: 1,
        verifiedUsers: 1,
        unverifiedUsers: 0,
        adminUsers: 1,
        usersWithCv: 0,
        totalCirculatingCredits: 20,
      },
      items: [
        {
          id: USER_ID,
          email: "user@lamarin.id",
          fullName: "Rina Putri",
          role: "user",
          emailVerifiedAt: "2026-12-01 00:00:00+00",
          preferredCity: "Jakarta",
          preferredWorkMode: "remote",
          creditBalance: 20,
          lifetimeEarned: 30,
          lifetimeSpent: 10,
          referralCode: "LMR-TEST01",
          cvCount: 1,
          activeCvScore: 84,
          savedAppsCount: 2,
          coverLettersCount: 1,
          aiCalls30d: 3,
          paidOrdersCount: 0,
          totalSpentIdr: 0,
          createdAt: "2026-12-01 00:00:00+00",
          updatedAt: "2026-12-02 00:00:00+00",
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });
    const usersRes = await getAdminUsers(
      sameOriginReq("http://localhost:3000/api/admin/users?page=1"),
    );
    expect(usersRes.status).toBe(200);
    const usersJson = await usersRes.json();
    expect(usersJson.data.items[0]?.emailVerifiedAt).toBe("2026-12-01T00:00:00.000Z");

    getAdminUserDetailMock.mockResolvedValue({
      profile: { id: USER_ID, email: "user@lamarin.id", role: "user" },
    });
    supabaseAdminGetUserByIdMock.mockResolvedValue({
      data: {
        user: {
          id: USER_ID,
          banned_until: null,
          last_sign_in_at: "2026-12-08T00:00:00.000Z",
          email_confirmed_at: "2026-12-01T00:00:00.000Z",
          app_metadata: { providers: ["email"] },
        },
      },
      error: null,
    });
    const userDetailRes = await getAdminUserDetail(
      sameOriginReq(`http://localhost:3000/api/admin/users/${USER_ID}`),
      { params: Promise.resolve({ id: USER_ID }) },
    );
    expect(userDetailRes.status).toBe(200);
    expect((await userDetailRes.json()).data.authStatus.available).toBe(true);

    adjustUserCreditsByAdminMock.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      userEmail: "user@lamarin.id",
      previousBalance: 20,
      newBalance: 40,
      delta: 20,
      transactionId: "tx-1",
    });
    const creditRes = await adjustUserCredits(
      sameOriginReq(`http://localhost:3000/api/admin/users/${USER_ID}/credits`, {
        method: "POST",
        body: { delta: 20, reason: "Bonus pameran kampus" },
      }),
      { params: Promise.resolve({ id: USER_ID }) },
    );
    expect(creditRes.status).toBe(200);

    updateUserRoleByAdminMock.mockResolvedValue({
      ok: false,
      reason: "SELF_DEMOTION_FORBIDDEN",
      message: "Cannot demote self",
    });
    const roleConflict = await updateUserRole(
      sameOriginReq(`http://localhost:3000/api/admin/users/${ADMIN_ID}/role`, {
        method: "PATCH",
        body: { role: "user", reason: "Testing guard" },
      }),
      { params: Promise.resolve({ id: ADMIN_ID }) },
    );
    expect(roleConflict.status).toBe(409);

    // Block banning another admin or banning self
    getAdminUserAuthTargetMock.mockResolvedValue({
      id: USER_ID,
      email: "other-admin@lamarin.id",
      role: "admin",
      emailVerifiedAt: new Date(),
    });
    const banAdminRes = await moderateUserAuth(
      sameOriginReq(`http://localhost:3000/api/admin/users/${USER_ID}/auth`, {
        method: "POST",
        body: { action: "ban", banDuration: "24h", reason: "Security test" },
      }),
      { params: Promise.resolve({ id: USER_ID }) },
    );
    expect(banAdminRes.status).toBe(409);

    getAdminUserAuthTargetMock.mockResolvedValue({
      id: USER_ID,
      email: "user@lamarin.id",
      role: "user",
      emailVerifiedAt: null,
    });
    supabaseAdminUpdateUserByIdMock.mockResolvedValue({
      data: { user: { id: USER_ID, email_confirmed_at: "2026-12-08T04:00:00.000Z" } },
      error: null,
    });
    syncUserEmailVerifiedByAdminMock.mockResolvedValue(undefined);
    const verifyRes = await moderateUserAuth(
      sameOriginReq(`http://localhost:3000/api/admin/users/${USER_ID}/auth`, {
        method: "POST",
        body: { action: "verify_email", reason: "Manual campus booth verification" },
      }),
      { params: Promise.resolve({ id: USER_ID }) },
    );
    expect(verifyRes.status).toBe(200);
    expect(syncUserEmailVerifiedByAdminMock).toHaveBeenCalled();
  });

  it("Admin Credits Orders/Transactions/Referrals, Audit Logs, and Feedback DELETE routes enforce guards", async () => {
    listAdminCreditOrdersMock.mockResolvedValue({
      summary: {
        totalOrders: 0,
        paidOrders: 0,
        pendingOrders: 0,
        failedOrExpiredOrders: 0,
        totalRevenueIdr: 0,
        totalCreditsIssued: 0,
      },
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });
    expect(
      (await getAdminCreditOrders(sameOriginReq("http://localhost:3000/api/admin/credits/orders")))
        .status,
    ).toBe(200);

    listAdminCreditTransactionsMock.mockResolvedValue({
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });
    expect(
      (
        await getAdminCreditTransactions(
          sameOriginReq("http://localhost:3000/api/admin/credits/transactions"),
        )
      ).status,
    ).toBe(200);

    listAdminCreditReferralsMock.mockResolvedValue({
      summary: { total: 0, rewarded: 0, pending: 0, rejected: 0 },
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });
    expect(
      (
        await getAdminCreditReferrals(
          sameOriginReq("http://localhost:3000/api/admin/credits/referrals"),
        )
      ).status,
    ).toBe(200);

    listAdminAuditLogsMock.mockResolvedValue({
      items: [],
      nextCursor: null,
      hasNextPage: false,
      tableMissing: true,
    });
    const auditRes = await getAdminAuditLogs(
      sameOriginReq("http://localhost:3000/api/admin/audit-logs"),
    );
    expect(auditRes.status).toBe(200);
    expect((await auditRes.json()).data.tableMissing).toBe(true);

    // Feedback DELETE: non-admin 403 -> invalid UUID 400 -> not found 404 -> 200 success
    mockAdminAuth("user", USER_ID);
    const forbiddenDel = await deleteAdminFeedback(
      sameOriginReq(`http://localhost:3000/api/admin/feedback/${FEEDBACK_ID}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: FEEDBACK_ID }) },
    );
    expect(forbiddenDel.status).toBe(403);

    mockAdminAuth("admin", ADMIN_ID);
    const badIdDel = await deleteAdminFeedback(
      sameOriginReq("http://localhost:3000/api/admin/feedback/bad-id", { method: "DELETE" }),
      { params: Promise.resolve({ id: "bad-id" }) },
    );
    expect(badIdDel.status).toBe(400);

    deleteAdminFeedbackByIdMock.mockResolvedValueOnce(null);
    const notFoundDel = await deleteAdminFeedback(
      sameOriginReq(`http://localhost:3000/api/admin/feedback/${FEEDBACK_ID}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: FEEDBACK_ID }) },
    );
    expect(notFoundDel.status).toBe(404);

    deleteAdminFeedbackByIdMock.mockResolvedValueOnce({
      id: FEEDBACK_ID,
      visitorName: "Raka",
      visitorRole: "Mahasiswa",
    });
    const okDel = await deleteAdminFeedback(
      sameOriginReq(`http://localhost:3000/api/admin/feedback/${FEEDBACK_ID}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: FEEDBACK_ID }) },
    );
    expect(okDel.status).toBe(200);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "feedback.delete", targetId: FEEDBACK_ID }),
    );
  });

  it("Admin AI Control Center configs & logs routes enforce guards, handle TABLE_MISSING, and audit updates", async () => {
    mockAdminAuth("user", USER_ID);
    const forbiddenConfigs = await getAdminAiConfigs();
    expect(forbiddenConfigs.status).toBe(403);

    mockAdminAuth("admin", ADMIN_ID);
    listAiFeatureConfigsMock.mockResolvedValue({
      tableMissing: false,
      items: [
        {
          featureKey: "cv_review",
          isEnabled: true,
          creditCost: 25,
          geminiModel: null,
          temperature: 0.1,
          maxOutputTokens: 2500,
          burstLimitPerMin: 5,
          dailyQuotaLimit: 15,
          maintenanceMessage: null,
          customGuidance: null,
          updatedByUserId: ADMIN_ID,
          updatedAt: new Date("2026-12-08T10:00:00.000Z"),
        },
      ],
    });
    const getCfgRes = await getAdminAiConfigs();
    expect(getCfgRes.status).toBe(200);
    expect((await getCfgRes.json()).data.items[0].featureKey).toBe("cv_review");

    // Cross-origin PATCH blocked
    const badOriginPatch = await patchAdminAiConfig(
      new Request("http://localhost:3000/api/admin/ai-usage/configs", {
        method: "PATCH",
        headers: {
          host: "localhost:3000",
          origin: "https://evil.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          featureKey: "cv_review",
          isEnabled: false,
          creditCost: 20,
          burstLimitPerMin: 5,
        }),
      }),
    );
    expect(badOriginPatch.status).toBe(403);

    updateAiFeatureConfigMock.mockResolvedValueOnce({
      ok: false,
      reason: "TABLE_MISSING",
      message: "Tabel ai_feature_configs belum tersedia.",
    });
    const tableMissingPatch = await patchAdminAiConfig(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/configs", {
        method: "PATCH",
        body: {
          featureKey: "cv_review",
          isEnabled: false,
          creditCost: 20,
          burstLimitPerMin: 5,
        },
      }),
    );
    expect(tableMissingPatch.status).toBe(503);

    updateAiFeatureConfigMock.mockResolvedValueOnce({
      ok: true,
      config: {
        featureKey: "cv_review",
        isEnabled: false,
        creditCost: 15,
        geminiModel: "gemini-2.5-flash",
        temperature: 0.2,
        maxOutputTokens: 2800,
        burstLimitPerMin: 8,
        dailyQuotaLimit: 20,
        maintenanceMessage: "Upgrade model AI CV.",
        customGuidance: "Prioritaskan metrik pencapaian.",
        updatedByUserId: ADMIN_ID,
        updatedAt: new Date("2026-12-08T11:00:00.000Z"),
      },
    });
    const okPatch = await patchAdminAiConfig(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/configs", {
        method: "PATCH",
        body: {
          featureKey: "cv_review",
          isEnabled: false,
          creditCost: 15,
          geminiModel: "gemini-2.5-flash",
          temperature: 0.2,
          maxOutputTokens: 2800,
          burstLimitPerMin: 8,
          dailyQuotaLimit: 20,
          maintenanceMessage: "Upgrade model AI CV.",
          customGuidance: "Prioritaskan metrik pencapaian.",
        },
      }),
    );
    expect(okPatch.status).toBe(200);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ai.config_update",
        targetType: "ai_config",
        targetId: "cv_review",
      }),
    );

    listAdminAiUsageLogsMock.mockResolvedValue({
      items: [
        {
          id: "log-1",
          userId: USER_ID,
          userEmail: "user@lamarin.id",
          userFullName: "User",
          actionType: "cv_review",
          status: "error",
          latencyMs: 900,
          metadataJson: { reason: "timeout" },
          createdAt: new Date("2026-12-08T11:00:00.000Z"),
        },
      ],
      totalCount: 1,
      page: 1,
      pageSize: 30,
      totalPages: 1,
    });
    const logsRes = await getAdminAiLogs(
      sameOriginReq(
        "http://localhost:3000/api/admin/ai-usage/logs?actionType=cv_review&status=error&q=timeout",
      ),
    );
    expect(logsRes.status).toBe(200);
    expect(listAdminAiUsageLogsMock).toHaveBeenCalledWith(
      expect.objectContaining({ actionType: "cv_review", status: "error", q: "timeout" }),
    );
  });

  it("Admin AI CV Reviews routes support listing, detail inspection, unlock_share, reembed, and delete with storage cleanup", async () => {
    listAdminCvReviewsMock.mockResolvedValue({
      summary: {
        totalCvs: 5,
        activeCvs: 4,
        shareUnlockedCvs: 3,
        avgOverallScore: 79,
        missingVectorCvs: 1,
      },
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const listRes = await getAdminAiCvReviews(
      sameOriginReq(
        "http://localhost:3000/api/admin/ai-usage/cv-reviews?readiness=Siap+Melamar&shareStatus=locked&activeOnly=true",
      ),
    );
    expect(listRes.status).toBe(200);
    expect(listAdminCvReviewsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        readiness: "Siap Melamar",
        shareStatus: "locked",
        activeOnly: true,
      }),
    );

    getAdminCvReviewDetailMock.mockResolvedValueOnce(null);
    const missingDetail = await getAdminAiCvReviewDetail(
      sameOriginReq(`http://localhost:3000/api/admin/ai-usage/cv-reviews/${CV_ID}`),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(missingDetail.status).toBe(404);

    getAdminCvReviewDetailMock.mockResolvedValueOnce({ id: CV_ID, label: "CV Utama" });
    const okDetail = await getAdminAiCvReviewDetail(
      sameOriginReq(`http://localhost:3000/api/admin/ai-usage/cv-reviews/${CV_ID}`),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(okDetail.status).toBe(200);

    unlockAdminCvShareMock.mockResolvedValue({
      id: CV_ID,
      userId: USER_ID,
      label: "CV Utama",
      fileName: "cv-utama.pdf",
      shareUnlockedAt: new Date("2026-12-08T11:10:00.000Z"),
      shareChannel: "copy_text",
    });
    const unlockRes = await patchAdminAiCvReview(
      sameOriginReq(`http://localhost:3000/api/admin/ai-usage/cv-reviews/${CV_ID}`, {
        method: "PATCH",
        body: { action: "unlock_share" },
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(unlockRes.status).toBe(200);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ai.cv_unlock_share", targetId: CV_ID }),
    );

    getAdminCvForReembedMock.mockResolvedValue({
      id: CV_ID,
      userId: USER_ID,
      userEmail: "user@lamarin.id",
      label: "CV Utama",
      fileName: "cv-utama.pdf",
      targetRole: "Backend Engineer",
      parsedProfile: {
        identity: { full_name: "Budi", email: null, phone: null, location: "Jakarta" },
        years_of_experience: 2,
        primary_industry: "Teknologi",
        work_experiences: [],
        educations: [],
        skills: ["Golang", "PostgreSQL"],
        headline: "Backend Engineer",
        summary: "Membangun API.",
        inferred_level: "junior",
        inferred_clusters: ["software-it"],
        preferred_city: "Jakarta",
      },
    });
    updateAdminCvEmbeddingMock.mockResolvedValue(true);
    const reembedRes = await patchAdminAiCvReview(
      sameOriginReq(`http://localhost:3000/api/admin/ai-usage/cv-reviews/${CV_ID}`, {
        method: "PATCH",
        body: { action: "reembed" },
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(reembedRes.status).toBe(200);
    expect(embedSingleTextMock).toHaveBeenCalledTimes(1);
    expect(updateAdminCvEmbeddingMock).toHaveBeenCalledWith(
      expect.objectContaining({ cvId: CV_ID }),
    );
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ai.cv_reembed", targetId: CV_ID }),
    );

    deleteAdminCvProfileMock.mockResolvedValue({
      id: CV_ID,
      userId: USER_ID,
      label: "CV Utama",
      fileName: "cv-utama.pdf",
      storagePath: `${USER_ID}/cv-utama.pdf`,
      isActive: true,
    });
    supabaseStorageRemoveMock.mockResolvedValue({ data: [], error: null });
    const delCvRes = await deleteAdminAiCvReview(
      sameOriginReq(`http://localhost:3000/api/admin/ai-usage/cv-reviews/${CV_ID}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: CV_ID }) },
    );
    expect(delCvRes.status).toBe(200);
    expect(supabaseStorageRemoveMock).toHaveBeenCalledWith([`${USER_ID}/cv-utama.pdf`]);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ai.cv_delete", targetId: CV_ID }),
    );
  });

  it("Admin AI Deep Reviews, Search Cache, and Search Playground routes work with audit logging", async () => {
    listAdminDeepMatchReviewsMock.mockResolvedValue({
      summary: { totalMatchRows: 20, withDeepAdviceCount: 8, avgOverallScore: 80 },
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const deepListRes = await getAdminDeepReviews(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/deep-reviews?onlyWithAdvice=true"),
    );
    expect(deepListRes.status).toBe(200);

    getAdminDeepMatchDetailMock.mockResolvedValue({
      id: REVIEW_ID,
      userId: USER_ID,
      userEmail: "user@lamarin.id",
      userFullName: "User",
      cvProfileId: CV_ID,
      cvLabel: "CV Utama",
      jobId: JOB_ID,
      jobTitle: "Backend Engineer",
      companyName: "PT Awan",
      sourcePortal: "glints",
      overallScore: 86,
      vectorScore: 84,
      skillScore: 90,
      fitScore: 85,
      matchedSkillsCount: 2,
      missingSkillsCount: 0,
      hasDeepAdvice: true,
      matchedSkills: ["Golang", "PostgreSQL"],
      missingSkills: [],
      deepAdviceJson: {
        why_fit: ["Relevan"],
        biggest_gap: "Tidak ada",
        cv_highlights: ["API Golang"],
        interview_questions: ["Jelaskan goroutine"],
      },
      createdAt: new Date("2026-12-08T09:00:00.000Z"),
    });
    const deepDetailRes = await getAdminDeepReviewDetail(
      sameOriginReq(`http://localhost:3000/api/admin/ai-usage/deep-reviews/${REVIEW_ID}`),
      { params: Promise.resolve({ id: REVIEW_ID }) },
    );
    expect(deepDetailRes.status).toBe(200);

    resetAdminDeepMatchAdviceMock.mockResolvedValueOnce({
      affectedCount: 1,
      scope: "single",
      targetLabel: REVIEW_ID,
    });
    const resetSingleRes = await resetSingleAdminDeepReview(
      sameOriginReq(`http://localhost:3000/api/admin/ai-usage/deep-reviews/${REVIEW_ID}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: REVIEW_ID }) },
    );
    expect(resetSingleRes.status).toBe(200);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ai.deep_match_reset", targetId: REVIEW_ID }),
    );

    resetAdminDeepMatchAdviceMock.mockResolvedValueOnce({
      affectedCount: 4,
      scope: "job",
      targetLabel: `Lowongan ${JOB_ID}`,
    });
    const bulkResetRes = await bulkResetAdminDeepReviews(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/deep-reviews", {
        method: "POST",
        body: { action: "reset_by_job", jobId: JOB_ID },
      }),
    );
    expect(bulkResetRes.status).toBe(200);
    expect((await bulkResetRes.json()).data.affectedCount).toBe(4);

    // Search Cache: GET, POST maintenance, DELETE entry
    listAdminQueryEmbeddingCacheMock.mockResolvedValue({
      summary: { totalEntries: 5, activeEntries: 4, expiredEntries: 1, totalHits: 33 },
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const cacheListRes = await getAdminSearchCache(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/search-cache?status=active"),
    );
    expect(cacheListRes.status).toBe(200);

    purgeAdminQueryCacheMock.mockResolvedValue({ deletedCount: 1, mode: "expired" });
    const purgeRes = await maintainAdminSearchCache(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/search-cache", {
        method: "POST",
        body: { action: "cleanup_expired" },
      }),
    );
    expect(purgeRes.status).toBe(200);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ai.cache_cleanup" }),
    );

    cleanupOldGeminiKeyEventsMock.mockResolvedValue(7);
    const pruneKeysRes = await maintainAdminSearchCache(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/search-cache", {
        method: "POST",
        body: { action: "cleanup_key_events", retentionDays: 30 },
      }),
    );
    expect(pruneKeysRes.status).toBe(200);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ai.key_events_cleanup" }),
    );

    const badDeleteCache = await deleteAdminSearchCacheEntry(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/search-cache", {
        method: "DELETE",
      }),
    );
    expect(badDeleteCache.status).toBe(400);

    deleteAdminQueryCacheEntryMock.mockResolvedValueOnce({ deleted: true, cacheKey: "golang" });
    const okDeleteCache = await deleteAdminSearchCacheEntry(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/search-cache?cacheKey=golang", {
        method: "DELETE",
      }),
    );
    expect(okDeleteCache.status).toBe(200);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ai.cache_delete", targetId: "golang" }),
    );

    // Search Playground: dry-run + live embedding
    parseNaturalLanguageQueryMock.mockReturnValue({
      rawQuery: "magang backend golang di jakarta",
      normalizedQuery: "backend golang",
      roleTerms: ["backend", "golang"],
      skills: ["Golang"],
      cluster: "software-it",
      workMode: null,
      employmentType: "internship",
      experienceLevel: "intern",
      city: "Jakarta",
      salaryMin: null,
      detectedChips: [
        { key: "employmentType", value: "internship", label: "Magang / Intern" },
        { key: "skill", value: "Golang", label: "Golang" },
      ],
    });
    embedSearchQueryWithCacheMock.mockResolvedValue({
      embedding: [0.1, 0.2],
      cacheHit: true,
      usedVectorSearch: true,
      degradedReason: null,
    });
    checkDbHealthMock.mockResolvedValue({ ok: true, supportsIterativeScan: true });
    hybridSearchJobsMock.mockResolvedValue({
      usedVectorSearch: true,
      relaxed: false,
      relaxedFilters: [],
      relaxationMessage: null,
      totalCandidates: 1,
      items: [
        {
          id: JOB_ID,
          title: "Backend Intern Golang",
          companyName: "PT Karya",
          sourcePortal: "glints",
          city: "Jakarta",
          workMode: "remote",
          employmentType: "internship",
          categoryCluster: "software-it",
          relevanceScore: 91,
          vectorSimilarity: 0.88,
          keywordScore: 0.85,
          matchedTerms: ["Golang"],
          requiredSkills: ["Golang"],
        },
      ],
    });

    const playgroundRes = await runAdminSearchPlayground(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/search-playground", {
        method: "POST",
        body: { query: "magang backend golang di jakarta", useLiveEmbedding: true, limit: 6 },
      }),
    );
    expect(playgroundRes.status).toBe(200);
    const pgJson = await playgroundRes.json();
    expect(pgJson.data.cacheHit).toBe(true);
    expect(pgJson.data.usedVectorSearch).toBe(true);
    expect(pgJson.data.items).toHaveLength(1);
  });

  it("supports cleanup_usage_logs maintenance and admin Midtrans order sync with audit logs", async () => {
    cleanupOldAiUsageLogsMock.mockResolvedValueOnce(12);
    const pruneLogsRes = await maintainAdminSearchCache(
      sameOriginReq("http://localhost:3000/api/admin/ai-usage/search-cache", {
        method: "POST",
        body: { action: "cleanup_usage_logs", retentionDays: 90 },
      }),
    );
    expect(pruneLogsRes.status).toBe(200);
    expect((await pruneLogsRes.json()).data.deletedCount).toBe(12);
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ai.logs_cleanup" }),
    );

    getAdminCreditOrderByOrderIdMock.mockResolvedValueOnce({
      id: JOB_ID,
      orderId: "LMR-ORDER-2026-01",
      userId: USER_ID,
      userEmail: "user@lamarin.id",
      userFullName: "Pelamar Uji",
      packageKey: "starter",
      packageName: "Starter",
      creditsAmount: 30,
      grossAmountIdr: 15000,
      status: "pending",
      paymentType: null,
      midtransTransactionId: null,
      paidAt: null,
      expiresAt: null,
      createdAt: new Date("2026-12-08T10:00:00.000Z"),
    });
    getMidtransServerKeyMock.mockReturnValueOnce("SB-Mid-server-test-key");
    fetchMidtransTransactionStatusMock.mockResolvedValueOnce({
      found: true,
      data: {
        order_id: "LMR-ORDER-2026-01",
        transaction_status: "settlement",
        fraud_status: "accept",
        transaction_id: "mtx-123",
        payment_type: "qris",
        gross_amount: "15000.00",
      },
    });
    settleCreditOrderFromMidtransMock.mockResolvedValueOnce({
      found: true,
      amountMismatch: false,
      order: {
        id: JOB_ID,
        orderId: "LMR-ORDER-2026-01",
        packageKey: "starter",
        creditsAmount: 30,
        grossAmountIdr: 15000,
        status: "paid",
        midtransSnapToken: null,
        midtransRedirectUrl: null,
        paymentType: "qris",
        paidAt: new Date("2026-12-08T10:05:00.000Z"),
        expiresAt: null,
        createdAt: new Date("2026-12-08T10:00:00.000Z"),
      },
      creditsGranted: 30,
      creditsReversed: 0,
      alreadyPaid: false,
      walletBalance: 50,
    });

    const syncRes = await syncAdminCreditOrder(
      sameOriginReq("http://localhost:3000/api/admin/credits/orders/LMR-ORDER-2026-01/sync", {
        method: "POST",
      }),
      { params: Promise.resolve({ orderId: "LMR-ORDER-2026-01" }) },
    );
    expect(syncRes.status).toBe(200);
    const syncJson = await syncRes.json();
    expect(syncJson.data.creditsGranted).toBe(30);
    expect(syncJson.data.order.status).toBe("paid");
    expect(recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "credit.order_sync",
        targetId: "LMR-ORDER-2026-01",
      }),
    );
  });
});
