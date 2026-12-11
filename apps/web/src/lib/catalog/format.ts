import type {
  CatalogSortOption,
  CategoryCluster,
  EmploymentType,
  ExperienceLevel,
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

export const EXPERIENCE_LEVELS = [
  "intern",
  "fresh_grad",
  "junior",
  "mid",
  "senior",
] as const satisfies readonly ExperienceLevel[];

/**
 * Experience levels exposed in UI filter panels and profile preference settings.
 * "intern" is intentionally excluded so "Magang / Intern" lives solely under Tipe Pekerjaan.
 */
export const SELECTABLE_EXPERIENCE_LEVELS = [
  "fresh_grad",
  "junior",
  "mid",
  "senior",
] as const satisfies readonly ExperienceLevel[];

const SELECTABLE_EXPERIENCE_LEVEL_SET: ReadonlySet<string> = new Set(SELECTABLE_EXPERIENCE_LEVELS);

export function normalizeSelectableExperienceLevels(
  levels: readonly ExperienceLevel[] | null | undefined,
): ExperienceLevel[] {
  if (!Array.isArray(levels)) {
    return [];
  }
  const seen = new Set<ExperienceLevel>();
  const result: ExperienceLevel[] = [];
  for (const level of levels) {
    if (SELECTABLE_EXPERIENCE_LEVEL_SET.has(level) && !seen.has(level)) {
      seen.add(level);
      result.push(level);
    }
  }
  return result;
}

export const POSTED_WITHIN_OPTIONS = [7, 30] as const;

export const PORTAL_KEYS = [
  "glints",
  "karirhub",
  "techinasia",
  "kalibrr",
  "dealls",
  "foundit",
  "pintarnya",
  "kitalulus",
  "jobstreet",
] as const;

export type CatalogPortalKey = (typeof PORTAL_KEYS)[number];

export const PORTAL_COUNT = PORTAL_KEYS.length;

export const SORT_OPTIONS = [
  "featured_recent",
  "newest",
  "oldest",
  "match_desc",
  "salary_desc",
  "salary_asc",
  "salary_disclosed_recent",
  "info_richest",
  "skills_most",
  "title_asc",
  "company_asc",
  "city_asc",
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

export const EXPERIENCE_LEVEL_SHORT_LABELS: Readonly<Record<string, string>> = {
  intern: "Magang",
  fresh_grad: "Fresh Grad",
  junior: "Junior 1–2 thn",
  mid: "Menengah 3–5 thn",
  senior: "Senior 5+ thn",
};

export const PORTAL_LABELS: Readonly<Record<string, string>> = {
  glints: "Glints",
  karirhub: "Karirhub",
  techinasia: "Tech in Asia",
  kalibrr: "Kalibrr",
  dealls: "Dealls",
  foundit: "Foundit",
  pintarnya: "Pintarnya",
  kitalulus: "KitaLulus",
  jobstreet: "JobStreet",
  manual: "Kurasi LamarIn",
  partner: "Partner LamarIn",
};

/**
 * Formats canonical portal names into an Indonesian prose list (e.g., "A, B, dan C").
 */
export function formatPortalNamesList(conjunction: "dan" | "serta" = "dan"): string {
  const names = PORTAL_KEYS.map((key) => PORTAL_LABELS[key] ?? key);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} ${conjunction} ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, ${conjunction} ${names[names.length - 1]}`;
}

/**
 * Formats canonical portal names separated by middots for compact hero badges.
 */
export function formatPortalNamesBullets(): string {
  return PORTAL_KEYS.map((key) => PORTAL_LABELS[key] ?? key).join(" · ");
}

export const SORT_LABELS: Readonly<Record<CatalogSortOption, string>> = {
  featured_recent: "Unggulan & Terbaru",
  newest: "Terbaru Tayang",
  oldest: "Terlama Tayang",
  match_desc: "Skor Cocok Tertinggi",
  salary_desc: "Gaji Tertinggi",
  salary_asc: "Gaji Terendah",
  salary_disclosed_recent: "Gaji Terbuka & Terbaru",
  info_richest: "Info Paling Lengkap",
  skills_most: "Skill Terbanyak",
  title_asc: "Nama Posisi (A–Z)",
  company_asc: "Nama Perusahaan (A–Z)",
  city_asc: "Kota / Lokasi (A–Z)",
};

export interface CatalogSortGroup {
  id: string;
  label: string;
  options: readonly CatalogSortOption[];
}

export const SORT_OPTION_GROUPS: readonly CatalogSortGroup[] = [
  {
    id: "relevance_time",
    label: "Rekomendasi & Waktu",
    options: ["featured_recent", "newest", "oldest", "match_desc"],
  },
  {
    id: "compensation",
    label: "Gaji & Transparansi",
    options: ["salary_desc", "salary_asc", "salary_disclosed_recent"],
  },
  {
    id: "completeness_alpha",
    label: "Kelengkapan & Abjad",
    options: ["info_richest", "skills_most", "title_asc", "company_asc", "city_asc"],
  },
] as const;

export function getVisibleSortGroups(includeMatchSort: boolean): CatalogSortGroup[] {
  return SORT_OPTION_GROUPS.map((group) => ({
    ...group,
    options: includeMatchSort
      ? [...group.options]
      : group.options.filter((option) => option !== "match_desc"),
  })).filter((group) => group.options.length > 0);
}

export type CatalogJobCardItem = Omit<JobCardDto, "postedAt" | "expiresAt" | "lastSeenAt"> & {
  postedAt: Date | string | null;
  expiresAt?: Date | string | null;
  lastSeenAt: Date | string;
};

export const MAX_CATALOG_ROLES = 5 as const;
export const MAX_CATALOG_ROLE_LENGTH = 60 as const;

export function normalizeCatalogRoles(roles?: readonly string[] | null): string[] {
  if (!roles || roles.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const rawRole of roles) {
    if (typeof rawRole !== "string") {
      continue;
    }
    const cleaned = rawRole.trim().replace(/\s+/g, " ").slice(0, MAX_CATALOG_ROLE_LENGTH);
    if (cleaned.length === 0) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    normalized.push(cleaned);
    if (normalized.length >= MAX_CATALOG_ROLES) {
      break;
    }
  }
  return normalized;
}

export interface CatalogFilterQuery {
  q: string;
  roles: string[];
  cluster: CategoryCluster | "all";
  employmentTypes: EmploymentType[];
  experienceLevels: ExperienceLevel[];
  workModes: WorkMode[];
  sourcePortals: string[];
  city: string;
  featuredOnly: boolean;
  hasSalaryOnly: boolean;
  postedWithinDays: 7 | 30 | null;
  sort: CatalogSortOption;
  cursor?: string | null;
  limit?: number;
}

export const DEFAULT_CATALOG_PAGE_SIZE = 12 as const;

export const DEFAULT_CATALOG_FILTER_QUERY: CatalogFilterQuery = {
  q: "",
  roles: [],
  cluster: "all",
  employmentTypes: [],
  experienceLevels: [],
  workModes: [],
  sourcePortals: [],
  city: "",
  featuredOnly: false,
  hasSalaryOnly: false,
  postedWithinDays: null,
  sort: "featured_recent",
  cursor: null,
  limit: DEFAULT_CATALOG_PAGE_SIZE,
};

export function countActiveCatalogFilters(query: CatalogFilterQuery): number {
  let count = 0;
  if (query.employmentTypes.length > 0) {
    count += query.employmentTypes.length;
  }
  if (query.experienceLevels.length > 0) {
    count += query.experienceLevels.length;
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
  if (query.hasSalaryOnly) {
    count += 1;
  }
  if (query.postedWithinDays !== null) {
    count += 1;
  }
  return count;
}

export function hasAnyCatalogConstraint(query: CatalogFilterQuery): boolean {
  return (
    query.q.trim().length > 0 ||
    query.roles.length > 0 ||
    query.cluster !== "all" ||
    countActiveCatalogFilters(query) > 0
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

  const roles = normalizeCatalogRoles(query.roles);
  if (roles.length > 0) {
    params.set("roles", roles.join(","));
  }

  if (query.cluster && query.cluster !== "all") {
    params.set("cluster", query.cluster);
  }

  if (query.employmentTypes && query.employmentTypes.length > 0) {
    params.set("type", query.employmentTypes.join(","));
  }

  if (query.experienceLevels && query.experienceLevels.length > 0) {
    params.set("level", query.experienceLevels.join(","));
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

  if (query.hasSalaryOnly) {
    params.set("has_salary", "true");
  }

  if (query.postedWithinDays === 7 || query.postedWithinDays === 30) {
    params.set("posted_days", String(query.postedWithinDays));
  }

  if (query.sort && query.sort !== "featured_recent") {
    params.set("sort", query.sort);
  }

  if (options.includeCursor !== false && query.cursor) {
    params.set("cursor", query.cursor);
  }

  if (
    options.includeLimit &&
    typeof query.limit === "number" &&
    query.limit !== DEFAULT_CATALOG_PAGE_SIZE
  ) {
    params.set("limit", String(query.limit));
  }

  return params.toString();
}

export interface PreferenceCatalogInput {
  preferredCity?: string | null;
  preferredWorkMode?: WorkMode | null;
  preferredClusters?: readonly CategoryCluster[];
  preferredRoles?: readonly string[];
  preferredEmploymentTypes?: readonly EmploymentType[];
  preferredExperienceLevels?: readonly ExperienceLevel[];
  preferSalaryDisclosed?: boolean;
}

export interface ResolvedPreferenceCatalogFilter {
  query: CatalogFilterQuery;
  targetRoles: string[];
  targetCluster: CategoryCluster | "all";
  targetCity: string;
  targetWorkModes: WorkMode[];
  targetEmploymentTypes: EmploymentType[];
  targetExperienceLevels: ExperienceLevel[];
  targetHasSalaryOnly: boolean;
  hasActionablePrefs: boolean;
}

export function buildPreferenceCatalogQuery(
  prefs: PreferenceCatalogInput,
  sort: CatalogSortOption = "featured_recent",
): ResolvedPreferenceCatalogFilter {
  const targetRoles = normalizeCatalogRoles(prefs.preferredRoles);
  const preferredClusters = prefs.preferredClusters ?? [];
  const targetCluster: CategoryCluster | "all" =
    preferredClusters.length === 1
      ? (preferredClusters[0] ?? "all")
      : targetRoles.length > 0
        ? "all"
        : (preferredClusters[0] ?? "all");
  const targetCity = prefs.preferredCity?.trim() ?? "";
  const targetWorkModes: WorkMode[] = prefs.preferredWorkMode ? [prefs.preferredWorkMode] : [];
  const targetEmploymentTypes = [...(prefs.preferredEmploymentTypes ?? [])];
  const targetExperienceLevels = normalizeSelectableExperienceLevels(
    prefs.preferredExperienceLevels,
  );
  const targetHasSalaryOnly = Boolean(prefs.preferSalaryDisclosed);

  const hasActionablePrefs = Boolean(
    targetRoles.length > 0 ||
      targetCluster !== "all" ||
      targetCity.length > 0 ||
      targetWorkModes.length > 0 ||
      targetEmploymentTypes.length > 0 ||
      targetExperienceLevels.length > 0 ||
      targetHasSalaryOnly,
  );

  return {
    query: {
      ...DEFAULT_CATALOG_FILTER_QUERY,
      sort,
      q: "",
      roles: targetRoles,
      cluster: targetCluster,
      city: targetCity,
      workModes: targetWorkModes,
      employmentTypes: targetEmploymentTypes,
      experienceLevels: targetExperienceLevels,
      hasSalaryOnly: targetHasSalaryOnly,
    },
    targetRoles,
    targetCluster,
    targetCity,
    targetWorkModes,
    targetEmploymentTypes,
    targetExperienceLevels,
    targetHasSalaryOnly,
    hasActionablePrefs,
  };
}

export function isCatalogQueryMatchingPreferences(
  query: CatalogFilterQuery,
  resolvedPrefs: ResolvedPreferenceCatalogFilter | null,
): boolean {
  if (!resolvedPrefs?.hasActionablePrefs) {
    return false;
  }
  if (
    query.q.trim().length > 0 ||
    query.featuredOnly ||
    query.postedWithinDays !== null ||
    query.sourcePortals.length > 0
  ) {
    return false;
  }

  const sameStringSet = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && b.every((item) => a.includes(item));
  const activeRoleLowerSet = new Set(query.roles.map((item) => item.trim().toLowerCase()));
  const targetRoleLowerSet = new Set(
    resolvedPrefs.targetRoles.map((item) => item.trim().toLowerCase()),
  );

  return (
    activeRoleLowerSet.size === targetRoleLowerSet.size &&
    Array.from(targetRoleLowerSet).every((item) => activeRoleLowerSet.has(item)) &&
    query.cluster === resolvedPrefs.targetCluster &&
    query.city.trim().toLowerCase() === resolvedPrefs.targetCity.toLowerCase() &&
    sameStringSet(query.workModes, resolvedPrefs.targetWorkModes) &&
    sameStringSet(query.employmentTypes, resolvedPrefs.targetEmploymentTypes) &&
    sameStringSet(query.experienceLevels, resolvedPrefs.targetExperienceLevels) &&
    query.hasSalaryOnly === resolvedPrefs.targetHasSalaryOnly
  );
}

export function formatEmploymentExperienceText(
  employmentType: EmploymentType,
  experienceLevel: string,
  mode: "short" | "full" = "short",
): string {
  if (
    experienceLevel === "intern" &&
    (employmentType === "internship" || employmentType === "full_time")
  ) {
    return mode === "short" ? "Magang / Intern" : "Magang / Mahasiswa";
  }

  const employmentLabel = EMPLOYMENT_TYPE_LABELS[employmentType] ?? employmentType;
  const experienceMap = mode === "short" ? EXPERIENCE_LEVEL_SHORT_LABELS : EXPERIENCE_LEVEL_LABELS;
  const experienceLabel = experienceMap[experienceLevel] ?? experienceLevel;
  return `${employmentLabel} · ${experienceLabel}`;
}

export function formatCatalogSalaryDisplay(job: {
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  sourcePortal?: string | null;
}): { text: string; hasExplicitSalary: boolean } {
  const upperCurrency = (job.salaryCurrency || "IDR").toUpperCase();
  const portalLower = (job.sourcePortal ?? "").toLowerCase();
  const isUntrustedKalibrrPhp = portalLower === "kalibrr" && upperCurrency === "PHP";
  const isImplausibleIdr =
    upperCurrency === "IDR" &&
    (job.salaryMin === null || job.salaryMin < 100_000) &&
    (job.salaryMax === null || job.salaryMax < 100_000);
  if (
    isUntrustedKalibrrPhp ||
    isImplausibleIdr ||
    (job.salaryMin === null && job.salaryMax === null)
  ) {
    return {
      text: "Gaji tidak ditampilkan",
      hasExplicitSalary: false,
    };
  }

  return {
    text: formatSalaryRangeText(job.salaryMin, job.salaryMax, job.salaryCurrency),
    hasExplicitSalary: true,
  };
}

export function formatSalaryRangeText(
  salaryMin: number | null,
  salaryMax: number | null,
  currency: string,
): string {
  const upperCurrency = (currency || "IDR").toUpperCase();
  if (salaryMin === null && salaryMax === null) {
    return "Gaji tidak ditampilkan";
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
      return Number.isInteger(k) ? `${k}K` : `${k.toFixed(1)}K`;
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

export function sanitizeSummaryShortDisplay(
  summaryShort: string | null | undefined,
  fallback: string,
): string {
  const trimmed = summaryShort?.trim() ?? "";
  if (!trimmed) {
    return fallback;
  }

  let cleaned = trimmed;
  const lastOpenParen = cleaned.lastIndexOf("(");
  const lastCloseParen = cleaned.lastIndexOf(")");
  if (lastOpenParen > lastCloseParen) {
    const beforeParen = cleaned.slice(0, lastOpenParen).replace(/[,.;:\s-]+$/, "");
    if (beforeParen.length >= 24) {
      cleaned = `${beforeParen}...`;
    }
  }

  return cleaned;
}

const LEGACY_GLINTS_NOISE_TAGS: Record<string, true> = {
  "perusahaan premium": true,
  "lamar cepat": true,
  "aktif direkrut": true,
  baru: true,
  populer: true,
  simpan: true,
  "gaji tidak ditampilkan": true,
  "butuh cepat": true,
  "lowongan unggulan": true,
};

const LEGACY_GLINTS_EMPLOYMENT_REGEX =
  /^(?:penuh waktu|paruh waktu|kontrak|magang|internship|freelance|harian|full[- ]?time|part[- ]?time|contract)$/i;
const LEGACY_GLINTS_WORKMODE_REGEX = /^(?:remote|hybrid|hibrida|di kantor|on[- ]?site|wfo|wfh)$/i;
const LEGACY_GLINTS_EXP_REGEX =
  /^(?:kurang dari \d+ tahun|<\s*1 tahun|\d+\s*[-–]\s*\d+ tahun|\d+\+? tahun|fresh\s*grad(?:uate)?|tanpa pengalaman)$/i;
const LEGACY_GLINTS_EDU_REGEX =
  /^(?:minimal .+|min\.?\s+(?:sma|smk|d1|d2|d3|d4|s1|s2|diploma|sarjana).*|sma\/smk|diploma|sarjana)$/i;

export function formatJobDescriptionDisplay(descriptionRaw: string): string {
  const normalized = descriptionRaw.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return "";
  }

  const hasLegacyTags = normalized.includes("Keahlian dan kategori:");
  const hasLegacyCardBlob = normalized.includes("Ringkasan kartu:");
  if (!hasLegacyTags && !hasLegacyCardBlob) {
    return normalized;
  }

  const withoutCardBlob = hasLegacyCardBlob
    ? normalized.slice(0, normalized.indexOf("Ringkasan kartu:")).trim()
    : normalized;

  if (!hasLegacyTags) {
    return withoutCardBlob;
  }

  const tagMarkerIdx = withoutCardBlob.indexOf("Keahlian dan kategori:");
  const intro = withoutCardBlob.slice(0, tagMarkerIdx).trim();
  const rawTagSection = withoutCardBlob
    .slice(tagMarkerIdx + "Keahlian dan kategori:".length)
    .replace(/\.+$/, "")
    .trim();

  const seen = new Set<string>();
  const employment: string[] = [];
  const workMode: string[] = [];
  const experience: string[] = [];
  const education: string[] = [];
  const skills: string[] = [];

  for (const part of rawTagSection.split(",")) {
    const clean = part.replace(/\s+/g, " ").trim();
    if (!clean) {
      continue;
    }
    const lower = clean.toLowerCase();
    if (
      seen.has(lower) ||
      Object.hasOwn(LEGACY_GLINTS_NOISE_TAGS, lower) ||
      lower.startsWith("diperbarui") ||
      /^\+\d+$/.test(lower)
    ) {
      continue;
    }
    seen.add(lower);

    if (LEGACY_GLINTS_EMPLOYMENT_REGEX.test(lower)) {
      employment.push(clean);
    } else if (LEGACY_GLINTS_WORKMODE_REGEX.test(lower)) {
      workMode.push(clean);
    } else if (LEGACY_GLINTS_EXP_REGEX.test(lower)) {
      experience.push(clean);
    } else if (LEGACY_GLINTS_EDU_REGEX.test(lower)) {
      education.push(clean);
    } else {
      skills.push(clean);
    }
  }

  const lines: string[] = [];
  if (intro) {
    lines.push(intro);
  }
  if (employment.length > 0) {
    lines.push(`- Tipe Pekerjaan: ${employment.join(", ")}`);
  }
  if (workMode.length > 0) {
    lines.push(`- Sistem Kerja: ${workMode.join(", ")}`);
  }
  if (experience.length > 0) {
    lines.push(`- Pengalaman: ${experience.join(", ")}`);
  }
  if (education.length > 0) {
    lines.push(`- Pendidikan Minimal: ${education.join(", ")}`);
  }
  if (skills.length > 0) {
    lines.push(`- Keahlian & Kategori: ${skills.join(", ")}`);
  }
  lines.push("Informasi rincian tugas dan kualifikasi lengkap tersedia di halaman portal resmi.");

  return lines.join("\n");
}

export type JobDescriptionBlock =
  | { id: string; type: "paragraph"; text: string }
  | { id: string; type: "list"; items: Array<{ id: string; text: string }> };

const BULLET_LINE_PATTERN = /^(?:[-*•▪◦]|\d+[.)])\s+/;

export function parsePlainTextDescription(raw: string): JobDescriptionBlock[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (normalized.length === 0) {
    return [];
  }

  const lines = normalized.split("\n");
  const blocks: JobDescriptionBlock[] = [];
  let paragraphLines: string[] = [];
  let listItems: Array<{ id: string; text: string }> = [];
  let blockSeq = 0;

  function flushParagraph() {
    if (paragraphLines.length > 0) {
      blockSeq += 1;
      blocks.push({ id: `p-${blockSeq}`, type: "paragraph", text: paragraphLines.join(" ") });
      paragraphLines = [];
    }
  }

  function flushList() {
    if (listItems.length > 0) {
      blockSeq += 1;
      blocks.push({ id: `list-${blockSeq}`, type: "list", items: listItems });
      listItems = [];
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0) {
      flushParagraph();
      flushList();
      continue;
    }

    if (BULLET_LINE_PATTERN.test(line)) {
      flushParagraph();
      const cleaned = line.replace(BULLET_LINE_PATTERN, "").trim();
      if (cleaned.length > 0) {
        listItems.push({ id: `li-${blockSeq + 1}-${listItems.length + 1}`, text: cleaned });
      }
      continue;
    }

    flushList();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushList();
  return blocks;
}

const GENERIC_SUMMARY_HEADING_REGEX =
  /^(?:job\s+summary|role\s+summary|job\s+description|deskripsi\s+pekerjaan|ringkasan\s+(?:pekerjaan|peran)|about\s+(?:the\s+)?role)\s*:?$/i;

export function dedupeDescriptionBlocksWithSummary(
  blocks: readonly JobDescriptionBlock[],
  summaryDisplay: string,
): JobDescriptionBlock[] {
  const firstBlock = blocks[0];
  if (!firstBlock) {
    return [];
  }

  const summaryNorm = summaryDisplay.replace(/\s+/g, " ").trim().toLowerCase();
  if (summaryNorm.length < 20) {
    return [...blocks];
  }

  const summaryPrefix = summaryNorm.endsWith("...") ? summaryNorm.slice(0, -3).trim() : null;
  const matchesSummary = (candidate: string): boolean => {
    const norm = candidate.replace(/\s+/g, " ").trim().toLowerCase();
    if (norm.length < 20) {
      return false;
    }
    if (norm === summaryNorm || summaryNorm.includes(norm)) {
      return true;
    }
    if (summaryPrefix && summaryPrefix.length >= 20) {
      return norm.startsWith(summaryPrefix) || summaryPrefix.startsWith(norm);
    }
    return false;
  };

  let remaining = [...blocks];

  if (
    remaining.length > 2 &&
    remaining[0]?.type === "paragraph" &&
    GENERIC_SUMMARY_HEADING_REGEX.test(remaining[0].text.trim())
  ) {
    const second = remaining[1];
    const secondMatches =
      (second?.type === "paragraph" && matchesSummary(second.text)) ||
      (second?.type === "list" &&
        second.items[0] !== undefined &&
        matchesSummary(second.items[0].text));
    if (secondMatches) {
      remaining = remaining.slice(1);
    }
  }

  while (remaining.length > 0) {
    const head = remaining[0];
    if (!head) {
      break;
    }

    if (head.type === "paragraph") {
      if (remaining.length > 1 && matchesSummary(head.text)) {
        remaining = remaining.slice(1);
        continue;
      }
      break;
    }

    let stripCount = 0;
    for (const item of head.items) {
      if (matchesSummary(item.text)) {
        stripCount += 1;
      } else {
        break;
      }
    }

    if (stripCount === 0) {
      break;
    }

    if (stripCount < head.items.length) {
      remaining = [{ ...head, items: head.items.slice(stripCount) }, ...remaining.slice(1)];
      break;
    }

    if (remaining.length > 1) {
      remaining = remaining.slice(1);
      continue;
    }

    break;
  }

  return remaining;
}

const LOW_PRIORITY_HOME_TITLE_REGEX =
  /\b(?:cleaning\s+service|office\s+boy|office\s+girl|pramubakti|driver|supir|sopir|kurir|courier|satpam|security\s+guard|housekeeping|maid|field\s+collection|field\s+collector|penagihan\s+lapangan|debt\s+collector|tukang|kuli|juru\s+parkir|steward|dishwasher|pramusaji|waiter|waitress|room\s+boy|helper\s+gudang|barback|bartender|cook|chef|kasir|cashier|kepala\s+shift|call\s+center|community\s+officer|gold\s+officer|customer\s+service|greeter|crew\s+outlet|bcrew|fitness\s+consultant|sales\s+motoris|canvasser|sales\s+generalis|sales\s+mikro|sales\s+fmcg|sales\s+mala|sales\s+pla|sales\s+area|sales\s+supervisor|credit\s+marketing\s+officer|field\s+sales|direct\s+sales|telesales|telemarketing|bar\s+captain|spg|spb|promotor|tentor|guru\s+(?:bimbel|les|bahasa|mandarin|english|inggris|matematika)|chief\s+financial\s+officer|chief\s+executive\s+officer|chief\s+operating\s+officer|cfo|ceo|coo)\b/i;

function computeHomeCardRichnessScore<
  T extends {
    sourcePortal: string;
    requiredSkills?: readonly string[];
    salaryMin?: number | null;
    salaryMax?: number | null;
    salaryCurrency?: string;
    isFeatured?: boolean;
    experienceLevel?: string;
  },
>(job: T): number {
  let score = 0;
  if (job.requiredSkills && job.requiredSkills.length > 0) {
    score += Math.min(3, job.requiredSkills.length);
  }
  const hasValidSalary =
    (job.salaryMin !== null && job.salaryMin !== undefined) ||
    (job.salaryMax !== null && job.salaryMax !== undefined);
  const isUntrustedKalibrrPhp =
    job.sourcePortal.toLowerCase() === "kalibrr" &&
    (job.salaryCurrency ?? "IDR").toUpperCase() === "PHP";
  if (hasValidSalary && !isUntrustedKalibrrPhp) {
    score += 2;
  }
  if (job.isFeatured) {
    score += 1;
  }
  if (job.experienceLevel === "intern" || job.experienceLevel === "fresh_grad") {
    score += 2;
  } else if (job.experienceLevel === "junior") {
    score += 1;
  } else if (job.experienceLevel === "senior") {
    score -= 2;
  }
  return score;
}

export function selectDiverseHomeJobs<
  T extends {
    id: string;
    title: string;
    companyName: string;
    sourcePortal: string;
    categoryCluster: string;
    requiredSkills?: readonly string[];
    salaryMin?: number | null;
    salaryMax?: number | null;
    salaryCurrency?: string;
    isFeatured?: boolean;
    experienceLevel?: string;
  },
>(jobs: readonly T[], limit = 6): T[] {
  if (jobs.length <= limit) {
    return [...jobs];
  }

  const preferredPool = jobs.filter((job) => !LOW_PRIORITY_HOME_TITLE_REGEX.test(job.title));
  const entryPreferredPool = preferredPool.filter((job) => job.experienceLevel !== "senior");
  const candidates =
    entryPreferredPool.length >= limit
      ? entryPreferredPool
      : preferredPool.length >= limit
        ? preferredPool
        : [...jobs];

  const selected: T[] = [];
  const usedIds = new Set<string>();
  const usedCompanies = new Set<string>();
  const portalGroups = new Map<string, T[]>();

  for (const job of candidates) {
    const portalKey = job.sourcePortal.toLowerCase();
    const list = portalGroups.get(portalKey) ?? [];
    list.push(job);
    portalGroups.set(portalKey, list);
  }

  for (const [portalKey, list] of portalGroups.entries()) {
    portalGroups.set(
      portalKey,
      [...list].sort((a, b) => computeHomeCardRichnessScore(b) - computeHomeCardRichnessScore(a)),
    );
  }

  const portalKeys = Array.from(portalGroups.keys()).sort((a, b) => {
    const topA = portalGroups.get(a)?.[0];
    const topB = portalGroups.get(b)?.[0];
    return (
      (topB ? computeHomeCardRichnessScore(topB) : -99) -
      (topA ? computeHomeCardRichnessScore(topA) : -99)
    );
  });
  const usedClusters = new Set<string>();

  let madeProgress = true;
  while (selected.length < limit && madeProgress) {
    madeProgress = false;
    for (const portalKey of portalKeys) {
      if (selected.length >= limit) {
        break;
      }
      const group = portalGroups.get(portalKey) ?? [];
      const pick =
        group.find(
          (job) =>
            !usedIds.has(job.id) &&
            !usedCompanies.has(job.companyName.trim().toLowerCase()) &&
            !usedClusters.has(job.categoryCluster),
        ) ??
        group.find(
          (job) => !usedIds.has(job.id) && !usedCompanies.has(job.companyName.trim().toLowerCase()),
        );

      if (pick) {
        selected.push(pick);
        usedIds.add(pick.id);
        usedCompanies.add(pick.companyName.trim().toLowerCase());
        usedClusters.add(pick.categoryCluster);
        madeProgress = true;
      }
    }
  }

  if (selected.length < limit) {
    for (const job of jobs) {
      if (selected.length >= limit) {
        break;
      }
      if (!usedIds.has(job.id)) {
        selected.push(job);
        usedIds.add(job.id);
      }
    }
  }

  return selected;
}

export const JOB_STALE_UNSEEN_DAYS = 7 as const;
export const JOB_EXPIRING_SOON_DAYS = 7 as const;

export interface JobFreshnessInfo {
  isArchived: boolean;
  isExpired: boolean;
  daysSinceLastSeen: number;
  isStaleUnseen: boolean;
  daysUntilExpiry: number | null;
  isExpiringSoon: boolean;
  expiresDateLabel: string | null;
}

function toFiniteTimestampMs(value: Date | string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

export function formatIndonesianDateShort(value: Date | string | null | undefined): string | null {
  const ms = toFiniteTimestampMs(value);
  if (ms === null) {
    return null;
  }
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(ms));
}

export function getJobFreshnessInfo(
  input: {
    status: "active" | "archived";
    lastSeenAt: Date | string;
    expiresAt?: Date | string | null;
  },
  nowMs: number = Date.now(),
): JobFreshnessInfo {
  const isArchived = input.status === "archived";
  const lastSeenMs = toFiniteTimestampMs(input.lastSeenAt);
  const daysSinceLastSeen =
    lastSeenMs !== null ? Math.max(0, Math.floor((nowMs - lastSeenMs) / 86_400_000)) : 0;

  const expiresMs = toFiniteTimestampMs(input.expiresAt);
  const isExpired = expiresMs !== null && expiresMs <= nowMs;
  const daysUntilExpiry =
    expiresMs !== null && expiresMs > nowMs
      ? Math.max(1, Math.ceil((expiresMs - nowMs) / 86_400_000))
      : null;

  const isExpiringSoon =
    !isArchived &&
    !isExpired &&
    daysUntilExpiry !== null &&
    daysUntilExpiry <= JOB_EXPIRING_SOON_DAYS;
  const isStaleUnseen = !isArchived && !isExpired && daysSinceLastSeen >= JOB_STALE_UNSEEN_DAYS;

  return {
    isArchived,
    isExpired,
    daysSinceLastSeen,
    isStaleUnseen,
    daysUntilExpiry,
    isExpiringSoon,
    expiresDateLabel: formatIndonesianDateShort(input.expiresAt),
  };
}

export interface NormalizedJobPortalLink {
  portal: string;
  label: string;
  url: string;
  isPrimary: boolean;
  lastSeenAt?: string | null;
  postedAt?: string | null;
}

/**
 * Normalizes multi-portal apply links for a canonical job, keeping the primary portal first
 * and filtering every link through the provided URL sanitizer.
 */
export function getNormalizedJobPortalLinks(
  job: {
    sourcePortal: string;
    sourceUrl: string;
    portalLinks?: ReadonlyArray<{
      portal: string;
      url: string;
      lastSeenAt?: string | null;
      postedAt?: string | null;
    }>;
  },
  sanitizeUrl: (rawUrl: string | null | undefined) => string | null,
): NormalizedJobPortalLink[] {
  const primaryPortal = job.sourcePortal.trim().toLowerCase();
  const seenPortals = new Set<string>();
  const collected: NormalizedJobPortalLink[] = [];

  const pushEntry = (entry: {
    portal: string;
    url: string;
    lastSeenAt?: string | null;
    postedAt?: string | null;
  }) => {
    const portal = entry.portal.trim().toLowerCase();
    if (!portal || seenPortals.has(portal)) {
      return;
    }
    const safeUrl = sanitizeUrl(entry.url);
    if (!safeUrl) {
      return;
    }
    seenPortals.add(portal);
    collected.push({
      portal,
      label: getPortalDisplayLabel(portal),
      url: safeUrl,
      isPrimary: portal === primaryPortal,
      lastSeenAt: entry.lastSeenAt ?? null,
      postedAt: entry.postedAt ?? null,
    });
  };

  if (Array.isArray(job.portalLinks)) {
    for (const item of job.portalLinks) {
      if (item && typeof item.portal === "string" && typeof item.url === "string") {
        pushEntry(item);
      }
    }
  }

  pushEntry({
    portal: job.sourcePortal,
    url: job.sourceUrl,
  });

  collected.sort((a, b) => {
    if (a.isPrimary && !b.isPrimary) return -1;
    if (!a.isPrimary && b.isPrimary) return 1;
    return 0;
  });

  return collected;
}
