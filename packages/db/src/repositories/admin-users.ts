import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import { CREDIT_MISSIONS, CREDIT_PACKAGES } from "../credits/constants";
import {
  type AiActionType,
  type AiUsageStatus,
  type ApplicationStatus,
  aiUsageLogs,
  type CategoryCluster,
  type CoverLetterLanguage,
  type CoverLetterTone,
  coverLetters,
  creditOrders,
  creditReferrals,
  creditTransactions,
  creditWallets,
  cvProfiles,
  type EmploymentType,
  type ExperienceLevel,
  jobs,
  missionClaims,
  missionSubmissions,
  type ProfileRole,
  profiles,
  type ShareChannel,
  savedApplications,
  type WorkMode,
} from "../schema/index";
import { recordAdminAuditLog } from "./admin";
import { escapeLikePattern, isValidUuid } from "./jobs";

export const DEFAULT_ADMIN_USERS_LIMIT = 25 as const;
export const MAX_ADMIN_USERS_LIMIT = 100 as const;

export type AdminUsersVerifiedFilter = "all" | "verified" | "unverified";
export type AdminUsersRoleFilter = "all" | ProfileRole;
export type AdminUsersCvFilter = "all" | "yes" | "no";
export type AdminUsersSortOption = "newest" | "credits_desc" | "spent_desc" | "apps_desc";

export interface AdminUsersSummaryDto {
  totalUsers: number;
  verifiedUsers: number;
  unverifiedUsers: number;
  adminUsers: number;
  usersWithCv: number;
  totalCirculatingCredits: number;
}

export interface AdminUserListItemDto {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  emailVerifiedAt: Date | null;
  role: ProfileRole;
  preferredCity: string | null;
  preferredWorkMode: WorkMode | null;
  creditBalance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  referralCode: string | null;
  cvCount: number;
  activeCvScore: number | null;
  savedAppsCount: number;
  coverLettersCount: number;
  aiCalls30d: number;
  paidOrdersCount: number;
  totalSpentIdr: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListAdminUsersInput {
  q?: string | null;
  verified?: AdminUsersVerifiedFilter | null;
  role?: AdminUsersRoleFilter | null;
  hasCv?: AdminUsersCvFilter | null;
  sort?: AdminUsersSortOption | null;
  page?: number;
  limit?: number;
}

export interface ListAdminUsersResult {
  summary: AdminUsersSummaryDto;
  items: AdminUserListItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminUserCvSummaryDto {
  id: string;
  label: string;
  targetRole: string | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  isActive: boolean;
  shareUnlockedAt: Date | null;
  shareChannel: ShareChannel | null;
  overallScore: number | null;
  readinessLabel: string | null;
  createdAt: Date;
}

export interface AdminUserSavedAppDto {
  id: string;
  jobId: string;
  jobTitle: string;
  companyName: string;
  sourcePortal: string;
  status: ApplicationStatus;
  appliedAt: Date | null;
  updatedAt: Date;
}

export interface AdminUserCoverLetterDto {
  id: string;
  jobId: string;
  jobTitle: string;
  companyName: string;
  tone: CoverLetterTone;
  language: CoverLetterLanguage;
  createdAt: Date;
}

export interface AdminUserAiLogDto {
  id: string;
  actionType: AiActionType;
  status: AiUsageStatus;
  latencyMs: number | null;
  metadataJson: Record<string, unknown>;
  createdAt: Date;
}

export interface AdminUserDetailDto {
  profile: {
    id: string;
    email: string;
    fullName: string | null;
    avatarUrl: string | null;
    emailVerifiedAt: Date | null;
    role: ProfileRole;
    preferredCity: string | null;
    preferredWorkMode: WorkMode | null;
    preferredClusters: CategoryCluster[];
    preferredRoles: string[];
    preferredEmploymentTypes: EmploymentType[];
    preferredExperienceLevels: ExperienceLevel[];
    preferredSalaryMin: number | null;
    preferSalaryDisclosed: boolean;
    createdAt: Date;
    updatedAt: Date;
  };
  wallet: {
    exists: boolean;
    balance: number;
    lifetimeEarned: number;
    lifetimeSpent: number;
    referralCode: string | null;
    currentCheckinStreak: number;
    lastCheckinDate: string | null;
  };
  cvProfiles: AdminUserCvSummaryDto[];
  applicationBreakdown: {
    total: number;
    saved: number;
    applied: number;
    interview: number;
    offer: number;
    rejected: number;
  };
  recentApplications: AdminUserSavedAppDto[];
  coverLettersCount: number;
  recentCoverLetters: AdminUserCoverLetterDto[];
  aiStats30d: {
    totalCalls: number;
    successCalls: number;
    fallbackOrErrorCalls: number;
    rateLimitedCalls: number;
  };
  recentAiLogs: AdminUserAiLogDto[];
  recentTransactions: Array<{
    id: string;
    txType: string;
    amount: number;
    balanceAfter: number;
    description: string;
    referenceType: string | null;
    referenceId: string | null;
    createdAt: Date;
  }>;
  recentOrders: Array<{
    id: string;
    orderId: string;
    packageKey: string;
    packageName: string;
    creditsAmount: number;
    grossAmountIdr: number;
    status: string;
    paymentType: string | null;
    paidAt: Date | null;
    createdAt: Date;
  }>;
  missionClaims: Array<{
    id: string;
    missionKey: string;
    periodKey: string;
    creditsAwarded: number;
    createdAt: Date;
  }>;
  missionSubmissions: Array<{
    id: string;
    missionKey: string;
    status: string;
    creditsAwarded: number;
    rejectionReason: string | null;
    createdAt: Date;
  }>;
  referralInfo: {
    referredBy: {
      inviterEmail: string;
      referralCodeUsed: string;
      status: string;
      createdAt: Date;
    } | null;
    referralsSentCount: number;
    referralsRewardedCount: number;
  };
}

export type AdjustUserCreditsResult =
  | {
      ok: true;
      userId: string;
      userEmail: string;
      previousBalance: number;
      newBalance: number;
      delta: number;
      transactionId: string;
    }
  | {
      ok: false;
      reason: "NOT_FOUND" | "VALIDATION_ERROR" | "NEGATIVE_BALANCE";
      message: string;
    };

export type UpdateUserRoleResult =
  | {
      ok: true;
      unchanged: boolean;
      userId: string;
      email: string;
      previousRole: ProfileRole;
      role: ProfileRole;
    }
  | {
      ok: false;
      reason:
        | "NOT_FOUND"
        | "VALIDATION_ERROR"
        | "SELF_DEMOTION_FORBIDDEN"
        | "LAST_ADMIN_PROTECTED"
        | "UNVERIFIED_USER";
      message: string;
    };

const REFERRAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateReferralCodeCandidate(): string {
  const bytes = randomBytes(7);
  let suffix = "";
  for (let i = 0; i < 7; i += 1) {
    const idx = (bytes[i] ?? 0) % REFERRAL_ALPHABET.length;
    suffix += REFERRAL_ALPHABET[idx];
  }
  return `LMR-${suffix}`;
}

function toNonNegInt(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.trunc(num)) : 0;
}

function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(1, Math.min(max, Math.trunc(limit)));
}

export async function listAdminUsers(
  input: ListAdminUsersInput = {},
): Promise<ListAdminUsersResult> {
  const pageSize = clampLimit(input.limit, DEFAULT_ADMIN_USERS_LIMIT, MAX_ADMIN_USERS_LIMIT);
  const page =
    typeof input.page === "number" && Number.isFinite(input.page)
      ? Math.max(1, Math.trunc(input.page))
      : 1;
  const offset = (page - 1) * pageSize;
  const client = getPgClient("pooler");

  const normalizedQ = input.q?.trim() ?? "";
  const qPattern = normalizedQ.length > 0 ? `%${escapeLikePattern(normalizedQ)}%` : null;
  const verifiedFilter = input.verified ?? "all";
  const roleFilter = input.role ?? "all";
  const hasCvFilter = input.hasCv ?? "all";
  const sort = input.sort ?? "newest";

  const summaryPromise = client<
    Array<{
      totalUsers: number;
      verifiedUsers: number;
      unverifiedUsers: number;
      adminUsers: number;
      usersWithCv: number;
      totalCirculatingCredits: number;
    }>
  >`
    SELECT
      (SELECT count(*)::int FROM public.profiles) AS "totalUsers",
      (SELECT count(*)::int FROM public.profiles WHERE email_verified_at IS NOT NULL) AS "verifiedUsers",
      (SELECT count(*)::int FROM public.profiles WHERE email_verified_at IS NULL) AS "unverifiedUsers",
      (SELECT count(*)::int FROM public.profiles WHERE role = 'admin') AS "adminUsers",
      (SELECT count(DISTINCT user_id)::int FROM public.cv_profiles) AS "usersWithCv",
      (SELECT COALESCE(sum(balance), 0)::float8 FROM public.credit_wallets) AS "totalCirculatingCredits"
  `;

  const countPromise = client<Array<{ count: number }>>`
    SELECT count(*)::int AS "count"
    FROM public.profiles p
    LEFT JOIN public.credit_wallets cw ON cw.user_id = p.id
    WHERE (${qPattern}::text IS NULL OR p.email ILIKE ${qPattern} ESCAPE '\\' OR COALESCE(p.full_name, '') ILIKE ${qPattern} ESCAPE '\\' OR COALESCE(cw.referral_code, '') ILIKE ${qPattern} ESCAPE '\\')
      AND (${verifiedFilter}::text = 'all' OR (${verifiedFilter}::text = 'verified' AND p.email_verified_at IS NOT NULL) OR (${verifiedFilter}::text = 'unverified' AND p.email_verified_at IS NULL))
      AND (${roleFilter}::text = 'all' OR p.role = ${roleFilter}::text)
      AND (${hasCvFilter}::text = 'all'
        OR (${hasCvFilter}::text = 'yes' AND EXISTS (SELECT 1 FROM public.cv_profiles cv WHERE cv.user_id = p.id))
        OR (${hasCvFilter}::text = 'no' AND NOT EXISTS (SELECT 1 FROM public.cv_profiles cv WHERE cv.user_id = p.id)))
  `;

  const listPromise = client<
    Array<{
      id: string;
      email: string;
      fullName: string | null;
      avatarUrl: string | null;
      emailVerifiedAt: Date | null;
      role: ProfileRole;
      preferredCity: string | null;
      preferredWorkMode: WorkMode | null;
      creditBalance: number;
      lifetimeEarned: number;
      lifetimeSpent: number;
      referralCode: string | null;
      createdAt: Date;
      updatedAt: Date;
    }>
  >`
    SELECT
      p.id,
      p.email,
      p.full_name AS "fullName",
      p.avatar_url AS "avatarUrl",
      p.email_verified_at AS "emailVerifiedAt",
      p.role,
      p.preferred_city AS "preferredCity",
      p.preferred_work_mode AS "preferredWorkMode",
      COALESCE(cw.balance, 0)::int AS "creditBalance",
      COALESCE(cw.lifetime_earned, 0)::int AS "lifetimeEarned",
      COALESCE(cw.lifetime_spent, 0)::int AS "lifetimeSpent",
      cw.referral_code AS "referralCode",
      p.created_at AS "createdAt",
      p.updated_at AS "updatedAt"
    FROM public.profiles p
    LEFT JOIN public.credit_wallets cw ON cw.user_id = p.id
    LEFT JOIN (
      SELECT user_id, count(*)::int AS cnt
      FROM public.saved_applications
      GROUP BY user_id
    ) sa_cnt ON sa_cnt.user_id = p.id
    WHERE (${qPattern}::text IS NULL OR p.email ILIKE ${qPattern} ESCAPE '\\' OR COALESCE(p.full_name, '') ILIKE ${qPattern} ESCAPE '\\' OR COALESCE(cw.referral_code, '') ILIKE ${qPattern} ESCAPE '\\')
      AND (${verifiedFilter}::text = 'all' OR (${verifiedFilter}::text = 'verified' AND p.email_verified_at IS NOT NULL) OR (${verifiedFilter}::text = 'unverified' AND p.email_verified_at IS NULL))
      AND (${roleFilter}::text = 'all' OR p.role = ${roleFilter}::text)
      AND (${hasCvFilter}::text = 'all'
        OR (${hasCvFilter}::text = 'yes' AND EXISTS (SELECT 1 FROM public.cv_profiles cv WHERE cv.user_id = p.id))
        OR (${hasCvFilter}::text = 'no' AND NOT EXISTS (SELECT 1 FROM public.cv_profiles cv WHERE cv.user_id = p.id)))
    ORDER BY
      CASE WHEN ${sort}::text = 'credits_desc' THEN COALESCE(cw.balance, 0) END DESC NULLS LAST,
      CASE WHEN ${sort}::text = 'spent_desc' THEN COALESCE(cw.lifetime_spent, 0) END DESC NULLS LAST,
      CASE WHEN ${sort}::text = 'apps_desc' THEN COALESCE(sa_cnt.cnt, 0) END DESC NULLS LAST,
      p.created_at DESC,
      p.id DESC
    LIMIT ${pageSize}
    OFFSET ${offset}
  `;

  const [summaryRows, countRows, userRows] = await Promise.all([
    summaryPromise,
    countPromise,
    listPromise,
  ]);

  const totalCount = toNonNegInt(countRows[0]?.count);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const userIds = userRows.map((row) => row.id);

  const cvStatsMap = new Map<string, { cvCount: number; activeCvScore: number | null }>();
  const appsMap = new Map<string, number>();
  const coverLetterMap = new Map<string, number>();
  const aiCallsMap = new Map<string, number>();
  const paidOrdersMap = new Map<string, { count: number; totalIdr: number }>();

  if (userIds.length > 0) {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [cvStats, appCounts, clCounts, aiCounts, orderCounts] = await Promise.all([
      db
        .select({
          userId: cvProfiles.userId,
          cvCount: sql<number>`count(*)::int`,
          activeCvScore: sql<
            number | null
          >`MAX(CASE WHEN ${cvProfiles.isActive} AND (${cvProfiles.reviewJson}->>'overall_score') ~ '^[0-9]+(\\.[0-9]+)?$' THEN ROUND((${cvProfiles.reviewJson}->>'overall_score')::numeric)::int ELSE NULL END)`,
        })
        .from(cvProfiles)
        .where(inArray(cvProfiles.userId, userIds))
        .groupBy(cvProfiles.userId),
      db
        .select({
          userId: savedApplications.userId,
          count: sql<number>`count(*)::int`,
        })
        .from(savedApplications)
        .where(inArray(savedApplications.userId, userIds))
        .groupBy(savedApplications.userId),
      db
        .select({
          userId: coverLetters.userId,
          count: sql<number>`count(*)::int`,
        })
        .from(coverLetters)
        .where(inArray(coverLetters.userId, userIds))
        .groupBy(coverLetters.userId),
      db
        .select({
          userId: aiUsageLogs.userId,
          count: sql<number>`count(*)::int`,
        })
        .from(aiUsageLogs)
        .where(and(inArray(aiUsageLogs.userId, userIds), gte(aiUsageLogs.createdAt, thirtyDaysAgo)))
        .groupBy(aiUsageLogs.userId),
      db
        .select({
          userId: creditOrders.userId,
          count: sql<number>`count(*)::int`,
          totalIdr: sql<number>`COALESCE(sum(${creditOrders.grossAmountIdr}), 0)::float8`,
        })
        .from(creditOrders)
        .where(and(inArray(creditOrders.userId, userIds), eq(creditOrders.status, "paid")))
        .groupBy(creditOrders.userId),
    ]);

    for (const row of cvStats) {
      cvStatsMap.set(row.userId, {
        cvCount: toNonNegInt(row.cvCount),
        activeCvScore:
          row.activeCvScore !== null && row.activeCvScore !== undefined
            ? toNonNegInt(row.activeCvScore)
            : null,
      });
    }
    for (const row of appCounts) {
      appsMap.set(row.userId, toNonNegInt(row.count));
    }
    for (const row of clCounts) {
      coverLetterMap.set(row.userId, toNonNegInt(row.count));
    }
    for (const row of aiCounts) {
      aiCallsMap.set(row.userId, toNonNegInt(row.count));
    }
    for (const row of orderCounts) {
      paidOrdersMap.set(row.userId, {
        count: toNonNegInt(row.count),
        totalIdr: toNonNegInt(row.totalIdr),
      });
    }
  }

  const summary = summaryRows[0];
  return {
    summary: {
      totalUsers: toNonNegInt(summary?.totalUsers),
      verifiedUsers: toNonNegInt(summary?.verifiedUsers),
      unverifiedUsers: toNonNegInt(summary?.unverifiedUsers),
      adminUsers: toNonNegInt(summary?.adminUsers),
      usersWithCv: toNonNegInt(summary?.usersWithCv),
      totalCirculatingCredits: toNonNegInt(summary?.totalCirculatingCredits),
    },
    items: userRows.map((row) => {
      const cv = cvStatsMap.get(row.id);
      const orders = paidOrdersMap.get(row.id);
      return {
        ...row,
        creditBalance: toNonNegInt(row.creditBalance),
        lifetimeEarned: toNonNegInt(row.lifetimeEarned),
        lifetimeSpent: toNonNegInt(row.lifetimeSpent),
        cvCount: cv?.cvCount ?? 0,
        activeCvScore: cv?.activeCvScore ?? null,
        savedAppsCount: appsMap.get(row.id) ?? 0,
        coverLettersCount: coverLetterMap.get(row.id) ?? 0,
        aiCalls30d: aiCallsMap.get(row.id) ?? 0,
        paidOrdersCount: orders?.count ?? 0,
        totalSpentIdr: orders?.totalIdr ?? 0,
      };
    }),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function getAdminUserDetail(userId: string): Promise<AdminUserDetailDto | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const normalizedId = userId.trim();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [
    profileRows,
    walletRows,
    cvRows,
    appBreakdownRows,
    recentAppsRows,
    clCountRows,
    recentClRows,
    aiAggRows,
    recentAiRows,
    txRows,
    orderRows,
    claimRows,
    submissionRows,
    referredByRows,
    referralsSentRows,
  ] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.id, normalizedId)).limit(1),
    db.select().from(creditWallets).where(eq(creditWallets.userId, normalizedId)).limit(1),
    db
      .select({
        id: cvProfiles.id,
        label: cvProfiles.label,
        targetRole: cvProfiles.targetRole,
        fileName: cvProfiles.fileName,
        fileSizeBytes: cvProfiles.fileSizeBytes,
        isActive: cvProfiles.isActive,
        shareUnlockedAt: cvProfiles.shareUnlockedAt,
        shareChannel: cvProfiles.shareChannel,
        overallScore: sql<
          number | null
        >`CASE WHEN (${cvProfiles.reviewJson}->>'overall_score') ~ '^[0-9]+(\\.[0-9]+)?$' THEN ROUND((${cvProfiles.reviewJson}->>'overall_score')::numeric)::int ELSE NULL END`,
        readinessLabel: sql<string | null>`(${cvProfiles.reviewJson}->>'readiness_label')`,
        createdAt: cvProfiles.createdAt,
      })
      .from(cvProfiles)
      .where(eq(cvProfiles.userId, normalizedId))
      .orderBy(desc(cvProfiles.isActive), desc(cvProfiles.createdAt))
      .limit(20),
    db
      .select({
        status: savedApplications.status,
        count: sql<number>`count(*)::int`,
      })
      .from(savedApplications)
      .where(eq(savedApplications.userId, normalizedId))
      .groupBy(savedApplications.status),
    db
      .select({
        id: savedApplications.id,
        jobId: savedApplications.jobId,
        jobTitle: jobs.title,
        companyName: jobs.companyName,
        sourcePortal: jobs.sourcePortal,
        status: savedApplications.status,
        appliedAt: savedApplications.appliedAt,
        updatedAt: savedApplications.updatedAt,
      })
      .from(savedApplications)
      .innerJoin(jobs, eq(savedApplications.jobId, jobs.id))
      .where(eq(savedApplications.userId, normalizedId))
      .orderBy(desc(savedApplications.updatedAt))
      .limit(12),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(coverLetters)
      .where(eq(coverLetters.userId, normalizedId)),
    db
      .select({
        id: coverLetters.id,
        jobId: coverLetters.jobId,
        jobTitle: jobs.title,
        companyName: jobs.companyName,
        tone: coverLetters.tone,
        language: coverLetters.language,
        createdAt: coverLetters.createdAt,
      })
      .from(coverLetters)
      .innerJoin(jobs, eq(coverLetters.jobId, jobs.id))
      .where(eq(coverLetters.userId, normalizedId))
      .orderBy(desc(coverLetters.createdAt))
      .limit(10),
    db
      .select({
        totalCalls: sql<number>`count(*)::int`,
        successCalls: sql<number>`count(*) FILTER (WHERE ${aiUsageLogs.status} = 'success')::int`,
        fallbackOrErrorCalls: sql<number>`count(*) FILTER (WHERE ${aiUsageLogs.status} IN ('fallback', 'error'))::int`,
        rateLimitedCalls: sql<number>`count(*) FILTER (WHERE ${aiUsageLogs.status} = 'rate_limited')::int`,
      })
      .from(aiUsageLogs)
      .where(and(eq(aiUsageLogs.userId, normalizedId), gte(aiUsageLogs.createdAt, thirtyDaysAgo))),
    db
      .select({
        id: aiUsageLogs.id,
        actionType: aiUsageLogs.actionType,
        status: aiUsageLogs.status,
        latencyMs: aiUsageLogs.latencyMs,
        metadataJson: aiUsageLogs.metadataJson,
        createdAt: aiUsageLogs.createdAt,
      })
      .from(aiUsageLogs)
      .where(eq(aiUsageLogs.userId, normalizedId))
      .orderBy(desc(aiUsageLogs.createdAt))
      .limit(15),
    db
      .select({
        id: creditTransactions.id,
        txType: creditTransactions.txType,
        amount: creditTransactions.amount,
        balanceAfter: creditTransactions.balanceAfter,
        description: creditTransactions.description,
        referenceType: creditTransactions.referenceType,
        referenceId: creditTransactions.referenceId,
        createdAt: creditTransactions.createdAt,
      })
      .from(creditTransactions)
      .where(eq(creditTransactions.userId, normalizedId))
      .orderBy(desc(creditTransactions.createdAt), desc(creditTransactions.id))
      .limit(30),
    db
      .select({
        id: creditOrders.id,
        orderId: creditOrders.orderId,
        packageKey: creditOrders.packageKey,
        creditsAmount: creditOrders.creditsAmount,
        grossAmountIdr: creditOrders.grossAmountIdr,
        status: creditOrders.status,
        paymentType: creditOrders.paymentType,
        paidAt: creditOrders.paidAt,
        createdAt: creditOrders.createdAt,
      })
      .from(creditOrders)
      .where(eq(creditOrders.userId, normalizedId))
      .orderBy(desc(creditOrders.createdAt), desc(creditOrders.id))
      .limit(20),
    db
      .select({
        id: missionClaims.id,
        missionKey: missionClaims.missionKey,
        periodKey: missionClaims.periodKey,
        creditsAwarded: missionClaims.creditsAwarded,
        createdAt: missionClaims.createdAt,
      })
      .from(missionClaims)
      .where(eq(missionClaims.userId, normalizedId))
      .orderBy(desc(missionClaims.createdAt))
      .limit(25),
    db
      .select({
        id: missionSubmissions.id,
        missionKey: missionSubmissions.missionKey,
        status: missionSubmissions.status,
        creditsAwarded: missionSubmissions.creditsAwarded,
        rejectionReason: missionSubmissions.rejectionReason,
        createdAt: missionSubmissions.createdAt,
      })
      .from(missionSubmissions)
      .where(eq(missionSubmissions.userId, normalizedId))
      .orderBy(desc(missionSubmissions.createdAt))
      .limit(10),
    db
      .select({
        inviterEmail: profiles.email,
        referralCodeUsed: creditReferrals.referralCodeUsed,
        status: creditReferrals.status,
        createdAt: creditReferrals.createdAt,
      })
      .from(creditReferrals)
      .innerJoin(profiles, eq(creditReferrals.inviterUserId, profiles.id))
      .where(eq(creditReferrals.inviteeUserId, normalizedId))
      .limit(1),
    db
      .select({
        total: sql<number>`count(*)::int`,
        rewarded: sql<number>`count(*) FILTER (WHERE ${creditReferrals.status} = 'rewarded')::int`,
      })
      .from(creditReferrals)
      .where(eq(creditReferrals.inviterUserId, normalizedId)),
  ]);

  const profile = profileRows[0];
  if (!profile) {
    return null;
  }

  const wallet = walletRows[0];
  const appBreakdown = {
    total: 0,
    saved: 0,
    applied: 0,
    interview: 0,
    offer: 0,
    rejected: 0,
  };
  for (const row of appBreakdownRows) {
    const cnt = toNonNegInt(row.count);
    appBreakdown.total += cnt;
    if (row.status in appBreakdown) {
      appBreakdown[row.status] = cnt;
    }
  }

  const aiAgg = aiAggRows[0];
  const refSent = referralsSentRows[0];

  return {
    profile: {
      ...profile,
      preferredClusters: Array.isArray(profile.preferredClusters) ? profile.preferredClusters : [],
      preferredRoles: Array.isArray(profile.preferredRoles) ? profile.preferredRoles : [],
      preferredEmploymentTypes: Array.isArray(profile.preferredEmploymentTypes)
        ? profile.preferredEmploymentTypes
        : [],
      preferredExperienceLevels: Array.isArray(profile.preferredExperienceLevels)
        ? profile.preferredExperienceLevels
        : [],
    },
    wallet: {
      exists: Boolean(wallet),
      balance: wallet?.balance ?? 0,
      lifetimeEarned: wallet?.lifetimeEarned ?? 0,
      lifetimeSpent: wallet?.lifetimeSpent ?? 0,
      referralCode: wallet?.referralCode ?? null,
      currentCheckinStreak: wallet?.currentCheckinStreak ?? 0,
      lastCheckinDate: wallet?.lastCheckinDate ?? null,
    },
    cvProfiles: cvRows.map((row) => ({
      ...row,
      overallScore:
        row.overallScore !== null && row.overallScore !== undefined
          ? toNonNegInt(row.overallScore)
          : null,
    })),
    applicationBreakdown: appBreakdown,
    recentApplications: recentAppsRows,
    coverLettersCount: toNonNegInt(clCountRows[0]?.count),
    recentCoverLetters: recentClRows,
    aiStats30d: {
      totalCalls: toNonNegInt(aiAgg?.totalCalls),
      successCalls: toNonNegInt(aiAgg?.successCalls),
      fallbackOrErrorCalls: toNonNegInt(aiAgg?.fallbackOrErrorCalls),
      rateLimitedCalls: toNonNegInt(aiAgg?.rateLimitedCalls),
    },
    recentAiLogs: recentAiRows.map((row) => ({
      ...row,
      metadataJson: row.metadataJson ?? {},
    })),
    recentTransactions: txRows,
    recentOrders: orderRows.map((row) => ({
      ...row,
      packageName: CREDIT_PACKAGES[row.packageKey]?.name ?? row.packageKey,
    })),
    missionClaims: claimRows,
    missionSubmissions: submissionRows,
    referralInfo: {
      referredBy: referredByRows[0] ?? null,
      referralsSentCount: toNonNegInt(refSent?.total),
      referralsRewardedCount: toNonNegInt(refSent?.rewarded),
    },
  };
}

export async function adjustUserCreditsByAdmin(input: {
  targetUserId: string;
  adminUserId: string;
  adminEmail: string;
  delta: number;
  reason: string;
}): Promise<AdjustUserCreditsResult> {
  if (!isValidUuid(input.targetUserId) || !isValidUuid(input.adminUserId)) {
    return {
      ok: false,
      reason: "VALIDATION_ERROR",
      message: "ID pengguna atau admin tidak valid.",
    };
  }

  if (!Number.isInteger(input.delta) || input.delta === 0 || Math.abs(input.delta) > 10_000) {
    return {
      ok: false,
      reason: "VALIDATION_ERROR",
      message: "Perubahan kredit harus bilangan bulat non-nol antara -10.000 hingga +10.000.",
    };
  }

  const cleanReason = input.reason.trim();
  if (cleanReason.length < 4 || cleanReason.length > 240) {
    return {
      ok: false,
      reason: "VALIDATION_ERROR",
      message: "Alasan penyesuaian kredit wajib diisi 4–240 karakter.",
    };
  }

  const targetUserId = input.targetUserId.trim();
  const adminUserId = input.adminUserId.trim();

  const txResult = await db.transaction<AdjustUserCreditsResult>(async (tx) => {
    const profileRows = await tx
      .select({
        id: profiles.id,
        email: profiles.email,
        emailVerifiedAt: profiles.emailVerifiedAt,
      })
      .from(profiles)
      .where(eq(profiles.id, targetUserId))
      .for("update");

    const targetProfile = profileRows[0];
    if (!targetProfile) {
      return {
        ok: false,
        reason: "NOT_FOUND",
        message: "Pengguna tidak ditemukan.",
      };
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        await tx
          .insert(creditWallets)
          .values({
            userId: targetUserId,
            referralCode: generateReferralCodeCandidate(),
          })
          .onConflictDoNothing({ target: creditWallets.userId });
        break;
      } catch (error) {
        const isUnique =
          error !== null && typeof error === "object" && "code" in error && error.code === "23505";
        if (isUnique && attempt < 4) {
          continue;
        }
        throw error;
      }
    }

    const walletRows = await tx
      .select()
      .from(creditWallets)
      .where(eq(creditWallets.userId, targetUserId))
      .for("update");

    let wallet = walletRows[0];
    if (!wallet) {
      throw new Error("Failed to lock target credit wallet");
    }

    // Grant welcome bonus first if user is verified and hasn't initialized wallet yet
    if (targetProfile.emailVerifiedAt) {
      const insertedWelcome = await tx
        .insert(missionClaims)
        .values({
          userId: targetUserId,
          missionKey: "signup_verified",
          periodKey: "once",
          creditsAwarded: CREDIT_MISSIONS.SIGNUP_VERIFIED,
          metadataJson: { source: "verified_wallet_init_by_admin" },
        })
        .onConflictDoNothing({
          target: [missionClaims.userId, missionClaims.missionKey, missionClaims.periodKey],
        })
        .returning({ id: missionClaims.id });

      if (insertedWelcome[0]) {
        const welcomeBalance = wallet.balance + CREDIT_MISSIONS.SIGNUP_VERIFIED;
        const welcomeEarned = wallet.lifetimeEarned + CREDIT_MISSIONS.SIGNUP_VERIFIED;
        const updatedWallet = await tx
          .update(creditWallets)
          .set({
            balance: welcomeBalance,
            lifetimeEarned: welcomeEarned,
            updatedAt: new Date(),
          })
          .where(eq(creditWallets.userId, targetUserId))
          .returning();

        if (updatedWallet[0]) {
          wallet = updatedWallet[0];
        }

        await tx.insert(creditTransactions).values({
          userId: targetUserId,
          txType: "mission_reward",
          amount: CREDIT_MISSIONS.SIGNUP_VERIFIED,
          balanceAfter: wallet.balance,
          description: "Bonus selamat datang verifikasi akun LamarIn",
          idempotencyKey: `mission:signup_verified:${targetUserId}`,
          referenceType: "mission",
          referenceId: "signup_verified",
          metadataJson: { missionKey: "signup_verified" },
        });
      }
    }

    const previousBalance = wallet.balance;
    const nextBalance = previousBalance + input.delta;

    if (nextBalance < 0) {
      return {
        ok: false,
        reason: "NEGATIVE_BALANCE",
        message: `Saldo saat ini (${previousBalance} kredit) tidak mencukupi untuk pengurangan ${Math.abs(input.delta)} kredit.`,
      };
    }

    const now = new Date();
    const nextLifetimeEarned =
      input.delta > 0 ? wallet.lifetimeEarned + input.delta : wallet.lifetimeEarned;
    const nextLifetimeSpent =
      input.delta < 0 ? wallet.lifetimeSpent + Math.abs(input.delta) : wallet.lifetimeSpent;

    await tx
      .update(creditWallets)
      .set({
        balance: nextBalance,
        lifetimeEarned: nextLifetimeEarned,
        lifetimeSpent: nextLifetimeSpent,
        updatedAt: now,
      })
      .where(eq(creditWallets.userId, targetUserId));

    const insertedTx = await tx
      .insert(creditTransactions)
      .values({
        userId: targetUserId,
        txType: "admin_adjustment",
        amount: input.delta,
        balanceAfter: nextBalance,
        description: `Penyesuaian Admin: ${cleanReason}`,
        idempotencyKey: `admin-adj:${randomUUID()}`,
        referenceType: "admin",
        referenceId: adminUserId,
        metadataJson: {
          adminUserId,
          adminEmail: input.adminEmail,
          previousBalance,
          newBalance: nextBalance,
          delta: input.delta,
          reason: cleanReason,
        },
      })
      .returning({ id: creditTransactions.id });

    const transactionId = insertedTx[0]?.id;
    if (!transactionId) {
      throw new Error("Failed to insert admin_adjustment transaction");
    }

    return {
      ok: true,
      userId: targetUserId,
      userEmail: targetProfile.email,
      previousBalance,
      newBalance: nextBalance,
      delta: input.delta,
      transactionId,
    };
  });

  if (txResult.ok) {
    const deltaSign = txResult.delta > 0 ? `+${txResult.delta}` : String(txResult.delta);
    try {
      await recordAdminAuditLog({
        adminUserId,
        adminEmail: input.adminEmail,
        action: "user.credit_adjust",
        targetType: "user",
        targetId: txResult.userId,
        targetLabel: txResult.userEmail,
        summary: `Ubah kredit ${txResult.userEmail} sebesar ${deltaSign} (${txResult.previousBalance} → ${txResult.newBalance}). Alasan: ${cleanReason}`,
        metadataJson: {
          previousBalance: txResult.previousBalance,
          newBalance: txResult.newBalance,
          delta: txResult.delta,
          reason: cleanReason,
          transactionId: txResult.transactionId,
        },
      });
    } catch {
      // Best-effort audit logging
    }
  }

  return txResult;
}

export async function updateUserRoleByAdmin(input: {
  targetUserId: string;
  adminUserId: string;
  adminEmail: string;
  nextRole: ProfileRole;
  reason?: string;
}): Promise<UpdateUserRoleResult> {
  if (!isValidUuid(input.targetUserId) || !isValidUuid(input.adminUserId)) {
    return {
      ok: false,
      reason: "VALIDATION_ERROR",
      message: "ID pengguna atau admin tidak valid.",
    };
  }

  if (input.nextRole !== "user" && input.nextRole !== "admin") {
    return {
      ok: false,
      reason: "VALIDATION_ERROR",
      message: "Peran target tidak valid.",
    };
  }

  const targetUserId = input.targetUserId.trim();
  const adminUserId = input.adminUserId.trim();

  if (targetUserId === adminUserId && input.nextRole !== "admin") {
    return {
      ok: false,
      reason: "SELF_DEMOTION_FORBIDDEN",
      message: "Kamu tidak dapat menurunkan peran akun admin milikmu sendiri.",
    };
  }

  const cleanReason = input.reason?.trim() || "Pembaruan peran melalui panel admin";

  const txResult = await db.transaction<UpdateUserRoleResult>(async (tx) => {
    const lockedProfiles = await tx
      .select({
        id: profiles.id,
        email: profiles.email,
        role: profiles.role,
        emailVerifiedAt: profiles.emailVerifiedAt,
      })
      .from(profiles)
      .where(sql`${profiles.id} = ${targetUserId}::uuid OR ${profiles.role} = 'admin'`)
      .for("update");

    const target = lockedProfiles.find((row) => row.id === targetUserId);
    if (!target) {
      return {
        ok: false,
        reason: "NOT_FOUND",
        message: "Pengguna tidak ditemukan.",
      };
    }

    if (target.role === input.nextRole) {
      return {
        ok: true,
        unchanged: true,
        userId: target.id,
        email: target.email,
        previousRole: target.role,
        role: target.role,
      };
    }

    if (input.nextRole === "admin" && !target.emailVerifiedAt) {
      return {
        ok: false,
        reason: "UNVERIFIED_USER",
        message: "Hanya akun dengan email terverifikasi yang dapat dipromosikan menjadi admin.",
      };
    }

    if (target.role === "admin" && input.nextRole === "user") {
      const activeAdminsCount = lockedProfiles.filter((row) => row.role === "admin").length;
      if (activeAdminsCount <= 1) {
        return {
          ok: false,
          reason: "LAST_ADMIN_PROTECTED",
          message: "Minimal satu akun admin harus tetap aktif di sistem.",
        };
      }
    }

    await tx
      .update(profiles)
      .set({
        role: input.nextRole,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, target.id));

    return {
      ok: true,
      unchanged: false,
      userId: target.id,
      email: target.email,
      previousRole: target.role,
      role: input.nextRole,
    };
  });

  if (txResult.ok && !txResult.unchanged) {
    try {
      await recordAdminAuditLog({
        adminUserId,
        adminEmail: input.adminEmail,
        action: "user.role_change",
        targetType: "user",
        targetId: txResult.userId,
        targetLabel: txResult.email,
        summary: `Ubah peran ${txResult.email} dari ${txResult.previousRole} menjadi ${txResult.role}. Catatan: ${cleanReason}`,
        metadataJson: {
          previousRole: txResult.previousRole,
          nextRole: txResult.role,
          reason: cleanReason,
        },
      });
    } catch {
      // Best-effort audit logging
    }
  }

  return txResult;
}

export interface AdminUserAuthTargetDto {
  id: string;
  email: string;
  role: ProfileRole;
  emailVerifiedAt: Date | null;
}

export async function getAdminUserAuthTarget(
  userId: string,
): Promise<AdminUserAuthTargetDto | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const rows = await db
    .select({
      id: profiles.id,
      email: profiles.email,
      role: profiles.role,
      emailVerifiedAt: profiles.emailVerifiedAt,
    })
    .from(profiles)
    .where(eq(profiles.id, userId.trim()))
    .limit(1);

  return rows[0] ?? null;
}

export async function syncUserEmailVerifiedByAdmin(
  userId: string,
  verifiedAt = new Date(),
): Promise<boolean> {
  if (!isValidUuid(userId)) {
    return false;
  }

  const rows = await db
    .update(profiles)
    .set({
      emailVerifiedAt: verifiedAt,
      updatedAt: new Date(),
    })
    .where(and(eq(profiles.id, userId.trim()), sql`${profiles.emailVerifiedAt} IS NULL`))
    .returning({ id: profiles.id });

  return Boolean(rows[0]);
}

export async function revokeUserAuthSessionsByAdmin(
  userId: string,
): Promise<{ ok: true; revokedCount: number } | { ok: false; message: string }> {
  if (!isValidUuid(userId)) {
    return { ok: false, message: "ID pengguna tidak valid." };
  }

  const client = getPgClient("direct");
  try {
    const deleted = await client<Array<{ id: string }>>`
      DELETE FROM auth.sessions
      WHERE user_id = ${userId.trim()}::uuid
      RETURNING id::text AS id
    `;
    return {
      ok: true,
      revokedCount: deleted.length,
    };
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : "Database error";
    return {
      ok: false,
      message: `Tidak dapat mencabut sesi di auth.sessions (${message}).`,
    };
  }
}
