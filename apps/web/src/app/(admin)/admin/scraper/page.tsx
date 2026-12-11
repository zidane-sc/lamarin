import {
  DEFAULT_ADMIN_RUNS_LIMIT,
  getPortalStatusSummary,
  listAdminScrapeRuns,
  type PortalStatusSummaryDto,
} from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminScraperWorkspace } from "@/components/admin/AdminScraperWorkspace";
import type { AdminScraperDashboardData } from "@/lib/admin/types";
import { getAuthSessionContext } from "@/lib/auth";
import {
  CATEGORY_CLUSTERS,
  getPortalDisplayLabel,
  PORTAL_COUNT,
  PORTAL_KEYS,
} from "@/lib/catalog/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Status & Sinkronisasi Scraper Admin — LamarIn",
  description: `Panel administrasi LamarIn untuk memantau status kesehatan ${PORTAL_COUNT} portal lowongan, riwayat sinkronisasi, dan memicu sinkronisasi manual.`,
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
  if (rawTab === "curation") {
    redirect("/admin/jobs");
  }
  if (rawTab === "feedback") {
    redirect("/admin/feedback");
  }

  let initialDashboard: AdminScraperDashboardData = {
    statusSummary: EMPTY_STATUS_SUMMARY,
    scrapeRuns: {
      items: [],
      nextCursor: null,
      hasNextPage: false,
    },
  };

  let initialLoadError = false;

  try {
    const [statusSummary, scrapeRuns] = await Promise.all([
      getPortalStatusSummary(),
      listAdminScrapeRuns({ limit: DEFAULT_ADMIN_RUNS_LIMIT }),
    ]);

    initialDashboard = {
      statusSummary,
      scrapeRuns,
    };
  } catch {
    initialLoadError = true;
  }

  return (
    <AdminScraperWorkspace
      initialDashboard={initialDashboard}
      initialNowMs={Date.now()}
      initialLoadError={initialLoadError}
    />
  );
}
