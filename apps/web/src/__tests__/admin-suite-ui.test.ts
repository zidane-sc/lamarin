import {
  type AdminAiUsageSummaryDto,
  type AdminAnalyticsDashboardDto,
  CREDIT_PACKAGE_LIST,
  type CreditOverviewDto,
  type ListAdminMissionSubmissionsResult,
} from "@lamarin/db";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { usePathnameMock, useRouterMock, useSearchParamsMock } = vi.hoisted(() => ({
  usePathnameMock: vi.fn(() => "/admin"),
  useRouterMock: vi.fn(() => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  })),
  useSearchParamsMock: vi.fn(() => new URLSearchParams()),
}));

vi.mock("next/navigation", () => ({
  usePathname: usePathnameMock,
  useRouter: useRouterMock,
  useSearchParams: useSearchParamsMock,
}));

import FeedbackPage from "@/app/(public)/feedback/page";
import TimPage from "@/app/(public)/tim/page";
import { AdminAiUsageWorkspace } from "@/components/admin/AdminAiUsageWorkspace";
import { AdminAuditLogsWorkspace } from "@/components/admin/AdminAuditLogsWorkspace";
import { AdminCreditsWorkspace } from "@/components/admin/AdminCreditsWorkspace";
import { AdminFeedbackWorkspace } from "@/components/admin/AdminFeedbackWorkspace";
import { AdminJobsWorkspace } from "@/components/admin/AdminJobsWorkspace";
import { AdminOverviewWorkspace } from "@/components/admin/AdminOverviewWorkspace";
import { AdminScraperWorkspace } from "@/components/admin/AdminScraperWorkspace";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { AdminUsersWorkspace } from "@/components/admin/AdminUsersWorkspace";
import { CreditsWorkspace } from "@/components/credits/CreditsWorkspace";
import { Masthead } from "@/components/ui/Masthead";
import type { AuthSessionContext } from "@/lib/auth";

const NOW_MS = Date.parse("2026-12-08T10:00:00.000Z");

const SAMPLE_ADMIN_SESSION: AuthSessionContext = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "admin@lamarin.id",
  emailConfirmedAt: "2026-12-01T00:00:00.000Z",
  isVerified: true,
  role: "admin",
  fullName: "Admin LamarIn",
  avatarUrl: null,
};

const SAMPLE_ANALYTICS: AdminAnalyticsDashboardDto = {
  generatedAt: "2026-12-08T10:00:00.000Z",
  rangeDays: 30,
  users: {
    total: 120,
    verified: 100,
    unverified: 20,
    admins: 2,
    new24h: 5,
    new7d: 18,
    new30d: 45,
    withPreferences: 70,
    withCv: 55,
    withUnlockedCv: 14,
    withSavedApp: 40,
  },
  jobs: {
    total: 520,
    active: 480,
    archived: 40,
    featured: 12,
    vectorReady: 465,
    salaryDisclosed: 210,
    manualOrPartner: 6,
    stale14d: 3,
    byPortal: [
      { key: "glints", count: 220 },
      { key: "manual", count: 4 },
      { key: "partner", count: 2 },
    ],
    byCluster: [{ key: "software-it", count: 180 }],
    byWorkMode: [{ key: "remote", count: 120 }],
    byEmploymentType: [{ key: "full_time", count: 350 }],
    byExperienceLevel: [{ key: "fresh_grad", count: 150 }],
    topCities: [{ city: "Jakarta", count: 210 }],
  },
  productFunnel: {
    totalCvProfiles: 55,
    avgCvScore: 76.4,
    readinessDistribution: [{ label: "Siap Melamar", count: 32 }],
    shareChannels: [{ key: "png_download", count: 10 }],
    totalMatchReviews: 88,
    deepAdviceCount: 44,
    avgMatchScore: 79.2,
    totalCoverLetters: 31,
    coverLettersByTone: [{ key: "formal", count: 20 }],
    coverLettersByLanguage: [{ key: "id", count: 25 }],
    trackerTotal: 92,
    trackerByStatus: [
      { key: "saved", count: 50 },
      { key: "applied", count: 30 },
    ],
    topSavedJobs: [
      {
        jobId: "33333333-3333-4333-8333-333333333333",
        title: "Backend Engineer",
        companyName: "PT Nusantara Digital",
        sourcePortal: "manual",
        savedCount: 15,
        appliedOrFurtherCount: 8,
      },
    ],
  },
  creditsAndRevenue: {
    totalCirculatingCredits: 3200,
    totalLifetimeEarned: 5100,
    totalLifetimeSpent: 1900,
    activeStreaks3Plus: 19,
    totalPaidOrders: 14,
    totalRevenueIdr: 790_000,
    revenue30dIdr: 590_000,
    revenue7dIdr: 180_000,
    ordersByStatus: [{ key: "paid", count: 14 }],
    ordersByPackage: [{ packageKey: "starter", paidCount: 8, revenueIdr: 200_000 }],
    paymentMethods: [{ paymentType: "qris", count: 10, revenueIdr: 490_000 }],
    missionClaimsByKey: [{ key: "signup_verified", count: 90 }],
    pendingMissionSubmissions: 3,
    approvedMissionSubmissions: 12,
    rejectedMissionSubmissions: 1,
    referralsTotal: 22,
    referralsRewarded: 16,
    referralsPending: 5,
    referralsRejected: 1,
    txVolume30dByType: [{ txType: "topup_purchase", txCount: 14, netCredits: 1200 }],
  },
  systemAndFeedback: {
    aiCalls24h: 64,
    aiSuccessRate24h: 98.4,
    aiCalls7d: 380,
    aiAvgLatencyMs7d: 820,
    aiP95LatencyMs7d: 1420,
    queryCacheActiveEntries: 42,
    queryCacheTotalHits: 190,
    activeRateLimitBuckets: 7,
    totalFeedbackCount: 15,
    avgUsability: 4.7,
    avgUi: 4.8,
    avgBusinessValue: 4.6,
    recentScrapeRuns24hSuccess: 6,
    recentScrapeRuns24hFailed: 1,
    dbSizeBytes: 120 * 1024 * 1024,
    storageTrackedBytes: 40 * 1024 * 1024,
    cvStorageBytes: 32 * 1024 * 1024,
    missionProofStorageBytes: 8 * 1024 * 1024,
    gemini429_24h: 0,
    geminiAuthErrors24h: 0,
  },
  dailySeries: [
    {
      date: "2026-12-07",
      newUsers: 4,
      cvReviews: 8,
      aiCalls: 42,
      savedApps: 12,
      paidOrders: 2,
      revenueIdr: 98_000,
    },
    {
      date: "2026-12-08",
      newUsers: 5,
      cvReviews: 9,
      aiCalls: 64,
      savedApps: 16,
      paidOrders: 1,
      revenueIdr: 49_000,
    },
  ],
};

describe("Admin Suite UI Rendering & Navigation", () => {
  beforeEach(() => {
    usePathnameMock.mockReturnValue("/admin");
  });

  it("renders all 8 horizontal admin subnav links and applies exact match on /admin", () => {
    usePathnameMock.mockReturnValue("/admin");
    const rootMarkup = renderToStaticMarkup(createElement(AdminSubnav));

    for (const href of [
      "/admin",
      "/admin/jobs",
      "/admin/users",
      "/admin/credits",
      "/admin/scraper",
      "/admin/ai-usage",
      "/admin/feedback",
      "/admin/audit-logs",
    ]) {
      expect(rootMarkup).toContain(`href="${href}"`);
    }
    expect(rootMarkup).toContain(">Scraper<");
    expect(rootMarkup).toContain(">Masukan<");
    expect(rootMarkup).not.toContain("Scraper &amp; Kurasi");
    expect(rootMarkup).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/admin">/);

    usePathnameMock.mockReturnValue("/admin/jobs");
    const jobsMarkup = renderToStaticMarkup(createElement(AdminSubnav));
    expect(jobsMarkup).not.toMatch(/<a[^>]*aria-current="page"[^>]*href="\/admin">/);
    expect(jobsMarkup).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/admin\/jobs">/);
  });

  it("points Masthead Admin button to /admin overview", () => {
    usePathnameMock.mockReturnValue("/admin");
    const markup = renderToStaticMarkup(
      createElement(Masthead, { session: SAMPLE_ADMIN_SESSION, creditBalance: 45 }),
    );
    expect(markup).toContain('href="/admin"');
    expect(markup).not.toContain('href="/admin/scraper"');
  });

  it("renders Executive Analytics Dashboard with alerts, KPIs, and native SVG trend chart", () => {
    const markup = renderToStaticMarkup(
      createElement(AdminOverviewWorkspace, { initialAnalytics: SAMPLE_ANALYTICS }),
    );
    expect(markup).toContain("Dashboard Analitik &amp; Operasional LamarIn");
    expect(markup).toContain("3 Bukti Misi Menunggu Review");
    expect(markup).toContain("15 Lowongan Aktif Belum Memiliki Vektor");
    expect(markup).toContain('href="/admin/jobs?vectorStatus=missing"');
    expect(markup).toContain('href="/admin/users?verified=unverified"');
    expect(markup).toContain("Grafik Tren Harian LamarIn");
    expect(markup).toContain("Kurasi LamarIn");
    expect(markup).toContain("Masukan Pengguna");
    expect(markup).toContain("Monitor Kuota Free-Tier");
    expect(markup).toContain("120.0 MB / 500 MB");
    expect(markup).toContain("40.0 MB / 1024 MB");
    expect(markup).not.toContain("Masukan Pengunjung Pameran");
  });

  it("renders high-quota warning banners on /admin when DB or Storage >= 80%", () => {
    const highUsageAnalytics = {
      ...SAMPLE_ANALYTICS,
      users: { ...SAMPLE_ANALYTICS.users, new24h: 250 },
      systemAndFeedback: {
        ...SAMPLE_ANALYTICS.systemAndFeedback,
        dbSizeBytes: 425 * 1024 * 1024,
        storageTrackedBytes: 860 * 1024 * 1024,
        gemini429_24h: 2,
      },
    };
    const markup = renderToStaticMarkup(
      createElement(AdminOverviewWorkspace, { initialAnalytics: highUsageAnalytics }),
    );
    expect(markup).toContain("Database Supabase 85% (425.0 MB / 500 MB)");
    expect(markup).toContain("Storage Supabase 84% (860.0 MB / 1024 MB)");
    expect(markup).toContain("2 Gangguan Kuota / Auth Gemini (24j)");
    expect(markup).toContain("Pendaftaran 24j (250/300) Mendekati Batas Brevo");
  });

  it("renders AdminScraperWorkspace focused on scraper health and sync runs without curation or feedback tabs", () => {
    const markup = renderToStaticMarkup(
      createElement(AdminScraperWorkspace, {
        initialNowMs: NOW_MS,
        initialDashboard: {
          statusSummary: {
            totalActiveJobs: 120,
            totalVectorReadyJobs: 118,
            lastGlobalSyncAt: "2026-12-08T09:00:00.000Z",
            portals: [
              {
                portal: "glints",
                displayName: "Glints",
                activeJobsCount: 45,
                lastJobSeenAt: "2026-12-08T09:00:00.000Z",
                latestRun: null,
              },
            ],
            clusters: [{ cluster: "software-it", count: 80 }],
            recentRuns: [],
          },
          scrapeRuns: {
            items: [],
            nextCursor: null,
            hasNextPage: false,
          },
        },
      }),
    );

    expect(markup).toContain("Status &amp; Sinkronisasi Scraper");
    expect(markup).toContain("Riwayat Proses Sinkronisasi");
    expect(markup).not.toContain("Kurasi Lowongan");
    expect(markup).not.toContain("Masukan Pameran");
  });

  it("renders Manage Jobs workspace with pre-populated initialFilters and manual portal badge", () => {
    const markup = renderToStaticMarkup(
      createElement(AdminJobsWorkspace, {
        initialNowMs: NOW_MS,
        initialFilters: { vectorStatus: "missing", portal: "manual" },
        initialData: {
          summary: {
            totalJobs: 10,
            activeJobs: 8,
            archivedJobs: 2,
            featuredJobs: 1,
            vectorReadyJobs: 7,
            manualJobs: 3,
          },
          items: [
            {
              id: "33333333-3333-4333-8333-333333333333",
              sourcePortal: "manual",
              externalId: "manual-1",
              sourceUrl: "manual://lamarin/1",
              title: "Staff Backend Kurasi",
              companyName: "PT Mitra Karier",
              companyLogoUrl: null,
              locationRaw: "Jakarta",
              city: "Jakarta",
              workMode: "hybrid",
              employmentType: "full_time",
              categoryCluster: "software-it",
              experienceLevel: "fresh_grad",
              salaryMin: 7_000_000,
              salaryMax: 10_000_000,
              salaryCurrency: "IDR",
              summaryShort: "Membangun layanan web internal.",
              requiredSkills: ["TypeScript"],
              preferredSkills: [],
              isFeatured: true,
              status: "active",
              hasEmbedding: false,
              embeddingModel: "gemini-embedding-001:768:v1",
              savedCount: 4,
              matchCount: 2,
              postedAt: "2026-12-08T08:00:00.000Z",
              lastSeenAt: "2026-12-08T08:00:00.000Z",
              scrapedAt: "2026-12-08T08:00:00.000Z",
              createdAt: "2026-12-08T08:00:00.000Z",
              updatedAt: "2026-12-08T08:00:00.000Z",
            },
          ],
          totalCount: 1,
          page: 1,
          pageSize: 25,
          totalPages: 1,
        },
      }),
    );
    expect(markup).toContain("Tambah Lowongan");
    expect(markup).toContain("Staff Backend Kurasi");
    expect(markup).toContain("Kurasi LamarIn");
    expect(markup).toContain("Belum Vektor");
  });

  it("renders Manage Users workspace with initialFilters and user credit summary", () => {
    const markup = renderToStaticMarkup(
      createElement(AdminUsersWorkspace, {
        currentAdminUserId: SAMPLE_ADMIN_SESSION.userId,
        initialNowMs: NOW_MS,
        initialFilters: { verified: "unverified" },
        initialData: {
          summary: {
            totalUsers: 120,
            verifiedUsers: 100,
            unverifiedUsers: 20,
            adminUsers: 2,
            usersWithCv: 55,
            totalCirculatingCredits: 3200,
          },
          items: [
            {
              id: "22222222-2222-4222-8222-222222222222",
              email: "pelamar@lamarin.id",
              fullName: "Budi Pelamar",
              avatarUrl: null,
              emailVerifiedAt: null,
              role: "user",
              preferredCity: "Bandung",
              preferredWorkMode: "remote",
              creditBalance: 35,
              lifetimeEarned: 50,
              lifetimeSpent: 15,
              referralCode: "LMR-BUDI123",
              cvCount: 1,
              activeCvScore: 78,
              savedAppsCount: 3,
              coverLettersCount: 1,
              aiCalls30d: 4,
              paidOrdersCount: 1,
              totalSpentIdr: 49_000,
              createdAt: "2026-12-07T08:00:00.000Z",
              updatedAt: "2026-12-08T08:00:00.000Z",
            },
          ],
          totalCount: 1,
          page: 1,
          pageSize: 25,
          totalPages: 1,
        },
      }),
    );
    expect(markup).toContain("Budi Pelamar");
    expect(markup).toContain("pelamar@lamarin.id");
    expect(markup).toContain("LMR-BUDI123");
    expect(markup).toContain("Inspeksi 360°");
    expect(markup).toContain('<option value="unverified" selected="">Belum Verifikasi</option>');
  });

  it("renders AdminCreditsWorkspace with all 4 operational tabs", () => {
    const emptyCreditsData: ListAdminMissionSubmissionsResult = {
      summary: {
        pendingCount: 2,
        approvedCount: 5,
        rejectedCount: 1,
        totalOrdersPaidCount: 10,
        totalTopupRevenueIdr: 490_000,
        totalTopupCreditsIssued: 500,
      },
      items: [],
      recentOrders: [],
    };
    const markup = renderToStaticMarkup(
      createElement(AdminCreditsWorkspace, {
        initialData: emptyCreditsData,
        initialTab: "missions",
      }),
    );
    expect(markup).toContain("Antrean Bukti Misi");
    expect(markup).toContain("Order Top-Up Midtrans");
    expect(markup).toContain("Ledger Mutasi Kredit");
    expect(markup).toContain("Program Referral");
  });

  it("renders AdminFeedbackWorkspace and AdminAuditLogsWorkspace including migration banner", () => {
    const feedbackMarkup = renderToStaticMarkup(
      createElement(AdminFeedbackWorkspace, {
        initialNowMs: NOW_MS,
        initialData: {
          summary: {
            totalCount: 1,
            avgUsability: 5,
            avgUi: 5,
            avgBusinessValue: 4.5,
            roleBreakdown: [
              { role: "Recruiter", count: 1, avgUsability: 5, avgUi: 5, avgBusinessValue: 4.5 },
            ],
          },
          items: [
            {
              id: "44444444-4444-4444-8444-444444444444",
              userId: null,
              visitorName: "Sari HR",
              visitorRole: "Recruiter",
              ratingUsability: 5,
              ratingUi: 5,
              ratingBusinessValue: 5,
              comment: "Sangat membantu proses screening!",
              createdAt: "2026-12-08T09:00:00.000Z",
            },
          ],
          nextCursor: null,
          hasNextPage: false,
        },
      }),
    );
    expect(feedbackMarkup).toContain("Sari HR");
    expect(feedbackMarkup).toContain("Hapus masukan dari Sari HR");
    expect(feedbackMarkup).toContain("Moderasi Masukan");
    expect(feedbackMarkup).not.toContain("Masukan Pameran");
    expect(feedbackMarkup).not.toContain("pengunjung pameran");

    const publicFeedbackMarkup = renderToStaticMarkup(createElement(FeedbackPage));
    expect(publicFeedbackMarkup).toContain("Masukan &amp; Evaluasi");
    expect(publicFeedbackMarkup).not.toContain("Evaluasi Pengunjung &amp; Pameran");

    const timMarkup = renderToStaticMarkup(createElement(TimPage));
    expect(timMarkup).toContain("Beri Masukan");
    expect(timMarkup).not.toContain("Beri Masukan Pameran");

    const auditMarkup = renderToStaticMarkup(
      createElement(AdminAuditLogsWorkspace, {
        initialNowMs: NOW_MS,
        initialData: {
          tableMissing: true,
          nextCursor: null,
          hasNextPage: false,
          items: [
            {
              id: "55555555-5555-4555-8555-555555555555",
              adminUserId: SAMPLE_ADMIN_SESSION.userId,
              adminEmail: "admin@lamarin.id",
              action: "user.credit_adjust",
              targetType: "user",
              targetId: "22222222-2222-4222-8222-222222222222",
              targetLabel: "pelamar@lamarin.id",
              summary: "Menambahkan +20 kredit kompensasi.",
              metadataJson: { delta: 20 },
              createdAt: "2026-12-08T09:30:00.000Z",
            },
            {
              id: "66666666-6666-4666-8666-666666666666",
              adminUserId: SAMPLE_ADMIN_SESSION.userId,
              adminEmail: "admin@lamarin.id",
              action: "ai.config_update",
              targetType: "ai_config",
              targetId: "cv_review",
              targetLabel: "AI CV Review",
              summary: "Tarif diubah menjadi 15 kredit.",
              metadataJson: { creditCost: 15 },
              createdAt: "2026-12-08T09:45:00.000Z",
            },
          ],
        },
      }),
    );
    expect(auditMarkup).toContain("0006_admin_suite.sql");
    expect(auditMarkup).toContain("Menambahkan +20 kredit kompensasi.");
    expect(auditMarkup).toContain("Ubah Kredit User");
    expect(auditMarkup).toContain("Ubah Config AI");
    expect(auditMarkup).toContain("Konfigurasi AI");
  });

  it("renders AdminAiUsageWorkspace 6-tab AI Control Center, quick maintenance, and runtime configs tab", () => {
    const sampleAiSummary: AdminAiUsageSummaryDto = {
      generatedAt: "2026-12-08T10:00:00.000Z",
      poolSize: 4,
      vectorIndex: {
        activeJobs: 500,
        vectorReadyJobs: 485,
        embeddingModel: "gemini-embedding-001:768:v1",
      },
      queryCache: {
        activeEntries: 120,
        expiredEntries: 7,
        totalHits: 840,
        activeLast24h: 18,
        uncachedNlSearch24h: 12,
        uncachedNlSearch7d: 65,
        l2SharePercent: 62,
      },
      actions: [
        {
          actionType: "nl_search",
          total24h: 40,
          success24h: 39,
          fallback24h: 1,
          rateLimited24h: 0,
          error24h: 0,
          fallbackOrErrorRate24h: 2.5,
          p50LatencyMs24h: 280,
          p95LatencyMs24h: 720,
          total7d: 210,
          success7d: 205,
          fallback7d: 5,
          rateLimited7d: 0,
          error7d: 0,
          fallbackOrErrorRate7d: 2.4,
          p50LatencyMs7d: 300,
          p95LatencyMs7d: 810,
        },
        {
          actionType: "cv_review",
          total24h: 15,
          success24h: 15,
          fallback24h: 0,
          rateLimited24h: 0,
          error24h: 0,
          fallbackOrErrorRate24h: 0,
          p50LatencyMs24h: 1400,
          p95LatencyMs24h: 2600,
          total7d: 85,
          success7d: 83,
          fallback7d: 1,
          rateLimited7d: 0,
          error7d: 1,
          fallbackOrErrorRate7d: 2.4,
          p50LatencyMs7d: 1500,
          p95LatencyMs7d: 2800,
        },
        {
          actionType: "deep_match",
          total24h: 22,
          success24h: 22,
          fallback24h: 0,
          rateLimited24h: 0,
          error24h: 0,
          fallbackOrErrorRate24h: 0,
          p50LatencyMs24h: 950,
          p95LatencyMs24h: 1850,
          total7d: 110,
          success7d: 109,
          fallback7d: 0,
          rateLimited7d: 0,
          error7d: 1,
          fallbackOrErrorRate7d: 0.9,
          p50LatencyMs7d: 980,
          p95LatencyMs7d: 1920,
        },
      ],
      topFailureReasons7d: [],
      keyPool: [],
      recentKeyIssues: [
        {
          id: "evt-503",
          keySha8: "1918bf3f",
          eventType: "error",
          model: "gemini-3.5-flash-lite",
          operation: "generate",
          httpStatus: 503,
          errorMessage: "503 UNAVAILABLE: model overloaded",
          createdAt: new Date(NOW_MS - 60_000).toISOString(),
        },
      ],
    };

    const overviewMarkup = renderToStaticMarkup(
      createElement(AdminAiUsageWorkspace, {
        initialSummary: sampleAiSummary,
        initialNowMs: NOW_MS,
        initialTab: "overview",
      }),
    );
    expect(overviewMarkup).toContain("503 UNAVAILABLE: model overloaded");
    for (const tabLabel of [
      "Overview &amp; Key Pool",
      "AI CV Review",
      "AI Deep Review",
      "AI Search &amp; Cache",
      "Log Eksekusi",
      "Pengaturan &amp; Tarif",
    ]) {
      expect(overviewMarkup).toContain(tabLabel);
    }
    expect(overviewMarkup).toContain("Bersihkan Cache Expired (7)");
    expect(overviewMarkup).toContain("Prune Log Key (&gt;30 Hari)");
    expect(overviewMarkup).toContain("Prune Log AI (&gt;90 Hari)");
    expect(overviewMarkup).toContain('href="/admin/jobs?vectorStatus=missing"');

    const configsMarkup = renderToStaticMarkup(
      createElement(AdminAiUsageWorkspace, {
        initialSummary: sampleAiSummary,
        initialNowMs: NOW_MS,
        initialTab: "configs",
        initialConfigsTableMissing: true,
      }),
    );
    expect(configsMarkup).toContain("0007_ai_control_center.sql");
    expect(configsMarkup).toContain("Tarif Kredit");
    expect(configsMarkup).toContain("Simpan Pengaturan");

    const searchMarkup = renderToStaticMarkup(
      createElement(AdminAiUsageWorkspace, {
        initialSummary: sampleAiSummary,
        initialNowMs: NOW_MS,
        initialTab: "search",
      }),
    );
    expect(searchMarkup).toContain("AI Search Parser &amp; Hybrid Playground (0 Kredit)");
    expect(searchMarkup).toContain("Manajemen Cache Query Embedding L2");

    const logsMarkup = renderToStaticMarkup(
      createElement(AdminAiUsageWorkspace, {
        initialSummary: sampleAiSummary,
        initialNowMs: NOW_MS,
        initialTab: "logs",
      }),
    );
    expect(logsMarkup).toContain("Log Eksekusi AI per Request");

    const cvTabMarkup = renderToStaticMarkup(
      createElement(AdminAiUsageWorkspace, {
        initialSummary: sampleAiSummary,
        initialNowMs: NOW_MS,
        initialTab: "cv-reviews",
      }),
    );
    expect(cvTabMarkup).toContain("Cari email user, nama, target posisi, atau nama file...");
    expect(cvTabMarkup).toContain("Vektor Usang / Kosong");

    const deepTabMarkup = renderToStaticMarkup(
      createElement(AdminAiUsageWorkspace, {
        initialSummary: sampleAiSummary,
        initialNowMs: NOW_MS,
        initialTab: "deep-reviews",
      }),
    );
    expect(deepTabMarkup).toContain("Cache Saran Taktis AI Aktif");
    expect(deepTabMarkup).toContain("Reset Semua Cache Advice");
  });

  it("renders dynamic AI credit prices across CreditsWorkspace header and package highlights", () => {
    const sampleOverview: CreditOverviewDto = {
      wallet: {
        userId: "22222222-2222-4222-8222-222222222222",
        balance: 35,
        lifetimeEarned: 60,
        lifetimeSpent: 25,
        referralCode: "LMR-TEST01",
        currentCheckinStreak: 2,
        effectiveCheckinStreak: 2,
        lastCheckinDate: "2026-12-07",
        checkedInTodayWib: false,
        nextCheckinReward: 2,
      },
      missions: [
        {
          key: "signup_verified",
          title: "Verifikasi Akun",
          description: "Bonus awal",
          rewardCredits: 20,
          claimed: true,
          eligible: false,
          submission: null,
        },
        {
          key: "complete_profile",
          title: "Lengkapi Profil",
          description: "Lengkapi preferensi",
          rewardCredits: 10,
          claimed: false,
          eligible: true,
          submission: null,
        },
        {
          key: "share_cv_score",
          title: "Bagikan Skor CV",
          description: "Share kartu skor",
          rewardCredits: 5,
          claimed: false,
          eligible: false,
          submission: null,
        },
        {
          key: "youtube_engagement",
          title: "Dukung YouTube LamarIn",
          description: "Upload bukti",
          rewardCredits: 15,
          claimed: false,
          eligible: true,
          submission: null,
        },
      ],
      referrals: {
        referralCode: "LMR-TEST01",
        rewardedCount: 0,
        pendingCount: 0,
        maxReferrals: 10,
        wasReferred: false,
        referredStatus: null,
        referredCodeUsed: null,
        canApplyReferralCode: false,
        items: [],
      },
      recentTransactions: [],
      recentOrders: [],
    };

    const creditsMarkup = renderToStaticMarkup(
      createElement(CreditsWorkspace, {
        initialOverview: sampleOverview,
        packages: CREDIT_PACKAGE_LIST,
        costs: { CV_REVIEW: 15, NL_SEARCH: 2, DEEP_MATCH: 1 },
        youtubeIntroUrl: null,
        midtrans: {
          enabled: false,
          isProduction: false,
          clientKey: null,
          snapScriptUrl: "https://app.sandbox.midtrans.com/snap/snap.js",
        },
      }),
    );

    expect(creditsMarkup).toContain("2x AI CV Review Lengkap (15 cr)");
    expect(creditsMarkup).toContain("9x Pencarian Pintar AI (2 cr)");
    expect(creditsMarkup).toContain("18x Saran Taktis Lamaran (1 cr)");
    expect(creditsMarkup).not.toContain("(25 cr)");
  });

  it("renders streak-break explanation when a day was missed and resets cycle display on day 8 before check-in", () => {
    const baseOverview: CreditOverviewDto = {
      wallet: {
        userId: "22222222-2222-4222-8222-222222222222",
        balance: 35,
        lifetimeEarned: 60,
        lifetimeSpent: 25,
        referralCode: "LMR-TEST01",
        currentCheckinStreak: 5,
        effectiveCheckinStreak: 0,
        lastCheckinDate: "2026-12-05",
        checkedInTodayWib: false,
        nextCheckinReward: 2,
      },
      missions: [],
      referrals: {
        referralCode: "LMR-TEST01",
        rewardedCount: 0,
        pendingCount: 0,
        maxReferrals: 10,
        wasReferred: false,
        referredStatus: null,
        referredCodeUsed: null,
        canApplyReferralCode: false,
        items: [],
      },
      recentTransactions: [],
      recentOrders: [],
    };

    const brokenStreakMarkup = renderToStaticMarkup(
      createElement(CreditsWorkspace, {
        initialOverview: baseOverview,
        packages: CREDIT_PACKAGE_LIST,
        youtubeIntroUrl: null,
        midtrans: {
          enabled: false,
          isProduction: false,
          clientKey: null,
          snapScriptUrl: "https://app.sandbox.midtrans.com/snap/snap.js",
        },
      }),
    );

    expect(brokenStreakMarkup).toContain("terputus");
    expect(brokenStreakMarkup).toContain("5 hari");
    expect(brokenStreakMarkup).toContain("mulai ulang dari H1");
    expect(brokenStreakMarkup).toContain("0 / 7 hari");

    const day8PendingMarkup = renderToStaticMarkup(
      createElement(CreditsWorkspace, {
        initialOverview: {
          ...baseOverview,
          wallet: {
            ...baseOverview.wallet,
            currentCheckinStreak: 7,
            effectiveCheckinStreak: 7,
            lastCheckinDate: "2026-12-10",
            checkedInTodayWib: false,
            nextCheckinReward: 2,
          },
        },
        packages: CREDIT_PACKAGE_LIST,
        youtubeIntroUrl: null,
        midtrans: {
          enabled: false,
          isProduction: false,
          clientKey: null,
          snapScriptUrl: "https://app.sandbox.midtrans.com/snap/snap.js",
        },
      }),
    );

    expect(day8PendingMarkup).not.toContain("terputus");
    expect(day8PendingMarkup).toContain("0 / 7 hari");
    expect(day8PendingMarkup).not.toContain("7 / 7 hari");
  });
});
