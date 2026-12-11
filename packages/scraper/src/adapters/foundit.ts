import { z } from "zod";
import { isForeignLocationJob, isOutOfScopeJobListing } from "../normalizer/classifier";
import { PORTAL_HOST_ALLOWLIST, politeFetch, redactScraperErrorMessage } from "../polite-http";
import type {
  AdapterFetchOptions,
  AdapterFetchResult,
  JobScraperAdapter,
  RawScrapedJob,
} from "../types";
import {
  clampAdapterLimit,
  firstFiniteNumber,
  firstIdString,
  firstNonEmpty,
  MAX_PER_COMPANY_PER_PORTAL,
  normalizeSkillEntries,
  trimTrailingChar,
} from "./shared";

const FOUNDIT_HEADERS: Readonly<Record<string, string>> = {
  Accept: "application/json, text/plain, */*",
  Referer: "https://www.foundit.id/",
};

const FOUNDIT_FOREIGN_TITLE_OR_PATH_REGEX =
  /\b(?:bangkok\s+based|faria\s+lima|remote[-,\s]+india|malaysia|singapore|philippines|manila|vietnam|thailand|bangkok|australia|sydney|melbourne|united\s+states|united\s+kingdom|bengaluru|bangalore|mumbai|chennai|hyderabad|pune|delhi|noida|gurgaon|india)\b/i;

const FOUNDIT_WHITE_COLLAR_QUERIES = [
  "intern",
  "internship",
  "magang",
  "fresh graduate",
  "junior",
  "management trainee",
  "software",
  "developer",
  "frontend",
  "backend",
  "fullstack",
  "mobile",
  "qa",
  "devops",
  "engineer",
  "data",
  "analyst",
  "design",
  "ui ux",
  "product",
  "digital marketing",
  "social media",
  "content",
  "finance",
  "accounting",
  "tax",
  "audit",
  "operations",
  "business development",
  "sales",
  "admin",
  "hr",
  "jakarta",
  "bandung",
  "surabaya",
  "yogyakarta",
  "bali",
  "medan",
  "tangerang",
  "bekasi",
  "remote",
] as const;

const founditBoolOrNumberSchema = z.union([z.boolean(), z.number()]).optional().nullable();

const founditLocationObjectSchema = z
  .object({
    city: z.string().optional().nullable(),
    state: z.string().optional().nullable(),
    country: z.string().optional().nullable(),
    name: z.string().optional().nullable(),
  })
  .passthrough();

const founditSkillSchema = z.union([
  z.string(),
  z
    .object({
      text: z.string().optional().nullable(),
      name: z.string().optional().nullable(),
      label: z.string().optional().nullable(),
      value: z.string().optional().nullable(),
    })
    .passthrough(),
]);

const founditSalaryObjectSchema = z
  .object({
    currency: z.string().optional().nullable(),
    absoluteValue: z.union([z.number(), z.string()]).optional().nullable(),
    absoluteMonthlyValue: z.union([z.number(), z.string()]).optional().nullable(),
  })
  .passthrough();

const founditCompanySchema = z
  .object({
    name: z.string().optional().nullable(),
    logoUrl: z.string().optional().nullable(),
  })
  .passthrough();

const founditSearchItemSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional().nullable(),
    jobId: z.union([z.string(), z.number()]).optional().nullable(),
    title: z.string().optional().nullable(),
    companyName: z.string().optional().nullable(),
    companyLogoUrl: z.string().optional().nullable(),
    companyLogo: z.string().optional().nullable(),
    locations: z
      .union([z.string(), z.array(z.union([z.string(), founditLocationObjectSchema]))])
      .optional()
      .nullable(),
    industries: z.array(z.string()).optional().nullable(),
    functions: z.array(z.string()).optional().nullable(),
    jobTypes: z.array(z.string()).optional().nullable(),
    employmentTypes: z.array(z.string()).optional().nullable(),
    skills: z
      .union([z.string(), z.array(founditSkillSchema)])
      .optional()
      .nullable(),
    minimumSalary: founditSalaryObjectSchema.optional().nullable(),
    maximumSalary: founditSalaryObjectSchema.optional().nullable(),
    minimumSalaryIDRMonthlyFilter: z.union([z.number(), z.string()]).optional().nullable(),
    maximumSalaryIDRMonthlyFilter: z.union([z.number(), z.string()]).optional().nullable(),
    minimumSalaryFilter: z.union([z.number(), z.string()]).optional().nullable(),
    maximumSalaryFilter: z.union([z.number(), z.string()]).optional().nullable(),
    currencyCode: z.string().optional().nullable(),
    hideSalary: founditBoolOrNumberSchema,
    jobSalaryConfidential: founditBoolOrNumberSchema,
    freshness: z.union([z.number(), z.string()]).optional().nullable(),
    createdAt: z.union([z.number(), z.string()]).optional().nullable(),
    updatedAt: z.union([z.number(), z.string()]).optional().nullable(),
    closedAt: z.union([z.number(), z.string()]).optional().nullable(),
    aorExpiryDate: z.union([z.number(), z.string()]).optional().nullable(),
    activeJob: founditBoolOrNumberSchema,
    isJobActive: founditBoolOrNumberSchema,
    isTestJob: founditBoolOrNumberSchema,
    seoJdUrl: z.string().optional().nullable(),
    jdUrl: z.string().optional().nullable(),
    redirectUrl: z.string().optional().nullable(),
  })
  .passthrough();

const founditDetailSchema = founditSearchItemSchema
  .extend({
    description: z.string().optional().nullable(),
    itSkills: z.array(founditSkillSchema).optional().nullable(),
    company: founditCompanySchema.optional().nullable(),
  })
  .passthrough();

const founditSearchEnvelopeSchema = z
  .object({
    jobSearchResponse: z
      .object({
        data: z.array(z.unknown()).optional(),
        meta: z
          .object({
            paging: z
              .object({
                total: z.number().optional().nullable(),
              })
              .passthrough()
              .optional()
              .nullable(),
          })
          .passthrough()
          .optional()
          .nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
  })
  .passthrough();

const founditDetailEnvelopeSchema = z
  .object({
    jobDetailResponse: z.unknown().optional().nullable(),
  })
  .passthrough();

type FounditSearchItem = z.infer<typeof founditSearchItemSchema>;
type FounditDetailItem = z.infer<typeof founditDetailSchema>;

function parseFounditTimestamp(
  val: string | number | null | undefined,
  allowFuture: boolean,
): Date | null {
  if (val === null || val === undefined) {
    return null;
  }

  let ms: number | null = null;
  if (typeof val === "number" && Number.isFinite(val) && val > 0) {
    ms = val > 1_000_000_000_000 ? val : val * 1000;
  } else if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) {
      return null;
    }
    if (/^\d+$/.test(trimmed)) {
      const numeric = Number(trimmed);
      if (Number.isFinite(numeric) && numeric > 0) {
        ms = numeric > 1_000_000_000_000 ? numeric : numeric * 1000;
      }
    } else if (!/\bago\b/i.test(trimmed)) {
      const parsed = Date.parse(trimmed);
      if (!Number.isNaN(parsed)) {
        ms = parsed;
      }
    }
  }

  if (ms === null || !Number.isFinite(ms) || ms < Date.UTC(2020, 0, 1)) {
    return null;
  }
  const nowMs = Date.now();
  if (!allowFuture && ms > nowMs + 48 * 60 * 60 * 1000) {
    return new Date(nowMs);
  }
  if (allowFuture && ms > nowMs + 365 * 24 * 60 * 60 * 1000) {
    return null;
  }
  return new Date(ms);
}

function isFlagTrue(val: boolean | number | null | undefined): boolean {
  return val === true || val === 1;
}

function isFlagFalse(val: boolean | number | null | undefined): boolean {
  return val === false || val === 0;
}

function normalizeFounditLocations(raw: FounditSearchItem["locations"]): string | null {
  if (typeof raw === "string") {
    const trimmed = raw.replace(/\s+/g, " ").trim();
    return trimmed || null;
  }
  if (Array.isArray(raw)) {
    const parts: string[] = [];
    for (const item of raw) {
      if (typeof item === "string") {
        const cleaned = item.replace(/\s+/g, " ").trim();
        if (cleaned) parts.push(cleaned);
      } else if (item && typeof item === "object") {
        const entry = [item.city, item.state, item.country, item.name]
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .map((v) => v.replace(/\s+/g, " ").trim());
        parts.push(...entry);
      }
    }
    const joined = [...new Set(parts)].join(", ");
    return joined || null;
  }
  return null;
}

function isFounditForeignJob(
  title: string,
  locationRaw: string | null,
  redirectUrl?: string | null,
): boolean {
  if (isForeignLocationJob({ sourcePortal: "foundit", locationRaw })) {
    return true;
  }
  if (FOUNDIT_FOREIGN_TITLE_OR_PATH_REGEX.test(title) && !/\bindonesia\b/i.test(title)) {
    return true;
  }
  if (
    redirectUrl &&
    /\/(?:remote-india|india|malaysia|singapore|philippines|bangkok)\//i.test(redirectUrl)
  ) {
    return true;
  }
  return false;
}

function buildCanonicalFounditUrl(item: FounditSearchItem, externalId: string): string {
  const pathCandidate = firstNonEmpty(item.seoJdUrl, item.jdUrl);
  if (pathCandidate) {
    try {
      const parsed = new URL(pathCandidate, "https://www.foundit.id");
      if (parsed.hostname === "www.foundit.id" || parsed.hostname === "foundit.id") {
        parsed.protocol = "https:";
        parsed.hostname = "www.foundit.id";
        parsed.search = "";
        parsed.hash = "";
        parsed.pathname = trimTrailingChar(parsed.pathname, "/") || `/job/${externalId}`;
        return parsed.toString();
      }
    } catch {
      // Fallback below
    }
  }
  return `https://www.foundit.id/job/${encodeURIComponent(externalId)}`;
}

function extractFounditSkills(item: FounditSearchItem | FounditDetailItem): string[] {
  const collected: string[] = [];
  if ("itSkills" in item && Array.isArray(item.itSkills)) {
    for (const skill of item.itSkills) {
      if (typeof skill === "string") {
        if (skill.trim()) collected.push(skill.trim());
      } else {
        const label = firstNonEmpty(skill.text, skill.name, skill.label, skill.value);
        if (label) collected.push(label);
      }
    }
  }

  if (Array.isArray(item.skills)) {
    for (const skill of item.skills) {
      if (typeof skill === "string") {
        if (skill.trim()) collected.push(skill.trim());
      } else {
        const label = firstNonEmpty(skill.text, skill.name, skill.label, skill.value);
        if (label) collected.push(label);
      }
    }
  } else if (typeof item.skills === "string" && item.skills.includes(",")) {
    collected.push(...normalizeSkillEntries(item.skills.split(",")));
  }

  return [...new Set(collected)].slice(0, 20);
}

function extractFounditSalary(item: FounditSearchItem | FounditDetailItem): {
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
} {
  if (isFlagTrue(item.hideSalary) || isFlagTrue(item.jobSalaryConfidential)) {
    return { salaryMin: null, salaryMax: null, salaryCurrency: null };
  }

  const idrMonthlyMin = firstFiniteNumber(item.minimumSalaryIDRMonthlyFilter);
  const idrMonthlyMax = firstFiniteNumber(item.maximumSalaryIDRMonthlyFilter);
  if ((idrMonthlyMin && idrMonthlyMin >= 100_000) || (idrMonthlyMax && idrMonthlyMax >= 100_000)) {
    return {
      salaryMin: idrMonthlyMin && idrMonthlyMin >= 100_000 ? Math.round(idrMonthlyMin) : null,
      salaryMax: idrMonthlyMax && idrMonthlyMax >= 100_000 ? Math.round(idrMonthlyMax) : null,
      salaryCurrency: "IDR",
    };
  }

  const minObjCurrency = item.minimumSalary?.currency?.toUpperCase() ?? null;
  const maxObjCurrency = item.maximumSalary?.currency?.toUpperCase() ?? null;
  const minMonthly = firstFiniteNumber(item.minimumSalary?.absoluteMonthlyValue);
  const maxMonthly = firstFiniteNumber(item.maximumSalary?.absoluteMonthlyValue);
  const currency = minObjCurrency ?? maxObjCurrency ?? item.currencyCode?.toUpperCase() ?? null;

  if (
    currency === "IDR" &&
    ((minMonthly && minMonthly >= 100_000) || (maxMonthly && maxMonthly >= 100_000))
  ) {
    return {
      salaryMin: minMonthly && minMonthly >= 100_000 ? Math.round(minMonthly) : null,
      salaryMax: maxMonthly && maxMonthly >= 100_000 ? Math.round(maxMonthly) : null,
      salaryCurrency: "IDR",
    };
  }

  return { salaryMin: null, salaryMax: null, salaryCurrency: null };
}

function buildFounditFallbackDescription(
  item: FounditSearchItem,
  companyName: string,
  locationRaw: string | null,
  skills: readonly string[],
): string {
  const parts = [
    `${item.title?.trim() ?? "Lowongan"} di ${companyName}.`,
    locationRaw ? `Lokasi: ${locationRaw}.` : null,
    item.functions && item.functions.length > 0
      ? `Fungsi: ${item.functions.filter(Boolean).join(", ")}.`
      : null,
    item.industries && item.industries.length > 0
      ? `Industri: ${item.industries.filter(Boolean).join(", ")}.`
      : null,
    skills.length > 0 ? `Keahlian terkait: ${skills.join(", ")}.` : null,
  ].filter(Boolean);
  return parts.join("\n");
}

function mapFounditToRawJob(
  searchItem: FounditSearchItem,
  detailItem: FounditDetailItem | null,
): RawScrapedJob | null {
  const merged = detailItem ?? searchItem;
  const externalId = firstIdString(merged.jobId, merged.id, searchItem.jobId, searchItem.id);
  const title = firstNonEmpty(merged.title, searchItem.title);
  if (!externalId || !title) {
    return null;
  }

  const companyName =
    firstNonEmpty(detailItem?.company?.name, merged.companyName, searchItem.companyName) ??
    "Perusahaan di Foundit";
  const locationRaw =
    normalizeFounditLocations(merged.locations) ??
    normalizeFounditLocations(searchItem.locations) ??
    "Indonesia";

  const categoryHint =
    [
      ...(merged.functions ?? searchItem.functions ?? []),
      ...(merged.industries ?? searchItem.industries ?? []),
    ]
      .filter((entry) => Boolean(entry) && !/\d{2}\/\d{2}\/\d{4}/.test(entry))
      .join(" ") || null;

  if (
    isFounditForeignJob(title, locationRaw, merged.redirectUrl ?? searchItem.redirectUrl) ||
    isOutOfScopeJobListing({ title, categoryHint })
  ) {
    return null;
  }

  const skills = extractFounditSkills(merged);
  const { salaryMin, salaryMax, salaryCurrency } = extractFounditSalary(merged);

  const employmentTypeHint =
    [
      ...(merged.employmentTypes ?? searchItem.employmentTypes ?? []),
      ...(merged.jobTypes ?? searchItem.jobTypes ?? []),
    ]
      .filter(Boolean)
      .join(" ") || null;

  const descriptionRaw =
    firstNonEmpty(detailItem?.description) ??
    buildFounditFallbackDescription(searchItem, companyName, locationRaw, skills);

  const postedAt =
    parseFounditTimestamp(detailItem?.freshness, false) ??
    parseFounditTimestamp(searchItem.freshness, false) ??
    parseFounditTimestamp(detailItem?.updatedAt, false) ??
    parseFounditTimestamp(searchItem.updatedAt, false);

  const expiresAt =
    parseFounditTimestamp(detailItem?.closedAt, true) ??
    parseFounditTimestamp(searchItem.closedAt, true) ??
    parseFounditTimestamp(detailItem?.aorExpiryDate, true);

  return {
    sourcePortal: "foundit",
    externalId,
    sourceUrl: buildCanonicalFounditUrl(searchItem, externalId),
    title,
    companyName,
    companyLogoUrl: firstNonEmpty(
      detailItem?.company?.logoUrl,
      merged.companyLogoUrl,
      searchItem.companyLogoUrl,
      searchItem.companyLogo,
    ),
    locationRaw,
    descriptionRaw,
    rawSkills: skills,
    employmentTypeHint,
    categoryHint,
    salaryMin,
    salaryMax,
    salaryCurrency,
    postedAt,
    expiresAt,
  };
}

export const founditAdapter: JobScraperAdapter = {
  portal: "foundit",
  displayName: "Foundit",
  allowedHosts: PORTAL_HOST_ALLOWLIST.foundit,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const maxCandidates = Math.min(limit, 1500);
    const warnings: string[] = [];

    const searchEndpoints: string[] = [];
    if (limit <= 20) {
      searchEndpoints.push(
        "https://www.foundit.id/middleware/jobsearch?start=0&limit=25&countries=Indonesia&sort=1&query=software",
        "https://www.foundit.id/middleware/jobsearch?start=0&limit=25&countries=Indonesia&sort=1",
      );
    } else {
      for (const query of FOUNDIT_WHITE_COLLAR_QUERIES) {
        searchEndpoints.push(
          `https://www.foundit.id/middleware/jobsearch?start=0&limit=25&countries=Indonesia&sort=1&query=${encodeURIComponent(query)}`,
        );
        if (limit > 200) {
          searchEndpoints.push(
            `https://www.foundit.id/middleware/jobsearch?start=25&limit=25&countries=Indonesia&sort=1&query=${encodeURIComponent(query)}`,
          );
        }
        if (limit > 800) {
          searchEndpoints.push(
            `https://www.foundit.id/middleware/jobsearch?start=50&limit=25&countries=Indonesia&sort=1&query=${encodeURIComponent(query)}`,
          );
        }
      }
      const generalPages = limit > 600 ? 12 : limit > 250 ? 6 : 3;
      for (let page = 0; page < generalPages; page += 1) {
        searchEndpoints.push(
          `https://www.foundit.id/middleware/jobsearch?start=${page * 25}&limit=25&countries=Indonesia&sort=1`,
        );
      }
    }

    const candidates: FounditSearchItem[] = [];
    const seenIds = new Set<string>();
    const companyCounts = new Map<string, number>();
    let sawAnyOk = false;
    let lastErrorStatus: string | null = null;
    let consecutiveErrors = 0;

    try {
      for (const endpoint of searchEndpoints) {
        if (candidates.length >= maxCandidates) {
          break;
        }

        const response = await politeFetch(endpoint, {
          allowedHosts: this.allowedHosts,
          timeoutMs: options.timeoutMs,
          delayMs: options.requestDelayMs ?? ([450, 850] as const),
          userAgent: options.userAgent,
          headers: FOUNDIT_HEADERS,
          fetchImpl: options.fetchImpl,
          dnsLookup: options.dnsLookup,
          logger: options.logger,
        });

        if (!response.ok) {
          lastErrorStatus = `HTTP ${response.status}`;
          warnings.push(`Foundit returned HTTP ${response.status}`);
          consecutiveErrors += 1;
          if (
            response.status === 403 ||
            response.status === 429 ||
            response.status === 503 ||
            consecutiveErrors >= 3
          ) {
            break;
          }
          continue;
        }

        sawAnyOk = true;
        consecutiveErrors = 0;
        const json: unknown = await response.json();
        const envelope = founditSearchEnvelopeSchema.safeParse(json);
        const rawList = envelope.success ? (envelope.data.jobSearchResponse?.data ?? []) : [];

        for (const rawItem of rawList) {
          if (candidates.length >= maxCandidates) {
            break;
          }
          const parsed = founditSearchItemSchema.safeParse(rawItem);
          if (!parsed.success) {
            continue;
          }
          const item = parsed.data;
          if (
            isFlagTrue(item.isTestJob) ||
            isFlagFalse(item.activeJob) ||
            isFlagFalse(item.isJobActive)
          ) {
            continue;
          }
          const externalId = firstIdString(item.jobId, item.id);
          const title = firstNonEmpty(item.title);
          if (!externalId || !title || seenIds.has(externalId)) {
            continue;
          }

          const locationRaw = normalizeFounditLocations(item.locations) ?? "Indonesia";
          const categoryHint = (item.functions ?? []).filter(Boolean).join(" ") || null;
          if (
            isFounditForeignJob(title, locationRaw, item.redirectUrl) ||
            isOutOfScopeJobListing({ title, categoryHint })
          ) {
            continue;
          }

          const companyKey = (firstNonEmpty(item.companyName) ?? "unknown").toLowerCase();
          const currentCount = companyCounts.get(companyKey) ?? 0;
          if (currentCount >= MAX_PER_COMPANY_PER_PORTAL) {
            continue;
          }

          seenIds.add(externalId);
          companyCounts.set(companyKey, currentCount + 1);
          candidates.push(item);
        }
      }

      if (!sawAnyOk && candidates.length === 0) {
        return {
          jobs: [],
          warnings,
          status: "failed",
          errorSummary: lastErrorStatus
            ? `Foundit failed (${lastErrorStatus})`
            : "Foundit failed to respond",
        };
      }

      const jobs: RawScrapedJob[] = [];
      let detailFailCount = 0;
      for (const candidate of candidates) {
        if (jobs.length >= limit) {
          break;
        }
        const externalId = firstIdString(candidate.jobId, candidate.id);
        if (!externalId) {
          continue;
        }

        let detailItem: FounditDetailItem | null = null;
        if (detailFailCount < 5) {
          try {
            const detailUrl = `https://www.foundit.id/middleware/jobdetail/${encodeURIComponent(externalId)}`;
            const detailRes = await politeFetch(detailUrl, {
              allowedHosts: this.allowedHosts,
              timeoutMs: options.timeoutMs,
              delayMs: options.requestDelayMs ?? ([180, 380] as const),
              userAgent: options.userAgent,
              headers: FOUNDIT_HEADERS,
              fetchImpl: options.fetchImpl,
              dnsLookup: options.dnsLookup,
              logger: options.logger,
            });
            if (detailRes.ok) {
              const detailJson: unknown = await detailRes.json();
              const detailEnv = founditDetailEnvelopeSchema.safeParse(detailJson);
              if (detailEnv.success && detailEnv.data.jobDetailResponse) {
                const parsedDetail = founditDetailSchema.safeParse(
                  detailEnv.data.jobDetailResponse,
                );
                if (parsedDetail.success) {
                  detailItem = parsedDetail.data;
                  detailFailCount = 0;
                }
              }
            } else {
              detailFailCount += 1;
            }
          } catch {
            detailFailCount += 1;
          }
        }

        const mapped = mapFounditToRawJob(candidate, detailItem);
        if (mapped) {
          jobs.push(mapped);
        }
      }

      if (detailFailCount > 0) {
        warnings.push(`Foundit detail enrichment skipped/failed for ${detailFailCount} requests`);
      }

      return {
        jobs,
        warnings,
        status:
          warnings.length > 0 && jobs.length === 0
            ? "failed"
            : warnings.length > 0
              ? "partial"
              : "success",
      };
    } catch (error) {
      const msg = redactScraperErrorMessage(error);
      warnings.push(msg);
      return {
        jobs: [],
        warnings,
        status: "failed",
        errorSummary: msg,
      };
    }
  },
};
