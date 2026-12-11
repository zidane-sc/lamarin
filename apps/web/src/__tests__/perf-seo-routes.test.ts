import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createServerClientMock, listActiveJobsMock, getAdminAnalyticsDashboardMock } = vi.hoisted(
  () => ({
    createServerClientMock: vi.fn(),
    listActiveJobsMock: vi.fn(),
    getAdminAnalyticsDashboardMock: vi.fn(),
  }),
);

vi.mock("@supabase/ssr", () => ({
  createServerClient: createServerClientMock,
}));

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lamarin/db")>();
  return {
    ...actual,
    listActiveJobs: listActiveJobsMock,
    getAdminAnalyticsDashboard: getAdminAnalyticsDashboardMock,
  };
});

import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { getCachedAdminAnalyticsDashboard } from "@/lib/admin/analytics-cache";
import { getCachedPublicCatalogJobs } from "@/lib/catalog/query";
import { proxy } from "@/proxy";

describe("performance & SEO optimizations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("proxy skips Supabase session refresh on /api/* routes even when sb-* cookie is present while keeping CSP headers", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");

    for (const apiPath of ["/api/profile", "/api/search/ai", "/api/applications", "/api/jobs"]) {
      const res = await proxy(
        new NextRequest(`https://lamarin-drab.vercel.app${apiPath}`, {
          headers: { cookie: "sb-proj-auth-token=active-token" },
        }),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Security-Policy")).toContain("script-src 'self'");
    }

    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it("getCachedPublicCatalogJobs delegates to listActiveJobs when incrementalCache is absent in unit tests", async () => {
    listActiveJobsMock.mockResolvedValue({
      items: [],
      nextCursor: null,
      hasNextPage: false,
    });

    const result = await getCachedPublicCatalogJobs({
      limit: 12,
      sort: "featured_recent",
      diversifyCompanies: true,
    });

    expect(result.items).toEqual([]);
    expect(listActiveJobsMock).toHaveBeenCalledWith({
      limit: 12,
      sort: "featured_recent",
      diversifyCompanies: true,
    });
  });

  it("robots() emits public allowlist, private disallow list, and sitemap URL", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://lamarin-drab.vercel.app");

    const config = robots();
    expect(config.sitemap).toBe("https://lamarin-drab.vercel.app/sitemap.xml");
    expect(Array.isArray(config.rules)).toBe(true);
    const firstRule = Array.isArray(config.rules) ? config.rules[0] : config.rules;
    expect(firstRule?.allow).toContain("/jobs");
    expect(firstRule?.disallow).toContain("/admin");
    expect(firstRule?.disallow).toContain("/cv");
  });

  it("sitemap() includes static public routes plus active jobs and falls back gracefully on DB failure", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://lamarin-drab.vercel.app");

    listActiveJobsMock.mockResolvedValueOnce({
      items: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          lastSeenAt: "2026-12-11T10:00:00.000Z",
        },
      ],
      nextCursor: null,
      hasNextPage: false,
    });

    const entries = await sitemap();
    expect(entries.some((entry) => entry.url === "https://lamarin-drab.vercel.app/")).toBe(true);
    expect(entries.some((entry) => entry.url === "https://lamarin-drab.vercel.app/jobs")).toBe(
      true,
    );
    expect(
      entries.some(
        (entry) =>
          entry.url === "https://lamarin-drab.vercel.app/jobs/11111111-1111-4111-8111-111111111111",
      ),
    ).toBe(true);

    listActiveJobsMock.mockRejectedValueOnce(new Error("DB offline"));
    const fallbackEntries = await sitemap();
    expect(fallbackEntries.length).toBe(7);
  });

  it("proxy uses local getClaims() for page navigations without calling getUser() and defers email_confirmed check to page SSR", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://lamarin-drab.vercel.app");

    const getClaimsMock = vi.fn().mockResolvedValueOnce({
      data: { claims: { sub: "11111111-1111-4111-8111-111111111111", email: "a@b.com" } },
      error: null,
    });
    const getUserMock = vi.fn();
    createServerClientMock.mockReturnValueOnce({
      auth: { getClaims: getClaimsMock, getUser: getUserMock },
    });

    const authedRes = await proxy(
      new NextRequest("https://lamarin-drab.vercel.app/admin", {
        headers: { cookie: "sb-proj-auth-token=active-token" },
      }),
    );
    expect(authedRes.status).toBe(200);
    expect(getClaimsMock).toHaveBeenCalledTimes(1);
    expect(getUserMock).not.toHaveBeenCalled();

    const getClaimsAnonMock = vi.fn().mockResolvedValueOnce({
      data: null,
      error: null,
    });
    const getUserAnonMock = vi.fn();
    createServerClientMock.mockReturnValueOnce({
      auth: { getClaims: getClaimsAnonMock, getUser: getUserAnonMock },
    });

    const anonProtectedRes = await proxy(new NextRequest("https://lamarin-drab.vercel.app/admin"));
    expect(anonProtectedRes.status).toBe(307);
    expect(anonProtectedRes.headers.get("location")).toBe(
      "https://lamarin-drab.vercel.app/login?next=%2Fadmin",
    );
    expect(getClaimsAnonMock).toHaveBeenCalledTimes(1);
    expect(getUserAnonMock).not.toHaveBeenCalled();
  });

  it("getCachedAdminAnalyticsDashboard delegates cleanly to getAdminAnalyticsDashboard when incrementalCache is absent", async () => {
    getAdminAnalyticsDashboardMock.mockResolvedValueOnce({ rangeDays: 30, generatedAt: "ok" });
    const res = await getCachedAdminAnalyticsDashboard(30);
    expect(res).toEqual({ rangeDays: 30, generatedAt: "ok" });
    expect(getAdminAnalyticsDashboardMock).toHaveBeenCalledWith(30);
  });
});
