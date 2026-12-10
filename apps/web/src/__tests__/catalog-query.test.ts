import { CATALOG_SORT_OPTIONS } from "@lamarin/db";
import { describe, expect, it } from "vitest";
import * as formatModule from "../lib/catalog/format";
import {
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  formatRelativeAgeId,
  formatSalaryRangeText,
  getVisibleSortGroups,
  hasExplicitCatalogFilterParams,
  InvalidCatalogQueryError,
  PORTAL_LABELS,
  parseCatalogSearchParams,
  SORT_LABELS,
  SORT_OPTION_GROUPS,
  SORT_OPTIONS,
  WORK_MODE_LABELS,
} from "../lib/catalog/query";

describe("catalog query parser & formatters", () => {
  it("re-exports canonical label maps and formatters from format.ts without duplication", () => {
    expect(CLUSTER_META).toBe(formatModule.CLUSTER_META);
    expect(PORTAL_LABELS).toBe(formatModule.PORTAL_LABELS);
    expect(WORK_MODE_LABELS).toBe(formatModule.WORK_MODE_LABELS);
    expect(EMPLOYMENT_TYPE_LABELS).toBe(formatModule.EMPLOYMENT_TYPE_LABELS);
    expect(EXPERIENCE_LEVEL_LABELS).toBe(formatModule.EXPERIENCE_LEVEL_LABELS);
    expect(formatSalaryRangeText).toBe(formatModule.formatSalaryRangeText);
    expect(formatRelativeAgeId).toBe(formatModule.formatRelativeAgeId);
  });

  it("parses multi-value filters cleanly in strict mode", () => {
    const params = new URLSearchParams(
      "q=golang&roles=Backend Engineer,Frontend Developer&cluster=software-it&type=internship,full_time&level=intern,fresh_grad&mode=remote&mode=hybrid&source=dealls,kalibrr&city=Jakarta&featured=true&has_salary=true&posted_days=7&sort=salary_desc&limit=15",
    );

    const parsed = parseCatalogSearchParams(params, { strict: true });

    expect(parsed).toEqual({
      q: "golang",
      roles: ["Backend Engineer", "Frontend Developer"],
      cluster: "software-it",
      employmentTypes: ["internship", "full_time"],
      experienceLevels: ["intern", "fresh_grad"],
      workModes: ["remote", "hybrid"],
      sourcePortals: ["dealls", "kalibrr"],
      city: "Jakarta",
      featuredOnly: true,
      hasSalaryOnly: true,
      postedWithinDays: 7,
      sort: "salary_desc",
      cursor: null,
      limit: 15,
    });
  });

  it("rejects unknown query keys, excessive roles, and invalid enum values in strict mode", () => {
    expect(() =>
      parseCatalogSearchParams(new URLSearchParams("foo=bar"), { strict: true }),
    ).toThrow(InvalidCatalogQueryError);

    expect(() =>
      parseCatalogSearchParams(new URLSearchParams("cluster=crypto"), { strict: true }),
    ).toThrow(InvalidCatalogQueryError);

    expect(() =>
      parseCatalogSearchParams(new URLSearchParams("limit=99"), { strict: true }),
    ).toThrow(InvalidCatalogQueryError);

    expect(() =>
      parseCatalogSearchParams(new URLSearchParams("roles=R1,R2,R3,R4,R5,R6"), { strict: true }),
    ).toThrow(InvalidCatalogQueryError);
  });

  it("builds preference catalog query preserving multiple roles and multi-cluster fallback", () => {
    const singleCluster = formatModule.buildPreferenceCatalogQuery({
      preferredRoles: ["Backend Engineer", "Frontend Developer", "Fullstack Developer"],
      preferredClusters: ["software-it"],
      preferredEmploymentTypes: ["internship", "full_time"],
      preferredExperienceLevels: ["intern", "fresh_grad"],
      preferredCity: "Jakarta",
    });

    expect(singleCluster.query.cluster).toBe("software-it");
    expect(singleCluster.query.roles).toEqual([
      "Backend Engineer",
      "Frontend Developer",
      "Fullstack Developer",
    ]);
    expect(singleCluster.query.experienceLevels).toEqual(["fresh_grad"]);
    expect(formatModule.buildCatalogQueryString(singleCluster.query)).toContain(
      "roles=Backend+Engineer%2CFrontend+Developer%2CFullstack+Developer",
    );

    const multiClusterWithRoles = formatModule.buildPreferenceCatalogQuery({
      preferredRoles: ["Backend Engineer", "Data Analyst"],
      preferredClusters: ["software-it", "data-analytics"],
    });
    expect(multiClusterWithRoles.query.cluster).toBe("all");
    expect(multiClusterWithRoles.query.roles).toEqual(["Backend Engineer", "Data Analyst"]);
  });

  it("falls back safely in non-strict UI searchParams mode", () => {
    const parsed = parseCatalogSearchParams(
      new URLSearchParams("cluster=invalid&type=internship,invalid&limit=200&extra=ignored"),
      { strict: false },
    );

    expect(parsed.cluster).toBe("all");
    expect(parsed.employmentTypes).toEqual(["internship"]);
    expect(parsed.limit).toBe(12);
    expect(formatModule.buildCatalogQueryString(parsed, { includeLimit: true })).not.toContain(
      "limit=",
    );
    expect(
      formatModule.buildCatalogQueryString({ ...parsed, limit: 18 }, { includeLimit: true }),
    ).toBe("type=internship&limit=18");
  });

  it("formats Indonesian Rupiah and foreign salary ranges cleanly", () => {
    expect(formatSalaryRangeText(4_000_000, 5_500_000, "IDR")).toBe("Rp 4–5,5 jt/bln");
    expect(formatSalaryRangeText(5_000_000, 5_000_000, "IDR")).toBe("Rp 5 jt/bln");
    expect(formatSalaryRangeText(null, null, "IDR")).toBe("Gaji tidak ditampilkan");
    expect(formatSalaryRangeText(3500, 5000, "USD")).toBe("USD 3.5K–5K");
    expect(formatSalaryRangeText(98_000, 196_000, "JPY")).toBe("JPY 98K–196K");
  });

  it("formats relative Indonesian timestamps", () => {
    const now = Date.parse("2026-12-03T12:00:00.000Z");
    expect(formatRelativeAgeId("2026-12-03T10:00:00.000Z", now)).toBe("2 jam lalu");
    expect(formatRelativeAgeId("2026-12-02T10:00:00.000Z", now)).toBe("Kemarin");
    expect(formatRelativeAgeId(null, now)).toBe("Baru diperbarui");
  });

  it("sanitizes legacy truncated summaries and legacy concatenated Glints descriptions", () => {
    expect(
      formatModule.sanitizeSummaryShortDisplay(
        "Lowongan SALES GENERALIS BANK MANDIRI PENEMPATAN UJUNG TANJUNG di PT Puriasri Bhaktikarya (Kab.",
        "Fallback",
      ),
    ).toBe(
      "Lowongan SALES GENERALIS BANK MANDIRI PENEMPATAN UJUNG TANJUNG di PT Puriasri Bhaktikarya...",
    );

    const cleanedDesc = formatModule.formatJobDescriptionDisplay(
      "Lowongan SALES GENERALIS di PT Puriasri Bhaktikarya (Kab. Rokan Hilir, Riau). Keahlian dan kategori: Perusahaan Premium, Perusahaan Premium, Penuh Waktu, Penuh Waktu, 1-3 tahun, Minimal Diploma (D1 - D4), Communication. Ringkasan kartu: SALES GENERALISGaji Tidak DitampilkanPerusahaan Premium",
    );
    expect(cleanedDesc).not.toContain("Perusahaan Premium");
    expect(cleanedDesc).not.toContain("Ringkasan kartu:");
    expect(cleanedDesc).toContain("- Tipe Pekerjaan: Penuh Waktu");
    expect(cleanedDesc).toContain("- Pengalaman: 1-3 tahun");
    expect(cleanedDesc).toContain("- Pendidikan Minimal: Minimal Diploma (D1 - D4)");
    expect(cleanedDesc).toContain("- Keahlian & Kategori: Communication");

    expect(
      formatModule.formatJobDescriptionDisplay("Membangun backend API dengan Golang & PostgreSQL."),
    ).toBe("Membangun backend API dengan Golang & PostgreSQL.");
  });

  it("selects diverse companies, portals, and clusters for homepage preview cards", () => {
    const sample = [
      {
        id: "1",
        title: "CLEANING SERVICE",
        companyName: "PT Spam",
        sourcePortal: "glints",
        categoryCluster: "product-ops",
      },
      {
        id: "2",
        title: "Sales 1",
        companyName: "PT Spam",
        sourcePortal: "glints",
        categoryCluster: "product-ops",
      },
      {
        id: "3",
        title: "Sales 2",
        companyName: "PT Spam",
        sourcePortal: "glints",
        categoryCluster: "product-ops",
      },
      {
        id: "4",
        title: "Backend Intern",
        companyName: "PT A",
        sourcePortal: "dealls",
        categoryCluster: "software-it",
      },
      {
        id: "5",
        title: "Data Analyst",
        companyName: "PT B",
        sourcePortal: "kalibrr",
        categoryCluster: "data-analytics",
      },
      {
        id: "6",
        title: "UI/UX Intern",
        companyName: "PT C",
        sourcePortal: "karirhub",
        categoryCluster: "uiux-design",
      },
      {
        id: "7",
        title: "Content Writer",
        companyName: "PT D",
        sourcePortal: "glints",
        categoryCluster: "digital-marketing",
      },
      {
        id: "8",
        title: "Finance Staff",
        companyName: "PT E",
        sourcePortal: "dealls",
        categoryCluster: "finance-admin",
      },
      {
        id: "9",
        title: "Product Ops",
        companyName: "PT F",
        sourcePortal: "techinasia",
        categoryCluster: "product-ops",
      },
    ];

    const picked = formatModule.selectDiverseHomeJobs(sample, 6);
    expect(picked).toHaveLength(6);
    expect(picked.some((item) => item.title === "CLEANING SERVICE")).toBe(false);
    expect(new Set(picked.map((item) => item.companyName)).size).toBe(6);
    expect(new Set(picked.map((item) => item.sourcePortal)).size).toBeGreaterThanOrEqual(4);
  });

  it("deduplicates Magang labels and suppresses Kalibrr PHP salary leak cleanly", () => {
    expect(formatModule.formatEmploymentExperienceText("internship", "intern", "short")).toBe(
      "Magang / Intern",
    );
    expect(formatModule.formatEmploymentExperienceText("internship", "intern", "full")).toBe(
      "Magang / Mahasiswa",
    );
    expect(formatModule.formatEmploymentExperienceText("full_time", "intern", "short")).toBe(
      "Magang / Intern",
    );
    expect(formatModule.formatEmploymentExperienceText("full_time", "intern", "full")).toBe(
      "Magang / Mahasiswa",
    );
    expect(formatModule.formatEmploymentExperienceText("full_time", "fresh_grad", "short")).toBe(
      "Full-time · Fresh Grad",
    );

    expect(
      formatModule.formatCatalogSalaryDisplay({
        salaryMin: 10524,
        salaryMax: 14031,
        salaryCurrency: "PHP",
        sourcePortal: "kalibrr",
      }),
    ).toEqual({
      text: "Gaji tidak ditampilkan",
      hasExplicitSalary: false,
    });

    expect(
      formatModule.formatCatalogSalaryDisplay({
        salaryMin: 9_000,
        salaryMax: 12_000,
        salaryCurrency: "IDR",
        sourcePortal: "kalibrr",
      }),
    ).toEqual({
      text: "Gaji tidak ditampilkan",
      hasExplicitSalary: false,
    });

    const dedupedBullets = formatModule.dedupeDescriptionBlocksWithSummary(
      formatModule.parsePlainTextDescription(
        [
          "- Create and develop patterns based on product designs and specifications.",
          "- Perform pattern development and revisions using 2D and 3D software.",
          "- Coordinate with sample room and production teams.",
        ].join("\n"),
      ),
      "Create and develop patterns based on product designs and specifications. Perform pattern development and revisions using 2D and 3D software.",
    );
    expect(dedupedBullets).toEqual([
      {
        id: "list-1",
        type: "list",
        items: [{ id: "li-1-3", text: "Coordinate with sample room and production teams." }],
      },
    ]);

    const dedupedSeparatedBullets = formatModule.dedupeDescriptionBlocksWithSummary(
      formatModule.parsePlainTextDescription(
        [
          "- Assist in creating and updating technical documentation, including user guides, SOPs, and FAQs.",
          "",
          "- Collaborate with IT and business teams to gather and understand technical information.",
          "",
          "- Translate technical concepts into clear and easy-to-understand documentation.",
        ].join("\n"),
      ),
      "Assist in creating and updating technical documentation, including user guides, SOPs, and FAQs. Collaborate with IT and business teams to gather and understand technical information.",
    );
    expect(dedupedSeparatedBullets).toEqual([
      {
        id: "list-3",
        type: "list",
        items: [
          {
            id: "li-3-1",
            text: "Translate technical concepts into clear and easy-to-understand documentation.",
          },
        ],
      },
    ]);

    const dedupedWithHeading = formatModule.dedupeDescriptionBlocksWithSummary(
      formatModule.parsePlainTextDescription(
        [
          "Job Summary",
          "",
          "The Accounting Supervisor is responsible for overseeing the company's accounting operations.",
          "",
          "- Prepare monthly financial statements.",
        ].join("\n"),
      ),
      "The Accounting Supervisor is responsible for overseeing the company's accounting operations.",
    );
    expect(dedupedWithHeading).toEqual([
      {
        id: "list-3",
        type: "list",
        items: [{ id: "li-3-1", text: "Prepare monthly financial statements." }],
      },
    ]);

    expect(
      formatModule.formatCatalogSalaryDisplay({
        salaryMin: 5_000_000,
        salaryMax: 7_500_000,
        salaryCurrency: "IDR",
        sourcePortal: "dealls",
      }),
    ).toEqual({
      text: "Rp 5–7,5 jt/bln",
      hasExplicitSalary: true,
    });

    const homepageSample = [
      {
        id: "call-center",
        title: "CALL CENTER PENEMPATAN YOGYAKARTA (INTERNSHIP)",
        companyName: "PT Puriasri",
        sourcePortal: "glints",
        categoryCluster: "product-ops",
        requiredSkills: [],
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: "IDR",
        experienceLevel: "intern",
      },
      {
        id: "tech-writer",
        title: "Technical Writer Internship",
        companyName: "PT Berlian Sistem Informasi",
        sourcePortal: "kalibrr",
        categoryCluster: "software-it",
        requiredSkills: ["Markdown", "Git", "REST API"],
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: "IDR",
        experienceLevel: "intern",
      },
      {
        id: "sales-mala",
        title: "SALES MALA DAN PLA BANK MANDIRI PENEMPATAN BANDUNG",
        companyName: "PT Puriasri Bhaktikarya",
        sourcePortal: "glints",
        categoryCluster: "product-ops",
        requiredSkills: [],
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: "IDR",
        experienceLevel: "junior",
      },
      {
        id: "supply-senior",
        title: "Supply Planner Senior",
        companyName: "Evolene Group",
        sourcePortal: "dealls",
        categoryCluster: "data-analytics",
        requiredSkills: ["Power BI", "Looker", "SQL"],
        salaryMin: 9_000_000,
        salaryMax: 12_000_000,
        salaryCurrency: "IDR",
        experienceLevel: "senior",
      },
      {
        id: "admin-pajak",
        title: "Admin Pajak",
        companyName: "PT Bintang Sempurna",
        sourcePortal: "dealls",
        categoryCluster: "finance-admin",
        requiredSkills: ["Accounting", "Taxation"],
        salaryMin: 4_000_000,
        salaryMax: 5_000_000,
        salaryCurrency: "IDR",
        experienceLevel: "fresh_grad",
      },
    ];

    const pickedRich = formatModule.selectDiverseHomeJobs(homepageSample, 2);
    expect(pickedRich.map((j) => j.id)).toEqual(["admin-pajak", "tech-writer"]);
  });

  it("exposes all expanded catalog sort options with grouped UI metadata and strict query parsing", () => {
    expect(SORT_OPTIONS).toEqual(CATALOG_SORT_OPTIONS);
    expect(SORT_OPTIONS).toHaveLength(12);
    expect(SORT_OPTION_GROUPS).toHaveLength(3);

    for (const excluded of [
      "entry_first",
      "senior_first",
      "fulltime_first",
      "remote_first",
      "onsite_first",
    ]) {
      expect(SORT_OPTIONS).not.toContain(excluded);
      expect(() =>
        parseCatalogSearchParams(new URLSearchParams(`sort=${excluded}`), { strict: true }),
      ).toThrow(InvalidCatalogQueryError);
      expect(
        parseCatalogSearchParams(new URLSearchParams(`sort=${excluded}`), { strict: false }).sort,
      ).toBe("featured_recent");
    }

    for (const sort of SORT_OPTIONS) {
      expect(SORT_LABELS[sort]).toBeTruthy();
      const parsed = parseCatalogSearchParams(new URLSearchParams(`sort=${sort}`), {
        strict: true,
      });
      expect(parsed.sort).toBe(sort);

      const qs = formatModule.buildCatalogQueryString(parsed);
      if (sort === "featured_recent") {
        expect(qs).toBe("");
      } else {
        expect(qs).toBe(`sort=${sort}`);
      }
    }

    expect(() =>
      parseCatalogSearchParams(new URLSearchParams("sort=nonexistent_sort"), { strict: true }),
    ).toThrow(InvalidCatalogQueryError);

    expect(
      parseCatalogSearchParams(new URLSearchParams("sort=nonexistent_sort"), { strict: false })
        .sort,
    ).toBe("featured_recent");

    const allGroupedOptions = SORT_OPTION_GROUPS.flatMap((group) => group.options);
    expect(new Set(allGroupedOptions)).toEqual(new Set(SORT_OPTIONS));
    expect(allGroupedOptions).toHaveLength(SORT_OPTIONS.length);

    const guestOptions = getVisibleSortGroups(false).flatMap((group) => group.options);
    expect(guestOptions).not.toContain("match_desc");
    expect(guestOptions).toHaveLength(11);

    const personalizedOptions = getVisibleSortGroups(true).flatMap((group) => group.options);
    expect(personalizedOptions).toContain("match_desc");
    expect(personalizedOptions).toHaveLength(12);
  });

  it("detects explicit catalog filter params and exact preference matches accurately", () => {
    expect(hasExplicitCatalogFilterParams(new URLSearchParams(""))).toBe(false);
    expect(hasExplicitCatalogFilterParams(new URLSearchParams("prefs=off"))).toBe(false);
    expect(hasExplicitCatalogFilterParams(new URLSearchParams("sort=salary_desc"))).toBe(false);
    expect(hasExplicitCatalogFilterParams(new URLSearchParams("cluster=software-it"))).toBe(true);
    expect(hasExplicitCatalogFilterParams(new URLSearchParams("q=golang"))).toBe(true);
    expect(hasExplicitCatalogFilterParams(new URLSearchParams("city=Bandung"))).toBe(true);
    expect(hasExplicitCatalogFilterParams(new URLSearchParams("mode=remote"))).toBe(true);

    const resolved = formatModule.buildPreferenceCatalogQuery({
      preferredRoles: ["Backend Engineer"],
      preferredClusters: ["software-it"],
      preferredCity: "Bandung",
      preferredWorkMode: "remote",
      preferredEmploymentTypes: ["full_time"],
      preferredExperienceLevels: ["junior"],
      preferSalaryDisclosed: true,
    });

    expect(formatModule.isCatalogQueryMatchingPreferences(resolved.query, resolved)).toBe(true);
    expect(
      formatModule.isCatalogQueryMatchingPreferences({ ...resolved.query, q: "go" }, resolved),
    ).toBe(false);
    expect(
      formatModule.isCatalogQueryMatchingPreferences(
        { ...resolved.query, featuredOnly: true },
        resolved,
      ),
    ).toBe(false);
    expect(
      formatModule.isCatalogQueryMatchingPreferences(
        { ...resolved.query, postedWithinDays: 7 },
        resolved,
      ),
    ).toBe(false);
    expect(
      formatModule.isCatalogQueryMatchingPreferences(
        { ...resolved.query, sourcePortals: ["glints"] },
        resolved,
      ),
    ).toBe(false);
    expect(
      formatModule.isCatalogQueryMatchingPreferences(
        { ...resolved.query, city: "Jakarta" },
        resolved,
      ),
    ).toBe(false);
  });
});
