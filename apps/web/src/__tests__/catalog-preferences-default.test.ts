import type { CatalogFacetsDto, UserJobPreferencesRecord } from "@lamarin/db";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getAuthSessionContextMock,
  getCachedActiveCvRefForUserMock,
  getCachedUserJobPreferencesMock,
  getCachedCreditBalanceForUserMock,
  getCachedCatalogFacetsMock,
  getCachedAiFeatureConfigMock,
  getAiUsageQuotaStatusMock,
  listActiveJobsMock,
  getSavedApplicationsByJobIdsMock,
  catalogExplorerSpy,
} = vi.hoisted(() => ({
  getAuthSessionContextMock: vi.fn(),
  getCachedActiveCvRefForUserMock: vi.fn(),
  getCachedUserJobPreferencesMock: vi.fn(),
  getCachedCreditBalanceForUserMock: vi.fn(),
  getCachedCatalogFacetsMock: vi.fn(),
  getCachedAiFeatureConfigMock: vi.fn(),
  getAiUsageQuotaStatusMock: vi.fn(),
  listActiveJobsMock: vi.fn(),
  getSavedApplicationsByJobIdsMock: vi.fn(),
  catalogExplorerSpy: vi.fn((_props: Record<string, unknown>) => null),
}));

vi.mock("@/lib/auth", () => ({
  getAuthSessionContext: getAuthSessionContextMock,
}));

vi.mock("@/lib/server/request-cache", () => ({
  getCachedActiveCvRefForUser: getCachedActiveCvRefForUserMock,
  getCachedUserJobPreferences: getCachedUserJobPreferencesMock,
  getCachedCreditBalanceForUser: getCachedCreditBalanceForUserMock,
  getCachedAiFeatureConfig: getCachedAiFeatureConfigMock,
}));

vi.mock("@/lib/catalog/query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/catalog/query")>();
  return {
    ...actual,
    getCachedCatalogFacets: getCachedCatalogFacetsMock,
  };
});

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lamarin/db")>();
  return {
    ...actual,
    getAiUsageQuotaStatus: getAiUsageQuotaStatusMock,
    listActiveJobs: listActiveJobsMock,
    getSavedApplicationsByJobIds: getSavedApplicationsByJobIdsMock,
  };
});

vi.mock("@/components/catalog/CatalogExplorer", () => ({
  CatalogExplorer: (props: Record<string, unknown>) => {
    catalogExplorerSpy(props);
    return null;
  },
}));

import { CatalogSectionServer } from "@/components/catalog/CatalogSectionServer";

const SAMPLE_FACETS: CatalogFacetsDto = {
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
    internship: 4,
    full_time: 6,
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
  workModes: { remote: 4, hybrid: 3, onsite: 3 },
  sourcePortals: { glints: 5, karirhub: 5 },
  withSalaryCount: 4,
  topCities: [{ city: "Bandung", count: 3 }],
};

const SAMPLE_PREFS: UserJobPreferencesRecord = {
  preferredCity: "Bandung",
  preferredWorkMode: "remote",
  preferredClusters: ["software-it"],
  preferredRoles: ["Backend Engineer"],
  preferredEmploymentTypes: ["full_time"],
  preferredExperienceLevels: ["junior"],
  preferredSalaryMin: 7_000_000,
  preferSalaryDisclosed: true,
};

describe("CatalogSectionServer default preference application", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCachedActiveCvRefForUserMock.mockResolvedValue(null);
    getCachedCreditBalanceForUserMock.mockResolvedValue(20);
    getCachedCatalogFacetsMock.mockResolvedValue(SAMPLE_FACETS);
    getCachedAiFeatureConfigMock.mockResolvedValue({ isEnabled: true, creditCost: 2 });
    getAiUsageQuotaStatusMock.mockResolvedValue({
      used: 0,
      limit: 30,
      remaining: 30,
      resetAt: "2026-12-07T00:00:00.000Z",
    });
    listActiveJobsMock.mockResolvedValue({ items: [], nextCursor: null, hasNextPage: false });
    getSavedApplicationsByJobIdsMock.mockResolvedValue({});
  });

  it("applies saved preferences by default when verified user visits /jobs without explicit filters", async () => {
    getAuthSessionContextMock.mockResolvedValue({
      userId: "user-1",
      email: "budi@example.com",
      isVerified: true,
      role: "user",
      fullName: "Budi",
    });
    getCachedUserJobPreferencesMock.mockResolvedValue(SAMPLE_PREFS);

    renderToStaticMarkup(await CatalogSectionServer({ searchParamsPromise: Promise.resolve({}) }));

    expect(listActiveJobsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: ["Backend Engineer"],
        cluster: "software-it",
        city: "Bandung",
        workModes: ["remote"],
        employmentTypes: ["full_time"],
        experienceLevels: ["junior"],
        hasSalaryOnly: true,
      }),
    );
    expect(catalogExplorerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        initialPrefsExplicitlyOff: false,
        initialQuery: expect.objectContaining({
          roles: ["Backend Engineer"],
          cluster: "software-it",
          city: "Bandung",
        }),
      }),
    );
  });

  it("respects ?prefs=off and leaves catalog unfiltered", async () => {
    getAuthSessionContextMock.mockResolvedValue({
      userId: "user-1",
      email: "budi@example.com",
      isVerified: true,
      role: "user",
      fullName: "Budi",
    });
    getCachedUserJobPreferencesMock.mockResolvedValue(SAMPLE_PREFS);

    renderToStaticMarkup(
      await CatalogSectionServer({ searchParamsPromise: Promise.resolve({ prefs: "off" }) }),
    );

    expect(listActiveJobsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: [],
        cluster: "all",
        city: "",
        workModes: [],
        employmentTypes: [],
        experienceLevels: [],
        hasSalaryOnly: false,
      }),
    );
    expect(catalogExplorerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        initialPrefsExplicitlyOff: true,
        initialQuery: expect.objectContaining({
          cluster: "all",
          roles: [],
        }),
      }),
    );
  });

  it("does not overwrite explicit URL filter params with saved preferences", async () => {
    getAuthSessionContextMock.mockResolvedValue({
      userId: "user-1",
      email: "budi@example.com",
      isVerified: true,
      role: "user",
      fullName: "Budi",
    });
    getCachedUserJobPreferencesMock.mockResolvedValue(SAMPLE_PREFS);

    renderToStaticMarkup(
      await CatalogSectionServer({
        searchParamsPromise: Promise.resolve({ cluster: "uiux-design" }),
      }),
    );

    expect(listActiveJobsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        cluster: "uiux-design",
        roles: [],
        city: "",
      }),
    );
  });

  it("keeps catalog unfiltered when verified user has no preferences set", async () => {
    getAuthSessionContextMock.mockResolvedValue({
      userId: "user-1",
      email: "budi@example.com",
      isVerified: true,
      role: "user",
      fullName: "Budi",
    });
    getCachedUserJobPreferencesMock.mockResolvedValue(null);

    renderToStaticMarkup(await CatalogSectionServer({ searchParamsPromise: Promise.resolve({}) }));

    expect(listActiveJobsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        cluster: "all",
        roles: [],
        city: "",
      }),
    );
  });
});
