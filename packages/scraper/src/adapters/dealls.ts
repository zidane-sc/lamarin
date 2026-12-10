import { z } from "zod";
import { isOutOfScopeJobListing } from "../normalizer/classifier";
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
  sanitizeSlugSegment,
} from "./shared";

const deallsSkillSchema = z.union([
  z.string(),
  z
    .object({
      name: z.string().optional().nullable(),
      title: z.string().optional().nullable(),
      label: z.string().optional().nullable(),
      skill: z.string().optional().nullable(),
      value: z.string().optional().nullable(),
    })
    .passthrough(),
]);

const deallsCitySchema = z.union([
  z.string(),
  z.object({ name: z.string().optional().nullable() }).passthrough(),
]);

const deallsJobSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional().nullable(),
    _id: z.string().optional().nullable(),
    slug: z.string().optional().nullable(),
    role: z.string().optional().nullable(),
    title: z.string().optional().nullable(),
    name: z.string().optional().nullable(),
    company: z
      .object({
        name: z.string().optional().nullable(),
        slug: z.string().optional().nullable(),
        logoUrl: z.string().optional().nullable(),
        logo: z.string().optional().nullable(),
        logo_url: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    companyName: z.string().optional().nullable(),
    description: z.string().optional().nullable(),
    responsibilities: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .nullable(),
    requirements: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .nullable(),
    qualifications: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .nullable(),
    employmentTypes: z
      .union([z.array(z.string()), z.string()])
      .optional()
      .nullable(),
    employmentType: z.string().optional().nullable(),
    workplaceType: z.string().optional().nullable(),
    workplace: z.string().optional().nullable(),
    category: z
      .union([z.string(), z.object({ name: z.string().optional().nullable() })])
      .optional()
      .nullable(),
    jobFunction: z
      .union([z.string(), z.object({ name: z.string().optional().nullable() })])
      .optional()
      .nullable(),
    salaryRange: z
      .object({
        start: z.union([z.number(), z.string()]).optional().nullable(),
        end: z.union([z.number(), z.string()]).optional().nullable(),
        min: z.union([z.number(), z.string()]).optional().nullable(),
        max: z.union([z.number(), z.string()]).optional().nullable(),
        currency: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    salaryMin: z.union([z.number(), z.string()]).optional().nullable(),
    salaryMax: z.union([z.number(), z.string()]).optional().nullable(),
    skills: z.array(deallsSkillSchema).optional().nullable(),
    city: deallsCitySchema.optional().nullable(),
    location: z
      .union([
        z.string(),
        z
          .object({
            city: deallsCitySchema.optional().nullable(),
            country: deallsCitySchema.optional().nullable(),
          })
          .passthrough(),
      ])
      .optional()
      .nullable(),
    publishedAt: z.string().optional().nullable(),
    createdAt: z.string().optional().nullable(),
    closed: z.boolean().optional().nullable(),
    published: z.boolean().optional().nullable(),
    status: z.string().optional().nullable(),
    expiresAt: z.string().optional().nullable(),
    expiredAt: z.string().optional().nullable(),
    jobActivationExpiredDurationDays: z.number().optional().nullable(),
  })
  .passthrough();

const deallsEnvelopeSchema = z
  .object({
    data: z
      .union([
        z.array(z.unknown()),
        z
          .object({
            result: z
              .object({
                docs: z.array(z.unknown()).optional(),
              })
              .passthrough()
              .optional(),
            docs: z.array(z.unknown()).optional(),
            jobs: z.array(z.unknown()).optional(),
          })
          .passthrough(),
      ])
      .optional(),
    docs: z.array(z.unknown()).optional(),
  })
  .passthrough();

function extractDeallsItems(payload: unknown): unknown[] {
  const parsed = deallsEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    return [];
  }
  const { data, docs } = parsed.data;
  if (Array.isArray(data)) {
    return data;
  }
  if (data) {
    if (data.result && Array.isArray(data.result.docs)) {
      return data.result.docs;
    }
    if (Array.isArray(data.docs)) {
      return data.docs;
    }
    if (Array.isArray(data.jobs)) {
      return data.jobs;
    }
  }
  if (Array.isArray(docs)) {
    return docs;
  }
  return [];
}

function joinTextField(value: string | string[] | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (typeof value === "string") {
    return value.trim() || null;
  }
  const lines = value.map((item) => item.trim()).filter(Boolean);
  return lines.length > 0 ? lines.join("\n") : null;
}

export const deallsAdapter: JobScraperAdapter = {
  portal: "dealls",
  displayName: "Dealls",
  allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const warnings: string[] = [];
    const internTarget = Math.min(limit, Math.max(10, Math.ceil(limit * 0.45)));
    const entryTarget = Math.min(limit, Math.max(internTarget, Math.ceil(limit * 0.8)));
    const perPage = Math.min(limit, 100);
    const maxGeneralPages = limit <= 20 ? 1 : Math.min(25, Math.max(4, Math.ceil(limit / 30)));
    const endpoints: Array<{ url: string; isGeneral?: boolean }> = [
      {
        url: `https://api.sejutacita.id/v1/job-portal/job?page=1&limit=${perPage}&search=intern`,
      },
    ];
    if (limit > 30) {
      endpoints.push(
        {
          url: `https://api.sejutacita.id/v1/job-portal/job?page=1&limit=${perPage}&search=junior`,
        },
        {
          url: `https://api.sejutacita.id/v1/job-portal/job?page=1&limit=${perPage}&search=staff`,
        },
      );
    }
    if (limit > 250) {
      for (const kw of [
        "fresh%20graduate",
        "management%20trainee",
        "developer",
        "frontend",
        "backend",
        "fullstack",
        "mobile",
        "qa",
        "devops",
        "data",
        "design",
        "ui%20ux",
        "marketing",
        "social%20media",
        "content",
        "finance",
        "accounting",
        "tax",
        "desk%20collector",
        "desk%20collection",
        "telecollector",
        "hr",
        "product",
        "project",
        "analyst",
        "operations",
        "business%20development",
        "sales",
        "admin",
      ]) {
        endpoints.push({
          url: `https://api.sejutacita.id/v1/job-portal/job?page=1&limit=${perPage}&search=${kw}`,
        });
      }
    }
    for (let page = 1; page <= maxGeneralPages; page += 1) {
      endpoints.push({
        url: `https://api.sejutacita.id/v1/job-portal/job?page=${page}&limit=${perPage}`,
        isGeneral: true,
      });
    }

    const internJobs: RawScrapedJob[] = [];
    const entryJobs: RawScrapedJob[] = [];
    const generalJobs: RawScrapedJob[] = [];
    const seenIds = new Set<string>();
    const keptPerCompany = new Map<string, number>();
    let sawAnyOk = false;
    let lastErrorStatus: string | null = null;
    let consecutiveEmptyGeneral = 0;
    let consecutiveHttpErrors = 0;

    const countKeptIfWithinCap = (jobsToCheck: readonly RawScrapedJob[]): RawScrapedJob[] => {
      const result: RawScrapedJob[] = [];
      const localCompanyCounts = new Map<string, number>();
      for (const job of jobsToCheck) {
        const compKey = job.companyName.trim().toLowerCase();
        if (limit > MAX_PER_COMPANY_PER_PORTAL && compKey) {
          const count = localCompanyCounts.get(compKey) ?? 0;
          if (count >= MAX_PER_COMPANY_PER_PORTAL) {
            continue;
          }
          localCompanyCounts.set(compKey, count + 1);
        }
        result.push(job);
      }
      return result;
    };

    try {
      for (const { url: endpoint, isGeneral } of endpoints) {
        const currentKeptAll = countKeptIfWithinCap([
          ...internJobs,
          ...entryJobs,
          ...generalJobs,
        ]).length;
        const currentKeptInternAndEntry = countKeptIfWithinCap([
          ...internJobs,
          ...entryJobs,
        ]).length;
        const currentKeptIntern = countKeptIfWithinCap(internJobs).length;
        if (
          currentKeptAll >= limit &&
          currentKeptIntern >= internTarget &&
          currentKeptInternAndEntry >= entryTarget
        ) {
          break;
        }

        const response = await politeFetch(endpoint, {
          allowedHosts: this.allowedHosts,
          timeoutMs: options.timeoutMs,
          delayMs: options.requestDelayMs ?? ([600, 1100] as const),
          userAgent: options.userAgent,
          fetchImpl: options.fetchImpl,
          dnsLookup: options.dnsLookup,
          logger: options.logger,
        });

        if (!response.ok) {
          lastErrorStatus = `HTTP ${response.status}`;
          warnings.push(`Dealls returned HTTP ${response.status}`);
          consecutiveHttpErrors += 1;
          if (
            response.status === 403 ||
            response.status === 429 ||
            response.status === 503 ||
            consecutiveHttpErrors >= 3
          ) {
            break;
          }
          continue;
        }

        sawAnyOk = true;
        consecutiveHttpErrors = 0;
        const json: unknown = await response.json();
        const rawItems = extractDeallsItems(json);
        if (rawItems.length === 0) {
          if (isGeneral) {
            break;
          }
          continue;
        }

        let addedInEndpoint = 0;
        for (const rawEntry of rawItems) {
          const parsed = deallsJobSchema.safeParse(rawEntry);
          if (!parsed.success) {
            warnings.push("Skipped malformed Dealls job entry");
            continue;
          }
          const item = parsed.data;
          if (
            item.closed === true ||
            item.published === false ||
            (typeof item.status === "string" &&
              item.status.trim().length > 0 &&
              item.status.trim().toLowerCase() !== "active")
          ) {
            continue;
          }

          const externalId = firstIdString(item.id, item._id, item.slug);
          const title = firstNonEmpty(item.role, item.title, item.name);
          if (!externalId || !title) {
            warnings.push("Skipped Dealls entry missing id or role");
            continue;
          }
          if (seenIds.has(externalId)) {
            continue;
          }
          seenIds.add(externalId);
          addedInEndpoint += 1;

          const companyName =
            firstNonEmpty(item.company?.name, item.companyName) ?? "Perusahaan Mitra Dealls";
          const companyLogoUrl = firstNonEmpty(
            item.company?.logoUrl,
            item.company?.logo,
            item.company?.logo_url,
          );

          const rawSlug = firstNonEmpty(item.slug, externalId) ?? externalId;
          const safeSlug = sanitizeSlugSegment(rawSlug) || encodeURIComponent(externalId);
          const rawCompanySlug = firstNonEmpty(item.company?.slug);
          const safeCompanySlug = rawCompanySlug ? sanitizeSlugSegment(rawCompanySlug) : "";
          const sourceUrl = safeCompanySlug
            ? `https://dealls.com/loker/${encodeURIComponent(safeSlug)}~${encodeURIComponent(safeCompanySlug)}`
            : `https://dealls.com/loker/${encodeURIComponent(safeSlug)}`;

          const descriptionPart = firstNonEmpty(item.description);
          const responsibilitiesPart = joinTextField(item.responsibilities);
          const descriptionRaw =
            [descriptionPart, responsibilitiesPart].filter(Boolean).join("\n\n") ||
            `Lowongan ${title} di ${companyName}.`;
          const qualificationsText = joinTextField(item.requirements ?? item.qualifications);

          const employmentTypeHint = Array.isArray(item.employmentTypes)
            ? item.employmentTypes.join(" ")
            : firstNonEmpty(item.employmentTypes, item.employmentType);

          const cityName =
            typeof item.city === "string"
              ? firstNonEmpty(item.city)
              : firstNonEmpty(item.city?.name);
          const nestedLocationCity =
            typeof item.location === "string"
              ? firstNonEmpty(item.location)
              : typeof item.location?.city === "string"
                ? firstNonEmpty(item.location.city)
                : firstNonEmpty(item.location?.city?.name);
          const nestedCountry =
            typeof item.location === "object" && item.location !== null
              ? typeof item.location.country === "string"
                ? firstNonEmpty(item.location.country)
                : firstNonEmpty(item.location.country?.name)
              : null;
          const workModeHint = firstNonEmpty(item.workplaceType, item.workplace);
          const isRemoteHint = workModeHint !== null && /\bremote\b/i.test(workModeHint);
          const locationRaw = firstNonEmpty(cityName, nestedLocationCity) ?? "Indonesia";
          const isExplicitForeignOnsite =
            !isRemoteHint &&
            ((nestedCountry !== null && !/\bindonesia\b/i.test(nestedCountry)) ||
              /\b(?:singapore|malaysia|philippines|vietnam|thailand|india|united\s+states|usa|japan|australia)\b/i.test(
                `${locationRaw} ${title}`,
              ));
          if (isExplicitForeignOnsite) {
            continue;
          }

          const categoryHint =
            [
              typeof item.category === "string" ? item.category : item.category?.name,
              typeof item.jobFunction === "string" ? item.jobFunction : item.jobFunction?.name,
            ]
              .filter(Boolean)
              .join(" ") || null;

          const salaryMin = firstFiniteNumber(
            item.salaryRange?.start,
            item.salaryRange?.min,
            item.salaryMin,
          );
          const salaryMax = firstFiniteNumber(
            item.salaryRange?.end,
            item.salaryRange?.max,
            item.salaryMax,
          );
          const salaryCurrency = firstNonEmpty(item.salaryRange?.currency) ?? "IDR";

          const postedAtValue = firstNonEmpty(item.publishedAt, item.createdAt);
          let expiresAtValue: Date | string | null = firstNonEmpty(item.expiresAt, item.expiredAt);
          if (
            !expiresAtValue &&
            typeof item.jobActivationExpiredDurationDays === "number" &&
            Number.isFinite(item.jobActivationExpiredDurationDays) &&
            item.jobActivationExpiredDurationDays > 0 &&
            postedAtValue
          ) {
            const postedMs = Date.parse(postedAtValue);
            if (Number.isFinite(postedMs)) {
              expiresAtValue = new Date(
                postedMs + item.jobActivationExpiredDurationDays * 86_400_000,
              );
            }
          }

          const record: RawScrapedJob = {
            sourcePortal: "dealls",
            externalId,
            sourceUrl,
            title,
            companyName,
            companyLogoUrl,
            locationRaw,
            descriptionRaw,
            qualificationsText,
            rawSkills: normalizeSkillEntries(item.skills),
            workModeHint,
            employmentTypeHint,
            categoryHint,
            salaryMin,
            salaryMax,
            salaryCurrency,
            postedAt: postedAtValue,
            expiresAt: expiresAtValue,
          };

          if (limit > MAX_PER_COMPANY_PER_PORTAL && isOutOfScopeJobListing(record)) {
            continue;
          }

          const isIntern =
            /\binternship\b/i.test(employmentTypeHint ?? "") ||
            /\b(?:internship|intern|internsip|magang|pkl)\b/i.test(title);
          if (isIntern) {
            internJobs.push(record);
          } else if (
            /\b(?:fresh\s*grad(?:uate)?|lulusan\s+baru|junior|jr\.?|trainee|management\s+trainee|associate|staff|entry[- ]level)\b/i.test(
              title,
            ) ||
            /\b(?:fresh\s*grad(?:uate)?|lulusan\s+baru|tanpa\s+pengalaman|0\s*[-–]\s*1\s+(?:years?|tahun))\b/i.test(
              `${descriptionRaw} ${qualificationsText ?? ""}`.slice(0, 1200),
            )
          ) {
            entryJobs.push(record);
          } else {
            generalJobs.push(record);
          }
        }

        if (isGeneral) {
          consecutiveEmptyGeneral = addedInEndpoint === 0 ? consecutiveEmptyGeneral + 1 : 0;
          if (consecutiveEmptyGeneral >= 2) {
            break;
          }
        }
      }

      const jobs: RawScrapedJob[] = [];
      for (const job of [...internJobs, ...entryJobs, ...generalJobs]) {
        if (jobs.length >= limit) {
          break;
        }
        const compKey = job.companyName.trim().toLowerCase();
        if (limit > MAX_PER_COMPANY_PER_PORTAL && compKey) {
          const count = keptPerCompany.get(compKey) ?? 0;
          if (count >= MAX_PER_COMPANY_PER_PORTAL) {
            continue;
          }
          keptPerCompany.set(compKey, count + 1);
        }
        jobs.push(job);
      }

      if (!sawAnyOk && jobs.length === 0) {
        return {
          jobs: [],
          warnings,
          status: "failed",
          errorSummary: lastErrorStatus ?? "HTTP failure",
        };
      }

      if (jobs.length === 0) {
        return {
          jobs: [],
          warnings: warnings.length > 0 ? warnings : ["Dealls returned 0 jobs"],
          status: "partial",
          errorSummary: "Empty Dealls payload",
        };
      }

      return {
        jobs,
        warnings,
        status: "success",
      };
    } catch (error) {
      const message =
        error instanceof Error ? redactScraperErrorMessage(error) : "Unknown Dealls error";
      options.logger?.error("Dealls adapter failed", { error: message });
      return {
        jobs: [],
        warnings: [message],
        status: "failed",
        errorSummary: message,
      };
    }
  },
};
