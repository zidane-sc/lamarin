import { describe, expect, it } from "vitest";
import { buildSkillBadges } from "@/components/catalog/MonogramJobCard";
import {
  type CatalogJobCardItem,
  getJobFreshnessInfo,
  getNormalizedJobPortalLinks,
} from "@/lib/catalog/format";
import { safeExternalUrl } from "@/lib/security/url";

function makeBaseJob(overrides: Partial<CatalogJobCardItem> = {}): CatalogJobCardItem {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    sourcePortal: "glints",
    sourceUrl: "https://glints.com/id/opportunities/jobs/test/123",
    title: "Frontend Engineer Intern",
    companyName: "PT Teknologi Nusantara",
    companyLogoUrl: null,
    locationRaw: "Jakarta Selatan",
    city: "Jakarta",
    workMode: "hybrid",
    employmentType: "internship",
    categoryCluster: "software-it",
    experienceLevel: "intern",
    salaryMin: 4_000_000,
    salaryMax: 5_500_000,
    salaryCurrency: "IDR",
    summaryShort: null,
    requiredSkills: ["React", "TypeScript", "Next.js", "Tailwind CSS"],
    preferredSkills: ["Docker"],
    isFeatured: false,
    status: "active",
    postedAt: "2026-12-03T08:00:00.000Z",
    lastSeenAt: "2026-12-03T10:00:00.000Z",
    matchSummary: null,
    ...overrides,
  };
}

describe("buildSkillBadges", () => {
  it("caps guest card skill pills strictly at max 2 from requiredSkills", () => {
    const badges = buildSkillBadges(makeBaseJob());
    expect(badges).toEqual([
      { label: "React", variant: "neutral" },
      { label: "TypeScript", variant: "neutral" },
    ]);
  });

  it("pairs 1 matched skill and 1 missing skill prefixed with Perlu: and enforces max 2 pills", () => {
    const badges = buildSkillBadges(
      makeBaseJob({
        matchSummary: {
          overallScore: 86,
          matchedSkills: ["React", "TypeScript", "Next.js"],
          missingSkills: ["Docker", "Kubernetes"],
        },
      }),
    );

    expect(badges).toEqual([
      { label: "React", variant: "match" },
      { label: "Perlu: Docker", variant: "amber" },
    ]);
  });

  it("avoids double-prefixing Perlu: and deduplicates overlapping skills case-insensitively", () => {
    const badges = buildSkillBadges(
      makeBaseJob({
        matchSummary: {
          overallScore: 78,
          matchedSkills: ["React"],
          missingSkills: ["react", "Perlu: Docker"],
        },
      }),
    );

    expect(badges).toEqual([
      { label: "React", variant: "match" },
      { label: "Perlu: Docker", variant: "amber" },
    ]);
  });

  it("renders up to 2 missing skills with Perlu: prefix when matchedSkills is empty", () => {
    const badges = buildSkillBadges(
      makeBaseJob({
        matchSummary: {
          overallScore: 48,
          matchedSkills: [],
          missingSkills: ["Docker", "Go", "PostgreSQL"],
        },
      }),
    );

    expect(badges).toEqual([
      { label: "Perlu: Docker", variant: "amber" },
      { label: "Perlu: Go", variant: "amber" },
    ]);
  });

  it("falls back to cluster label when both matchSummary and requiredSkills are empty", () => {
    const badges = buildSkillBadges(
      makeBaseJob({
        requiredSkills: [],
        categoryCluster: "data-analytics",
      }),
    );

    expect(badges).toEqual([{ label: "Data & Analytics", variant: "neutral" }]);
  });
});

describe("getJobFreshnessInfo", () => {
  const nowMs = Date.parse("2026-12-11T00:00:00.000Z");

  it("flags jobs unseen for >= 7 days as stale warning", () => {
    const freshness = getJobFreshnessInfo(
      {
        status: "active",
        lastSeenAt: "2026-12-02T00:00:00.000Z",
        expiresAt: null,
      },
      nowMs,
    );

    expect(freshness.daysSinceLastSeen).toBe(9);
    expect(freshness.isStaleUnseen).toBe(true);
    expect(freshness.isExpired).toBe(false);
    expect(freshness.isExpiringSoon).toBe(false);
  });

  it("flags jobs expiring within 7 days as expiring soon and hides stale warning when expired", () => {
    const expiringSoon = getJobFreshnessInfo(
      {
        status: "active",
        lastSeenAt: "2026-12-10T12:00:00.000Z",
        expiresAt: "2026-12-14T00:00:00.000Z",
      },
      nowMs,
    );
    expect(expiringSoon.isExpiringSoon).toBe(true);
    expect(expiringSoon.daysUntilExpiry).toBe(3);
    expect(expiringSoon.expiresDateLabel).toBeTruthy();

    const expired = getJobFreshnessInfo(
      {
        status: "active",
        lastSeenAt: "2026-12-01T00:00:00.000Z",
        expiresAt: "2026-12-10T00:00:00.000Z",
      },
      nowMs,
    );
    expect(expired.isExpired).toBe(true);
    expect(expired.isExpiringSoon).toBe(false);
    expect(expired.isStaleUnseen).toBe(false);
  });
});

describe("getNormalizedJobPortalLinks", () => {
  it("orders primary portal first, filters unsafe URLs, and deduplicates by portal", () => {
    const links = getNormalizedJobPortalLinks(
      makeBaseJob({
        sourcePortal: "glints",
        sourceUrl: "https://glints.com/id/opportunities/jobs/test/123",
        portalLinks: [
          {
            portal: "kalibrr",
            url: "https://www.kalibrr.com/c/company/jobs/999",
            lastSeenAt: "2026-12-10T10:00:00.000Z",
          },
          {
            portal: "karirhub",
            url: "javascript:alert(1)",
            lastSeenAt: "2026-12-10T09:00:00.000Z",
          },
          {
            portal: "glints",
            url: "https://glints.com/id/opportunities/jobs/test/123",
            lastSeenAt: "2026-12-10T12:00:00.000Z",
          },
          {
            portal: "kalibrr",
            url: "https://www.kalibrr.com/c/company/jobs/duplicate",
            lastSeenAt: "2026-12-09T10:00:00.000Z",
          },
          {
            portal: "dealls",
            url: "https://dealls.com/loker/frontend-engineer",
            lastSeenAt: "2026-12-10T08:00:00.000Z",
          },
        ],
      }),
      safeExternalUrl,
    );

    expect(links.map((item) => item.portal)).toEqual(["glints", "kalibrr", "dealls"]);
    expect(links[0]?.isPrimary).toBe(true);
    expect(links[1]?.label).toBe("Kalibrr");
    expect(links[2]?.url).toBe("https://dealls.com/loker/frontend-engineer");
  });
});
