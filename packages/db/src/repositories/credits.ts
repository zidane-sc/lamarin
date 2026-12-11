import { randomBytes } from "node:crypto";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "../client";
import {
  CREDIT_MISSIONS,
  CREDIT_PACKAGES,
  type CreditOrderStatus,
  type CreditPackageKey,
  type CreditReferralStatus,
  type CreditTxType,
  canonicalizeEmailForReferral,
  type ManualMissionKey,
  type MissionKey,
  type MissionSubmissionStatus,
} from "../credits/constants";
import {
  creditOrders,
  creditReferrals,
  creditTransactions,
  creditWallets,
  cvProfiles,
  missionClaims,
  missionSubmissions,
  profiles,
} from "../schema/index";
import { isValidUuid } from "./jobs";

const REFERRAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEFAULT_ADMIN_SUBMISSIONS_LIMIT = 25 as const;
const MAX_ADMIN_SUBMISSIONS_LIMIT = 100 as const;

export interface CreditWalletDto {
  userId: string;
  balance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  referralCode: string;
  currentCheckinStreak: number;
  effectiveCheckinStreak: number;
  lastCheckinDate: string | null;
  checkedInTodayWib: boolean;
  nextCheckinReward: number;
}

export interface CreditTransactionDto {
  id: string;
  txType: CreditTxType;
  amount: number;
  balanceAfter: number;
  description: string;
  referenceType: string | null;
  referenceId: string | null;
  createdAt: Date;
}

export interface CreditOrderDto {
  id: string;
  orderId: string;
  packageKey: CreditPackageKey;
  packageName: string;
  creditsAmount: number;
  grossAmountIdr: number;
  status: CreditOrderStatus;
  midtransSnapToken: string | null;
  midtransRedirectUrl: string | null;
  paymentType: string | null;
  paidAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface UserMissionSubmissionDto {
  id: string;
  missionKey: ManualMissionKey;
  status: MissionSubmissionStatus;
  proofMimeType: string;
  proofSizeBytes: number;
  userNote: string | null;
  rejectionReason: string | null;
  creditsAwarded: number;
  reviewedAt: Date | null;
  createdAt: Date;
}

export interface MissionStatusItemDto {
  key: MissionKey;
  title: string;
  description: string;
  rewardCredits: number;
  claimed: boolean;
  eligible: boolean;
  submission: UserMissionSubmissionDto | null;
}

export interface UserReferralItemDto {
  id: string;
  inviteeDisplay: string;
  status: CreditReferralStatus;
  inviterCredits: number;
  rewardedAt: Date | null;
  createdAt: Date;
}

export interface CreditReferralSummaryDto {
  referralCode: string;
  rewardedCount: number;
  pendingCount: number;
  maxReferrals: number;
  wasReferred: boolean;
  referredStatus: CreditReferralStatus | null;
  referredCodeUsed: string | null;
  canApplyReferralCode: boolean;
  items: UserReferralItemDto[];
}

export interface CreditOverviewDto {
  wallet: CreditWalletDto;
  missions: MissionStatusItemDto[];
  referrals: CreditReferralSummaryDto;
  recentTransactions: CreditTransactionDto[];
  recentOrders: CreditOrderDto[];
}

export interface ReserveCreditsInput {
  userId: string;
  amount: number;
  actionType: "cv_review" | "nl_search" | "deep_match" | "cv_builder";
  description: string;
  idempotencyKey: string;
  referenceId?: string | null;
  metadataJson?: Record<string, unknown>;
  assumeVerified?: boolean;
}

export type ReserveCreditsResult =
  | {
      ok: true;
      alreadyReserved: boolean;
      balance: number;
      transactionId: string;
    }
  | {
      ok: false;
      reason: "INSUFFICIENT_CREDITS";
      balance: number;
      required: number;
    };

export interface RefundCreditsInput {
  userId: string;
  amount: number;
  actionType: "cv_review" | "nl_search" | "deep_match" | "cv_builder";
  originalIdempotencyKey: string;
  description: string;
  referenceId?: string | null;
  metadataJson?: Record<string, unknown>;
}

export interface RefundCreditsResult {
  ok: boolean;
  alreadyRefunded: boolean;
  balance: number;
  transactionId: string | null;
}

export interface DailyCheckinResult {
  ok: boolean;
  alreadyClaimed: boolean;
  creditsAwarded: number;
  balance: number;
  streak: number;
  isStreakBonus: boolean;
  streakResetFrom: number | null;
  checkinDate: string;
}

export type AutoClaimMissionKey = "complete_profile" | "share_cv_score";

export type ClaimAutoMissionResult =
  | {
      ok: true;
      alreadyClaimed: boolean;
      creditsAwarded: number;
      balance: number;
    }
  | {
      ok: false;
      reason: "MISSION_NOT_ELIGIBLE";
      message: string;
      balance: number;
    };

export interface SubmitManualMissionProofInput {
  userId: string;
  missionKey: ManualMissionKey;
  proofStoragePath: string;
  proofMimeType: "image/png" | "image/jpeg" | "image/webp";
  proofSizeBytes: number;
  proofSha256: string;
  userNote?: string | null;
}

export type SubmitManualMissionProofResult =
  | {
      ok: true;
      submission: UserMissionSubmissionDto;
    }
  | {
      ok: false;
      reason: "ALREADY_SUBMITTED" | "DUPLICATE_PROOF" | "ALREADY_CLAIMED";
      message: string;
    };

export interface AdminMissionSubmissionDto {
  id: string;
  userId: string;
  userEmail: string;
  userFullName: string | null;
  missionKey: ManualMissionKey;
  status: MissionSubmissionStatus;
  proofStoragePath: string;
  proofMimeType: string;
  proofSizeBytes: number;
  proofSha256: string;
  userNote: string | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  creditsAwarded: number;
  createdAt: Date;
}

export interface AdminMissionQueueSummaryDto {
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  totalOrdersPaidCount: number;
  totalTopupRevenueIdr: number;
  totalTopupCreditsIssued: number;
}

export interface ListAdminMissionSubmissionsResult {
  summary: AdminMissionQueueSummaryDto;
  items: AdminMissionSubmissionDto[];
  recentOrders: Array<
    CreditOrderDto & {
      userEmail: string;
      userFullName: string | null;
    }
  >;
}

export type ReviewMissionSubmissionResult =
  | {
      ok: true;
      submission: AdminMissionSubmissionDto;
      walletBalance: number;
    }
  | {
      ok: false;
      reason: "NOT_FOUND" | "ALREADY_REVIEWED" | "VALIDATION_ERROR";
      message: string;
    };

export type ApplyReferralCodeResult =
  | {
      ok: true;
      referralId: string;
      inviterCode: string;
      status: CreditReferralStatus;
    }
  | {
      ok: false;
      reason:
        | "INVALID_REFERRAL_CODE"
        | "SELF_REFERRAL"
        | "CIRCULAR_REFERRAL"
        | "ALREADY_REFERRED"
        | "CV_ALREADY_ANALYZED"
        | "EMAIL_ALREADY_REFERRED"
        | "REFERRAL_LIMIT_REACHED";
      message: string;
    };

export interface CreateCreditOrderInput {
  orderId: string;
  userId: string;
  packageKey: CreditPackageKey;
  creditsAmount: number;
  grossAmountIdr: number;
  expiresAt: Date;
}

export interface SettleCreditOrderInput {
  orderId: string;
  transactionStatus: string;
  fraudStatus?: string | null;
  midtransTransactionId?: string | null;
  paymentType?: string | null;
  grossAmountRaw?: string | number | null;
  rawNotification?: Record<string, unknown> | null;
}

export type SettleCreditOrderResult =
  | {
      found: false;
    }
  | {
      found: true;
      amountMismatch: true;
      orderId: string;
      expectedGrossAmountIdr: number;
    }
  | {
      found: true;
      amountMismatch: false;
      order: CreditOrderDto;
      creditsGranted: number;
      creditsReversed?: number;
      alreadyPaid: boolean;
      walletBalance: number;
    };

type DbExecutor = Parameters<Parameters<typeof db.transaction>[0]>[0];

function generateReferralCodeCandidate(): string {
  const bytes = randomBytes(7);
  let suffix = "";
  for (let i = 0; i < 7; i += 1) {
    const idx = (bytes[i] ?? 0) % REFERRAL_ALPHABET.length;
    suffix += REFERRAL_ALPHABET[idx];
  }
  return `LMR-${suffix}`;
}

export function getWibDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function getYesterdayWibDateString(date: Date = new Date()): string {
  const yesterday = new Date(date.getTime() - 24 * 60 * 60 * 1000);
  return getWibDateString(yesterday);
}

function maskReferralEmailOrName(fullName: string | null, email: string): string {
  const cleanName = fullName?.trim();
  if (cleanName && cleanName.length > 0) {
    const first = cleanName.split(/\s+/)[0] ?? cleanName;
    if (first.length <= 2) {
      return `${first[0] ?? "U"}*`;
    }
    return `${first.slice(0, 2)}${"*".repeat(Math.min(5, first.length - 2))}`;
  }
  const atIdx = email.indexOf("@");
  const local = atIdx > 0 ? email.slice(0, atIdx) : email;
  const domain = atIdx > 0 ? email.slice(atIdx + 1) : "lamarin.id";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

function isUniqueConstraintViolation(error: unknown, constraintName?: string): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const errObj = error as { code?: unknown; constraint_name?: unknown; constraint?: unknown };
  if (errObj.code !== "23505") {
    return false;
  }
  if (!constraintName) {
    return true;
  }
  return errObj.constraint_name === constraintName || errObj.constraint === constraintName;
}

export function computeNextCheckinPreview(
  currentStreak: number,
  lastCheckinDate: string | null,
  todayWib: string,
  yesterdayWib: string,
): {
  effectiveCheckinStreak: number;
  checkedInTodayWib: boolean;
  nextCheckinReward: number;
} {
  const checkedInTodayWib = lastCheckinDate === todayWib;
  const effectiveCheckinStreak =
    lastCheckinDate === todayWib || lastCheckinDate === yesterdayWib ? currentStreak : 0;
  const upcomingDay = effectiveCheckinStreak + 1;
  const isBonusDay = upcomingDay % CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_CYCLE === 0;
  const nextCheckinReward =
    CREDIT_MISSIONS.DAILY_CHECKIN_BASE +
    (isBonusDay ? CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_BONUS : 0);

  return {
    effectiveCheckinStreak,
    checkedInTodayWib,
    nextCheckinReward,
  };
}

/**
 * Computes the next streak, reward, and prior broken streak length when claiming a daily check-in.
 */
export function resolveDailyCheckinProgression(
  currentStreak: number,
  lastCheckinDate: string | null,
  yesterdayWib: string,
): {
  nextStreak: number;
  isStreakBonus: boolean;
  reward: number;
  streakResetFrom: number | null;
} {
  const isContinuedStreak = lastCheckinDate === yesterdayWib;
  const streakResetFrom =
    !isContinuedStreak && lastCheckinDate !== null && currentStreak > 0 ? currentStreak : null;
  const nextStreak = isContinuedStreak ? currentStreak + 1 : 1;
  const isStreakBonus = nextStreak % CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_CYCLE === 0;
  const reward =
    CREDIT_MISSIONS.DAILY_CHECKIN_BASE +
    (isStreakBonus ? CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_BONUS : 0);

  return {
    nextStreak,
    isStreakBonus,
    reward,
    streakResetFrom,
  };
}

function mapWalletDto(
  row: typeof creditWallets.$inferSelect,
  now: Date = new Date(),
): CreditWalletDto {
  const todayWib = getWibDateString(now);
  const yesterdayWib = getYesterdayWibDateString(now);
  const preview = computeNextCheckinPreview(
    row.currentCheckinStreak,
    row.lastCheckinDate,
    todayWib,
    yesterdayWib,
  );

  return {
    userId: row.userId,
    balance: row.balance,
    lifetimeEarned: row.lifetimeEarned,
    lifetimeSpent: row.lifetimeSpent,
    referralCode: row.referralCode,
    currentCheckinStreak: row.currentCheckinStreak,
    effectiveCheckinStreak: preview.effectiveCheckinStreak,
    lastCheckinDate: row.lastCheckinDate,
    checkedInTodayWib: preview.checkedInTodayWib,
    nextCheckinReward: preview.nextCheckinReward,
  };
}

function mapOrderDto(row: {
  id: string;
  orderId: string;
  packageKey: CreditPackageKey;
  creditsAmount: number;
  grossAmountIdr: number;
  status: CreditOrderStatus;
  midtransSnapToken: string | null;
  midtransRedirectUrl: string | null;
  paymentType: string | null;
  paidAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}): CreditOrderDto {
  const pkg = CREDIT_PACKAGES[row.packageKey];
  return {
    id: row.id,
    orderId: row.orderId,
    packageKey: row.packageKey,
    packageName: pkg?.name ?? row.packageKey,
    creditsAmount: row.creditsAmount,
    grossAmountIdr: row.grossAmountIdr,
    status: row.status,
    midtransSnapToken: row.midtransSnapToken,
    midtransRedirectUrl: row.midtransRedirectUrl,
    paymentType: row.paymentType,
    paidAt: row.paidAt,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

async function ensureWalletLockedTx(
  tx: DbExecutor,
  userId: string,
  options: { assumeVerified?: boolean } = {},
): Promise<{ wallet: typeof creditWallets.$inferSelect; signupBonusAwarded: boolean }> {
  const normalizedUserId = userId.trim();

  // Insert wallet idempotently, retrying only if generated referral_code collides.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidateCode = generateReferralCodeCandidate();
    try {
      await tx
        .insert(creditWallets)
        .values({
          userId: normalizedUserId,
          referralCode: candidateCode,
        })
        .onConflictDoNothing({ target: creditWallets.userId });
      break;
    } catch (error) {
      if (isUniqueConstraintViolation(error) && attempt < 4) {
        continue;
      }
      throw error;
    }
  }

  const walletRows = await tx
    .select()
    .from(creditWallets)
    .where(eq(creditWallets.userId, normalizedUserId))
    .for("update");

  let wallet = walletRows[0];
  if (!wallet) {
    throw new Error("Failed to initialize credit wallet");
  }

  let signupBonusAwarded = false;
  let isVerified = Boolean(options.assumeVerified);

  if (!isVerified) {
    const profileRows = await tx
      .select({ emailVerifiedAt: profiles.emailVerifiedAt })
      .from(profiles)
      .where(eq(profiles.id, normalizedUserId))
      .limit(1);
    isVerified = Boolean(profileRows[0]?.emailVerifiedAt);
  }

  if (isVerified) {
    const insertedClaim = await tx
      .insert(missionClaims)
      .values({
        userId: normalizedUserId,
        missionKey: "signup_verified",
        periodKey: "once",
        creditsAwarded: CREDIT_MISSIONS.SIGNUP_VERIFIED,
        metadataJson: { source: "verified_wallet_init" },
      })
      .onConflictDoNothing({
        target: [missionClaims.userId, missionClaims.missionKey, missionClaims.periodKey],
      })
      .returning({ id: missionClaims.id });

    if (insertedClaim[0]) {
      const nextBalance = wallet.balance + CREDIT_MISSIONS.SIGNUP_VERIFIED;
      const nextEarned = wallet.lifetimeEarned + CREDIT_MISSIONS.SIGNUP_VERIFIED;
      const updatedWallets = await tx
        .update(creditWallets)
        .set({
          balance: nextBalance,
          lifetimeEarned: nextEarned,
          updatedAt: new Date(),
        })
        .where(eq(creditWallets.userId, normalizedUserId))
        .returning();

      wallet = updatedWallets[0] ?? wallet;

      await tx.insert(creditTransactions).values({
        userId: normalizedUserId,
        txType: "mission_reward",
        amount: CREDIT_MISSIONS.SIGNUP_VERIFIED,
        balanceAfter: wallet.balance,
        description: "Bonus selamat datang akun terverifikasi",
        idempotencyKey: `mission:signup_verified:${normalizedUserId}`,
        referenceType: "mission",
        referenceId: "signup_verified",
        metadataJson: { missionKey: "signup_verified" },
      });

      signupBonusAwarded = true;
    }
  }

  return { wallet, signupBonusAwarded };
}

export async function ensureCreditWalletForUser(
  userId: string,
  options: { assumeVerified?: boolean } = {},
): Promise<{ wallet: CreditWalletDto; signupBonusAwarded: boolean }> {
  if (!isValidUuid(userId)) {
    throw new Error("Invalid userId for credit wallet");
  }

  return db.transaction(async (tx) => {
    const result = await ensureWalletLockedTx(tx, userId, options);
    return {
      wallet: mapWalletDto(result.wallet),
      signupBonusAwarded: result.signupBonusAwarded,
    };
  });
}

export async function getCreditBalanceForUser(
  userId: string,
  options: { assumeVerified?: boolean } = {},
): Promise<number> {
  if (!isValidUuid(userId)) {
    return 0;
  }

  const normalizedUserId = userId.trim();
  const [walletRows, signupClaimRows] = await Promise.all([
    db
      .select({ balance: creditWallets.balance })
      .from(creditWallets)
      .where(eq(creditWallets.userId, normalizedUserId))
      .limit(1),
    db
      .select({ id: missionClaims.id })
      .from(missionClaims)
      .where(
        and(
          eq(missionClaims.userId, normalizedUserId),
          eq(missionClaims.missionKey, "signup_verified"),
          eq(missionClaims.periodKey, "once"),
        ),
      )
      .limit(1),
  ]);

  if (walletRows[0] && signupClaimRows[0]) {
    return walletRows[0].balance;
  }

  const { wallet } = await ensureCreditWalletForUser(normalizedUserId, options);
  return wallet.balance;
}

export async function getCreditOverviewForUser(
  userId: string,
  options: { assumeVerified?: boolean } = {},
): Promise<CreditOverviewDto> {
  if (!isValidUuid(userId)) {
    throw new Error("Invalid userId for credit overview");
  }

  const normalizedUserId = userId.trim();

  const [
    walletRows,
    profileContextRows,
    claimRows,
    submissionRows,
    referralInviterRows,
    txRows,
    orderRows,
  ] = await Promise.all([
    db.select().from(creditWallets).where(eq(creditWallets.userId, normalizedUserId)).limit(1),
    db
      .select({
        fullName: profiles.fullName,
        preferredCity: profiles.preferredCity,
        preferredWorkMode: profiles.preferredWorkMode,
        preferredClusters: profiles.preferredClusters,
        preferredRoles: profiles.preferredRoles,
        preferredEmploymentTypes: profiles.preferredEmploymentTypes,
        hasSharedCv: sql<boolean>`EXISTS (
          SELECT 1
          FROM ${cvProfiles} cp_s
          WHERE cp_s."user_id" = ${profiles.id}
            AND cp_s."share_unlocked_at" IS NOT NULL
        )`,
        hasAnyCv: sql<boolean>`EXISTS (
          SELECT 1
          FROM ${cvProfiles} cp_a
          WHERE cp_a."user_id" = ${profiles.id}
        )`,
        referredStatus: creditReferrals.status,
        referredCodeUsed: creditReferrals.referralCodeUsed,
      })
      .from(profiles)
      .leftJoin(creditReferrals, eq(creditReferrals.inviteeUserId, profiles.id))
      .where(eq(profiles.id, normalizedUserId))
      .limit(1),
    db
      .select({
        missionKey: missionClaims.missionKey,
        periodKey: missionClaims.periodKey,
      })
      .from(missionClaims)
      .where(eq(missionClaims.userId, normalizedUserId)),
    db
      .select({
        id: missionSubmissions.id,
        missionKey: missionSubmissions.missionKey,
        status: missionSubmissions.status,
        proofMimeType: missionSubmissions.proofMimeType,
        proofSizeBytes: missionSubmissions.proofSizeBytes,
        userNote: missionSubmissions.userNote,
        rejectionReason: missionSubmissions.rejectionReason,
        creditsAwarded: missionSubmissions.creditsAwarded,
        reviewedAt: missionSubmissions.reviewedAt,
        createdAt: missionSubmissions.createdAt,
      })
      .from(missionSubmissions)
      .where(
        and(
          eq(missionSubmissions.userId, normalizedUserId),
          eq(missionSubmissions.missionKey, "youtube_engagement"),
        ),
      )
      .orderBy(desc(missionSubmissions.createdAt))
      .limit(1),
    db
      .select({
        id: creditReferrals.id,
        status: creditReferrals.status,
        inviterCredits: creditReferrals.inviterCredits,
        rewardedAt: creditReferrals.rewardedAt,
        createdAt: creditReferrals.createdAt,
        inviteeEmail: profiles.email,
        inviteeFullName: profiles.fullName,
      })
      .from(creditReferrals)
      .innerJoin(profiles, eq(creditReferrals.inviteeUserId, profiles.id))
      .where(eq(creditReferrals.inviterUserId, normalizedUserId))
      .orderBy(desc(creditReferrals.createdAt))
      .limit(20),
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
      .where(eq(creditTransactions.userId, normalizedUserId))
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
        midtransSnapToken: creditOrders.midtransSnapToken,
        midtransRedirectUrl: creditOrders.midtransRedirectUrl,
        paymentType: creditOrders.paymentType,
        paidAt: creditOrders.paidAt,
        expiresAt: creditOrders.expiresAt,
        createdAt: creditOrders.createdAt,
      })
      .from(creditOrders)
      .where(eq(creditOrders.userId, normalizedUserId))
      .orderBy(desc(creditOrders.createdAt))
      .limit(15),
  ]);

  const onceClaimedSet = new Set(
    claimRows.filter((row) => row.periodKey === "once").map((row) => row.missionKey),
  );

  // Fast read-only path when wallet + initial signup bonus already exist (avoids FOR UPDATE tx on reads).
  let wallet: CreditWalletDto;
  if (walletRows[0] && onceClaimedSet.has("signup_verified")) {
    wallet = mapWalletDto(walletRows[0]);
  } else {
    const ensured = await ensureCreditWalletForUser(normalizedUserId, options);
    wallet = ensured.wallet;
    if (ensured.signupBonusAwarded) {
      onceClaimedSet.add("signup_verified");
    }
  }
  const profileContext = profileContextRows[0];
  const isProfileEligible = Boolean(
    profileContext?.fullName?.trim() &&
      (profileContext.preferredRoles.length > 0 ||
        profileContext.preferredClusters.length > 0 ||
        Boolean(profileContext.preferredCity?.trim()) ||
        Boolean(profileContext.preferredWorkMode) ||
        profileContext.preferredEmploymentTypes.length > 0),
  );
  const isShareEligible = Boolean(profileContext?.hasSharedCv);
  const hasAnyCv = Boolean(profileContext?.hasAnyCv);
  const latestSubmission = submissionRows[0] ?? null;

  const missions: MissionStatusItemDto[] = [
    {
      key: "signup_verified",
      title: "Buat Akun & Verifikasi Email",
      description: "Otomatis cair saat alamat emailmu berhasil diverifikasi.",
      rewardCredits: CREDIT_MISSIONS.SIGNUP_VERIFIED,
      claimed: onceClaimedSet.has("signup_verified"),
      eligible: true,
      submission: null,
    },
    {
      key: "complete_profile",
      title: "Lengkapi Profil & Preferensi Kerja",
      description:
        "Isi nama lengkap dan minimal 1 preferensi kerja (target posisi, bidang, kota, atau mode kerja).",
      rewardCredits: CREDIT_MISSIONS.COMPLETE_PROFILE,
      claimed: onceClaimedSet.has("complete_profile"),
      eligible: isProfileEligible,
      submission: null,
    },
    {
      key: "share_cv_score",
      title: "Bagikan Kartu Skor AI CV Review",
      description:
        "Unduh atau bagikan kartu skor CV kamu dari halaman Kartu Skor Sosmed untuk mengklaim bonus.",
      rewardCredits: CREDIT_MISSIONS.SHARE_CV_SCORE,
      claimed: onceClaimedSet.has("share_cv_score"),
      eligible: isShareEligible,
      submission: null,
    },
    {
      key: "youtube_engagement",
      title: "Komentar & Like Video YouTube LamarIn",
      description:
        "Tonton video perkenalan LamarIn di YouTube, tinggalkan komentar + like, lalu unggah tangkapan layar untuk diverifikasi admin.",
      rewardCredits: CREDIT_MISSIONS.YOUTUBE_ENGAGEMENT,
      claimed: onceClaimedSet.has("youtube_engagement"),
      eligible: !onceClaimedSet.has("youtube_engagement") && latestSubmission?.status !== "pending",
      submission: latestSubmission,
    },
  ];

  const rewardedCount = referralInviterRows.filter((r) => r.status === "rewarded").length;
  const pendingCount = referralInviterRows.filter((r) => r.status === "pending").length;
  const wasReferred = Boolean(profileContext?.referredStatus);

  return {
    wallet,
    missions,
    referrals: {
      referralCode: wallet.referralCode,
      rewardedCount,
      pendingCount,
      maxReferrals: CREDIT_MISSIONS.REFERRAL_MAX_PER_INVITER,
      wasReferred,
      referredStatus: profileContext?.referredStatus ?? null,
      referredCodeUsed: profileContext?.referredCodeUsed ?? null,
      canApplyReferralCode: !wasReferred && !hasAnyCv,
      items: referralInviterRows.map((row) => ({
        id: row.id,
        inviteeDisplay: maskReferralEmailOrName(row.inviteeFullName, row.inviteeEmail),
        status: row.status,
        inviterCredits: row.inviterCredits,
        rewardedAt: row.rewardedAt,
        createdAt: row.createdAt,
      })),
    },
    recentTransactions: txRows,
    recentOrders: orderRows.map(mapOrderDto),
  };
}

export async function reserveCreditsForAiAction(
  input: ReserveCreditsInput,
): Promise<ReserveCreditsResult> {
  if (!isValidUuid(input.userId)) {
    throw new Error("Invalid userId for credit reservation");
  }
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new Error("Credit amount to reserve must be a positive integer");
  }

  const normalizedUserId = input.userId.trim();

  return db.transaction(async (tx) => {
    const { wallet } = await ensureWalletLockedTx(tx, normalizedUserId, {
      assumeVerified: input.assumeVerified ?? true,
    });

    const existingTx = await tx
      .select({
        id: creditTransactions.id,
        balanceAfter: creditTransactions.balanceAfter,
      })
      .from(creditTransactions)
      .where(eq(creditTransactions.idempotencyKey, input.idempotencyKey))
      .limit(1);

    if (existingTx[0]) {
      return {
        ok: true,
        alreadyReserved: true,
        balance: wallet.balance,
        transactionId: existingTx[0].id,
      };
    }

    if (wallet.balance < input.amount) {
      return {
        ok: false,
        reason: "INSUFFICIENT_CREDITS",
        balance: wallet.balance,
        required: input.amount,
      };
    }

    const nextBalance = wallet.balance - input.amount;
    const nextSpent = wallet.lifetimeSpent + input.amount;

    const updatedWallets = await tx
      .update(creditWallets)
      .set({
        balance: nextBalance,
        lifetimeSpent: nextSpent,
        updatedAt: new Date(),
      })
      .where(eq(creditWallets.userId, normalizedUserId))
      .returning({ balance: creditWallets.balance });

    const persistedBalance = updatedWallets[0]?.balance ?? nextBalance;

    const insertedTx = await tx
      .insert(creditTransactions)
      .values({
        userId: normalizedUserId,
        txType: "ai_spend",
        amount: -input.amount,
        balanceAfter: persistedBalance,
        description: input.description,
        idempotencyKey: input.idempotencyKey,
        referenceType: "ai_action",
        referenceId: input.referenceId ?? input.actionType,
        metadataJson: {
          actionType: input.actionType,
          ...(input.metadataJson ?? {}),
        },
      })
      .returning({ id: creditTransactions.id });

    const txId = insertedTx[0]?.id;
    if (!txId) {
      throw new Error("Failed to insert AI spend credit transaction");
    }

    return {
      ok: true,
      alreadyReserved: false,
      balance: persistedBalance,
      transactionId: txId,
    };
  });
}

export async function refundCreditsForAiAction(
  input: RefundCreditsInput,
): Promise<RefundCreditsResult> {
  if (!isValidUuid(input.userId)) {
    throw new Error("Invalid userId for credit refund");
  }
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new Error("Credit refund amount must be a positive integer");
  }

  const normalizedUserId = input.userId.trim();
  const refundIdempotencyKey = `refund:${input.originalIdempotencyKey}`;

  return db.transaction(async (tx) => {
    const { wallet } = await ensureWalletLockedTx(tx, normalizedUserId, { assumeVerified: true });

    const existingRefund = await tx
      .select({ id: creditTransactions.id })
      .from(creditTransactions)
      .where(eq(creditTransactions.idempotencyKey, refundIdempotencyKey))
      .limit(1);

    if (existingRefund[0]) {
      return {
        ok: true,
        alreadyRefunded: true,
        balance: wallet.balance,
        transactionId: existingRefund[0].id,
      };
    }

    const originalSpend = await tx
      .select({ id: creditTransactions.id })
      .from(creditTransactions)
      .where(
        and(
          eq(creditTransactions.idempotencyKey, input.originalIdempotencyKey),
          eq(creditTransactions.userId, normalizedUserId),
        ),
      )
      .limit(1);

    if (!originalSpend[0]) {
      return {
        ok: false,
        alreadyRefunded: false,
        balance: wallet.balance,
        transactionId: null,
      };
    }

    const nextBalance = wallet.balance + input.amount;
    const nextSpent = Math.max(0, wallet.lifetimeSpent - input.amount);

    const updatedWallets = await tx
      .update(creditWallets)
      .set({
        balance: nextBalance,
        lifetimeSpent: nextSpent,
        updatedAt: new Date(),
      })
      .where(eq(creditWallets.userId, normalizedUserId))
      .returning({ balance: creditWallets.balance });

    const persistedBalance = updatedWallets[0]?.balance ?? nextBalance;

    const insertedTx = await tx
      .insert(creditTransactions)
      .values({
        userId: normalizedUserId,
        txType: "ai_refund",
        amount: input.amount,
        balanceAfter: persistedBalance,
        description: input.description,
        idempotencyKey: refundIdempotencyKey,
        referenceType: "ai_action",
        referenceId: input.referenceId ?? input.actionType,
        metadataJson: {
          actionType: input.actionType,
          originalIdempotencyKey: input.originalIdempotencyKey,
          ...(input.metadataJson ?? {}),
        },
      })
      .returning({ id: creditTransactions.id });

    return {
      ok: true,
      alreadyRefunded: false,
      balance: persistedBalance,
      transactionId: insertedTx[0]?.id ?? null,
    };
  });
}

export async function claimDailyCheckinForUser(
  userId: string,
  options: { now?: Date; assumeVerified?: boolean } = {},
): Promise<DailyCheckinResult> {
  if (!isValidUuid(userId)) {
    throw new Error("Invalid userId for daily check-in");
  }

  const normalizedUserId = userId.trim();
  const now = options.now ?? new Date();
  const todayWib = getWibDateString(now);
  const yesterdayWib = getYesterdayWibDateString(now);

  return db.transaction(async (tx) => {
    const { wallet } = await ensureWalletLockedTx(tx, normalizedUserId, {
      assumeVerified: options.assumeVerified ?? true,
    });

    if (wallet.lastCheckinDate === todayWib) {
      return {
        ok: true,
        alreadyClaimed: true,
        creditsAwarded: 0,
        balance: wallet.balance,
        streak: wallet.currentCheckinStreak,
        isStreakBonus: false,
        streakResetFrom: null,
        checkinDate: todayWib,
      };
    }

    const { nextStreak, isStreakBonus, reward, streakResetFrom } = resolveDailyCheckinProgression(
      wallet.currentCheckinStreak,
      wallet.lastCheckinDate,
      yesterdayWib,
    );

    const insertedClaim = await tx
      .insert(missionClaims)
      .values({
        userId: normalizedUserId,
        missionKey: "daily_checkin",
        periodKey: todayWib,
        creditsAwarded: reward,
        metadataJson: { streak: nextStreak, isStreakBonus, streakResetFrom },
      })
      .onConflictDoNothing({
        target: [missionClaims.userId, missionClaims.missionKey, missionClaims.periodKey],
      })
      .returning({ id: missionClaims.id });

    if (!insertedClaim[0]) {
      return {
        ok: true,
        alreadyClaimed: true,
        creditsAwarded: 0,
        balance: wallet.balance,
        streak: wallet.currentCheckinStreak,
        isStreakBonus: false,
        streakResetFrom: null,
        checkinDate: todayWib,
      };
    }

    const nextBalance = wallet.balance + reward;
    const nextEarned = wallet.lifetimeEarned + reward;

    const updatedWallets = await tx
      .update(creditWallets)
      .set({
        balance: nextBalance,
        lifetimeEarned: nextEarned,
        currentCheckinStreak: nextStreak,
        lastCheckinDate: todayWib,
        updatedAt: new Date(),
      })
      .where(eq(creditWallets.userId, normalizedUserId))
      .returning({ balance: creditWallets.balance });

    const persistedBalance = updatedWallets[0]?.balance ?? nextBalance;

    await tx.insert(creditTransactions).values({
      userId: normalizedUserId,
      txType: "daily_checkin",
      amount: reward,
      balanceAfter: persistedBalance,
      description: isStreakBonus
        ? `Check-in harian hari ke-${nextStreak} (+bonus streak!)`
        : `Check-in harian hari ke-${nextStreak}`,
      idempotencyKey: `checkin:${normalizedUserId}:${todayWib}`,
      referenceType: "checkin",
      referenceId: todayWib,
      metadataJson: { streak: nextStreak, isStreakBonus, streakResetFrom },
    });

    return {
      ok: true,
      alreadyClaimed: false,
      creditsAwarded: reward,
      balance: persistedBalance,
      streak: nextStreak,
      isStreakBonus,
      streakResetFrom,
      checkinDate: todayWib,
    };
  });
}

export async function claimAutoMissionForUser(input: {
  userId: string;
  missionKey: AutoClaimMissionKey;
  assumeVerified?: boolean;
}): Promise<ClaimAutoMissionResult> {
  if (!isValidUuid(input.userId)) {
    throw new Error("Invalid userId for mission claim");
  }

  const normalizedUserId = input.userId.trim();
  const reward =
    input.missionKey === "complete_profile"
      ? CREDIT_MISSIONS.COMPLETE_PROFILE
      : CREDIT_MISSIONS.SHARE_CV_SCORE;

  return db.transaction(async (tx) => {
    const { wallet } = await ensureWalletLockedTx(tx, normalizedUserId, {
      assumeVerified: input.assumeVerified ?? true,
    });

    const existingClaim = await tx
      .select({ id: missionClaims.id })
      .from(missionClaims)
      .where(
        and(
          eq(missionClaims.userId, normalizedUserId),
          eq(missionClaims.missionKey, input.missionKey),
          eq(missionClaims.periodKey, "once"),
        ),
      )
      .limit(1);

    if (existingClaim[0]) {
      return {
        ok: true,
        alreadyClaimed: true,
        creditsAwarded: 0,
        balance: wallet.balance,
      };
    }

    if (input.missionKey === "complete_profile") {
      const profileRows = await tx
        .select({
          fullName: profiles.fullName,
          preferredCity: profiles.preferredCity,
          preferredWorkMode: profiles.preferredWorkMode,
          preferredClusters: profiles.preferredClusters,
          preferredRoles: profiles.preferredRoles,
          preferredEmploymentTypes: profiles.preferredEmploymentTypes,
        })
        .from(profiles)
        .where(eq(profiles.id, normalizedUserId))
        .limit(1);

      const p = profileRows[0];
      const eligible = Boolean(
        p?.fullName?.trim() &&
          (p.preferredRoles.length > 0 ||
            p.preferredClusters.length > 0 ||
            Boolean(p.preferredCity?.trim()) ||
            Boolean(p.preferredWorkMode) ||
            p.preferredEmploymentTypes.length > 0),
      );

      if (!eligible) {
        return {
          ok: false,
          reason: "MISSION_NOT_ELIGIBLE",
          message:
            "Lengkapi nama lengkap dan minimal satu preferensi kerja di halaman Profil terlebih dahulu.",
          balance: wallet.balance,
        };
      }
    } else {
      const sharedRows = await tx
        .select({ id: cvProfiles.id })
        .from(cvProfiles)
        .where(and(eq(cvProfiles.userId, normalizedUserId), isNotNull(cvProfiles.shareUnlockedAt)))
        .limit(1);

      if (!sharedRows[0]) {
        return {
          ok: false,
          reason: "MISSION_NOT_ELIGIBLE",
          message:
            "Unduh atau bagikan Kartu Skor AI CV Review terlebih dahulu untuk membuka misi ini.",
          balance: wallet.balance,
        };
      }
    }

    const insertedClaim = await tx
      .insert(missionClaims)
      .values({
        userId: normalizedUserId,
        missionKey: input.missionKey,
        periodKey: "once",
        creditsAwarded: reward,
        metadataJson: { source: "auto_claim" },
      })
      .onConflictDoNothing({
        target: [missionClaims.userId, missionClaims.missionKey, missionClaims.periodKey],
      })
      .returning({ id: missionClaims.id });

    if (!insertedClaim[0]) {
      return {
        ok: true,
        alreadyClaimed: true,
        creditsAwarded: 0,
        balance: wallet.balance,
      };
    }

    const nextBalance = wallet.balance + reward;
    const nextEarned = wallet.lifetimeEarned + reward;

    const updatedWallets = await tx
      .update(creditWallets)
      .set({
        balance: nextBalance,
        lifetimeEarned: nextEarned,
        updatedAt: new Date(),
      })
      .where(eq(creditWallets.userId, normalizedUserId))
      .returning({ balance: creditWallets.balance });

    const persistedBalance = updatedWallets[0]?.balance ?? nextBalance;

    await tx.insert(creditTransactions).values({
      userId: normalizedUserId,
      txType: "mission_reward",
      amount: reward,
      balanceAfter: persistedBalance,
      description:
        input.missionKey === "complete_profile"
          ? "Bonus misi melengkapi profil & preferensi"
          : "Bonus misi membagikan skor AI CV Review",
      idempotencyKey: `mission:${input.missionKey}:${normalizedUserId}`,
      referenceType: "mission",
      referenceId: input.missionKey,
      metadataJson: { missionKey: input.missionKey },
    });

    return {
      ok: true,
      alreadyClaimed: false,
      creditsAwarded: reward,
      balance: persistedBalance,
    };
  });
}

export async function submitManualMissionProof(
  input: SubmitManualMissionProofInput,
): Promise<SubmitManualMissionProofResult> {
  if (!isValidUuid(input.userId)) {
    throw new Error("Invalid userId for mission submission");
  }

  const normalizedUserId = input.userId.trim();
  const normalizedSha = input.proofSha256.trim().toLowerCase();

  try {
    return await db.transaction(async (tx) => {
      await ensureWalletLockedTx(tx, normalizedUserId, { assumeVerified: true });

      const existingClaim = await tx
        .select({ id: missionClaims.id })
        .from(missionClaims)
        .where(
          and(
            eq(missionClaims.userId, normalizedUserId),
            eq(missionClaims.missionKey, input.missionKey),
            eq(missionClaims.periodKey, "once"),
          ),
        )
        .limit(1);

      if (existingClaim[0]) {
        return {
          ok: false,
          reason: "ALREADY_CLAIMED",
          message: "Bonus misi YouTube sudah pernah kamu klaim sebelumnya.",
        };
      }

      const activeExisting = await tx
        .select({ id: missionSubmissions.id, status: missionSubmissions.status })
        .from(missionSubmissions)
        .where(
          and(
            eq(missionSubmissions.userId, normalizedUserId),
            eq(missionSubmissions.missionKey, input.missionKey),
            sql`${missionSubmissions.status} IN ('pending', 'approved')`,
          ),
        )
        .limit(1);

      if (activeExisting[0]) {
        return {
          ok: false,
          reason: "ALREADY_SUBMITTED",
          message:
            activeExisting[0].status === "approved"
              ? "Bukti misi YouTube kamu sudah disetujui."
              : "Bukti screenshot kamu sedang dalam antrean verifikasi admin.",
        };
      }

      const duplicateSha = await tx
        .select({ id: missionSubmissions.id })
        .from(missionSubmissions)
        .where(
          and(
            eq(missionSubmissions.missionKey, input.missionKey),
            eq(missionSubmissions.proofSha256, normalizedSha),
            sql`${missionSubmissions.status} IN ('pending', 'approved')`,
          ),
        )
        .limit(1);

      if (duplicateSha[0]) {
        return {
          ok: false,
          reason: "DUPLICATE_PROOF",
          message:
            "File screenshot ini sudah pernah dikirim sebelumnya. Unggah tangkapan layar komentarmu sendiri.",
        };
      }

      const inserted = await tx
        .insert(missionSubmissions)
        .values({
          userId: normalizedUserId,
          missionKey: input.missionKey,
          status: "pending",
          proofStoragePath: input.proofStoragePath,
          proofMimeType: input.proofMimeType,
          proofSizeBytes: input.proofSizeBytes,
          proofSha256: normalizedSha,
          userNote: input.userNote?.trim() ? input.userNote.trim().slice(0, 300) : null,
        })
        .returning({
          id: missionSubmissions.id,
          missionKey: missionSubmissions.missionKey,
          status: missionSubmissions.status,
          proofMimeType: missionSubmissions.proofMimeType,
          proofSizeBytes: missionSubmissions.proofSizeBytes,
          userNote: missionSubmissions.userNote,
          rejectionReason: missionSubmissions.rejectionReason,
          creditsAwarded: missionSubmissions.creditsAwarded,
          reviewedAt: missionSubmissions.reviewedAt,
          createdAt: missionSubmissions.createdAt,
        });

      const submission = inserted[0];
      if (!submission) {
        throw new Error("Failed to insert mission submission");
      }

      return {
        ok: true,
        submission,
      };
    });
  } catch (error) {
    if (isUniqueConstraintViolation(error, "uq_mission_submissions_active_proof_sha256")) {
      return {
        ok: false,
        reason: "DUPLICATE_PROOF",
        message: "File screenshot ini sudah pernah dikirim sebelumnya.",
      };
    }
    if (isUniqueConstraintViolation(error, "uq_mission_submissions_active_user_mission")) {
      return {
        ok: false,
        reason: "ALREADY_SUBMITTED",
        message: "Bukti misi YouTube kamu sudah terdaftar dan sedang diproses.",
      };
    }
    throw error;
  }
}

export async function getAdminMissionSubmissionById(submissionId: string): Promise<{
  id: string;
  userId: string;
  proofStoragePath: string;
  proofMimeType: string;
  status: MissionSubmissionStatus;
} | null> {
  if (!isValidUuid(submissionId)) {
    return null;
  }

  const rows = await db
    .select({
      id: missionSubmissions.id,
      userId: missionSubmissions.userId,
      proofStoragePath: missionSubmissions.proofStoragePath,
      proofMimeType: missionSubmissions.proofMimeType,
      status: missionSubmissions.status,
    })
    .from(missionSubmissions)
    .where(eq(missionSubmissions.id, submissionId.trim()))
    .limit(1);

  return rows[0] ?? null;
}

export async function listAdminMissionSubmissions(
  input: { status?: MissionSubmissionStatus | "all"; limit?: number } = {},
): Promise<ListAdminMissionSubmissionsResult> {
  const limit = Math.max(
    1,
    Math.min(
      MAX_ADMIN_SUBMISSIONS_LIMIT,
      Math.trunc(input.limit ?? DEFAULT_ADMIN_SUBMISSIONS_LIMIT),
    ),
  );
  const statusFilter = input.status ?? "all";

  const [countsRows, submissionRows, orderRows, orderStatsRows] = await Promise.all([
    db
      .select({
        status: missionSubmissions.status,
        count: sql<number>`count(*)::int`,
      })
      .from(missionSubmissions)
      .groupBy(missionSubmissions.status),
    db
      .select({
        id: missionSubmissions.id,
        userId: missionSubmissions.userId,
        userEmail: profiles.email,
        userFullName: profiles.fullName,
        missionKey: missionSubmissions.missionKey,
        status: missionSubmissions.status,
        proofStoragePath: missionSubmissions.proofStoragePath,
        proofMimeType: missionSubmissions.proofMimeType,
        proofSizeBytes: missionSubmissions.proofSizeBytes,
        proofSha256: missionSubmissions.proofSha256,
        userNote: missionSubmissions.userNote,
        reviewedByUserId: missionSubmissions.reviewedByUserId,
        reviewedAt: missionSubmissions.reviewedAt,
        rejectionReason: missionSubmissions.rejectionReason,
        creditsAwarded: missionSubmissions.creditsAwarded,
        createdAt: missionSubmissions.createdAt,
      })
      .from(missionSubmissions)
      .innerJoin(profiles, eq(missionSubmissions.userId, profiles.id))
      .where(statusFilter === "all" ? undefined : eq(missionSubmissions.status, statusFilter))
      .orderBy(
        statusFilter === "pending"
          ? missionSubmissions.createdAt
          : desc(missionSubmissions.createdAt),
      )
      .limit(limit),
    db
      .select({
        id: creditOrders.id,
        orderId: creditOrders.orderId,
        packageKey: creditOrders.packageKey,
        creditsAmount: creditOrders.creditsAmount,
        grossAmountIdr: creditOrders.grossAmountIdr,
        status: creditOrders.status,
        midtransSnapToken: creditOrders.midtransSnapToken,
        midtransRedirectUrl: creditOrders.midtransRedirectUrl,
        paymentType: creditOrders.paymentType,
        paidAt: creditOrders.paidAt,
        expiresAt: creditOrders.expiresAt,
        createdAt: creditOrders.createdAt,
        userEmail: profiles.email,
        userFullName: profiles.fullName,
      })
      .from(creditOrders)
      .innerJoin(profiles, eq(creditOrders.userId, profiles.id))
      .orderBy(desc(creditOrders.createdAt))
      .limit(20),
    db
      .select({
        paidCount: sql<number>`count(*) FILTER (WHERE ${creditOrders.status} = 'paid')::int`,
        paidRevenue: sql<number>`COALESCE(SUM(${creditOrders.grossAmountIdr}) FILTER (WHERE ${creditOrders.status} = 'paid'), 0)::bigint`,
        paidCredits: sql<number>`COALESCE(SUM(${creditOrders.creditsAmount}) FILTER (WHERE ${creditOrders.status} = 'paid'), 0)::bigint`,
      })
      .from(creditOrders),
  ]);

  let pendingCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  for (const row of countsRows) {
    if (row.status === "pending") pendingCount = Number(row.count) || 0;
    if (row.status === "approved") approvedCount = Number(row.count) || 0;
    if (row.status === "rejected") rejectedCount = Number(row.count) || 0;
  }

  const orderStats = orderStatsRows[0];

  return {
    summary: {
      pendingCount,
      approvedCount,
      rejectedCount,
      totalOrdersPaidCount: Number(orderStats?.paidCount ?? 0) || 0,
      totalTopupRevenueIdr: Number(orderStats?.paidRevenue ?? 0) || 0,
      totalTopupCreditsIssued: Number(orderStats?.paidCredits ?? 0) || 0,
    },
    items: submissionRows,
    recentOrders: orderRows.map((row) => ({
      ...mapOrderDto(row),
      userEmail: row.userEmail,
      userFullName: row.userFullName,
    })),
  };
}

export async function reviewMissionSubmissionByAdmin(input: {
  submissionId: string;
  adminUserId: string;
  decision: "approve" | "reject";
  rejectionReason?: string | null;
}): Promise<ReviewMissionSubmissionResult> {
  if (!isValidUuid(input.submissionId) || !isValidUuid(input.adminUserId)) {
    return {
      ok: false,
      reason: "VALIDATION_ERROR",
      message: "ID pengajuan atau admin tidak valid.",
    };
  }

  const cleanReason = input.rejectionReason?.trim() ?? "";
  if (input.decision === "reject" && cleanReason.length < 4) {
    return {
      ok: false,
      reason: "VALIDATION_ERROR",
      message: "Alasan penolakan wajib diisi minimal 4 karakter.",
    };
  }

  return db.transaction(async (tx) => {
    const lockedRows = await tx
      .select()
      .from(missionSubmissions)
      .where(eq(missionSubmissions.id, input.submissionId.trim()))
      .for("update");

    const sub = lockedRows[0];
    if (!sub) {
      return {
        ok: false,
        reason: "NOT_FOUND",
        message: "Pengajuan bukti misi tidak ditemukan.",
      };
    }

    if (sub.status !== "pending") {
      return {
        ok: false,
        reason: "ALREADY_REVIEWED",
        message: "Pengajuan ini sudah pernah diproses sebelumnya.",
      };
    }

    const userRows = await tx
      .select({ email: profiles.email, fullName: profiles.fullName })
      .from(profiles)
      .where(eq(profiles.id, sub.userId))
      .limit(1);
    const userInfo = userRows[0] ?? { email: "", fullName: null };

    const { wallet } = await ensureWalletLockedTx(tx, sub.userId, { assumeVerified: true });
    const now = new Date();

    if (input.decision === "reject") {
      const updated = await tx
        .update(missionSubmissions)
        .set({
          status: "rejected",
          reviewedByUserId: input.adminUserId.trim(),
          reviewedAt: now,
          rejectionReason: cleanReason.slice(0, 300),
          creditsAwarded: 0,
          updatedAt: now,
        })
        .where(eq(missionSubmissions.id, sub.id))
        .returning();

      const updatedSub = updated[0] ?? sub;
      return {
        ok: true,
        submission: {
          ...updatedSub,
          userEmail: userInfo.email,
          userFullName: userInfo.fullName,
        },
        walletBalance: wallet.balance,
      };
    }

    const reward = CREDIT_MISSIONS.YOUTUBE_ENGAGEMENT;
    const insertedClaim = await tx
      .insert(missionClaims)
      .values({
        userId: sub.userId,
        missionKey: sub.missionKey,
        periodKey: "once",
        creditsAwarded: reward,
        metadataJson: { submissionId: sub.id, adminUserId: input.adminUserId },
      })
      .onConflictDoNothing({
        target: [missionClaims.userId, missionClaims.missionKey, missionClaims.periodKey],
      })
      .returning({ id: missionClaims.id });

    let finalBalance = wallet.balance;
    if (insertedClaim[0]) {
      finalBalance = wallet.balance + reward;
      await tx
        .update(creditWallets)
        .set({
          balance: finalBalance,
          lifetimeEarned: wallet.lifetimeEarned + reward,
          updatedAt: now,
        })
        .where(eq(creditWallets.userId, sub.userId));

      await tx.insert(creditTransactions).values({
        userId: sub.userId,
        txType: "mission_reward",
        amount: reward,
        balanceAfter: finalBalance,
        description: "Bonus misi komentar & like video YouTube LamarIn",
        idempotencyKey: `mission:${sub.missionKey}:${sub.userId}`,
        referenceType: "mission_submission",
        referenceId: sub.id,
        metadataJson: {
          missionKey: sub.missionKey,
          submissionId: sub.id,
          reviewedByUserId: input.adminUserId,
        },
      });
    }

    const updated = await tx
      .update(missionSubmissions)
      .set({
        status: "approved",
        reviewedByUserId: input.adminUserId.trim(),
        reviewedAt: now,
        rejectionReason: null,
        creditsAwarded: insertedClaim[0] ? reward : 0,
        updatedAt: now,
      })
      .where(eq(missionSubmissions.id, sub.id))
      .returning();

    const updatedSub = updated[0] ?? sub;
    return {
      ok: true,
      submission: {
        ...updatedSub,
        userEmail: userInfo.email,
        userFullName: userInfo.fullName,
      },
      walletBalance: finalBalance,
    };
  });
}

export async function applyReferralCodeForUser(input: {
  inviteeUserId: string;
  inviteeEmail: string;
  referralCode: string;
}): Promise<ApplyReferralCodeResult> {
  if (!isValidUuid(input.inviteeUserId)) {
    throw new Error("Invalid inviteeUserId for referral");
  }

  const normalizedUserId = input.inviteeUserId.trim();
  const normalizedCode = input.referralCode.trim().toUpperCase();
  const canonicalEmail = canonicalizeEmailForReferral(input.inviteeEmail);

  return db.transaction(async (tx) => {
    await ensureWalletLockedTx(tx, normalizedUserId, { assumeVerified: true });

    const existingForUser = await tx
      .select({ id: creditReferrals.id })
      .from(creditReferrals)
      .where(eq(creditReferrals.inviteeUserId, normalizedUserId))
      .limit(1);

    if (existingForUser[0]) {
      return {
        ok: false,
        reason: "ALREADY_REFERRED",
        message: "Akunmu sudah terhubung dengan kode referral sebelumnya.",
      };
    }

    const existingCv = await tx
      .select({ id: cvProfiles.id })
      .from(cvProfiles)
      .where(eq(cvProfiles.userId, normalizedUserId))
      .limit(1);

    if (existingCv[0]) {
      return {
        ok: false,
        reason: "CV_ALREADY_ANALYZED",
        message: "Kode referral hanya bisa diterapkan sebelum kamu melakukan analisis CV pertama.",
      };
    }

    const inviterRows = await tx
      .select({ userId: creditWallets.userId, referralCode: creditWallets.referralCode })
      .from(creditWallets)
      .where(eq(creditWallets.referralCode, normalizedCode))
      .limit(1);

    const inviter = inviterRows[0];
    if (!inviter) {
      return {
        ok: false,
        reason: "INVALID_REFERRAL_CODE",
        message: "Kode referral tidak ditemukan. Periksa kembali kode dari temanmu.",
      };
    }

    if (inviter.userId === normalizedUserId) {
      return {
        ok: false,
        reason: "SELF_REFERRAL",
        message: "Kamu tidak dapat menggunakan kode referral milik akunmu sendiri.",
      };
    }

    const circularRows = await tx
      .select({ id: creditReferrals.id })
      .from(creditReferrals)
      .where(
        and(
          eq(creditReferrals.inviterUserId, normalizedUserId),
          eq(creditReferrals.inviteeUserId, inviter.userId),
        ),
      )
      .limit(1);

    if (circularRows[0]) {
      return {
        ok: false,
        reason: "CIRCULAR_REFERRAL",
        message: "Tidak dapat saling menggunakan kode referral dengan teman yang mengundangmu.",
      };
    }

    const emailRewardedRows = await tx
      .select({ id: creditReferrals.id })
      .from(creditReferrals)
      .where(
        and(
          eq(creditReferrals.inviteeCanonicalEmail, canonicalEmail),
          eq(creditReferrals.status, "rewarded"),
        ),
      )
      .limit(1);

    if (emailRewardedRows[0]) {
      return {
        ok: false,
        reason: "EMAIL_ALREADY_REFERRED",
        message: "Alamat email ini sudah pernah menerima bonus referral sebelumnya.",
      };
    }

    const rewardedByInviter = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(creditReferrals)
      .where(
        and(
          eq(creditReferrals.inviterUserId, inviter.userId),
          eq(creditReferrals.status, "rewarded"),
        ),
      );

    if (
      (Number(rewardedByInviter[0]?.count ?? 0) || 0) >= CREDIT_MISSIONS.REFERRAL_MAX_PER_INVITER
    ) {
      return {
        ok: false,
        reason: "REFERRAL_LIMIT_REACHED",
        message: "Kuota undangan teman untuk kode referral ini sudah mencapai batas maksimal.",
      };
    }

    const inserted = await tx
      .insert(creditReferrals)
      .values({
        inviterUserId: inviter.userId,
        inviteeUserId: normalizedUserId,
        inviteeCanonicalEmail: canonicalEmail,
        referralCodeUsed: inviter.referralCode,
        status: "pending",
        inviterCredits: CREDIT_MISSIONS.REFERRAL_INVITER,
        inviteeCredits: CREDIT_MISSIONS.REFERRAL_INVITEE,
      })
      .returning({ id: creditReferrals.id });

    return {
      ok: true,
      referralId: inserted[0]?.id ?? "",
      inviterCode: inviter.referralCode,
      status: "pending",
    };
  });
}

export async function tryCompleteReferralAfterCvReview(inviteeUserId: string): Promise<{
  completed: boolean;
  inviteeCreditsAwarded: number;
  inviteeBalance?: number;
}> {
  if (!isValidUuid(inviteeUserId)) {
    return { completed: false, inviteeCreditsAwarded: 0 };
  }

  const normalizedInviteeId = inviteeUserId.trim();

  return db.transaction(async (tx) => {
    const pendingRows = await tx
      .select()
      .from(creditReferrals)
      .where(
        and(
          eq(creditReferrals.inviteeUserId, normalizedInviteeId),
          eq(creditReferrals.status, "pending"),
        ),
      )
      .for("update");

    const referral = pendingRows[0];
    if (!referral) {
      return { completed: false, inviteeCreditsAwarded: 0 };
    }

    // Lock inviter and invitee wallets in deterministic UUID order to prevent lock-order deadlocks
    let inviterWallet: typeof creditWallets.$inferSelect;
    let inviteeWallet: typeof creditWallets.$inferSelect;
    if (referral.inviterUserId < normalizedInviteeId) {
      ({ wallet: inviterWallet } = await ensureWalletLockedTx(tx, referral.inviterUserId));
      ({ wallet: inviteeWallet } = await ensureWalletLockedTx(tx, normalizedInviteeId, {
        assumeVerified: true,
      }));
    } else {
      ({ wallet: inviteeWallet } = await ensureWalletLockedTx(tx, normalizedInviteeId, {
        assumeVerified: true,
      }));
      ({ wallet: inviterWallet } = await ensureWalletLockedTx(tx, referral.inviterUserId));
    }

    const inviterProfileRows = await tx
      .select({ emailVerifiedAt: profiles.emailVerifiedAt })
      .from(profiles)
      .where(eq(profiles.id, referral.inviterUserId))
      .limit(1);

    if (!inviterProfileRows[0]?.emailVerifiedAt) {
      return { completed: false, inviteeCreditsAwarded: 0 };
    }

    const rewardedCountRows = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(creditReferrals)
      .where(
        and(
          eq(creditReferrals.inviterUserId, referral.inviterUserId),
          eq(creditReferrals.status, "rewarded"),
        ),
      );

    if (
      (Number(rewardedCountRows[0]?.count ?? 0) || 0) >= CREDIT_MISSIONS.REFERRAL_MAX_PER_INVITER
    ) {
      await tx
        .update(creditReferrals)
        .set({ status: "rejected" })
        .where(eq(creditReferrals.id, referral.id));
      return { completed: false, inviteeCreditsAwarded: 0 };
    }

    const duplicateEmailRows = await tx
      .select({ id: creditReferrals.id })
      .from(creditReferrals)
      .where(
        and(
          eq(creditReferrals.inviteeCanonicalEmail, referral.inviteeCanonicalEmail),
          eq(creditReferrals.status, "rewarded"),
        ),
      )
      .limit(1);

    if (duplicateEmailRows[0]) {
      await tx
        .update(creditReferrals)
        .set({ status: "rejected" })
        .where(eq(creditReferrals.id, referral.id));
      return { completed: false, inviteeCreditsAwarded: 0 };
    }

    const now = new Date();
    await tx
      .update(creditReferrals)
      .set({
        status: "rewarded",
        rewardedAt: now,
      })
      .where(eq(creditReferrals.id, referral.id));

    await tx
      .insert(missionClaims)
      .values({
        userId: normalizedInviteeId,
        missionKey: "referral_invitee",
        periodKey: "once",
        creditsAwarded: referral.inviteeCredits,
        metadataJson: { referralId: referral.id, inviterUserId: referral.inviterUserId },
      })
      .onConflictDoNothing({
        target: [missionClaims.userId, missionClaims.missionKey, missionClaims.periodKey],
      });

    if (referral.inviterCredits > 0) {
      const nextInviterBalance = inviterWallet.balance + referral.inviterCredits;
      await tx
        .update(creditWallets)
        .set({
          balance: nextInviterBalance,
          lifetimeEarned: inviterWallet.lifetimeEarned + referral.inviterCredits,
          updatedAt: now,
        })
        .where(eq(creditWallets.userId, referral.inviterUserId));

      await tx.insert(creditTransactions).values({
        userId: referral.inviterUserId,
        txType: "referral_inviter",
        amount: referral.inviterCredits,
        balanceAfter: nextInviterBalance,
        description: "Bonus referral: teman menyelesaikan AI CV Review pertama",
        idempotencyKey: `referral:inviter:${referral.id}`,
        referenceType: "referral",
        referenceId: referral.id,
        metadataJson: { inviteeUserId: normalizedInviteeId },
      });
    }

    let finalInviteeBalance = inviteeWallet.balance;
    if (referral.inviteeCredits > 0) {
      const nextInviteeBalance = inviteeWallet.balance + referral.inviteeCredits;
      finalInviteeBalance = nextInviteeBalance;
      await tx
        .update(creditWallets)
        .set({
          balance: nextInviteeBalance,
          lifetimeEarned: inviteeWallet.lifetimeEarned + referral.inviteeCredits,
          updatedAt: now,
        })
        .where(eq(creditWallets.userId, normalizedInviteeId));

      await tx.insert(creditTransactions).values({
        userId: normalizedInviteeId,
        txType: "referral_invitee",
        amount: referral.inviteeCredits,
        balanceAfter: nextInviteeBalance,
        description: "Bonus referral: menyelesaikan AI CV Review pertama",
        idempotencyKey: `referral:invitee:${referral.id}`,
        referenceType: "referral",
        referenceId: referral.id,
        metadataJson: { inviterUserId: referral.inviterUserId },
      });
    }

    return {
      completed: true,
      inviteeCreditsAwarded: referral.inviteeCredits,
      inviteeBalance: finalInviteeBalance,
    };
  });
}

export async function createCreditOrder(input: CreateCreditOrderInput): Promise<CreditOrderDto> {
  if (!isValidUuid(input.userId)) {
    throw new Error("Invalid userId for credit order");
  }

  const rows = await db
    .insert(creditOrders)
    .values({
      orderId: input.orderId,
      userId: input.userId.trim(),
      packageKey: input.packageKey,
      creditsAmount: input.creditsAmount,
      grossAmountIdr: input.grossAmountIdr,
      status: "created",
      expiresAt: input.expiresAt,
    })
    .returning({
      id: creditOrders.id,
      orderId: creditOrders.orderId,
      packageKey: creditOrders.packageKey,
      creditsAmount: creditOrders.creditsAmount,
      grossAmountIdr: creditOrders.grossAmountIdr,
      status: creditOrders.status,
      midtransSnapToken: creditOrders.midtransSnapToken,
      midtransRedirectUrl: creditOrders.midtransRedirectUrl,
      paymentType: creditOrders.paymentType,
      paidAt: creditOrders.paidAt,
      expiresAt: creditOrders.expiresAt,
      createdAt: creditOrders.createdAt,
    });

  const row = rows[0];
  if (!row) {
    throw new Error("Failed to create credit order");
  }
  return mapOrderDto(row);
}

export async function updateCreditOrderSnapSession(input: {
  orderId: string;
  snapToken: string;
  redirectUrl: string | null;
}): Promise<CreditOrderDto | null> {
  const rows = await db
    .update(creditOrders)
    .set({
      status: "pending",
      midtransSnapToken: input.snapToken,
      midtransRedirectUrl: input.redirectUrl,
      updatedAt: new Date(),
    })
    .where(and(eq(creditOrders.orderId, input.orderId), eq(creditOrders.status, "created")))
    .returning({
      id: creditOrders.id,
      orderId: creditOrders.orderId,
      packageKey: creditOrders.packageKey,
      creditsAmount: creditOrders.creditsAmount,
      grossAmountIdr: creditOrders.grossAmountIdr,
      status: creditOrders.status,
      midtransSnapToken: creditOrders.midtransSnapToken,
      midtransRedirectUrl: creditOrders.midtransRedirectUrl,
      paymentType: creditOrders.paymentType,
      paidAt: creditOrders.paidAt,
      expiresAt: creditOrders.expiresAt,
      createdAt: creditOrders.createdAt,
    });

  return rows[0] ? mapOrderDto(rows[0]) : null;
}

export async function markCreditOrderFailedInit(orderId: string): Promise<void> {
  await db
    .update(creditOrders)
    .set({
      status: "failed",
      updatedAt: new Date(),
    })
    .where(and(eq(creditOrders.orderId, orderId), eq(creditOrders.status, "created")));
}

export async function getCreditOrderForUser(
  orderId: string,
  userId: string,
): Promise<CreditOrderDto | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const rows = await db
    .select({
      id: creditOrders.id,
      orderId: creditOrders.orderId,
      packageKey: creditOrders.packageKey,
      creditsAmount: creditOrders.creditsAmount,
      grossAmountIdr: creditOrders.grossAmountIdr,
      status: creditOrders.status,
      midtransSnapToken: creditOrders.midtransSnapToken,
      midtransRedirectUrl: creditOrders.midtransRedirectUrl,
      paymentType: creditOrders.paymentType,
      paidAt: creditOrders.paidAt,
      expiresAt: creditOrders.expiresAt,
      createdAt: creditOrders.createdAt,
    })
    .from(creditOrders)
    .where(and(eq(creditOrders.orderId, orderId), eq(creditOrders.userId, userId.trim())))
    .limit(1);

  return rows[0] ? mapOrderDto(rows[0]) : null;
}

export async function settleCreditOrderFromMidtrans(
  input: SettleCreditOrderInput,
): Promise<SettleCreditOrderResult> {
  const txStatus = input.transactionStatus.trim().toLowerCase();
  const fraudStatus = input.fraudStatus?.trim().toLowerCase() ?? null;

  const isSuccess =
    txStatus === "settlement" ||
    (txStatus === "capture" && (!fraudStatus || fraudStatus === "accept"));
  const isFailure =
    txStatus === "deny" ||
    txStatus === "cancel" ||
    txStatus === "expire" ||
    txStatus === "failure" ||
    (txStatus === "capture" && fraudStatus === "deny");
  const isRefund =
    txStatus === "refund" || txStatus === "partial_refund" || txStatus === "chargeback";

  return db.transaction(async (tx) => {
    const orderRows = await tx
      .select()
      .from(creditOrders)
      .where(eq(creditOrders.orderId, input.orderId))
      .for("update");

    const order = orderRows[0];
    if (!order) {
      return { found: false };
    }

    if (input.grossAmountRaw !== undefined && input.grossAmountRaw !== null) {
      const parsedGross = Number(input.grossAmountRaw);
      if (!Number.isFinite(parsedGross) || Math.abs(parsedGross - order.grossAmountIdr) > 0.01) {
        return {
          found: true,
          amountMismatch: true,
          orderId: order.orderId,
          expectedGrossAmountIdr: order.grossAmountIdr,
        };
      }
    }

    const { wallet } = await ensureWalletLockedTx(tx, order.userId, { assumeVerified: true });

    if (order.status === "refunded") {
      return {
        found: true,
        amountMismatch: false,
        order: mapOrderDto(order),
        creditsGranted: 0,
        creditsReversed: 0,
        alreadyPaid: true,
        walletBalance: wallet.balance,
      };
    }

    if (order.status === "paid") {
      if (isRefund) {
        const now = new Date();
        const refundIdempotencyKey = `refund:${order.orderId}`;
        const existingRefundTx = await tx
          .select({ id: creditTransactions.id })
          .from(creditTransactions)
          .where(eq(creditTransactions.idempotencyKey, refundIdempotencyKey))
          .limit(1);

        let finalBalance = wallet.balance;
        let creditsReversed = 0;

        if (!existingRefundTx[0]) {
          const clawbackAmount = Math.min(wallet.balance, order.creditsAmount);
          if (clawbackAmount > 0) {
            finalBalance = wallet.balance - clawbackAmount;
            creditsReversed = clawbackAmount;

            await tx
              .update(creditWallets)
              .set({
                balance: finalBalance,
                lifetimeEarned: Math.max(0, wallet.lifetimeEarned - clawbackAmount),
                updatedAt: now,
              })
              .where(eq(creditWallets.userId, order.userId));

            const pkg = CREDIT_PACKAGES[order.packageKey];
            await tx.insert(creditTransactions).values({
              userId: order.userId,
              txType: "topup_refund",
              amount: -clawbackAmount,
              balanceAfter: finalBalance,
              description: `Refund Top Up ${pkg?.name ?? order.packageKey} (-${clawbackAmount} kredit)`,
              idempotencyKey: refundIdempotencyKey,
              referenceType: "credit_order",
              referenceId: order.orderId,
              metadataJson: {
                packageKey: order.packageKey,
                transactionStatus: txStatus,
                requestedClawback: order.creditsAmount,
                actualClawback: clawbackAmount,
                unrecoveredCredits: order.creditsAmount - clawbackAmount,
                paymentType: input.paymentType ?? null,
                midtransTransactionId: input.midtransTransactionId ?? null,
              },
            });
          }
        }

        const refundedRows = await tx
          .update(creditOrders)
          .set({
            status: "refunded",
            midtransTransactionId: input.midtransTransactionId ?? order.midtransTransactionId,
            paymentType: input.paymentType ?? order.paymentType,
            rawNotificationJson: input.rawNotification ?? order.rawNotificationJson,
            updatedAt: now,
          })
          .where(eq(creditOrders.id, order.id))
          .returning();

        const updated = refundedRows[0] ?? order;
        return {
          found: true,
          amountMismatch: false,
          order: mapOrderDto(updated),
          creditsGranted: 0,
          creditsReversed,
          alreadyPaid: true,
          walletBalance: finalBalance,
        };
      }

      // Never downgrade an already-paid order (even if out-of-order pending notification arrives)
      return {
        found: true,
        amountMismatch: false,
        order: mapOrderDto(order),
        creditsGranted: 0,
        creditsReversed: 0,
        alreadyPaid: true,
        walletBalance: wallet.balance,
      };
    }

    const now = new Date();

    if (isSuccess) {
      const idempotencyKey = `topup:${order.orderId}`;
      const existingTopupTx = await tx
        .select({ id: creditTransactions.id })
        .from(creditTransactions)
        .where(eq(creditTransactions.idempotencyKey, idempotencyKey))
        .limit(1);

      let finalBalance = wallet.balance;
      let creditsGranted = 0;

      if (!existingTopupTx[0]) {
        finalBalance = wallet.balance + order.creditsAmount;
        creditsGranted = order.creditsAmount;

        await tx
          .update(creditWallets)
          .set({
            balance: finalBalance,
            lifetimeEarned: wallet.lifetimeEarned + order.creditsAmount,
            updatedAt: now,
          })
          .where(eq(creditWallets.userId, order.userId));

        const pkg = CREDIT_PACKAGES[order.packageKey];
        await tx.insert(creditTransactions).values({
          userId: order.userId,
          txType: "topup_purchase",
          amount: order.creditsAmount,
          balanceAfter: finalBalance,
          description: `Top Up ${pkg?.name ?? order.packageKey} (${order.creditsAmount} kredit)`,
          idempotencyKey,
          referenceType: "credit_order",
          referenceId: order.orderId,
          metadataJson: {
            packageKey: order.packageKey,
            grossAmountIdr: order.grossAmountIdr,
            paymentType: input.paymentType ?? null,
            midtransTransactionId: input.midtransTransactionId ?? null,
          },
        });
      }

      const paidRows = await tx
        .update(creditOrders)
        .set({
          status: "paid",
          paidAt: order.paidAt ?? now,
          midtransTransactionId: input.midtransTransactionId ?? order.midtransTransactionId,
          paymentType: input.paymentType ?? order.paymentType,
          rawNotificationJson: input.rawNotification ?? order.rawNotificationJson,
          updatedAt: now,
        })
        .where(eq(creditOrders.id, order.id))
        .returning();

      return {
        found: true,
        amountMismatch: false,
        order: mapOrderDto(paidRows[0] ?? order),
        creditsGranted,
        alreadyPaid: Boolean(existingTopupTx[0]),
        walletBalance: finalBalance,
      };
    }

    if (isFailure && (order.status === "created" || order.status === "pending")) {
      const nextStatus: CreditOrderStatus =
        txStatus === "expire" ? "expired" : txStatus === "cancel" ? "canceled" : "failed";

      const failedRows = await tx
        .update(creditOrders)
        .set({
          status: nextStatus,
          midtransTransactionId: input.midtransTransactionId ?? order.midtransTransactionId,
          paymentType: input.paymentType ?? order.paymentType,
          rawNotificationJson: input.rawNotification ?? order.rawNotificationJson,
          updatedAt: now,
        })
        .where(eq(creditOrders.id, order.id))
        .returning();

      return {
        found: true,
        amountMismatch: false,
        order: mapOrderDto(failedRows[0] ?? order),
        creditsGranted: 0,
        alreadyPaid: false,
        walletBalance: wallet.balance,
      };
    }

    // Pending or challenge state
    const pendingRows = await tx
      .update(creditOrders)
      .set({
        status: order.status === "created" ? "pending" : order.status,
        midtransTransactionId: input.midtransTransactionId ?? order.midtransTransactionId,
        paymentType: input.paymentType ?? order.paymentType,
        rawNotificationJson: input.rawNotification ?? order.rawNotificationJson,
        updatedAt: now,
      })
      .where(eq(creditOrders.id, order.id))
      .returning();

    return {
      found: true,
      amountMismatch: false,
      order: mapOrderDto(pendingRows[0] ?? order),
      creditsGranted: 0,
      alreadyPaid: false,
      walletBalance: wallet.balance,
    };
  });
}
