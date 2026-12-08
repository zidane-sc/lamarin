import {
  DEFAULT_ADMIN_FEEDBACK_LIMIT,
  DEFAULT_ADMIN_JOBS_LIMIT,
  DEFAULT_ADMIN_RUNS_LIMIT,
  getAdminFeedbackSummary,
  getPortalStatusSummary,
  listAdminFeedback,
  listAdminJobsForCuration,
  listAdminScrapeRuns,
  type PortalStatusSummaryDto,
} from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminScraperWorkspace, type AdminTabKey } from "@/components/admin/AdminScraperWorkspace";
import {
  type AdminPaginatedFeedbackData,
  type AdminScraperDashboardData,
  serializeAdminFeedbackItem,
  serializeAdminJobItem,
} from "@/lib/admin/types";
import { getAuthSessionContext } from "@/lib/auth";
import { CATEGORY_CLUSTERS, getPortalDisplayLabel, PORTAL_KEYS } from "@/lib/catalog/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Kurasi & Sinkronisasi — LamarIn",
  description:
    "Panel administrasi LamarIn untuk memantau status 6 portal lowongan, memicu sinkronisasi, kurasi lowongan, dan ekspor masukan pameran.",
  robots: {
    index: false,
    follow: false,
  },
};

const EMPTY_STATUS_SUMMARY: PortalStatusSummaryDto = {
  totalActiveJobs: 0,
  totalVectorReadyJobs: 0,
  lastGlobalSyncAt: null,
  portals: PORTAL_KEYS.map((key) => ({
    portal: key,
    displayName: getPortalDisplayLabel(key),
    activeJobsCount: 0,
    lastJobSeenAt: null,
    latestRun: null,
  })),
  clusters: CATEGORY_CLUSTERS.map((cluster) => ({
    cluster,
    count: 0,
  })),
  recentRuns: [],
};

const EMPTY_FEEDBACK_SUMMARY = {
  totalCount: 0,
  avgUsability: 0,
  avgUi: 0,
  avgBusinessValue: 0,
  roleBreakdown: [],
};

const VALID_SCRAPER_TABS: Record<AdminTabKey, true> = {
  runs: true,
  curation: true,
  feedback: true,
};

export default async function AdminScraperPage(props: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/admin/scraper");
  }

  if (!session.isVerified) {
    redirect("/verify-email");
  }

  if (session.role !== "admin") {
    redirect("/");
  }

  const resolvedParams = props.searchParams ? await props.searchParams : undefined;
  const rawTab = resolvedParams?.tab?.trim() ?? "";
  const initialTab: AdminTabKey = Object.hasOwn(VALID_SCRAPER_TABS, rawTab)
    ? (rawTab as AdminTabKey)
    : "runs";

  let initialDashboard: AdminScraperDashboardData = {
    statusSummary: EMPTY_STATUS_SUMMARY,
    scrapeRuns: {
      items: [],
      nextCursor: null,
      hasNextPage: false,
    },
    curationJobs: {
      items: [],
      nextCursor: null,
      hasNextPage: false,
    },
    feedbackSummary: EMPTY_FEEDBACK_SUMMARY,
  };

  let initialFeedbackList: AdminPaginatedFeedbackData = {
    summary: EMPTY_FEEDBACK_SUMMARY,
    items: [],
    nextCursor: null,
    hasNextPage: false,
  };

  let initialLoadError = false;

  try {
    const [statusSummary, scrapeRuns, curationJobs, feedbackSummary, feedbackPage] =
      await Promise.all([
        getPortalStatusSummary(),
        listAdminScrapeRuns({ limit: DEFAULT_ADMIN_RUNS_LIMIT }),
        listAdminJobsForCuration({ limit: DEFAULT_ADMIN_JOBS_LIMIT }),
        getAdminFeedbackSummary(),
        listAdminFeedback({ limit: DEFAULT_ADMIN_FEEDBACK_LIMIT }),
      ]);

    initialDashboard = {
      statusSummary,
      scrapeRuns,
      curationJobs: {
        items: curationJobs.items.map(serializeAdminJobItem),
        nextCursor: curationJobs.nextCursor,
        hasNextPage: curationJobs.hasNextPage,
      },
      feedbackSummary,
    };

    initialFeedbackList = {
      summary: feedbackSummary,
      items: feedbackPage.items.map(serializeAdminFeedbackItem),
      nextCursor: feedbackPage.nextCursor,
      hasNextPage: feedbackPage.hasNextPage,
    };
  } catch {
    initialLoadError = true;
  }

  return (
    <AdminScraperWorkspace
      initialDashboard={initialDashboard}
      initialFeedbackList={initialFeedbackList}
      initialNowMs={Date.now()}
      initialTab={initialTab}
      initialLoadError={initialLoadError}
    />
  );
}
