import type {
  CatalogSortOption,
  CategoryCluster,
  EmploymentType,
  JobCardDto,
  WorkMode,
} from "@lamarin/db";

export const CATEGORY_CLUSTERS = [
  "software-it",
  "data-analytics",
  "uiux-design",
  "digital-marketing",
  "product-ops",
  "finance-admin",
] as const satisfies readonly CategoryCluster[];

export const WORK_MODES = ["remote", "hybrid", "onsite"] as const satisfies readonly WorkMode[];

export const EMPLOYMENT_TYPES = [
  "internship",
  "full_time",
  "part_time",
  "contract",
  "freelance",
] as const satisfies readonly EmploymentType[];

export const PORTAL_KEYS = [
  "glints",
  "karirhub",
  "techinasia",
  "kalibrr",
  "dealls",
  "remotive",
] as const;

export type CatalogPortalKey = (typeof PORTAL_KEYS)[number];

export const SORT_OPTIONS = [
  "featured_recent",
  "salary_desc",
  "match_desc",
] as const satisfies readonly CatalogSortOption[];

export const CLUSTER_META: Readonly<
  Record<
    CategoryCluster,
    {
      label: string;
      shortDesc: string;
    }
  >
> = {
  "software-it": {
    label: "Software & IT",
    shortDesc: "Backend, Frontend, Mobile, DevOps, & QA Engineering.",
  },
  "data-analytics": {
    label: "Data & Analytics",
    shortDesc: "Data Analyst, Business Intelligence, Data Engineer, & ML.",
  },
  "uiux-design": {
    label: "UI/UX & Desain",
    shortDesc: "UI/UX Designer, Product Design, Research, & Visual.",
  },
  "digital-marketing": {
    label: "Digital Marketing",
    shortDesc: "SEO, Performance Ads, Social Media, & Content Growth.",
  },
  "product-ops": {
    label: "Product & Ops",
    shortDesc: "Product Management, Business Ops, & Project Delivery.",
  },
  "finance-admin": {
    label: "Finance & Admin",
    shortDesc: "Accounting, Taxation, Financial Analysis, & Administration.",
  },
};

export const WORK_MODE_LABELS: Readonly<Record<WorkMode, string>> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
};

export const EMPLOYMENT_TYPE_LABELS: Readonly<Record<EmploymentType, string>> = {
  internship: "Magang / Intern",
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Kontrak",
  freelance: "Freelance",
};

export const EXPERIENCE_LEVEL_LABELS: Readonly<Record<string, string>> = {
  intern: "Mahasiswa / Magang",
  fresh_grad: "Fresh Graduate",
  junior: "Junior (1–2 thn)",
  mid: "Menengah (3–5 thn)",
  senior: "Senior (5+ thn)",
};

export const PORTAL_LABELS: Readonly<Record<string, string>> = {
  glints: "Glints",
  karirhub: "Karirhub",
  techinasia: "Tech in Asia",
  kalibrr: "Kalibrr",
  dealls: "Dealls",
  remotive: "Remotive",
};

export const SORT_LABELS: Readonly<Record<CatalogSortOption, string>> = {
  featured_recent: "Unggulan & Terbaru",
  salary_desc: "Gaji Tertinggi",
  match_desc: "Skor Cocok Tertinggi",
};

export type CatalogJobCardItem = Omit<JobCardDto, "postedAt" | "lastSeenAt"> & {
  postedAt: Date | string | null;
  lastSeenAt: Date | string;
};

export interface CatalogFilterQuery {
  q: string;
  cluster: CategoryCluster | "all";
  employmentTypes: EmploymentType[];
  workModes: WorkMode[];
  sourcePortals: string[];
  city: string;
  featuredOnly: boolean;
  sort: CatalogSortOption;
  cursor?: string | null;
  limit?: number;
}

export const DEFAULT_CATALOG_FILTER_QUERY: CatalogFilterQuery = {
  q: "",
  cluster: "all",
  employmentTypes: [],
  workModes: [],
  sourcePortals: [],
  city: "",
  featuredOnly: false,
  sort: "featured_recent",
  cursor: null,
  limit: 20,
};

export function countActiveCatalogFilters(query: CatalogFilterQuery): number {
  let count = 0;
  if (query.employmentTypes.length > 0) {
    count += query.employmentTypes.length;
  }
  if (query.workModes.length > 0) {
    count += query.workModes.length;
  }
  if (query.sourcePortals.length > 0) {
    count += query.sourcePortals.length;
  }
  if (query.city.trim().length > 0) {
    count += 1;
  }
  if (query.featuredOnly) {
    count += 1;
  }
  return count;
}

export function hasAnyCatalogConstraint(query: CatalogFilterQuery): boolean {
  return (
    query.q.trim().length > 0 || query.cluster !== "all" || countActiveCatalogFilters(query) > 0
  );
}

export function buildCatalogQueryString(
  query: Partial<CatalogFilterQuery>,
  options: { includeCursor?: boolean; includeLimit?: boolean } = {},
): string {
  const params = new URLSearchParams();

  const q = query.q?.trim() ?? "";
  if (q.length > 0) {
    params.set("q", q);
  }

  if (query.cluster && query.cluster !== "all") {
    params.set("cluster", query.cluster);
  }

  if (query.employmentTypes && query.employmentTypes.length > 0) {
    params.set("type", query.employmentTypes.join(","));
  }

  if (query.workModes && query.workModes.length > 0) {
    params.set("mode", query.workModes.join(","));
  }

  if (query.sourcePortals && query.sourcePortals.length > 0) {
    params.set("source", query.sourcePortals.join(","));
  }

  const city = query.city?.trim() ?? "";
  if (city.length > 0) {
    params.set("city", city);
  }

  if (query.featuredOnly) {
    params.set("featured", "true");
  }

  if (query.sort && query.sort !== "featured_recent") {
    params.set("sort", query.sort);
  }

  if (options.includeCursor !== false && query.cursor) {
    params.set("cursor", query.cursor);
  }

  if (options.includeLimit && typeof query.limit === "number" && query.limit !== 20) {
    params.set("limit", String(query.limit));
  }

  return params.toString();
}

export function formatSalaryRangeText(
  salaryMin: number | null,
  salaryMax: number | null,
  currency: string,
): string {
  const upperCurrency = (currency || "IDR").toUpperCase();
  if (salaryMin === null && salaryMax === null) {
    return "Gaji kompetitif";
  }

  const formatAmount = (amount: number): string => {
    if (upperCurrency === "IDR") {
      if (amount >= 1_000_000) {
        const millions = amount / 1_000_000;
        const formatted = Number.isInteger(millions)
          ? String(millions)
          : millions.toFixed(1).replace(".", ",");
        return `${formatted} jt`;
      }
      if (amount >= 1_000) {
        return `${Math.round(amount / 1_000)} rb`;
      }
      return String(amount);
    }
    if (amount >= 1_000) {
      const k = amount / 1_000;
      return Number.isInteger(k) ? `${k}rb` : `${k.toFixed(1)}rb`;
    }
    return String(amount);
  };

  const prefix = upperCurrency === "IDR" ? "Rp " : `${upperCurrency} `;
  const suffix = upperCurrency === "IDR" ? "/bln" : "";

  if (salaryMin !== null && salaryMax !== null && salaryMin !== salaryMax) {
    const low = Math.min(salaryMin, salaryMax);
    const high = Math.max(salaryMin, salaryMax);
    if (upperCurrency === "IDR" && low >= 1_000_000 && high >= 1_000_000) {
      const lowStr = Number.isInteger(low / 1_000_000)
        ? String(low / 1_000_000)
        : (low / 1_000_000).toFixed(1).replace(".", ",");
      return `${prefix}${lowStr}–${formatAmount(high)}${suffix}`;
    }
    return `${prefix}${formatAmount(low)}–${formatAmount(high)}${suffix}`;
  }

  const single = salaryMax ?? salaryMin ?? 0;
  return `${prefix}${formatAmount(single)}${suffix}`;
}

export function formatRelativeAgeId(
  dateInput: Date | string | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (!dateInput) {
    return "Baru diperbarui";
  }
  const timestampMs =
    dateInput instanceof Date ? dateInput.getTime() : Date.parse(String(dateInput));
  if (!Number.isFinite(timestampMs)) {
    return "Baru diperbarui";
  }

  const diffSeconds = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSeconds < 3600) {
    const mins = Math.max(1, Math.floor(diffSeconds / 60));
    return `${mins} mnt lalu`;
  }
  if (diffSeconds < 86_400) {
    const hours = Math.floor(diffSeconds / 3600);
    return `${hours} jam lalu`;
  }
  const days = Math.floor(diffSeconds / 86_400);
  if (days === 1) {
    return "Kemarin";
  }
  if (days < 30) {
    return `${days} hari lalu`;
  }
  const months = Math.floor(days / 30);
  return `${months} bln lalu`;
}

export function getPortalDisplayLabel(sourcePortal: string): string {
  return PORTAL_LABELS[sourcePortal.toLowerCase()] ?? sourcePortal;
}
