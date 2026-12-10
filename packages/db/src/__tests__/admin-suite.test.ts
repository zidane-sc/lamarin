import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminAuditLogsCursorSchema, decodeCursorOrThrow } from "../pagination/cursor";

const mockState = vi.hoisted(() => ({
  selectQueue: [] as Array<Array<Record<string, unknown>>>,
  selectError: null as unknown,
  insertValues: [] as unknown[],
  insertQueue: [] as Array<Array<Record<string, unknown>>>,
  insertError: null as unknown,
  updateCalls: [] as Array<{ set: Record<string, unknown>; whereSql: string }>,
  updateQueue: [] as Array<Array<Record<string, unknown>>>,
  deleteCalls: [] as Array<{ whereSql: string; whereParams: unknown[] }>,
  deleteQueue: [] as Array<Array<Record<string, unknown>>>,
  pgQueries: [] as Array<{ sql: string; values: unknown[] }>,
  pgResponses: [] as unknown[][],
  txSelectQueue: [] as Array<Array<Record<string, unknown>>>,
  txInsertQueue: [] as Array<Array<Record<string, unknown>>>,
  txUpdateCalls: [] as Array<{ set: Record<string, unknown> }>,
}));

const dialect = new PgDialect();

function compileExpr(expr: SQL | undefined): { sql: string; params: unknown[] } {
  if (!expr) {
    return { sql: "", params: [] };
  }
  return dialect.sqlToQuery(expr);
}

vi.mock("../client", () => {
  const makeSelectChain = (queue: Array<Array<Record<string, unknown>>>) => {
    const chain = {
      from: vi.fn(() => chain),
      innerJoin: vi.fn(() => chain),
      leftJoin: vi.fn(() => chain),
      where: vi.fn(() => chain),
      orderBy: vi.fn(() => chain),
      groupBy: vi.fn(async () => queue.shift() ?? []),
      offset: vi.fn(() => chain),
      for: vi.fn(async () => queue.shift() ?? []),
      limit: vi.fn(() => {
        if (mockState.selectError) {
          return Promise.reject(mockState.selectError);
        }
        return Promise.resolve(queue.shift() ?? []);
      }),
    };
    return chain;
  };

  interface MockTx {
    select: () => unknown;
    insert: () => unknown;
    update: () => unknown;
  }

  const makeTx = (): MockTx => ({
    select: vi.fn(() => makeSelectChain(mockState.txSelectQueue)),
    insert: vi.fn(() => {
      const chain = {
        values: vi.fn(() => chain),
        onConflictDoNothing: vi.fn(() => chain),
        returning: vi.fn(async () => mockState.txInsertQueue.shift() ?? []),
      };
      return chain;
    }),
    update: vi.fn(() => {
      let setVal: Record<string, unknown> = {};
      const chain = {
        set: vi.fn((vals: Record<string, unknown>) => {
          setVal = vals;
          return chain;
        }),
        where: vi.fn(async () => {
          mockState.txUpdateCalls.push({ set: setVal });
          return [];
        }),
      };
      return chain;
    }),
  });

  const db = {
    select: vi.fn(() => makeSelectChain(mockState.selectQueue)),
    insert: vi.fn(() => {
      const chain = {
        values: vi.fn((values: unknown) => {
          mockState.insertValues.push(values);
          return chain;
        }),
        returning: vi.fn(async () => {
          if (mockState.insertError) {
            throw mockState.insertError;
          }
          return mockState.insertQueue.shift() ?? [];
        }),
      };
      return chain;
    }),
    update: vi.fn(() => {
      let setValues: Record<string, unknown> = {};
      const chain = {
        set: vi.fn((values: Record<string, unknown>) => {
          setValues = values;
          return chain;
        }),
        where: vi.fn((expr?: SQL) => {
          const compiled = compileExpr(expr);
          mockState.updateCalls.push({ set: setValues, whereSql: compiled.sql });
          return {
            returning: vi.fn(async () => mockState.updateQueue.shift() ?? []),
          };
        }),
      };
      return chain;
    }),
    delete: vi.fn(() => ({
      where: vi.fn((expr?: SQL) => {
        const compiled = compileExpr(expr);
        mockState.deleteCalls.push({
          whereSql: compiled.sql,
          whereParams: compiled.params,
        });
        return {
          returning: vi.fn(async () => mockState.deleteQueue.shift() ?? []),
        };
      }),
    })),
    transaction: vi.fn(async (cb: (tx: MockTx) => Promise<unknown>) => cb(makeTx())),
  };

  const pgClient = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    mockState.pgQueries.push({
      sql: strings.join("?"),
      values,
    });
    return mockState.pgResponses.shift() ?? [];
  });

  return {
    db,
    getPgClient: vi.fn(() => pgClient),
  };
});

import {
  bulkDeleteAdminJobs,
  bulkUpdateAdminJobs,
  deleteAdminFeedbackById,
  deleteAdminJobById,
  listAdminAuditLogs,
  recordAdminAuditLog,
} from "../repositories/admin";
import { getAdminAnalyticsDashboard } from "../repositories/admin-analytics";
import { listAdminCreditReferrals } from "../repositories/admin-credits";
import {
  adjustUserCreditsByAdmin,
  listAdminUsers,
  updateUserRoleByAdmin,
} from "../repositories/admin-users";
import { getPlatformQuotaSnapshot } from "../repositories/platform-quota";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID_1 = "33333333-3333-4333-8333-333333333333";
const JOB_ID_2 = "44444444-4444-4444-8444-444444444444";
const FEEDBACK_ID = "55555555-5555-4555-8555-555555555555";

describe("Admin Suite Repositories (Jobs CRUD, Users, Analytics, Credits, Audit Logs)", () => {
  beforeEach(() => {
    mockState.selectQueue = [];
    mockState.selectError = null;
    mockState.insertValues = [];
    mockState.insertQueue = [];
    mockState.insertError = null;
    mockState.updateCalls = [];
    mockState.updateQueue = [];
    mockState.deleteCalls = [];
    mockState.deleteQueue = [];
    mockState.pgQueries = [];
    mockState.pgResponses = [];
    mockState.txSelectQueue = [];
    mockState.txInsertQueue = [];
    mockState.txUpdateCalls = [];
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("Audit Logs & Feedback/Jobs Deletion", () => {
    it("recordAdminAuditLog gracefully returns null when table is missing (42P01)", async () => {
      mockState.insertError = { code: "42P01" };

      const id = await recordAdminAuditLog({
        adminUserId: ADMIN_ID,
        adminEmail: "admin@lamarin.id",
        action: "job.create",
        targetType: "job",
        targetId: JOB_ID_1,
        targetLabel: "Backend Engineer",
        summary: "Created manual job",
      });

      expect(id).toBeNull();
    });

    it("listAdminAuditLogs returns tableMissing: true on 42P01 and encodes keyset cursor when present", async () => {
      mockState.selectError = { code: "42P01" };
      const missingRes = await listAdminAuditLogs({ limit: 10 });
      expect(missingRes).toEqual({
        items: [],
        nextCursor: null,
        hasNextPage: false,
        tableMissing: true,
      });

      mockState.selectError = null;
      mockState.selectQueue.push([
        {
          id: JOB_ID_1,
          adminUserId: ADMIN_ID,
          adminEmail: "admin@lamarin.id",
          action: "job.create",
          targetType: "job",
          targetId: JOB_ID_2,
          targetLabel: "Frontend Intern",
          summary: "Added manual job",
          metadataJson: { sourcePortal: "manual" },
          createdAt: new Date("2026-12-08T03:00:00.000Z"),
          createdAtExact: "2026-12-08T03:00:00.123456Z",
        },
        {
          id: JOB_ID_2,
          adminUserId: ADMIN_ID,
          adminEmail: "admin@lamarin.id",
          action: "feedback.delete",
          targetType: "feedback",
          targetId: FEEDBACK_ID,
          targetLabel: "Spam",
          summary: "Deleted feedback",
          metadataJson: {},
          createdAt: new Date("2026-12-08T02:00:00.000Z"),
          createdAtExact: "2026-12-08T02:00:00.000000Z",
        },
      ]);

      const page = await listAdminAuditLogs({ limit: 1 });
      expect(page.hasNextPage).toBe(true);
      expect(page.items).toHaveLength(1);
      expect(page.nextCursor).toBeTruthy();

      const decoded = decodeCursorOrThrow(page.nextCursor as string, adminAuditLogsCursorSchema);
      expect(decoded.id).toBe(JOB_ID_1);
      expect(decoded.createdAt).toBe("2026-12-08T03:00:00.123456Z");
    });

    it("guards UUID format on deleteAdminFeedbackById & deleteAdminJobById and deduplicates bulk ops", async () => {
      expect(await deleteAdminFeedbackById("not-a-uuid")).toBeNull();
      expect(await deleteAdminJobById("not-a-uuid")).toBeNull();
      expect(mockState.deleteCalls).toHaveLength(0);

      mockState.deleteQueue.push([
        { id: FEEDBACK_ID, visitorName: "Visitor", visitorRole: "Mahasiswa" },
      ]);
      const deletedFb = await deleteAdminFeedbackById(FEEDBACK_ID);
      expect(deletedFb?.id).toBe(FEEDBACK_ID);

      mockState.updateQueue.push([{ id: JOB_ID_1 }, { id: JOB_ID_2 }]);
      const bulkUpd = await bulkUpdateAdminJobs({
        jobIds: [JOB_ID_1, "bad-uuid", JOB_ID_1, JOB_ID_2],
        action: "feature",
      });
      expect(bulkUpd.affectedCount).toBe(2);
      expect(mockState.updateCalls[0]?.set).toMatchObject({ isFeatured: true });

      mockState.deleteQueue.push([{ id: JOB_ID_1 }]);
      const bulkDel = await bulkDeleteAdminJobs([JOB_ID_1, "bad-id"]);
      expect(bulkDel.deletedCount).toBe(1);
    });
  });

  describe("Admin Users Credit Adjustment & Role Governance", () => {
    it("adjustUserCreditsByAdmin enforces delta bounds, reason length, and prevents negative wallet balance", async () => {
      const zeroRes = await adjustUserCreditsByAdmin({
        targetUserId: USER_ID,
        adminUserId: ADMIN_ID,
        adminEmail: "admin@lamarin.id",
        delta: 0,
        reason: "Valid reason",
      });
      expect(zeroRes.ok).toBe(false);
      if (!zeroRes.ok) {
        expect(zeroRes.reason).toBe("VALIDATION_ERROR");
      }

      const shortReason = await adjustUserCreditsByAdmin({
        targetUserId: USER_ID,
        adminUserId: ADMIN_ID,
        adminEmail: "admin@lamarin.id",
        delta: 10,
        reason: "ok",
      });
      expect(shortReason.ok).toBe(false);

      // Lock profile + wallet with 5 credits, attempt -10 deduction -> NEGATIVE_BALANCE
      mockState.txSelectQueue.push([
        { id: USER_ID, email: "user@lamarin.id", emailVerifiedAt: null },
      ]);
      mockState.txSelectQueue.push([
        {
          id: "wallet-1",
          userId: USER_ID,
          balance: 5,
          lifetimeEarned: 5,
          lifetimeSpent: 0,
        },
      ]);

      const negRes = await adjustUserCreditsByAdmin({
        targetUserId: USER_ID,
        adminUserId: ADMIN_ID,
        adminEmail: "admin@lamarin.id",
        delta: -10,
        reason: "Koreksi saldo manual",
      });
      expect(negRes.ok).toBe(false);
      if (!negRes.ok) {
        expect(negRes.reason).toBe("NEGATIVE_BALANCE");
      }
      expect(mockState.txUpdateCalls).toHaveLength(0);
    });

    it("adjustUserCreditsByAdmin applies positive delta, updates wallet, and writes audit log", async () => {
      mockState.txSelectQueue.push([
        { id: USER_ID, email: "user@lamarin.id", emailVerifiedAt: null },
      ]);
      mockState.txSelectQueue.push([
        {
          id: "wallet-1",
          userId: USER_ID,
          balance: 20,
          lifetimeEarned: 20,
          lifetimeSpent: 0,
        },
      ]);
      mockState.txInsertQueue.push([{ id: "tx-uuid-1" }]);
      mockState.insertQueue.push([{ id: "audit-1" }]);

      const okRes = await adjustUserCreditsByAdmin({
        targetUserId: USER_ID,
        adminUserId: ADMIN_ID,
        adminEmail: "admin@lamarin.id",
        delta: 25,
        reason: "Kompensasi kendala teknis PDF",
      });

      expect(okRes).toEqual({
        ok: true,
        userId: USER_ID,
        userEmail: "user@lamarin.id",
        previousBalance: 20,
        newBalance: 45,
        delta: 25,
        transactionId: "tx-uuid-1",
      });
      expect(mockState.txUpdateCalls[0]?.set).toMatchObject({
        balance: 45,
        lifetimeEarned: 45,
      });
      expect(mockState.insertValues).toHaveLength(1);
    });

    it("updateUserRoleByAdmin blocks self-demotion, unverified promotion, and last admin demotion", async () => {
      const selfDemote = await updateUserRoleByAdmin({
        targetUserId: ADMIN_ID,
        adminUserId: ADMIN_ID,
        adminEmail: "admin@lamarin.id",
        nextRole: "user",
      });
      expect(selfDemote.ok).toBe(false);
      if (!selfDemote.ok) {
        expect(selfDemote.reason).toBe("SELF_DEMOTION_FORBIDDEN");
      }

      mockState.txSelectQueue.push([
        { id: USER_ID, email: "unverified@lamarin.id", role: "user", emailVerifiedAt: null },
      ]);
      const unverifiedPromote = await updateUserRoleByAdmin({
        targetUserId: USER_ID,
        adminUserId: ADMIN_ID,
        adminEmail: "admin@lamarin.id",
        nextRole: "admin",
      });
      expect(unverifiedPromote.ok).toBe(false);
      if (!unverifiedPromote.ok) {
        expect(unverifiedPromote.reason).toBe("UNVERIFIED_USER");
      }

      // Only 1 admin exists in system -> cannot demote
      mockState.txSelectQueue.push([
        {
          id: USER_ID,
          email: "only-admin@lamarin.id",
          role: "admin",
          emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
        },
      ]);
      const lastAdmin = await updateUserRoleByAdmin({
        targetUserId: USER_ID,
        adminUserId: ADMIN_ID,
        adminEmail: "super@lamarin.id",
        nextRole: "user",
      });
      expect(lastAdmin.ok).toBe(false);
      if (!lastAdmin.ok) {
        expect(lastAdmin.reason).toBe("LAST_ADMIN_PROTECTED");
      }
    });

    it("listAdminUsers uses parameterized static CASE WHEN ordering without SQL interpolation", async () => {
      mockState.pgResponses.push([
        {
          totalUsers: 1,
          verifiedUsers: 1,
          unverifiedUsers: 0,
          adminUsers: 0,
          usersWithCv: 1,
          totalCirculatingCredits: 30,
        },
      ]);
      mockState.pgResponses.push([{ count: 1 }]);
      mockState.pgResponses.push([
        {
          id: USER_ID,
          email: "rina@kampus.ac.id",
          fullName: "Rina",
          avatarUrl: null,
          emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
          role: "user",
          preferredCity: "Bandung",
          preferredWorkMode: "remote",
          creditBalance: 30,
          lifetimeEarned: 30,
          lifetimeSpent: 0,
          referralCode: "LMR-ABC1234",
          cvCount: 1,
          activeCvScore: 84,
          savedAppsCount: 2,
          coverLettersCount: 1,
          aiCalls30d: 3,
          paidOrdersCount: 0,
          totalSpentIdr: 0,
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
          updatedAt: new Date("2026-12-01T00:00:00.000Z"),
        },
      ]);

      const res = await listAdminUsers({ q: "rina", sort: "credits_desc", page: 1, limit: 25 });
      expect(res.totalCount).toBe(1);
      expect(res.items[0]?.creditBalance).toBe(30);
      expect(mockState.pgQueries[2]?.sql).toContain("CASE WHEN");
      expect(mockState.pgQueries[2]?.values).toContain("%rina%");
    });
  });

  describe("Analytics Dashboard & Credit Referrals", () => {
    it("getAdminAnalyticsDashboard maps CTE payloads and enforces parameterized rangeDays", async () => {
      mockState.pgResponses.push([
        {
          totalUsers: 100,
          verifiedUsers: 80,
          unverifiedUsers: 20,
          adminUsers: 2,
          new24h: 5,
          new7d: 25,
          new30d: 75,
          withPreferences: 50,
          totalCvProfiles: 45,
          withCv: 40,
          withUnlockedCv: 12,
          avgCvScore: 79.4,
          readinessJson: [{ label: "Siap Melamar", count: 22 }],
          shareChannelsJson: [{ key: "linkedin", count: 10 }],
          totalMatchReviews: 120,
          deepAdviceCount: 30,
          avgMatchScore: 81.2,
          totalCoverLetters: 25,
          tonesJson: [{ key: "formal", count: 15 }],
          languagesJson: [{ key: "id", count: 20 }],
          trackerTotal: 60,
          withSavedApp: 35,
          trackerStatusJson: [{ key: "applied", count: 30 }],
          topSavedJobsJson: [],
        },
      ]);
      mockState.pgResponses.push([
        {
          total: 1200,
          active: 1100,
          archived: 100,
          featured: 20,
          vectorReady: 1090,
          salaryDisclosed: 500,
          manualOrPartner: 5,
          stale14d: 10,
          byPortalJson: [{ key: "glints", count: 400 }],
          byClusterJson: [{ key: "software-it", count: 500 }],
          byWorkModeJson: [{ key: "remote", count: 300 }],
          byEmploymentTypeJson: [{ key: "internship", count: 600 }],
          byExperienceLevelJson: [{ key: "fresh_grad", count: 450 }],
          topCitiesJson: [{ city: "Jakarta", count: 420 }],
        },
      ]);
      mockState.pgResponses.push([
        {
          totalCirculatingCredits: 2500,
          totalLifetimeEarned: 3500,
          totalLifetimeSpent: 1000,
          activeStreaks3Plus: 14,
          totalPaidOrders: 8,
          totalRevenueIdr: 232_000,
          revenue30dIdr: 232_000,
          revenue7dIdr: 88_000,
          ordersByStatusJson: [{ key: "paid", count: 8 }],
          ordersByPackageJson: [{ packageKey: "pejuang", paidCount: 8, revenueIdr: 232_000 }],
          paymentMethodsJson: [{ paymentType: "qris", count: 6, revenueIdr: 174_000 }],
          missionClaimsJson: [{ key: "signup_verified", count: 80 }],
          pendingMissionSubmissions: 3,
          approvedMissionSubmissions: 15,
          rejectedMissionSubmissions: 2,
          referralsTotal: 10,
          referralsRewarded: 7,
          referralsPending: 2,
          referralsRejected: 1,
          txVolume30dJson: [{ txType: "topup_purchase", txCount: 8, netCredits: 560 }],
        },
      ]);
      mockState.pgResponses.push([
        {
          aiCalls24h: 40,
          aiSuccess24h: 38,
          aiCalls7d: 250,
          aiAvgLatencyMs7d: 620,
          aiP95LatencyMs7d: 1450,
          queryCacheActiveEntries: 18,
          queryCacheTotalHits: 64,
          activeRateLimitBuckets: 4,
          totalFeedbackCount: 12,
          avgUsability: 4.8,
          avgUi: 4.9,
          avgBusinessValue: 4.7,
          recentScrapeRuns24hSuccess: 6,
          recentScrapeRuns24hFailed: 0,
          dbSizeBytes: 125_829_120,
          cvStorageBytes: 10_485_760,
          missionProofStorageBytes: 2_097_152,
          gemini429_24h: 1,
          geminiAuthErrors24h: 0,
        },
      ]);
      mockState.pgResponses.push([
        {
          date: "2026-12-08",
          newUsers: 5,
          cvReviews: 3,
          aiCalls: 40,
          savedApps: 12,
          paidOrders: 2,
          revenueIdr: 58_000,
        },
      ]);

      const dashboard = await getAdminAnalyticsDashboard(7);
      expect(dashboard.rangeDays).toBe(7);
      expect(dashboard.users.total).toBe(100);
      expect(dashboard.jobs.active).toBe(1100);
      expect(dashboard.creditsAndRevenue.totalRevenueIdr).toBe(232_000);
      expect(dashboard.systemAndFeedback.aiSuccessRate24h).toBe(95);
      expect(dashboard.systemAndFeedback.dbSizeBytes).toBe(125_829_120);
      expect(dashboard.systemAndFeedback.storageTrackedBytes).toBe(12_582_912);
      expect(dashboard.systemAndFeedback.gemini429_24h).toBe(1);
      expect(dashboard.dailySeries).toHaveLength(1);
    });

    it("getPlatformQuotaSnapshot maps DB size, storage sizes, Gemini events, and signup proxy", async () => {
      mockState.pgResponses.push([
        {
          dbSizeBytes: "209715200",
          cvStorageBytes: "52428800",
          missionProofStorageBytes: "10485760",
          gemini429_24h: 2,
          geminiAuthErrors24h: 1,
          newSignups24h: 14,
          activeJobs: 420,
        },
      ]);

      const snapshot = await getPlatformQuotaSnapshot();
      expect(snapshot).toEqual({
        dbSizeBytes: 209_715_200,
        dbLimitBytes: 500 * 1024 * 1024,
        storageTrackedBytes: 62_914_560,
        cvStorageBytes: 52_428_800,
        missionProofStorageBytes: 10_485_760,
        storageLimitBytes: 1024 * 1024 * 1024,
        gemini429_24h: 2,
        geminiAuthErrors24h: 1,
        newSignups24h: 14,
        brevoDailyLimitEstimate: 300,
        activeJobs: 420,
      });
    });

    it("listAdminCreditReferrals returns summary & paginated referrals", async () => {
      mockState.pgResponses.push([{ total: 4, rewarded: 3, pending: 1, rejected: 0 }]);
      mockState.pgResponses.push([{ count: 1 }]);
      mockState.pgResponses.push([
        {
          id: "ref-1",
          inviterUserId: ADMIN_ID,
          inviterEmail: "inviter@lamarin.id",
          inviterFullName: "Inviter",
          inviteeUserId: USER_ID,
          inviteeEmail: "invitee@lamarin.id",
          inviteeFullName: "Invitee",
          inviteeCanonicalEmail: "invitee@lamarin.id",
          referralCodeUsed: "LMR-XYZ1234",
          status: "rewarded",
          inviterCredits: 15,
          inviteeCredits: 5,
          rewardedAt: new Date("2026-12-08T01:00:00.000Z"),
          createdAt: new Date("2026-12-08T01:00:00.000Z"),
        },
      ]);

      const result = await listAdminCreditReferrals({ status: "rewarded", q: "XYZ" });
      expect(result.summary.rewarded).toBe(3);
      expect(result.items[0]?.referralCodeUsed).toBe("LMR-XYZ1234");
    });
  });
});
