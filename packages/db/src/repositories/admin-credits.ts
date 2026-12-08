import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import {
  CREDIT_PACKAGES,
  type CreditOrderStatus,
  type CreditPackageKey,
  type CreditReferralStatus,
  type CreditTxType,
} from "../credits/constants";
import { creditOrders, creditTransactions, profiles } from "../schema/index";
import { escapeLikePattern } from "./jobs";

export interface AdminOrderListItemDto {
  id: string;
  orderId: string;
  userId: string;
  userEmail: string;
  userFullName: string | null;
  packageKey: CreditPackageKey;
  packageName: string;
  creditsAmount: number;
  grossAmountIdr: number;
  status: CreditOrderStatus;
  paymentType: string | null;
  midtransTransactionId: string | null;
  paidAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface ListAdminCreditOrdersInput {
  q?: string | null;
  status?: CreditOrderStatus | "all" | null;
  packageKey?: CreditPackageKey | "all" | null;
  page?: number;
  limit?: number;
}

export interface ListAdminCreditOrdersResult {
  summary: {
    totalOrders: number;
    paidOrders: number;
    pendingOrders: number;
    failedOrExpiredOrders: number;
    totalRevenueIdr: number;
    totalCreditsIssued: number;
  };
  items: AdminOrderListItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminCreditTransactionItemDto {
  id: string;
  userId: string;
  userEmail: string;
  userFullName: string | null;
  txType: CreditTxType;
  amount: number;
  balanceAfter: number;
  description: string;
  referenceType: string | null;
  referenceId: string | null;
  createdAt: Date;
}

export interface ListAdminCreditTransactionsInput {
  q?: string | null;
  txType?: CreditTxType | "all" | null;
  page?: number;
  limit?: number;
}

export interface ListAdminCreditTransactionsResult {
  items: AdminCreditTransactionItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminReferralListItemDto {
  id: string;
  inviterUserId: string;
  inviterEmail: string;
  inviterFullName: string | null;
  inviteeUserId: string;
  inviteeEmail: string;
  inviteeFullName: string | null;
  inviteeCanonicalEmail: string;
  referralCodeUsed: string;
  status: CreditReferralStatus;
  inviterCredits: number;
  inviteeCredits: number;
  rewardedAt: Date | null;
  createdAt: Date;
}

export interface ListAdminReferralsInput {
  q?: string | null;
  status?: CreditReferralStatus | "all" | null;
  page?: number;
  limit?: number;
}

export interface ListAdminReferralsResult {
  summary: {
    total: number;
    rewarded: number;
    pending: number;
    rejected: number;
  };
  items: AdminReferralListItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(1, Math.min(max, Math.trunc(limit)));
}

function toNonNegInt(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.trunc(num)) : 0;
}

export async function listAdminCreditOrders(
  input: ListAdminCreditOrdersInput = {},
): Promise<ListAdminCreditOrdersResult> {
  const pageSize = clampLimit(input.limit, 25, 100);
  const page =
    typeof input.page === "number" && Number.isFinite(input.page)
      ? Math.max(1, Math.trunc(input.page))
      : 1;
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [];
  const normalizedQ = input.q?.trim();
  if (normalizedQ && normalizedQ.length > 0) {
    const pattern = `%${escapeLikePattern(normalizedQ)}%`;
    conditions.push(
      sql`(${creditOrders.orderId} ILIKE ${pattern} ESCAPE '\\' OR ${profiles.email} ILIKE ${pattern} ESCAPE '\\' OR COALESCE(${profiles.fullName}, '') ILIKE ${pattern} ESCAPE '\\')`,
    );
  }

  if (input.status && input.status !== "all") {
    conditions.push(eq(creditOrders.status, input.status));
  }

  if (input.packageKey && input.packageKey !== "all") {
    conditions.push(eq(creditOrders.packageKey, input.packageKey));
  }

  const whereExpr = conditions.length > 0 ? and(...conditions) : undefined;
  const client = getPgClient("pooler");

  const summaryPromise = client<
    Array<{
      totalOrders: number;
      paidOrders: number;
      pendingOrders: number;
      failedOrExpiredOrders: number;
      totalRevenueIdr: number;
      totalCreditsIssued: number;
    }>
  >`
    SELECT
      count(*)::int AS "totalOrders",
      count(*) FILTER (WHERE status = 'paid')::int AS "paidOrders",
      count(*) FILTER (WHERE status IN ('created', 'pending'))::int AS "pendingOrders",
      count(*) FILTER (WHERE status IN ('failed', 'expired', 'canceled', 'refunded'))::int AS "failedOrExpiredOrders",
      COALESCE(sum(gross_amount_idr) FILTER (WHERE status = 'paid'), 0)::float8 AS "totalRevenueIdr",
      COALESCE(sum(credits_amount) FILTER (WHERE status = 'paid'), 0)::int AS "totalCreditsIssued"
    FROM public.credit_orders
  `;

  const baseCount = db
    .select({ count: sql<number>`count(*)::int` })
    .from(creditOrders)
    .innerJoin(profiles, eq(creditOrders.userId, profiles.id));
  const filteredCount = whereExpr ? baseCount.where(whereExpr) : baseCount;

  const baseList = db
    .select({
      id: creditOrders.id,
      orderId: creditOrders.orderId,
      userId: creditOrders.userId,
      userEmail: profiles.email,
      userFullName: profiles.fullName,
      packageKey: creditOrders.packageKey,
      creditsAmount: creditOrders.creditsAmount,
      grossAmountIdr: creditOrders.grossAmountIdr,
      status: creditOrders.status,
      paymentType: creditOrders.paymentType,
      midtransTransactionId: creditOrders.midtransTransactionId,
      paidAt: creditOrders.paidAt,
      expiresAt: creditOrders.expiresAt,
      createdAt: creditOrders.createdAt,
    })
    .from(creditOrders)
    .innerJoin(profiles, eq(creditOrders.userId, profiles.id));
  const filteredList = whereExpr ? baseList.where(whereExpr) : baseList;

  const [summaryRows, countRows, rows] = await Promise.all([
    summaryPromise,
    filteredCount,
    filteredList
      .orderBy(desc(creditOrders.createdAt), desc(creditOrders.id))
      .limit(pageSize)
      .offset(offset),
  ]);

  const totalCount = toNonNegInt(countRows[0]?.count);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const summary = summaryRows[0];

  return {
    summary: {
      totalOrders: toNonNegInt(summary?.totalOrders),
      paidOrders: toNonNegInt(summary?.paidOrders),
      pendingOrders: toNonNegInt(summary?.pendingOrders),
      failedOrExpiredOrders: toNonNegInt(summary?.failedOrExpiredOrders),
      totalRevenueIdr: toNonNegInt(summary?.totalRevenueIdr),
      totalCreditsIssued: toNonNegInt(summary?.totalCreditsIssued),
    },
    items: rows.map((row) => ({
      ...row,
      packageName: CREDIT_PACKAGES[row.packageKey]?.name ?? row.packageKey,
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function listAdminCreditTransactions(
  input: ListAdminCreditTransactionsInput = {},
): Promise<ListAdminCreditTransactionsResult> {
  const pageSize = clampLimit(input.limit, 25, 100);
  const page =
    typeof input.page === "number" && Number.isFinite(input.page)
      ? Math.max(1, Math.trunc(input.page))
      : 1;
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [];
  const normalizedQ = input.q?.trim();
  if (normalizedQ && normalizedQ.length > 0) {
    const pattern = `%${escapeLikePattern(normalizedQ)}%`;
    conditions.push(
      sql`(${profiles.email} ILIKE ${pattern} ESCAPE '\\' OR COALESCE(${profiles.fullName}, '') ILIKE ${pattern} ESCAPE '\\' OR ${creditTransactions.description} ILIKE ${pattern} ESCAPE '\\')`,
    );
  }

  if (input.txType && input.txType !== "all") {
    conditions.push(eq(creditTransactions.txType, input.txType));
  }

  const whereExpr = conditions.length > 0 ? and(...conditions) : undefined;

  const baseCount = db
    .select({ count: sql<number>`count(*)::int` })
    .from(creditTransactions)
    .innerJoin(profiles, eq(creditTransactions.userId, profiles.id));
  const filteredCount = whereExpr ? baseCount.where(whereExpr) : baseCount;

  const baseList = db
    .select({
      id: creditTransactions.id,
      userId: creditTransactions.userId,
      userEmail: profiles.email,
      userFullName: profiles.fullName,
      txType: creditTransactions.txType,
      amount: creditTransactions.amount,
      balanceAfter: creditTransactions.balanceAfter,
      description: creditTransactions.description,
      referenceType: creditTransactions.referenceType,
      referenceId: creditTransactions.referenceId,
      createdAt: creditTransactions.createdAt,
    })
    .from(creditTransactions)
    .innerJoin(profiles, eq(creditTransactions.userId, profiles.id));
  const filteredList = whereExpr ? baseList.where(whereExpr) : baseList;

  const [countRows, rows] = await Promise.all([
    filteredCount,
    filteredList
      .orderBy(desc(creditTransactions.createdAt), desc(creditTransactions.id))
      .limit(pageSize)
      .offset(offset),
  ]);

  const totalCount = toNonNegInt(countRows[0]?.count);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    items: rows,
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function listAdminCreditReferrals(
  input: ListAdminReferralsInput = {},
): Promise<ListAdminReferralsResult> {
  const pageSize = clampLimit(input.limit, 25, 100);
  const page =
    typeof input.page === "number" && Number.isFinite(input.page)
      ? Math.max(1, Math.trunc(input.page))
      : 1;
  const offset = (page - 1) * pageSize;

  const client = getPgClient("pooler");
  const normalizedQ = input.q?.trim() ?? "";
  const qPattern = normalizedQ.length > 0 ? `%${escapeLikePattern(normalizedQ)}%` : null;
  const statusFilter = input.status ?? "all";

  const [summaryRows, countRows, itemsRows] = await Promise.all([
    client<
      Array<{
        total: number;
        rewarded: number;
        pending: number;
        rejected: number;
      }>
    >`
      SELECT
        count(*)::int AS "total",
        count(*) FILTER (WHERE status = 'rewarded')::int AS "rewarded",
        count(*) FILTER (WHERE status = 'pending')::int AS "pending",
        count(*) FILTER (WHERE status = 'rejected')::int AS "rejected"
      FROM public.credit_referrals
    `,
    client<Array<{ count: number }>>`
      SELECT count(*)::int AS "count"
      FROM public.credit_referrals r
      INNER JOIN public.profiles inviter ON inviter.id = r.inviter_user_id
      INNER JOIN public.profiles invitee ON invitee.id = r.invitee_user_id
      WHERE (${statusFilter}::text = 'all' OR r.status = ${statusFilter}::text)
        AND (${qPattern}::text IS NULL
          OR r.referral_code_used ILIKE ${qPattern} ESCAPE '\\'
          OR inviter.email ILIKE ${qPattern} ESCAPE '\\'
          OR invitee.email ILIKE ${qPattern} ESCAPE '\\'
          OR r.invitee_canonical_email ILIKE ${qPattern} ESCAPE '\\')
    `,
    client<AdminReferralListItemDto[]>`
      SELECT
        r.id,
        r.inviter_user_id AS "inviterUserId",
        inviter.email AS "inviterEmail",
        inviter.full_name AS "inviterFullName",
        r.invitee_user_id AS "inviteeUserId",
        invitee.email AS "inviteeEmail",
        invitee.full_name AS "inviteeFullName",
        r.invitee_canonical_email AS "inviteeCanonicalEmail",
        r.referral_code_used AS "referralCodeUsed",
        r.status,
        r.inviter_credits AS "inviterCredits",
        r.invitee_credits AS "inviteeCredits",
        r.rewarded_at AS "rewardedAt",
        r.created_at AS "createdAt"
      FROM public.credit_referrals r
      INNER JOIN public.profiles inviter ON inviter.id = r.inviter_user_id
      INNER JOIN public.profiles invitee ON invitee.id = r.invitee_user_id
      WHERE (${statusFilter}::text = 'all' OR r.status = ${statusFilter}::text)
        AND (${qPattern}::text IS NULL
          OR r.referral_code_used ILIKE ${qPattern} ESCAPE '\\'
          OR inviter.email ILIKE ${qPattern} ESCAPE '\\'
          OR invitee.email ILIKE ${qPattern} ESCAPE '\\'
          OR r.invitee_canonical_email ILIKE ${qPattern} ESCAPE '\\')
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT ${pageSize}
      OFFSET ${offset}
    `,
  ]);

  const totalCount = toNonNegInt(countRows[0]?.count);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const summary = summaryRows[0];

  return {
    summary: {
      total: toNonNegInt(summary?.total),
      rewarded: toNonNegInt(summary?.rewarded),
      pending: toNonNegInt(summary?.pending),
      rejected: toNonNegInt(summary?.rejected),
    },
    items: itemsRows,
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function getAdminCreditOrderByOrderId(
  orderId: string,
): Promise<AdminOrderListItemDto | null> {
  const cleanOrderId = orderId.trim();
  if (!cleanOrderId || cleanOrderId.length > 100) {
    return null;
  }

  const rows = await db
    .select({
      id: creditOrders.id,
      orderId: creditOrders.orderId,
      userId: creditOrders.userId,
      userEmail: profiles.email,
      userFullName: profiles.fullName,
      packageKey: creditOrders.packageKey,
      creditsAmount: creditOrders.creditsAmount,
      grossAmountIdr: creditOrders.grossAmountIdr,
      status: creditOrders.status,
      paymentType: creditOrders.paymentType,
      midtransTransactionId: creditOrders.midtransTransactionId,
      paidAt: creditOrders.paidAt,
      expiresAt: creditOrders.expiresAt,
      createdAt: creditOrders.createdAt,
    })
    .from(creditOrders)
    .innerJoin(profiles, eq(creditOrders.userId, profiles.id))
    .where(eq(creditOrders.orderId, cleanOrderId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    ...row,
    packageName: CREDIT_PACKAGES[row.packageKey]?.name ?? row.packageKey,
  };
}
