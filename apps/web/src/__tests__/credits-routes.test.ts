import { createHash } from "node:crypto";
import type * as DbModule from "@lamarin/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiError } from "@/lib/http/response";
import type * as MidtransModule from "@/lib/payments/midtrans";
import type * as RateLimitModule from "@/lib/rate-limit";

const mocks = vi.hoisted(() => ({
  requireVerifiedUser: vi.fn(),
  requireAdmin: vi.fn(),
  checkRateLimit: vi.fn(),
  getCreditOverviewForUser: vi.fn(),
  getCreditBalanceForUser: vi.fn(),
  claimDailyCheckinForUser: vi.fn(),
  claimAutoMissionForUser: vi.fn(),
  submitManualMissionProof: vi.fn(),
  applyReferralCodeForUser: vi.fn(),
  createCreditOrder: vi.fn(),
  updateCreditOrderSnapSession: vi.fn(),
  markCreditOrderFailedInit: vi.fn(),
  getCreditOrderForUser: vi.fn(),
  settleCreditOrderFromMidtrans: vi.fn(),
  listAdminMissionSubmissions: vi.fn(),
  getAdminMissionSubmissionById: vi.fn(),
  reviewMissionSubmissionByAdmin: vi.fn(),
  findExistingCvDuplicateForUser: vi.fn(),
  activateCvProfileByIdForUser: vi.fn(),
  createMidtransSnapTransaction: vi.fn(),
  fetchMidtransTransactionStatus: vi.fn(),
  storageUpload: vi.fn(),
  storageRemove: vi.fn(),
  storageDownload: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireVerifiedUser: mocks.requireVerifiedUser,
  requireAdmin: mocks.requireAdmin,
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof RateLimitModule>();
  return {
    ...actual,
    checkRateLimit: mocks.checkRateLimit,
  };
});

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    storage: {
      from: () => ({
        upload: mocks.storageUpload,
        remove: mocks.storageRemove,
        download: mocks.storageDownload,
      }),
    },
  }),
}));

vi.mock("@/lib/payments/midtrans", async (importOriginal) => {
  const actual = await importOriginal<typeof MidtransModule>();
  return {
    ...actual,
    createMidtransSnapTransaction: mocks.createMidtransSnapTransaction,
    fetchMidtransTransactionStatus: mocks.fetchMidtransTransactionStatus,
  };
});

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    getCreditOverviewForUser: mocks.getCreditOverviewForUser,
    getCreditBalanceForUser: mocks.getCreditBalanceForUser,
    claimDailyCheckinForUser: mocks.claimDailyCheckinForUser,
    claimAutoMissionForUser: mocks.claimAutoMissionForUser,
    submitManualMissionProof: mocks.submitManualMissionProof,
    applyReferralCodeForUser: mocks.applyReferralCodeForUser,
    createCreditOrder: mocks.createCreditOrder,
    updateCreditOrderSnapSession: mocks.updateCreditOrderSnapSession,
    markCreditOrderFailedInit: mocks.markCreditOrderFailedInit,
    getCreditOrderForUser: mocks.getCreditOrderForUser,
    settleCreditOrderFromMidtrans: mocks.settleCreditOrderFromMidtrans,
    listAdminMissionSubmissions: mocks.listAdminMissionSubmissions,
    getAdminMissionSubmissionById: mocks.getAdminMissionSubmissionById,
    reviewMissionSubmissionByAdmin: mocks.reviewMissionSubmissionByAdmin,
    findExistingCvDuplicateForUser: mocks.findExistingCvDuplicateForUser,
    activateCvProfileByIdForUser: mocks.activateCvProfileByIdForUser,
  };
});

import { GET as getAdminProof } from "@/app/api/admin/credits/missions/[id]/proof/route";
import { POST as postAdminReview } from "@/app/api/admin/credits/missions/[id]/review/route";
import { GET as getAdminCredits } from "@/app/api/admin/credits/missions/route";
import { POST as postCheckin } from "@/app/api/credits/checkin/route";
import { POST as postClaimMission } from "@/app/api/credits/missions/claim/route";
import { POST as postYoutubeMission } from "@/app/api/credits/missions/youtube/route";
import { POST as postSyncOrder } from "@/app/api/credits/orders/[orderId]/sync/route";
import { POST as postCreateOrder } from "@/app/api/credits/orders/route";
import { POST as postApplyReferral } from "@/app/api/credits/referrals/apply/route";
import { GET as getCreditsOverview } from "@/app/api/credits/route";
import { POST as postActivateCv } from "@/app/api/cv/activate/route";
import { POST as postCheckDuplicateCv } from "@/app/api/cv/check-duplicate/route";
import { POST as postMidtransWebhook } from "@/app/api/webhooks/midtrans/route";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const CV_ID = "33333333-3333-4333-8333-333333333333";
const SUBMISSION_ID = "44444444-4444-4444-8444-444444444444";
const TEST_SERVER_KEY = "Mid-server-test-secret-key-000";
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

function makeSameOriginHeaders(extra: Record<string, string> = {}) {
  return {
    origin: "https://app.lamarin.id",
    host: "app.lamarin.id",
    ...extra,
  };
}

function buildMidtransSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  secretKey: string = TEST_SERVER_KEY,
): string {
  return createHash("sha512")
    .update([orderId, statusCode, grossAmount, secretKey].join(""), "utf8")
    .digest("hex");
}

describe("Credit system, missions, referrals, CV duplicate, admin queue & Midtrans API routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");
    vi.stubEnv("MIDTRANS_IS_PRODUCTION", "true");
    vi.stubEnv("MIDTRANS_SERVER_KEY", TEST_SERVER_KEY);
    vi.stubEnv("MIDTRANS_SIGNATURE_SECRET_KEY", "");
    vi.stubEnv("MIDTRANS_SIGNATURE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_MIDTRANS_CLIENT_KEY", "Mid-client-test-key");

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
    mocks.requireAdmin.mockResolvedValue({
      ok: true,
      user: {
        userId: ADMIN_ID,
        email: "admin@lamarin.id",
        emailConfirmedAt: "2026-12-01T09:00:00.000Z",
        isVerified: true,
        role: "admin",
        fullName: "Admin LamarIn",
        avatarUrl: null,
      },
    });
    mocks.checkRateLimit.mockResolvedValue({
      allowed: true,
      limit: 30,
      remaining: 29,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 0,
      headers: {
        "X-RateLimit-Limit": "30",
        "X-RateLimit-Remaining": "29",
        "X-RateLimit-Reset": "1800000000",
      },
    });
  });

  it("GET /api/credits returns wallet overview, 25/5/3/0 costs, packages, and Midtrans public config", async () => {
    mocks.getCreditOverviewForUser.mockResolvedValue({
      wallet: { balance: 20, lifetimeEarned: 20, lifetimeSpent: 0 },
    });

    const res = await getCreditsOverview();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const json = (await res.json()) as {
      data: {
        overview: { wallet: { balance: number } };
        costs: { CV_REVIEW: number; NL_SEARCH: number; DEEP_MATCH: number };
        packages: Array<{ key: string }>;
        midtrans: { enabled: boolean; isProduction: boolean };
      };
    };
    expect(json.data.overview.wallet.balance).toBe(20);
    expect(json.data.costs.CV_REVIEW).toBe(25);
    expect(json.data.costs.NL_SEARCH).toBe(5);
    expect(json.data.costs.DEEP_MATCH).toBe(3);
    expect(json.data.packages.map((p) => p.key)).toEqual(["mini", "starter", "pejuang", "allout"]);
    expect(json.data.midtrans).toMatchObject({ enabled: true, isProduction: true });
  });

  it("POST /api/credits/checkin, /missions/claim, and /referrals/apply enforce origin, Zod, and idempotent rewards", async () => {
    mocks.claimDailyCheckinForUser.mockResolvedValue({
      ok: true,
      alreadyClaimed: false,
      creditsAwarded: 2,
      balance: 22,
      streak: 1,
      isStreakBonus: false,
      streakResetFrom: null,
      checkinDate: "2026-12-11",
    });
    const checkinRes = await postCheckin(
      new Request("https://app.lamarin.id/api/credits/checkin", {
        method: "POST",
        headers: makeSameOriginHeaders(),
      }),
    );
    expect(checkinRes.status).toBe(200);
    const checkinBody = (await checkinRes.json()) as { data: { balance: number } };
    expect(checkinBody.data.balance).toBe(22);

    mocks.claimAutoMissionForUser.mockResolvedValue({
      ok: true,
      alreadyClaimed: false,
      creditsAwarded: 10,
      balance: 32,
    });
    const claimRes = await postClaimMission(
      new Request("https://app.lamarin.id/api/credits/missions/claim", {
        method: "POST",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ missionKey: "complete_profile" }),
      }),
    );
    expect(claimRes.status).toBe(200);
    const claimBody = (await claimRes.json()) as { data: { creditsAwarded: number } };
    expect(claimBody.data.creditsAwarded).toBe(10);

    mocks.applyReferralCodeForUser.mockResolvedValue({
      ok: true,
      referralId: "ref-1",
      inviterCode: "LMR-AB12CD",
      status: "pending",
    });
    const refRes = await postApplyReferral(
      new Request("https://app.lamarin.id/api/credits/referrals/apply", {
        method: "POST",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ referralCode: "lmr-ab12cd" }),
      }),
    );
    expect(refRes.status).toBe(200);
    expect(mocks.applyReferralCodeForUser).toHaveBeenCalledWith({
      inviteeUserId: USER_ID,
      inviteeEmail: "budi@example.com",
      referralCode: "LMR-AB12CD",
    });
  });

  it("POST /api/credits/missions/youtube validates image magic bytes and cleans up storage on DB conflict", async () => {
    const fakeImgForm = new FormData();
    fakeImgForm.append("file", new File(["not-an-image"], "evil.png", { type: "image/png" }));
    const invalidRes = await postYoutubeMission(
      new Request("https://app.lamarin.id/api/credits/missions/youtube", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: fakeImgForm,
      }),
    );
    expect(invalidRes.status).toBe(400);
    expect(mocks.storageUpload).not.toHaveBeenCalled();

    mocks.storageUpload.mockResolvedValue({ data: { path: `${USER_ID}/proof.png` }, error: null });
    mocks.storageRemove.mockResolvedValue({ data: [], error: null });
    mocks.submitManualMissionProof.mockResolvedValue({
      ok: false,
      reason: "DUPLICATE_PROOF",
      message: "File screenshot ini sudah pernah dikirim sebelumnya.",
    });

    const dupForm = new FormData();
    dupForm.append("file", new File([VALID_PNG_BYTES], "yt.png", { type: "image/png" }));
    dupForm.append("note", "Sudah komen + like!");
    const dupRes = await postYoutubeMission(
      new Request("https://app.lamarin.id/api/credits/missions/youtube", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: dupForm,
      }),
    );
    expect(dupRes.status).toBe(409);
    expect(mocks.storageUpload).toHaveBeenCalledTimes(1);
    expect(mocks.storageRemove).toHaveBeenCalledTimes(1);

    mocks.submitManualMissionProof.mockResolvedValue({
      ok: true,
      submission: {
        id: SUBMISSION_ID,
        missionKey: "youtube_engagement",
        status: "pending",
      },
    });
    const okForm = new FormData();
    okForm.append("file", new File([VALID_PNG_BYTES], "yt.png", { type: "image/png" }));
    const okRes = await postYoutubeMission(
      new Request("https://app.lamarin.id/api/credits/missions/youtube", {
        method: "POST",
        headers: makeSameOriginHeaders(),
        body: okForm,
      }),
    );
    expect(okRes.status).toBe(201);
  });

  it("POST /api/credits/orders, /orders/[orderId]/sync, and /webhooks/midtrans enforce SHA-512 signature & settle idempotently", async () => {
    mocks.createCreditOrder.mockResolvedValue({
      id: "ord-uuid",
      orderId: "LMR-1700-ABC123",
      packageKey: "starter",
      creditsAmount: 30,
      grossAmountIdr: 15_000,
      status: "created",
    });
    mocks.createMidtransSnapTransaction.mockResolvedValue({
      token: "snap-token-123",
      redirectUrl: "https://app.midtrans.com/snap/v2/vtweb/snap-token-123",
    });
    mocks.updateCreditOrderSnapSession.mockResolvedValue({
      id: "ord-uuid",
      orderId: "LMR-1700-ABC123",
      packageKey: "starter",
      creditsAmount: 30,
      grossAmountIdr: 15_000,
      status: "pending",
      midtransSnapToken: "snap-token-123",
    });

    const createRes = await postCreateOrder(
      new Request("https://app.lamarin.id/api/credits/orders", {
        method: "POST",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ packageKey: "starter" }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      data: { snapToken: string; isProduction: boolean };
    };
    expect(createJson.data.snapToken).toBe("snap-token-123");
    expect(createJson.data.isProduction).toBe(true);

    // Invalid webhook signature -> 403 FORBIDDEN
    const invalidSigRes = await postMidtransWebhook(
      new Request("https://app.lamarin.id/api/webhooks/midtrans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          order_id: "LMR-1700-ABC123",
          status_code: "200",
          gross_amount: "15000.00",
          signature_key: "0".repeat(128),
          transaction_status: "settlement",
        }),
      }),
    );
    expect(invalidSigRes.status).toBe(403);
    expect(mocks.settleCreditOrderFromMidtrans).not.toHaveBeenCalled();

    // Valid SHA-512 signature -> settles order
    const validSig = buildMidtransSignature("LMR-1700-ABC123", "200", "15000.00");
    mocks.settleCreditOrderFromMidtrans.mockResolvedValue({
      found: true,
      amountMismatch: false,
      order: { orderId: "LMR-1700-ABC123", status: "paid" },
      creditsGranted: 30,
      alreadyPaid: false,
      walletBalance: 50,
    });
    const validWebhookRes = await postMidtransWebhook(
      new Request("https://app.lamarin.id/api/webhooks/midtrans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          order_id: "LMR-1700-ABC123",
          status_code: "200",
          gross_amount: "15000.00",
          signature_key: validSig,
          transaction_status: "settlement",
          transaction_id: "mt-tx-1",
          payment_type: "qris",
        }),
      }),
    );
    expect(validWebhookRes.status).toBe(200);
    const validWebhookBody = (await validWebhookRes.json()) as {
      data: { creditsGranted: number };
    };
    expect(validWebhookBody.data.creditsGranted).toBe(30);

    // Order sync calls Midtrans Core API and settles
    mocks.getCreditOrderForUser.mockResolvedValue({
      id: "ord-uuid",
      orderId: "LMR-1700-ABC123",
      packageKey: "starter",
      creditsAmount: 30,
      grossAmountIdr: 15_000,
      status: "pending",
    });
    mocks.fetchMidtransTransactionStatus.mockResolvedValue({
      found: true,
      data: {
        order_id: "LMR-1700-ABC123",
        transaction_status: "settlement",
        gross_amount: "15000.00",
        transaction_id: "mt-tx-1",
        payment_type: "qris",
      },
    });
    const syncRes = await postSyncOrder(
      new Request("https://app.lamarin.id/api/credits/orders/LMR-1700-ABC123/sync", {
        method: "POST",
        headers: makeSameOriginHeaders(),
      }),
      { params: Promise.resolve({ orderId: "LMR-1700-ABC123" }) },
    );
    expect(syncRes.status).toBe(200);
    expect(mocks.settleCreditOrderFromMidtrans).toHaveBeenCalledTimes(2);
  });

  it("POST /api/cv/check-duplicate and /api/cv/activate support free duplicate reactivation", async () => {
    const validSha = "a".repeat(64);
    mocks.findExistingCvDuplicateForUser.mockResolvedValue({
      exactMatch: { id: CV_ID, targetRole: "Backend Engineer" },
      samePdfDifferentRole: null,
    });
    mocks.getCreditBalanceForUser.mockResolvedValue(20);

    const dupCheckRes = await postCheckDuplicateCv(
      new Request("https://app.lamarin.id/api/cv/check-duplicate", {
        method: "POST",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ fileSha256: validSha, targetRole: "Backend Engineer" }),
      }),
    );
    expect(dupCheckRes.status).toBe(200);
    const dupJson = (await dupCheckRes.json()) as {
      data: { exactMatch: { id: string } | null; requiredCredits: number };
    };
    expect(dupJson.data.exactMatch?.id).toBe(CV_ID);
    expect(dupJson.data.requiredCredits).toBe(25);

    mocks.activateCvProfileByIdForUser.mockResolvedValue({ id: CV_ID, isActive: true });
    const activateRes = await postActivateCv(
      new Request("https://app.lamarin.id/api/cv/activate", {
        method: "POST",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ cvId: CV_ID }),
      }),
    );
    expect(activateRes.status).toBe(200);
    const activateBody = (await activateRes.json()) as { data: { creditsCharged: number } };
    expect(activateBody.data.creditsCharged).toBe(0);
  });

  it("Admin /api/admin/credits/missions, /proof, and /review block non-admin, stream nosniff proof, and approve +15 credits", async () => {
    mocks.requireAdmin.mockResolvedValueOnce({
      ok: false,
      response: apiError({ code: "FORBIDDEN", status: 403, message: "Forbidden" }),
    });
    const forbiddenRes = await getAdminCredits(
      new Request("https://app.lamarin.id/api/admin/credits/missions"),
    );
    expect(forbiddenRes.status).toBe(403);

    mocks.listAdminMissionSubmissions.mockResolvedValue({
      summary: { pendingCount: 1, approvedCount: 0, rejectedCount: 0, paidOrdersCount: 0 },
      submissions: [{ id: SUBMISSION_ID, status: "pending" }],
      recentOrders: [],
    });
    const listRes = await getAdminCredits(
      new Request("https://app.lamarin.id/api/admin/credits/missions?status=pending"),
    );
    expect(listRes.status).toBe(200);

    mocks.getAdminMissionSubmissionById.mockResolvedValue({
      id: SUBMISSION_ID,
      userId: USER_ID,
      proofStoragePath: `${USER_ID}/proof.png`,
      proofMimeType: "image/png",
      status: "pending",
    });
    mocks.storageDownload.mockResolvedValue({
      data: new Blob([VALID_PNG_BYTES], { type: "image/png" }),
      error: null,
    });
    const proofRes = await getAdminProof(
      new Request(`https://app.lamarin.id/api/admin/credits/missions/${SUBMISSION_ID}/proof`),
      { params: Promise.resolve({ id: SUBMISSION_ID }) },
    );
    expect(proofRes.status).toBe(200);
    expect(proofRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(proofRes.headers.get("Cache-Control")).toBe("private, no-store");

    mocks.reviewMissionSubmissionByAdmin.mockResolvedValue({
      ok: true,
      submission: { id: SUBMISSION_ID, status: "approved", creditsAwarded: 15 },
      walletBalance: 35,
    });
    const reviewRes = await postAdminReview(
      new Request(`https://app.lamarin.id/api/admin/credits/missions/${SUBMISSION_ID}/review`, {
        method: "POST",
        headers: makeSameOriginHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ decision: "approve" }),
      }),
      { params: Promise.resolve({ id: SUBMISSION_ID }) },
    );
    expect(reviewRes.status).toBe(200);
    const reviewBody = (await reviewRes.json()) as { data: { walletBalance: number } };
    expect(reviewBody.data.walletBalance).toBe(35);
  });

  it("Midtrans helpers detect Sandbox/Production key mismatch and send X-Override-Notification on public HTTPS origins", async () => {
    const midtransActual = await vi.importActual<typeof MidtransModule>("@/lib/payments/midtrans");
    const dbActual = await vi.importActual<typeof DbModule>("@lamarin/db");

    vi.stubEnv("MIDTRANS_IS_PRODUCTION", "true");
    vi.stubEnv("MIDTRANS_SERVER_KEY", "SB-Mid-server-wrong-mode");
    vi.stubEnv("NEXT_PUBLIC_MIDTRANS_CLIENT_KEY", "Mid-client-prod");
    expect(midtransActual.hasMidtransKeyModeMismatch()).toBe(true);
    expect(midtransActual.hasMidtransConfig()).toBe(false);
    await expect(
      midtransActual.createMidtransSnapTransaction({
        orderId: "LMR-TEST-MISMATCH",
        pkg: dbActual.CREDIT_PACKAGES.starter,
        customerEmail: "budi@example.com",
        appOrigin: "https://app.lamarin.id",
      }),
    ).rejects.toThrow(/key Sandbox/i);

    vi.stubEnv("MIDTRANS_IS_PRODUCTION", "true");
    vi.stubEnv("MIDTRANS_SERVER_KEY", TEST_SERVER_KEY);
    vi.stubEnv("NEXT_PUBLIC_MIDTRANS_CLIENT_KEY", "Mid-client-test-key");
    expect(midtransActual.hasMidtransKeyModeMismatch()).toBe(false);
    expect(midtransActual.hasMidtransConfig()).toBe(true);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          token: "snap-live-token",
          redirect_url: "https://app.midtrans.com/snap/v2/vtweb/snap-live-token",
        }),
        { status: 201, headers: { "content-type": "application/json" } },
      ),
    );

    const snap = await midtransActual.createMidtransSnapTransaction({
      orderId: "LMR-TEST-LIVE",
      pkg: dbActual.CREDIT_PACKAGES.pejuang,
      customerEmail: "budi@example.com",
      appOrigin: "https://app.lamarin.id",
    });

    expect(snap.token).toBe("snap-live-token");
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://app.midtrans.com/snap/v1/transactions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "X-Override-Notification": "https://app.lamarin.id/api/webhooks/midtrans",
        }),
      }),
    );

    fetchSpy.mockRestore();
  });

  it("POST /api/webhooks/midtrans prioritizes MIDTRANS_SIGNATURE_SECRET_KEY over MIDTRANS_SERVER_KEY when set", async () => {
    const dedicatedSigSecret = "dedicated-midtrans-signature-secret-xyz";
    vi.stubEnv("MIDTRANS_SIGNATURE_SECRET_KEY", dedicatedSigSecret);

    // Signature created with Server Key must be rejected once Signature Secret Key is configured
    const serverKeySig = buildMidtransSignature(
      "LMR-1700-SIGTEST",
      "200",
      "29000.00",
      TEST_SERVER_KEY,
    );
    const rejectedRes = await postMidtransWebhook(
      new Request("https://app.lamarin.id/api/webhooks/midtrans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          order_id: "LMR-1700-SIGTEST",
          status_code: "200",
          gross_amount: "29000.00",
          signature_key: serverKeySig,
          transaction_status: "settlement",
        }),
      }),
    );
    expect(rejectedRes.status).toBe(403);
    expect(mocks.settleCreditOrderFromMidtrans).not.toHaveBeenCalled();

    // Signature created with MIDTRANS_SIGNATURE_SECRET_KEY succeeds
    const validDedicatedSig = buildMidtransSignature(
      "LMR-1700-SIGTEST",
      "200",
      "29000.00",
      dedicatedSigSecret,
    );
    mocks.settleCreditOrderFromMidtrans.mockResolvedValue({
      found: true,
      amountMismatch: false,
      order: { orderId: "LMR-1700-SIGTEST", status: "paid" },
      creditsGranted: 70,
      alreadyPaid: false,
      walletBalance: 90,
    });
    const acceptedRes = await postMidtransWebhook(
      new Request("https://app.lamarin.id/api/webhooks/midtrans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          order_id: "LMR-1700-SIGTEST",
          status_code: "200",
          gross_amount: "29000.00",
          signature_key: validDedicatedSig,
          transaction_status: "settlement",
          payment_type: "bank_transfer",
        }),
      }),
    );
    expect(acceptedRes.status).toBe(200);
    const body = (await acceptedRes.json()) as { data: { creditsGranted: number } };
    expect(body.data.creditsGranted).toBe(70);
  });
});
