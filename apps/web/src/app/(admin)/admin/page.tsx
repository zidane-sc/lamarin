import type { AdminAnalyticsDashboardDto } from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminOverviewWorkspace } from "@/components/admin/AdminOverviewWorkspace";
import { getCachedAdminAnalyticsDashboard } from "@/lib/admin/analytics-cache";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Overview Analitik Admin — LamarIn",
  description:
    "Pusat kendali eksekutif LamarIn untuk memantau pengguna, katalog lowongan, AI funnel, pendapatan top-up kredit, dan kesehatan sistem.",
  robots: {
    index: false,
    follow: false,
  },
};

const EMPTY_ANALYTICS: AdminAnalyticsDashboardDto = {
  generatedAt: new Date(0).toISOString(),
  rangeDays: 30,
  users: {
    total: 0,
    verified: 0,
    unverified: 0,
    admins: 0,
    new24h: 0,
    new7d: 0,
    new30d: 0,
    withPreferences: 0,
    withCv: 0,
    withUnlockedCv: 0,
    withSavedApp: 0,
  },
  jobs: {
    total: 0,
    active: 0,
    archived: 0,
    featured: 0,
    vectorReady: 0,
    salaryDisclosed: 0,
    manualOrPartner: 0,
    stale14d: 0,
    byPortal: [],
    byCluster: [],
    byWorkMode: [],
    byEmploymentType: [],
    byExperienceLevel: [],
    topCities: [],
  },
  productFunnel: {
    totalCvProfiles: 0,
    avgCvScore: 0,
    readinessDistribution: [],
    shareChannels: [],
    totalMatchReviews: 0,
    deepAdviceCount: 0,
    avgMatchScore: 0,
    totalCoverLetters: 0,
    coverLettersByTone: [],
    coverLettersByLanguage: [],
    trackerTotal: 0,
    trackerByStatus: [],
    topSavedJobs: [],
  },
  creditsAndRevenue: {
    totalCirculatingCredits: 0,
    totalLifetimeEarned: 0,
    totalLifetimeSpent: 0,
    activeStreaks3Plus: 0,
    totalPaidOrders: 0,
    totalRevenueIdr: 0,
    revenue30dIdr: 0,
    revenue7dIdr: 0,
    ordersByStatus: [],
    ordersByPackage: [],
    paymentMethods: [],
    missionClaimsByKey: [],
    pendingMissionSubmissions: 0,
    approvedMissionSubmissions: 0,
    rejectedMissionSubmissions: 0,
    referralsTotal: 0,
    referralsRewarded: 0,
    referralsPending: 0,
    referralsRejected: 0,
    txVolume30dByType: [],
  },
  systemAndFeedback: {
    aiCalls24h: 0,
    aiSuccessRate24h: 0,
    aiCalls7d: 0,
    aiAvgLatencyMs7d: null,
    aiP95LatencyMs7d: null,
    queryCacheActiveEntries: 0,
    queryCacheTotalHits: 0,
    activeRateLimitBuckets: 0,
    totalFeedbackCount: 0,
    avgUsability: 0,
    avgUi: 0,
    avgBusinessValue: 0,
    recentScrapeRuns24hSuccess: 0,
    recentScrapeRuns24hFailed: 0,
    dbSizeBytes: null,
    storageTrackedBytes: 0,
    cvStorageBytes: 0,
    missionProofStorageBytes: 0,
    gemini429_24h: 0,
    geminiAuthErrors24h: 0,
  },
  dailySeries: [],
};

export default async function AdminOverviewPage() {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/admin");
  }

  if (!session.isVerified) {
    redirect("/verify-email");
  }

  if (session.role !== "admin") {
    redirect("/");
  }

  let initialAnalytics: AdminAnalyticsDashboardDto = EMPTY_ANALYTICS;
  let initialLoadError = false;

  try {
    initialAnalytics = await getCachedAdminAnalyticsDashboard(30);
  } catch {
    initialLoadError = true;
  }

  return (
    <AdminOverviewWorkspace
      initialAnalytics={initialAnalytics}
      initialLoadError={initialLoadError}
    />
  );
}
