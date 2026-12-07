import type { AiQuotaStatus, CatalogFacetsDto } from "@lamarin/db";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  usePathnameMock,
  useRouterMock,
  useSearchParamsMock,
  redirectMock,
  getAuthSessionContextMock,
} = vi.hoisted(() => ({
  usePathnameMock: vi.fn(() => "/jobs"),
  useRouterMock: vi.fn(() => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  })),
  useSearchParamsMock: vi.fn(() => new URLSearchParams()),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  getAuthSessionContextMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: usePathnameMock,
  useRouter: useRouterMock,
  useSearchParams: useSearchParamsMock,
  redirect: redirectMock,
}));

vi.mock("@/lib/auth", () => ({
  getAuthSessionContext: getAuthSessionContextMock,
}));

import VerifiedAiSearchPage from "@/app/(verified)/ai-search/page";
import { CatalogExplorer } from "@/components/catalog/CatalogExplorer";
import { HomeHeroSearch } from "@/components/catalog/HomeHeroSearch";
import { SearchCapsule } from "@/components/catalog/SearchCapsule";
import { AiSearchResultsPanel } from "@/components/search/AiSearchResultsPanel";
import { Masthead } from "@/components/ui/Masthead";
import { isNavItemActive, PRIMARY_NAV_ITEMS } from "@/components/ui/MobileNav";
import { DEFAULT_CATALOG_FILTER_QUERY } from "@/lib/catalog/format";
import type { AiSearchResultItem } from "@/lib/search/ai-search";

const SAMPLE_QUOTA: AiQuotaStatus = {
  used: 5,
  limit: 30,
  remaining: 25,
  resetAt: "2026-12-06T18:00:00.000Z",
};

const EMPTY_FACETS: CatalogFacetsDto = {
  totalActive: 12,
  clusters: {
    "software-it": 6,
    "data-analytics": 2,
    "uiux-design": 2,
    "digital-marketing": 1,
    "product-ops": 1,
    "finance-admin": 0,
  },
  employmentTypes: {
    internship: 8,
    full_time: 4,
    part_time: 0,
    contract: 0,
    freelance: 0,
  },
  experienceLevels: {
    intern: 8,
    fresh_grad: 4,
    junior: 0,
    mid: 0,
    senior: 0,
  },
  workModes: {
    remote: 4,
    hybrid: 4,
    onsite: 4,
  },
  sourcePortals: {
    glints: 4,
    karirhub: 2,
    techinasia: 2,
    kalibrr: 2,
    dealls: 2,
    remotive: 0,
  },
  withSalaryCount: 6,
  topCities: [{ city: "Jakarta", count: 8 }],
};

const SAMPLE_AI_ITEM: AiSearchResultItem = {
  id: "11111111-1111-4111-8111-111111111111",
  sourcePortal: "glints",
  sourceUrl: "https://glints.com/id/opportunities/jobs/backend-golang/1",
  title: "Backend Engineer Intern (Golang)",
  companyName: "PT Teknologi Nusantara",
  companyLogoUrl: null,
  locationRaw: "Jakarta Selatan",
  city: "Jakarta",
  workMode: "remote",
  employmentType: "internship",
  categoryCluster: "software-it",
  experienceLevel: "intern",
  salaryMin: 4_500_000,
  salaryMax: 6_000_000,
  salaryCurrency: "IDR",
  summaryShort: "Membangun layanan API Golang.",
  requiredSkills: ["Golang", "PostgreSQL"],
  preferredSkills: ["Docker"],
  isFeatured: true,
  status: "active",
  postedAt: "2026-12-05T08:00:00.000Z",
  lastSeenAt: "2026-12-06T08:00:00.000Z",
  matchSummary: null,
  relevanceScore: 92,
  vectorSimilarity: 0.89,
  keywordScore: 0.78,
  matchedTerms: ["Golang", "Backend", "Remote"],
};

describe("Unified navbar & Lowongan + AI Search integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePathnameMock.mockReturnValue("/jobs");
    useSearchParamsMock.mockReturnValue(new URLSearchParams());
  });

  it("removes 'Cari AI' from navbar items and highlights Lowongan on /jobs and /ai-search", () => {
    expect(PRIMARY_NAV_ITEMS.some((item) => item.href === "/ai-search")).toBe(false);
    expect(PRIMARY_NAV_ITEMS.some((item) => item.label.toLowerCase().includes("cari ai"))).toBe(
      false,
    );
    expect(PRIMARY_NAV_ITEMS.map((item) => item.href)).toEqual([
      "/jobs",
      "/cv",
      "/tracker",
      "/cara-kerja",
      "/status",
    ]);

    const lowonganItem = PRIMARY_NAV_ITEMS[0];
    expect(lowonganItem).toBeDefined();
    if (lowonganItem) {
      expect(isNavItemActive("/jobs", lowonganItem)).toBe(true);
      expect(isNavItemActive("/jobs/123", lowonganItem)).toBe(true);
      expect(isNavItemActive("/ai-search", lowonganItem)).toBe(true);
      expect(isNavItemActive("/cv", lowonganItem)).toBe(false);
    }

    const html = renderToStaticMarkup(createElement(Masthead, { session: null }));
    expect(html).toContain('href="/jobs"');
    expect(html).toContain("Lowongan");
    expect(html).not.toContain('href="/ai-search"');
    expect(html).not.toContain("Cari AI");
  });

  it("points HomeHeroSearch AI shortcut to /jobs?tab=ai instead of /ai-search", () => {
    const html = renderToStaticMarkup(createElement(HomeHeroSearch));
    expect(html).toContain('href="/jobs?tab=ai"');
    expect(html).not.toContain('href="/ai-search"');
  });

  it("renders unified SearchCapsule modes cleanly for guest, unverified, and verified users", () => {
    const guestAiHtml = renderToStaticMarkup(
      createElement(SearchCapsule, {
        activeTab: "ai",
        onTabChange: vi.fn(),
        catalogValue: "",
        onCatalogSearchChange: vi.fn(),
        aiValue: "magang backend remote",
        onAiValueChange: vi.fn(),
        onAiSubmit: vi.fn(),
        isAuthenticated: false,
        isVerifiedUser: false,
      }),
    );

    expect(guestAiHtml).toContain("Cari Katalog · Gratis");
    expect(guestAiHtml).toContain("Pencarian Pintar AI");
    expect(guestAiHtml).toContain(
      'href="/login?next=%2Fjobs%3Ftab%3Dai%26q%3Dmagang%2520backend%2520remote"',
    );
    expect(guestAiHtml).toContain("Pratinjau deteksi otomatis dari kalimat:");

    const unverifiedAiHtml = renderToStaticMarkup(
      createElement(SearchCapsule, {
        activeTab: "ai",
        onTabChange: vi.fn(),
        catalogValue: "",
        onCatalogSearchChange: vi.fn(),
        aiValue: "",
        onAiValueChange: vi.fn(),
        onAiSubmit: vi.fn(),
        isAuthenticated: true,
        isVerifiedUser: false,
        userEmail: "mhs@kampus.ac.id",
      }),
    );

    expect(unverifiedAiHtml).toContain('href="/verify-email?email=mhs%40kampus.ac.id"');
    expect(unverifiedAiHtml).toContain("Verifikasi Email &amp; Cari");

    const verifiedAiHtml = renderToStaticMarkup(
      createElement(SearchCapsule, {
        activeTab: "ai",
        onTabChange: vi.fn(),
        catalogValue: "",
        onCatalogSearchChange: vi.fn(),
        aiValue: "magang backend golang",
        onAiValueChange: vi.fn(),
        onAiSubmit: vi.fn(),
        aiQuota: SAMPLE_QUOTA,
        detectedChips: [{ key: "skill", value: "Golang", label: "Golang" }],
        isAuthenticated: true,
        isVerifiedUser: true,
      }),
    );

    expect(verifiedAiHtml).toContain("Sisa kuota:");
    expect(verifiedAiHtml).toContain(">25<");
    expect(verifiedAiHtml).toContain(">30<");
    expect(verifiedAiHtml).toContain("Filter terdeteksi:");
    expect(verifiedAiHtml).toContain("Contoh pencarian:");
    expect(verifiedAiHtml).toContain("Temukan Loker");

    const relaxedChipHtml = renderToStaticMarkup(
      createElement(SearchCapsule, {
        activeTab: "ai",
        onTabChange: vi.fn(),
        catalogValue: "",
        onCatalogSearchChange: vi.fn(),
        aiValue: "frontend hybrid bandung",
        onAiValueChange: vi.fn(),
        onAiSubmit: vi.fn(),
        aiQuota: SAMPLE_QUOTA,
        detectedChips: [
          { key: "workMode", value: "hybrid", label: "Hybrid" },
          { key: "city", value: "Bandung", label: "Bandung" },
        ],
        relaxedFilters: ["city"],
        isAuthenticated: true,
        isVerifiedUser: true,
      }),
    );

    expect(relaxedChipHtml).toContain("(dilonggarkan)");
    expect(relaxedChipHtml).toContain("line-through");
  });

  it("renders AI results with active bookmark support inside the unified Lowongan workspace", () => {
    useSearchParamsMock.mockReturnValue(new URLSearchParams("tab=ai"));

    const catalogInAiModeHtml = renderToStaticMarkup(
      createElement(CatalogExplorer, {
        initialJobs: [],
        initialNextCursor: null,
        initialHasNextPage: false,
        facets: EMPTY_FACETS,
        initialQuery: DEFAULT_CATALOG_FILTER_QUERY,
        initialSearchTab: "ai",
        initialAiQuery: "",
        initialAiQuota: SAMPLE_QUOTA,
        isAuthenticated: true,
        isVerifiedUser: true,
        userEmail: "mhs@kampus.ac.id",
        initialNowMs: Date.parse("2026-12-06T12:00:00.000Z"),
      }),
    );

    expect(catalogInAiModeHtml).toContain("Cara Kerja Pencarian Pintar");
    expect(catalogInAiModeHtml).toContain("Lihat Semua Katalog");
    expect(catalogInAiModeHtml).not.toContain("Filter Bidang Karier");

    const resultsHtml = renderToStaticMarkup(
      createElement(AiSearchResultsPanel, {
        isAuthenticated: true,
        isVerifiedUser: true,
        userEmail: "mhs@kampus.ac.id",
        aiQueryInput: "magang backend golang",
        activeQuery: "magang backend golang",
        quota: SAMPLE_QUOTA,
        searchResult: {
          query: "magang backend golang",
          detectedFilters: {
            cluster: "software-it",
            workMode: "remote",
            employmentType: "internship",
            experienceLevel: "intern",
            city: "Jakarta",
            salaryMin: null,
            skills: ["Golang"],
          },
          detectedChips: [{ key: "skill", value: "Golang", label: "Golang" }],
          items: [SAMPLE_AI_ITEM],
          relaxed: false,
          relaxedFilters: [],
          relaxationMessage: null,
          usedVectorSearch: true,
          degradedMode: false,
          degradedNotice: null,
          quota: SAMPLE_QUOTA,
        },
        detectedChips: [{ key: "skill", value: "Golang", label: "Golang" }],
        hasSearched: true,
        isLoading: false,
        errorState: null,
        savedJobMap: {
          [SAMPLE_AI_ITEM.id]: { id: "app-1", status: "saved" },
        },
        nowMs: Date.parse("2026-12-06T12:00:00.000Z"),
        onSavedChange: vi.fn(),
        onRetry: vi.fn(),
        onClearDetectedFilters: vi.fn(),
        onReset: vi.fn(),
        onSwitchToCatalog: vi.fn(),
      }),
    );

    expect(resultsHtml).toContain("Relevansi");
    expect(resultsHtml).toContain("92%");
    expect(resultsHtml).toContain("Golang · Backend · Remote");
    expect(resultsHtml).toContain("Hapus dari lowongan tersimpan");
    expect(resultsHtml).toContain("kecocokan persis untuk seluruh filter aktif");
    expect(resultsHtml).toContain("Lepas Filter Terdeteksi");

    const paginatedItems = Array.from({ length: 24 }, (_, idx) => ({
      ...SAMPLE_AI_ITEM,
      id: `job-ai-${idx}`,
    }));

    const loadMoreHtml = renderToStaticMarkup(
      createElement(AiSearchResultsPanel, {
        isAuthenticated: true,
        isVerifiedUser: true,
        userEmail: "mhs@kampus.ac.id",
        aiQueryInput: "data analyst jakarta",
        activeQuery: "data analyst jakarta",
        quota: SAMPLE_QUOTA,
        searchResult: {
          query: "data analyst jakarta",
          detectedFilters: {
            cluster: "data-analytics",
            workMode: null,
            employmentType: null,
            experienceLevel: null,
            city: "Jakarta",
            salaryMin: null,
            skills: [],
          },
          detectedChips: [{ key: "city", value: "Jakarta", label: "Jakarta" }],
          items: paginatedItems,
          totalAvailable: 48,
          hasMore: true,
          relaxed: false,
          relaxedFilters: [],
          relaxationMessage: null,
          usedVectorSearch: true,
          degradedMode: false,
          degradedNotice: null,
          quota: SAMPLE_QUOTA,
        },
        detectedChips: [{ key: "city", value: "Jakarta", label: "Jakarta" }],
        hasSearched: true,
        isLoading: false,
        isLoadingMore: false,
        hasMore: true,
        totalAvailable: 48,
        errorState: null,
        savedJobMap: {},
        nowMs: Date.parse("2026-12-06T12:00:00.000Z"),
        onSavedChange: vi.fn(),
        onRetry: vi.fn(),
        onLoadMore: vi.fn(),
        onClearDetectedFilters: vi.fn(),
        onReset: vi.fn(),
        onSwitchToCatalog: vi.fn(),
      }),
    );

    expect(loadMoreHtml).toContain("Muat Lebih Banyak");
    expect(loadMoreHtml).toContain(">24<");
    expect(loadMoreHtml).toContain(">48<");
    expect(loadMoreHtml).not.toContain("kecocokan persis untuk seluruh filter aktif");

    const loadingMoreHtml = renderToStaticMarkup(
      createElement(AiSearchResultsPanel, {
        isAuthenticated: true,
        isVerifiedUser: true,
        userEmail: "mhs@kampus.ac.id",
        aiQueryInput: "data analyst jakarta",
        activeQuery: "data analyst jakarta",
        quota: SAMPLE_QUOTA,
        searchResult: {
          query: "data analyst jakarta",
          detectedFilters: {
            cluster: "data-analytics",
            workMode: null,
            employmentType: null,
            experienceLevel: null,
            city: "Jakarta",
            salaryMin: null,
            skills: [],
          },
          detectedChips: [{ key: "city", value: "Jakarta", label: "Jakarta" }],
          items: paginatedItems,
          totalAvailable: 48,
          hasMore: true,
          relaxed: false,
          relaxedFilters: [],
          relaxationMessage: null,
          usedVectorSearch: true,
          degradedMode: false,
          degradedNotice: null,
          quota: SAMPLE_QUOTA,
        },
        detectedChips: [{ key: "city", value: "Jakarta", label: "Jakarta" }],
        hasSearched: true,
        isLoading: false,
        isLoadingMore: true,
        loadMoreError: "Terlalu banyak permintaan.",
        hasMore: true,
        totalAvailable: 48,
        errorState: null,
        savedJobMap: {},
        nowMs: Date.parse("2026-12-06T12:00:00.000Z"),
        onSavedChange: vi.fn(),
        onRetry: vi.fn(),
        onLoadMore: vi.fn(),
        onClearDetectedFilters: vi.fn(),
        onReset: vi.fn(),
        onSwitchToCatalog: vi.fn(),
      }),
    );

    expect(loadingMoreHtml).toContain("Memuat Lowongan…");
    expect(loadingMoreHtml).toContain("Terlalu banyak permintaan.");
  });

  it("redirects /ai-search cleanly to /jobs?tab=ai while enforcing session & email verification", async () => {
    getAuthSessionContextMock.mockResolvedValueOnce(null);
    await expect(
      VerifiedAiSearchPage({ searchParams: Promise.resolve({ q: "magang golang" }) }),
    ).rejects.toThrow("NEXT_REDIRECT:/login?next=%2Fjobs%3Ftab%3Dai%26q%3Dmagang%2520golang");

    getAuthSessionContextMock.mockResolvedValueOnce({
      userId: "u-1",
      email: "mhs@kampus.ac.id",
      isVerified: false,
      role: "user",
      fullName: "Mahasiswa",
    });
    await expect(VerifiedAiSearchPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      "NEXT_REDIRECT:/verify-email?email=mhs%40kampus.ac.id",
    );

    getAuthSessionContextMock.mockResolvedValueOnce({
      userId: "u-1",
      email: "mhs@kampus.ac.id",
      isVerified: true,
      role: "user",
      fullName: "Mahasiswa",
    });
    await expect(
      VerifiedAiSearchPage({ searchParams: Promise.resolve({ q: "magang golang" }) }),
    ).rejects.toThrow("NEXT_REDIRECT:/jobs?tab=ai&q=magang%20golang");
  });
});
