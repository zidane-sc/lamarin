import type {
  AdminAuditAction,
  AdminAuditLogItemDto,
  AdminAuditTargetType,
  AdminFeedbackItemDto,
  AdminFeedbackSummaryDto,
  AdminJobCurationItemDto,
  AdminJobFullDetailDto,
  AdminJobManageItemDto,
  CategoryCluster,
  JobStatus,
  PortalStatusSummaryDto,
  ScrapeRunStatus,
  ScrapeRunSummaryDto,
} from "@lamarin/db";

export const ADMIN_PORTAL_VALUES = [
  "all",
  "glints",
  "karirhub",
  "techinasia",
  "kalibrr",
  "dealls",
  "remotive",
] as const;

export type AdminPortalFilter = (typeof ADMIN_PORTAL_VALUES)[number];

export const ADMIN_JOB_PORTAL_VALUES = [
  "all",
  "glints",
  "karirhub",
  "techinasia",
  "kalibrr",
  "dealls",
  "remotive",
  "manual",
  "partner",
] as const;

export type AdminJobPortalFilter = (typeof ADMIN_JOB_PORTAL_VALUES)[number];

export const ADMIN_MANUAL_PORTAL_VALUES = ["manual", "partner"] as const;

export const ADMIN_JOB_STATUS_FILTER_VALUES = ["all", "active", "archived", "expired"] as const;
export type AdminJobStatusFilter = (typeof ADMIN_JOB_STATUS_FILTER_VALUES)[number];

export const ADMIN_RUN_STATUS_FILTER_VALUES = [
  "all",
  "queued",
  "running",
  "success",
  "partial",
  "failed",
] as const;
export type AdminRunStatusFilter = (typeof ADMIN_RUN_STATUS_FILTER_VALUES)[number];

export interface SerializedAdminJobCurationItem {
  id: string;
  title: string;
  companyName: string;
  sourcePortal: string;
  categoryCluster: CategoryCluster;
  status: JobStatus;
  isFeatured: boolean;
  lastSeenAt: string;
  createdAt: string;
}

export interface SerializedAdminFeedbackItem {
  id: string;
  userId: string | null;
  visitorName: string;
  visitorRole: string;
  ratingUsability: number;
  ratingUi: number;
  ratingBusinessValue: number;
  comment: string | null;
  createdAt: string;
}

export interface AdminPaginatedRunsData {
  items: ScrapeRunSummaryDto[];
  nextCursor: string | null;
  hasNextPage: boolean;
}

export interface AdminPaginatedJobsData {
  items: SerializedAdminJobCurationItem[];
  nextCursor: string | null;
  hasNextPage: boolean;
}

export interface AdminPaginatedFeedbackData {
  summary: AdminFeedbackSummaryDto;
  items: SerializedAdminFeedbackItem[];
  nextCursor: string | null;
  hasNextPage: boolean;
}

export interface AdminScraperDashboardData {
  statusSummary: PortalStatusSummaryDto;
  scrapeRuns: AdminPaginatedRunsData;
  curationJobs: AdminPaginatedJobsData;
  feedbackSummary: AdminFeedbackSummaryDto;
}

export function serializeAdminJobItem(
  item: AdminJobCurationItemDto,
): SerializedAdminJobCurationItem {
  return {
    id: item.id,
    title: item.title,
    companyName: item.companyName,
    sourcePortal: item.sourcePortal,
    categoryCluster: item.categoryCluster,
    status: item.status,
    isFeatured: item.isFeatured,
    lastSeenAt:
      item.lastSeenAt instanceof Date ? item.lastSeenAt.toISOString() : String(item.lastSeenAt),
    createdAt:
      item.createdAt instanceof Date ? item.createdAt.toISOString() : String(item.createdAt),
  };
}

export function serializeAdminFeedbackItem(
  item: AdminFeedbackItemDto,
): SerializedAdminFeedbackItem {
  return {
    id: item.id,
    userId: item.userId,
    visitorName: item.visitorName,
    visitorRole: item.visitorRole,
    ratingUsability: item.ratingUsability,
    ratingUi: item.ratingUi,
    ratingBusinessValue: item.ratingBusinessValue,
    comment: item.comment,
    createdAt:
      item.createdAt instanceof Date ? item.createdAt.toISOString() : String(item.createdAt),
  };
}

export const ADMIN_RUN_STATUS_META: Readonly<
  Record<
    ScrapeRunStatus,
    { label: string; variant: "match" | "amber" | "teal" | "rose" | "neutral" }
  >
> = {
  success: { label: "Sukses", variant: "match" },
  partial: { label: "Parsial", variant: "amber" },
  running: { label: "Berjalan", variant: "teal" },
  queued: { label: "Antrean", variant: "neutral" },
  failed: { label: "Gagal", variant: "rose" },
};

export interface SerializedAdminJobManageItem {
  id: string;
  sourcePortal: string;
  externalId: string;
  sourceUrl: string;
  title: string;
  companyName: string;
  companyLogoUrl: string | null;
  locationRaw: string | null;
  city: string | null;
  workMode: AdminJobManageItemDto["workMode"];
  employmentType: AdminJobManageItemDto["employmentType"];
  categoryCluster: CategoryCluster;
  experienceLevel: AdminJobManageItemDto["experienceLevel"];
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  summaryShort: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  isFeatured: boolean;
  status: JobStatus;
  hasEmbedding: boolean;
  embeddingModel: string;
  savedCount: number;
  matchCount: number;
  postedAt: string | null;
  lastSeenAt: string;
  scrapedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedAdminJobFullDetail extends SerializedAdminJobManageItem {
  descriptionRaw: string;
  contentHash: string;
  coverLetterCount: number;
  applicationStatusBreakdown: AdminJobFullDetailDto["applicationStatusBreakdown"];
}

export function serializeAdminJobManageItem(
  item: AdminJobManageItemDto,
): SerializedAdminJobManageItem {
  return {
    ...item,
    postedAt:
      item.postedAt instanceof Date
        ? item.postedAt.toISOString()
        : item.postedAt
          ? String(item.postedAt)
          : null,
    lastSeenAt:
      item.lastSeenAt instanceof Date ? item.lastSeenAt.toISOString() : String(item.lastSeenAt),
    scrapedAt:
      item.scrapedAt instanceof Date ? item.scrapedAt.toISOString() : String(item.scrapedAt),
    createdAt:
      item.createdAt instanceof Date ? item.createdAt.toISOString() : String(item.createdAt),
    updatedAt:
      item.updatedAt instanceof Date ? item.updatedAt.toISOString() : String(item.updatedAt),
  };
}

export function serializeAdminJobFullDetail(
  item: AdminJobFullDetailDto,
): SerializedAdminJobFullDetail {
  return {
    ...serializeAdminJobManageItem(item),
    descriptionRaw: item.descriptionRaw,
    contentHash: item.contentHash,
    coverLetterCount: item.coverLetterCount,
    applicationStatusBreakdown: item.applicationStatusBreakdown,
  };
}

export interface SerializedAdminAuditLogItem {
  id: string;
  adminUserId: string | null;
  adminEmail: string;
  action: AdminAuditAction;
  targetType: AdminAuditLogItemDto["targetType"];
  targetId: string;
  targetLabel: string;
  summary: string;
  metadataJson: Record<string, unknown>;
  createdAt: string;
}

export function serializeAdminAuditLogItem(
  item: AdminAuditLogItemDto,
): SerializedAdminAuditLogItem {
  return {
    ...item,
    createdAt:
      item.createdAt instanceof Date ? item.createdAt.toISOString() : String(item.createdAt),
  };
}

export const ADMIN_AUDIT_ACTION_META: Readonly<
  Record<
    AdminAuditAction,
    { label: string; variant: "match" | "amber" | "teal" | "rose" | "neutral" }
  >
> = {
  "job.create": { label: "Tambah Loker", variant: "match" },
  "job.update": { label: "Edit Loker", variant: "teal" },
  "job.delete": { label: "Hapus Loker", variant: "rose" },
  "job.bulk_update": { label: "Aksi Massal Loker", variant: "amber" },
  "job.bulk_delete": { label: "Hapus Massal Loker", variant: "rose" },
  "job.reembed": { label: "Index Vektor Loker", variant: "teal" },
  "user.credit_adjust": { label: "Ubah Kredit User", variant: "amber" },
  "user.role_change": { label: "Ubah Peran User", variant: "rose" },
  "user.auth_moderate": { label: "Moderasi Akun", variant: "amber" },
  "mission.approve": { label: "Setujui Misi", variant: "match" },
  "mission.reject": { label: "Tolak Misi", variant: "rose" },
  "credit.order_sync": { label: "Sync Order Midtrans", variant: "teal" },
  "feedback.delete": { label: "Hapus Masukan", variant: "rose" },
  "scraper.trigger": { label: "Pemicu Scraper", variant: "teal" },
  "admin.csv_export": { label: "Ekspor CSV Admin", variant: "neutral" },
  "ai.config_update": { label: "Ubah Config AI", variant: "amber" },
  "ai.cache_cleanup": { label: "Bersihkan Cache AI", variant: "teal" },
  "ai.cache_delete": { label: "Hapus Entri Cache AI", variant: "rose" },
  "ai.key_events_cleanup": { label: "Prune Log Kunci AI", variant: "neutral" },
  "ai.logs_cleanup": { label: "Prune Log Eksekusi AI", variant: "neutral" },
  "ai.cv_reembed": { label: "Re-embed Vektor CV", variant: "teal" },
  "ai.cv_unlock_share": { label: "Unlock Share CV", variant: "match" },
  "ai.cv_delete": { label: "Hapus CV Review", variant: "rose" },
  "ai.deep_match_reset": { label: "Reset Saran Taktis AI", variant: "amber" },
};

export const ADMIN_AUDIT_ACTION_LIST: readonly AdminAuditAction[] = [
  "job.create",
  "job.update",
  "job.delete",
  "job.bulk_update",
  "job.bulk_delete",
  "job.reembed",
  "user.credit_adjust",
  "user.role_change",
  "user.auth_moderate",
  "mission.approve",
  "mission.reject",
  "credit.order_sync",
  "feedback.delete",
  "scraper.trigger",
  "admin.csv_export",
  "ai.config_update",
  "ai.cache_cleanup",
  "ai.cache_delete",
  "ai.key_events_cleanup",
  "ai.logs_cleanup",
  "ai.cv_reembed",
  "ai.cv_unlock_share",
  "ai.cv_delete",
  "ai.deep_match_reset",
] as const;

export const ADMIN_AUDIT_TARGET_TYPE_LIST: readonly AdminAuditTargetType[] = [
  "job",
  "user",
  "mission_submission",
  "credit_order",
  "feedback",
  "scraper",
  "export",
  "ai_config",
  "ai_cache",
  "cv_profile",
  "job_match_review",
] as const;

export const CREDIT_TX_TYPE_LABELS: Readonly<Record<string, string>> = {
  mission_reward: "Hadiah Misi",
  daily_checkin: "Check-in Harian",
  referral_inviter: "Bonus Undang Teman",
  referral_invitee: "Bonus Kode Referral",
  topup_purchase: "Top-Up Midtrans",
  topup_refund: "Refund Top-Up",
  ai_spend: "Pemakaian Fitur AI",
  ai_refund: "Pengembalian Kredit",
  admin_adjustment: "Penyesuaian Admin",
};

export const CREDIT_ORDER_STATUS_META: Readonly<
  Record<string, { label: string; variant: "match" | "amber" | "teal" | "rose" | "neutral" }>
> = {
  paid: { label: "Lunas", variant: "match" },
  pending: { label: "Menunggu", variant: "amber" },
  created: { label: "Dibuat", variant: "neutral" },
  expired: { label: "Kedaluwarsa", variant: "neutral" },
  canceled: { label: "Dibatalkan", variant: "rose" },
  failed: { label: "Gagal", variant: "rose" },
  refunded: { label: "Dikembalikan", variant: "rose" },
};

export interface AdminUserAuthStatusDto {
  available: boolean;
  bannedUntil: string | null;
  isBanned: boolean;
  lastSignInAt: string | null;
  emailConfirmedAt: string | null;
  providers: string[];
}
