import { describe, expect, it } from "vitest";
import * as formatModule from "../lib/catalog/format";
import {
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  formatRelativeAgeId,
  formatSalaryRangeText,
  InvalidCatalogQueryError,
  PORTAL_LABELS,
  parseCatalogSearchParams,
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
      "q=golang&cluster=software-it&type=internship,full_time&mode=remote&mode=hybrid&source=dealls,kalibrr&city=Jakarta&featured=true&sort=salary_desc&limit=15",
    );

    const parsed = parseCatalogSearchParams(params, { strict: true });

    expect(parsed).toEqual({
      q: "golang",
      cluster: "software-it",
      employmentTypes: ["internship", "full_time"],
      workModes: ["remote", "hybrid"],
      sourcePortals: ["dealls", "kalibrr"],
      city: "Jakarta",
      featuredOnly: true,
      sort: "salary_desc",
      cursor: null,
      limit: 15,
    });
  });

  it("rejects unknown query keys and invalid enum values in strict mode", () => {
    expect(() =>
      parseCatalogSearchParams(new URLSearchParams("foo=bar"), { strict: true }),
    ).toThrow(InvalidCatalogQueryError);

    expect(() =>
      parseCatalogSearchParams(new URLSearchParams("cluster=crypto"), { strict: true }),
    ).toThrow(InvalidCatalogQueryError);

    expect(() =>
      parseCatalogSearchParams(new URLSearchParams("limit=99"), { strict: true }),
    ).toThrow(InvalidCatalogQueryError);
  });

  it("falls back safely in non-strict UI searchParams mode", () => {
    const parsed = parseCatalogSearchParams(
      new URLSearchParams("cluster=invalid&type=internship,invalid&limit=200&extra=ignored"),
      { strict: false },
    );

    expect(parsed.cluster).toBe("all");
    expect(parsed.employmentTypes).toEqual(["internship"]);
    expect(parsed.limit).toBe(20);
  });

  it("formats Indonesian Rupiah and foreign salary ranges cleanly", () => {
    expect(formatSalaryRangeText(4_000_000, 5_500_000, "IDR")).toBe("Rp 4–5,5 jt/bln");
    expect(formatSalaryRangeText(5_000_000, 5_000_000, "IDR")).toBe("Rp 5 jt/bln");
    expect(formatSalaryRangeText(null, null, "IDR")).toBe("Gaji kompetitif");
    expect(formatSalaryRangeText(3500, 5000, "USD")).toBe("USD 3.5rb–5rb");
  });

  it("formats relative Indonesian timestamps", () => {
    const now = Date.parse("2026-12-03T12:00:00.000Z");
    expect(formatRelativeAgeId("2026-12-03T10:00:00.000Z", now)).toBe("2 jam lalu");
    expect(formatRelativeAgeId("2026-12-02T10:00:00.000Z", now)).toBe("Kemarin");
    expect(formatRelativeAgeId(null, now)).toBe("Baru diperbarui");
  });
});
