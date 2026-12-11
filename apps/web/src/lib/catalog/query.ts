import type {
  CatalogFacetsDto,
  CatalogSortOption,
  CategoryCluster,
  EmploymentType,
  ExperienceLevel,
  ListActiveJobsInput,
  ListActiveJobsResult,
  PublicPortalStatusSummaryDto,
  WorkMode,
} from "@lamarin/db";
import { getCatalogFacets, getPublicPortalStatusSummary, listActiveJobs } from "@lamarin/db";
import { unstable_cache } from "next/cache";
import { z } from "zod";
import {
  CATEGORY_CLUSTERS,
  CLUSTER_META,
  DEFAULT_CATALOG_PAGE_SIZE,
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVEL_SHORT_LABELS,
  EXPERIENCE_LEVELS,
  formatRelativeAgeId,
  formatSalaryRangeText,
  getVisibleSortGroups,
  MAX_CATALOG_ROLE_LENGTH,
  MAX_CATALOG_ROLES,
  normalizeCatalogRoles,
  PORTAL_KEYS,
  PORTAL_LABELS,
  POSTED_WITHIN_OPTIONS,
  SORT_LABELS,
  SORT_OPTION_GROUPS,
  SORT_OPTIONS,
  WORK_MODE_LABELS,
  WORK_MODES,
} from "./format";

export {
  CATEGORY_CLUSTERS,
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVEL_SHORT_LABELS,
  EXPERIENCE_LEVELS,
  formatRelativeAgeId,
  formatSalaryRangeText,
  getVisibleSortGroups,
  PORTAL_KEYS,
  PORTAL_LABELS,
  POSTED_WITHIN_OPTIONS,
  SORT_LABELS,
  SORT_OPTION_GROUPS,
  SORT_OPTIONS,
  WORK_MODE_LABELS,
  WORK_MODES,
};

const clusterParamSchema = z.enum(["all", ...CATEGORY_CLUSTERS]);
const employmentTypeSchema = z.enum(EMPLOYMENT_TYPES);
const experienceLevelSchema = z.enum(EXPERIENCE_LEVELS);
const workModeSchema = z.enum(WORK_MODES);
const portalKeySchema = z.enum(PORTAL_KEYS);
const sortSchema = z.enum(SORT_OPTIONS);

export interface ParsedCatalogQuery {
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
  cursor: string | null;
  limit: number;
}

export class InvalidCatalogQueryError extends Error {
  readonly details: Record<string, unknown>;

  constructor(message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "InvalidCatalogQueryError";
    this.details = details;
  }
}

function splitMultiValues(params: URLSearchParams, keys: readonly string[]): string[] {
  const result: string[] = [];
  for (const key of keys) {
    for (const rawVal of params.getAll(key)) {
      for (const token of rawVal.split(",")) {
        const trimmed = token.trim().toLowerCase();
        if (trimmed.length > 0 && !result.includes(trimmed)) {
          result.push(trimmed);
        }
      }
    }
  }
  return result;
}

function splitMultiRoleValues(params: URLSearchParams, keys: readonly string[]): string[] {
  const result: string[] = [];
  const seenLower = new Set<string>();
  for (const key of keys) {
    for (const rawVal of params.getAll(key)) {
      for (const token of rawVal.split(",")) {
        const trimmed = token.trim().replace(/\s+/g, " ");
        const lower = trimmed.toLowerCase();
        if (trimmed.length > 0 && !seenLower.has(lower)) {
          seenLower.add(lower);
          result.push(trimmed);
        }
      }
    }
  }
  return result;
}

const ALLOWED_JOB_QUERY_PARAMS: Readonly<Record<string, true>> = {
  q: true,
  role: true,
  roles: true,
  cluster: true,
  type: true,
  types: true,
  level: true,
  levels: true,
  mode: true,
  modes: true,
  source: true,
  sources: true,
  city: true,
  featured: true,
  has_salary: true,
  posted_days: true,
  sort: true,
  cursor: true,
  limit: true,
};

export function parseCatalogSearchParams(
  params: URLSearchParams,
  options: { strict?: boolean } = {},
): ParsedCatalogQuery {
  if (options.strict) {
    for (const key of params.keys()) {
      if (!Object.hasOwn(ALLOWED_JOB_QUERY_PARAMS, key)) {
        throw new InvalidCatalogQueryError(`Parameter query "${key}" tidak dikenali.`, {
          unknownParam: key,
        });
      }
    }
  }

  const rawQ = (params.get("q") ?? "").trim();
  if (rawQ.length > 120) {
    throw new InvalidCatalogQueryError("Kata kunci pencarian maksimal 120 karakter.", {
      field: "q",
    });
  }

  const rawRoles = splitMultiRoleValues(params, ["role", "roles"]);
  if (options.strict) {
    if (rawRoles.length > MAX_CATALOG_ROLES) {
      throw new InvalidCatalogQueryError(`Maksimal ${MAX_CATALOG_ROLES} filter posisi sekaligus.`, {
        field: "roles",
      });
    }
    for (const role of rawRoles) {
      if (role.length > MAX_CATALOG_ROLE_LENGTH) {
        throw new InvalidCatalogQueryError(
          `Nama posisi maksimal ${MAX_CATALOG_ROLE_LENGTH} karakter.`,
          { field: "roles" },
        );
      }
    }
  }
  const roles = normalizeCatalogRoles(rawRoles);

  const rawCluster = (params.get("cluster") ?? "all").trim().toLowerCase();
  const parsedCluster = clusterParamSchema.safeParse(rawCluster || "all");
  if (!parsedCluster.success) {
    if (options.strict) {
      throw new InvalidCatalogQueryError("Bidang karier tidak valid.", {
        field: "cluster",
      });
    }
  }
  const cluster = parsedCluster.success ? parsedCluster.data : "all";

  const rawTypes = splitMultiValues(params, ["type", "types"]);
  const employmentTypes: EmploymentType[] = [];
  for (const token of rawTypes) {
    const parsed = employmentTypeSchema.safeParse(token);
    if (!parsed.success) {
      if (options.strict) {
        throw new InvalidCatalogQueryError(`Tipe pekerjaan "${token}" tidak valid.`, {
          field: "type",
        });
      }
      continue;
    }
    employmentTypes.push(parsed.data);
  }

  const rawLevels = splitMultiValues(params, ["level", "levels"]);
  const experienceLevels: ExperienceLevel[] = [];
  for (const token of rawLevels) {
    const parsed = experienceLevelSchema.safeParse(token);
    if (!parsed.success) {
      if (options.strict) {
        throw new InvalidCatalogQueryError(`Level pengalaman "${token}" tidak valid.`, {
          field: "level",
        });
      }
      continue;
    }
    experienceLevels.push(parsed.data);
  }

  const rawModes = splitMultiValues(params, ["mode", "modes"]);
  const workModes: WorkMode[] = [];
  for (const token of rawModes) {
    const parsed = workModeSchema.safeParse(token);
    if (!parsed.success) {
      if (options.strict) {
        throw new InvalidCatalogQueryError(`Sistem kerja "${token}" tidak valid.`, {
          field: "mode",
        });
      }
      continue;
    }
    workModes.push(parsed.data);
  }

  const rawSources = splitMultiValues(params, ["source", "sources"]);
  const sourcePortals: string[] = [];
  for (const token of rawSources) {
    const parsed = portalKeySchema.safeParse(token);
    if (!parsed.success) {
      if (options.strict) {
        throw new InvalidCatalogQueryError(`Portal sumber "${token}" tidak valid.`, {
          field: "source",
        });
      }
      continue;
    }
    sourcePortals.push(parsed.data);
  }

  const rawCity = (params.get("city") ?? "").trim();
  if (rawCity.length > 80) {
    throw new InvalidCatalogQueryError("Nama kota maksimal 80 karakter.", {
      field: "city",
    });
  }

  const rawFeatured = (params.get("featured") ?? "").trim().toLowerCase();
  const featuredOnly = rawFeatured === "true" || rawFeatured === "1";

  const rawHasSalary = (params.get("has_salary") ?? "").trim().toLowerCase();
  const hasSalaryOnly = rawHasSalary === "true" || rawHasSalary === "1";

  let postedWithinDays: 7 | 30 | null = null;
  const rawPostedDays = (params.get("posted_days") ?? "").trim();
  if (rawPostedDays.length > 0) {
    if (rawPostedDays === "7") {
      postedWithinDays = 7;
    } else if (rawPostedDays === "30") {
      postedWithinDays = 30;
    } else if (options.strict) {
      throw new InvalidCatalogQueryError("Rentang waktu tayang harus 7 atau 30 hari.", {
        field: "posted_days",
      });
    }
  }

  const rawSort = (params.get("sort") ?? "featured_recent").trim().toLowerCase();
  const parsedSort = sortSchema.safeParse(rawSort || "featured_recent");
  if (!parsedSort.success && options.strict) {
    throw new InvalidCatalogQueryError("Urutan tidak valid.", {
      field: "sort",
    });
  }
  const sort: CatalogSortOption = parsedSort.success ? parsedSort.data : "featured_recent";

  const rawCursor = params.get("cursor")?.trim() || null;

  let limit: number = DEFAULT_CATALOG_PAGE_SIZE;
  const rawLimit = params.get("limit")?.trim();
  if (rawLimit) {
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 40) {
      if (options.strict) {
        throw new InvalidCatalogQueryError("Parameter limit harus bilangan bulat 1 hingga 40.", {
          field: "limit",
        });
      }
    } else {
      limit = parsedLimit;
    }
  }

  return {
    q: rawQ,
    roles,
    cluster,
    employmentTypes,
    experienceLevels,
    workModes,
    sourcePortals,
    city: rawCity,
    featuredOnly,
    hasSalaryOnly,
    postedWithinDays,
    sort,
    cursor: rawCursor,
    limit,
  };
}

export function searchParamsRecordToUrlParams(
  record: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string") {
      urlParams.append(key, value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        urlParams.append(key, item);
      }
    }
  }
  return urlParams;
}

const EXPLICIT_CATALOG_FILTER_KEYS = [
  "q",
  "role",
  "roles",
  "cluster",
  "type",
  "types",
  "level",
  "levels",
  "mode",
  "modes",
  "source",
  "sources",
  "city",
  "featured",
  "has_salary",
  "posted_days",
] as const;

export function hasExplicitCatalogFilterParams(params: URLSearchParams): boolean {
  return EXPLICIT_CATALOG_FILTER_KEYS.some((key) =>
    params.getAll(key).some((value) => value.trim().length > 0),
  );
}

export const getCachedCatalogFacets: () => Promise<CatalogFacetsDto> = unstable_cache(
  async () => getCatalogFacets(),
  ["lamarin-catalog-facets-v2"],
  {
    tags: ["jobs-catalog"],
    revalidate: 300,
  },
);

export const getCachedPortalStatus: () => Promise<PublicPortalStatusSummaryDto> = unstable_cache(
  async () => getPublicPortalStatusSummary(),
  ["lamarin-portal-status-public-v3"],
  {
    tags: ["portal-status"],
    revalidate: 300,
  },
);

export const getCachedHomePreviewJobs: () => Promise<ListActiveJobsResult> = unstable_cache(
  async () =>
    listActiveJobs({
      limit: 24,
      sort: "featured_recent",
      diversifyCompanies: true,
    }),
  ["lamarin-home-preview-jobs-v1"],
  {
    tags: ["jobs-catalog"],
    revalidate: 60,
  },
);

const getCachedPublicCatalogJobsInner = unstable_cache(
  async (serializedInput: string) => {
    const parsed = JSON.parse(serializedInput) as ListActiveJobsInput;
    return listActiveJobs(parsed);
  },
  ["lamarin-public-catalog-jobs-v1"],
  {
    tags: ["jobs-catalog"],
    revalidate: 30,
  },
);

export async function getCachedPublicCatalogJobs(
  input: ListActiveJobsInput,
): Promise<ListActiveJobsResult> {
  try {
    return await getCachedPublicCatalogJobsInner(JSON.stringify(input));
  } catch (err) {
    if (err instanceof Error && err.message.includes("incrementalCache")) {
      return listActiveJobs(input);
    }
    throw err;
  }
}
