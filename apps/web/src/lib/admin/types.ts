import type {
  AdminFeedbackItemDto,
  AdminFeedbackSummaryDto,
  AdminJobCurationItemDto,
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
