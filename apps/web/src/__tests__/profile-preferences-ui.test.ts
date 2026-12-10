import type { CatalogFacetsDto, UserJobPreferencesRecord } from "@lamarin/db";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { useRouterMock, useSearchParamsMock } = vi.hoisted(() => ({
  useRouterMock: vi.fn(() => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  })),
  useSearchParamsMock: vi.fn(() => new URLSearchParams()),
}));

vi.mock("next/navigation", () => ({
  useRouter: useRouterMock,
  useSearchParams: useSearchParamsMock,
}));

import { CatalogExplorer } from "@/components/catalog/CatalogExplorer";
import { MonogramJobCard } from "@/components/catalog/MonogramJobCard";
import { CvReviewStudio } from "@/components/cv/CvReviewStudio";
import { ProfileWorkspace } from "@/components/profile/ProfileWorkspace";
import {
  buildPreferenceCatalogQuery,
  type CatalogJobCardItem,
  DEFAULT_CATALOG_FILTER_QUERY,
} from "@/lib/catalog/format";
import type { ProfileOverviewDto } from "@/lib/profile/overview";

const EMPTY_FACETS: CatalogFacetsDto = {
  totalActive: 10,
  clusters: {
    "software-it": 4,
    "data-analytics": 2,
    "uiux-design": 2,
    "digital-marketing": 1,
    "product-ops": 1,
    "finance-admin": 0,
  },
  employmentTypes: {
    internship: 5,
    full_time: 5,
    part_time: 0,
    contract: 0,
    freelance: 0,
  },
  experienceLevels: {
    intern: 4,
    fresh_grad: 4,
    junior: 2,
    mid: 0,
    senior: 0,
  },
  workModes: {
    remote: 4,
    hybrid: 3,
    onsite: 3,
  },
  sourcePortals: {
    glints: 5,
    karirhub: 5,
  },
  withSalaryCount: 4,
  topCities: [{ city: "Jakarta", count: 6 }],
};

const SAMPLE_PREFS: UserJobPreferencesRecord = {
  preferredCity: "Bandung",
  preferredWorkMode: "remote",
  preferredClusters: ["software-it"],
  preferredRoles: ["Backend Engineer", "Fullstack Developer"],
  preferredEmploymentTypes: ["internship", "full_time"],
  preferredExperienceLevels: ["intern", "fresh_grad"],
  preferredSalaryMin: 6_000_000,
  preferSalaryDisclosed: true,
};

function makeJob(overrides: Partial<CatalogJobCardItem> = {}): CatalogJobCardItem {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    sourcePortal: "glints",
    sourceUrl: "https://glints.com/id/jobs/be",
    title: "Backend Engineer Intern",
    companyName: "PT Nusantara Digital",
    companyLogoUrl: null,
    locationRaw: "Bandung",
    city: "Bandung",
    workMode: "remote",
    employmentType: "internship",
    categoryCluster: "software-it",
    experienceLevel: "intern",
    salaryMin: 5_000_000,
    salaryMax: 7_000_000,
    salaryCurrency: "IDR",
    summaryShort: "Membangun layanan API.",
    requiredSkills: ["Go", "PostgreSQL"],
    preferredSkills: [],
    isFeatured: false,
    status: "active",
    postedAt: "2026-12-05T00:00:00.000Z",
    lastSeenAt: "2026-12-06T00:00:00.000Z",
    matchSummary: null,
    ...overrides,
  };
}

function makeOverview(): ProfileOverviewDto {
  return {
    profile: {
      id: "11111111-1111-4111-8111-111111111111",
      email: "budi@example.com",
      fullName: "Budi Santoso",
      avatarUrl: null,
      emailVerifiedAt: "2026-12-01T00:00:00.000Z",
      role: "user",
      ...SAMPLE_PREFS,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-06T00:00:00.000Z",
    },
    auth: {
      providers: ["email"],
      hasPasswordProvider: true,
      pendingEmail: null,
    },
    activeCvSummary: null,
    storedCvFileCount: 0,
    creditBalance: 20,
    quotas: {
      cvReview: { used: 0, limit: 10, remaining: 10, resetAt: "2026-12-07T00:00:00.000Z" },
      deepMatch: { used: 0, limit: 5, remaining: 5, resetAt: "2026-12-07T00:00:00.000Z" },
      nlSearch: { used: 0, limit: 30, remaining: 30, resetAt: "2026-12-06T01:00:00.000Z" },
    },
  };
}

describe("Expanded Job Preferences UI integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSearchParamsMock.mockReturnValue(new URLSearchParams());
  });

  it("renders extended job preferences controls in ProfileWorkspace preferensi tab", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileWorkspace, {
        initialOverview: makeOverview(),
        initialTab: "preferensi",
      }),
    );

    expect(html).toContain("Target Posisi / Role (Maks. 5)");
    expect(html).toContain("Backend Engineer");
    expect(html).toContain("Fullstack Developer");
    expect(html).toContain("Tipe Pekerjaan Diminati");
    expect(html).toContain("Magang / Intern");
    expect(html).toContain("Level Pengalaman");
    expect(html).toContain("Fresh Graduate");
    expect(html).not.toContain("Mahasiswa / Magang");
    expect(html).toContain("Target Gaji Bulanan Minimum (Opsional)");
    expect(html).toContain("Utamakan lowongan dengan info gaji saat memakai shortcut Katalog");
    expect(html).toContain("Lihat Lowongan Sesuai Preferensi");
    expect(html).toContain("roles=Backend+Engineer%2CFullstack+Developer");
    expect(html).toContain("type=internship%2Cfull_time");
    expect(html).toContain("level=fresh_grad");
    expect(html).not.toContain("level=intern");
    expect(html).toContain("has_salary=true");
  });

  it("renders quick-apply preference bar with role chips and soft salary indicators in CatalogExplorer", () => {
    const html = renderToStaticMarkup(
      createElement(CatalogExplorer, {
        initialJobs: [
          makeJob({ id: "job-meets", salaryMin: 6_000_000, salaryMax: 8_000_000 }),
          makeJob({ id: "job-below", salaryMin: 3_000_000, salaryMax: 4_500_000 }),
          makeJob({ id: "job-hidden", salaryMin: null, salaryMax: null }),
        ],
        initialNextCursor: null,
        initialHasNextPage: false,
        facets: EMPTY_FACETS,
        initialQuery: {
          ...DEFAULT_CATALOG_FILTER_QUERY,
          roles: ["Backend Engineer", "Fullstack Developer"],
        },
        isAuthenticated: true,
        isVerifiedUser: true,
        userEmail: "budi@example.com",
        userJobPreferences: SAMPLE_PREFS,
        initialNowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );

    expect(html).toContain("Preferensi kamu:");
    expect(html).not.toContain("Magang / Fresh Grad");
    expect(html).toContain("Terapkan Preferensi");
    expect(html).toContain("Posisi incaran:");
    expect(html).toContain("Posisi: Backend Engineer");
    expect(html).toContain("Posisi: Fullstack Developer");
    expect(html).toContain("Backend Engineer");
    expect(html).toContain("Fullstack Developer");
    expect(html).toContain("Target ≥ Rp 6 jt");
    expect(html).toContain("Sesuai target");
    expect(html).toContain("Di bawah target");
    expect(html).toContain("Gaji tidak ditampilkan");
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain("Disesuaikan");
  });

  it("renders active preference switch ON and preference empty-state escape CTA when preferences match", () => {
    const prefQuery = buildPreferenceCatalogQuery(SAMPLE_PREFS).query;

    const activeHtml = renderToStaticMarkup(
      createElement(CatalogExplorer, {
        initialJobs: [makeJob()],
        initialNextCursor: null,
        initialHasNextPage: false,
        facets: EMPTY_FACETS,
        initialQuery: prefQuery,
        isAuthenticated: true,
        isVerifiedUser: true,
        userEmail: "budi@example.com",
        userJobPreferences: SAMPLE_PREFS,
        initialNowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );

    expect(activeHtml).toContain('role="switch"');
    expect(activeHtml).toContain('aria-checked="true"');
    expect(activeHtml).toContain("Preferensi Aktif");
    expect(activeHtml).toContain("Matikan filter preferensi");
    expect(activeHtml).not.toContain("Populer:");

    const emptyPrefHtml = renderToStaticMarkup(
      createElement(CatalogExplorer, {
        initialJobs: [],
        initialNextCursor: null,
        initialHasNextPage: false,
        facets: EMPTY_FACETS,
        initialQuery: prefQuery,
        isAuthenticated: true,
        isVerifiedUser: true,
        userEmail: "budi@example.com",
        userJobPreferences: SAMPLE_PREFS,
        initialNowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );

    expect(emptyPrefHtml).toContain("Belum ada lowongan yang pas dengan preferensi kamu");
    expect(emptyPrefHtml).toContain("Matikan Preferensi &amp; Lihat Semua Loker");
  });

  it("renders unified onboarding or salary-only nudge cleanly when verified user has no actionable preferences", () => {
    const noPrefsNoCvHtml = renderToStaticMarkup(
      createElement(CatalogExplorer, {
        initialJobs: [makeJob()],
        initialNextCursor: null,
        initialHasNextPage: false,
        facets: EMPTY_FACETS,
        initialQuery: DEFAULT_CATALOG_FILTER_QUERY,
        isAuthenticated: true,
        isVerifiedUser: true,
        initialPersonalized: false,
        userJobPreferences: null,
        initialNowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );

    expect(noPrefsNoCvHtml).toContain("Personalisasi katalogmu:");
    expect(noPrefsNoCvHtml).toContain("Atur Preferensi");
    expect(noPrefsNoCvHtml).toContain("Unggah CV");
    expect(noPrefsNoCvHtml).not.toContain("Buka AI CV Review");

    const noPrefsWithCvHtml = renderToStaticMarkup(
      createElement(CatalogExplorer, {
        initialJobs: [makeJob()],
        initialNextCursor: null,
        initialHasNextPage: false,
        facets: EMPTY_FACETS,
        initialQuery: DEFAULT_CATALOG_FILTER_QUERY,
        isAuthenticated: true,
        isVerifiedUser: true,
        initialPersonalized: true,
        userJobPreferences: null,
        initialNowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );

    expect(noPrefsWithCvHtml).toContain("Belum ada preferensi kerja");
    expect(noPrefsWithCvHtml).toContain("Atur Preferensi");
    expect(noPrefsWithCvHtml).not.toContain("Personalisasi katalogmu:");

    const salaryOnlyHtml = renderToStaticMarkup(
      createElement(CatalogExplorer, {
        initialJobs: [makeJob()],
        initialNextCursor: null,
        initialHasNextPage: false,
        facets: EMPTY_FACETS,
        initialQuery: DEFAULT_CATALOG_FILTER_QUERY,
        isAuthenticated: true,
        isVerifiedUser: true,
        initialPersonalized: true,
        userJobPreferences: {
          preferredCity: null,
          preferredWorkMode: null,
          preferredClusters: [],
          preferredRoles: [],
          preferredEmploymentTypes: [],
          preferredExperienceLevels: [],
          preferredSalaryMin: 8_000_000,
          preferSalaryDisclosed: false,
        },
        initialNowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );

    expect(salaryOnlyHtml).toContain("Target gaji ≥ Rp 8 jt");
    expect(salaryOnlyHtml).toContain("Lengkapi Preferensi");
    expect(salaryOnlyHtml).not.toContain('role="switch"');
  });

  it("keeps non-IDR or undisclosed salaries clean without false target warnings on MonogramJobCard", () => {
    const usdHtml = renderToStaticMarkup(
      createElement(MonogramJobCard, {
        job: makeJob({
          salaryMin: 2000,
          salaryMax: 3000,
          salaryCurrency: "USD",
        }),
        preferredSalaryMin: 6_000_000,
        nowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );
    expect(usdHtml).not.toContain("Di bawah target");
    expect(usdHtml).not.toContain("Sesuai target");

    const hiddenHtml = renderToStaticMarkup(
      createElement(MonogramJobCard, {
        job: makeJob({ salaryMin: null, salaryMax: null }),
        preferredSalaryMin: 6_000_000,
        nowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );
    expect(hiddenHtml).toContain("Gaji tidak ditampilkan");
    expect(hiddenHtml).not.toContain("Di bawah target");
  });

  it("pre-fills targetRoleInput and merges preferredRoles quick chips in CvReviewStudio", () => {
    const html = renderToStaticMarkup(
      createElement(CvReviewStudio, {
        initialCv: null,
        userEmail: "budi@example.com",
        preferredRoles: ["Backend Engineer", "DevOps Engineer"],
        preferredSalaryMin: 6_000_000,
      }),
    );

    expect(html).toContain('value="Backend Engineer"');
    expect(html).toContain("DevOps Engineer");
    expect(html).toContain("Otomatis");
  });

  it("renders grouped expanded sort options in CatalogExplorer for guests and CV-personalized users", () => {
    const guestHtml = renderToStaticMarkup(
      createElement(CatalogExplorer, {
        initialJobs: [makeJob()],
        initialNextCursor: null,
        initialHasNextPage: false,
        facets: EMPTY_FACETS,
        initialQuery: DEFAULT_CATALOG_FILTER_QUERY,
        isAuthenticated: false,
        isVerifiedUser: false,
        initialPersonalized: false,
        initialNowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );

    expect(guestHtml).toContain('id="catalog-sort-select"');
    expect(guestHtml).toContain('<optgroup label="Rekomendasi &amp; Waktu">');
    expect(guestHtml).toContain('<optgroup label="Gaji &amp; Transparansi">');
    expect(guestHtml).toContain('<optgroup label="Kelengkapan &amp; Abjad">');
    expect(guestHtml).not.toContain('<optgroup label="Level &amp; Tipe Kerja">');
    expect(guestHtml).not.toContain('<optgroup label="Sistem Kerja">');
    expect(guestHtml).toContain("Unggulan &amp; Terbaru");
    expect(guestHtml).toContain("Terbaru Tayang");
    expect(guestHtml).toContain("Terlama Tayang");
    expect(guestHtml).toContain("Gaji Tertinggi");
    expect(guestHtml).toContain("Gaji Terendah");
    expect(guestHtml).toContain("Gaji Terbuka &amp; Terbaru");
    expect(guestHtml).toContain("Info Paling Lengkap");
    expect(guestHtml).toContain("Skill Terbanyak");
    expect(guestHtml).toContain("Nama Posisi (A–Z)");
    expect(guestHtml).toContain("Nama Perusahaan (A–Z)");
    expect(guestHtml).toContain("Kota / Lokasi (A–Z)");
    expect(guestHtml).not.toContain('value="entry_first"');
    expect(guestHtml).not.toContain('value="senior_first"');
    expect(guestHtml).not.toContain('value="fulltime_first"');
    expect(guestHtml).not.toContain('value="remote_first"');
    expect(guestHtml).not.toContain('value="onsite_first"');
    expect(guestHtml).not.toContain('value="match_desc"');

    const personalizedHtml = renderToStaticMarkup(
      createElement(CatalogExplorer, {
        initialJobs: [makeJob()],
        initialNextCursor: null,
        initialHasNextPage: false,
        facets: EMPTY_FACETS,
        initialQuery: DEFAULT_CATALOG_FILTER_QUERY,
        isAuthenticated: true,
        isVerifiedUser: true,
        initialPersonalized: true,
        initialNowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );

    expect(personalizedHtml).toContain('value="match_desc"');
    expect(personalizedHtml).toContain("Skor Cocok Tertinggi");
  });

  it("renders dynamic AI credit costs in ProfileWorkspace credit wallet card", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileWorkspace, {
        initialOverview: makeOverview(),
        initialTab: "profil",
        costs: {
          CV_REVIEW: 33,
          NL_SEARCH: 9,
          DEEP_MATCH: 7,
        },
      }),
    );

    expect(html).toContain("33 kredit");
    expect(html).toContain("9 kredit");
    expect(html).toContain("7 kredit");
  });
});
