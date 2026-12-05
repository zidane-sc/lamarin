import { z } from "zod";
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
    const internQuota = Math.min(limit, Math.max(10, Math.ceil(limit * 0.45)));
    const endpoints: Array<{ url: string; cap: number }> = [
      {
        url: `https://api.sejutacita.id/v1/job-portal/job?page=1&limit=${Math.min(limit, 100)}&search=intern`,
        cap: internQuota,
      },
      {
        url: `https://api.sejutacita.id/v1/job-portal/job?page=1&limit=${Math.min(limit, 100)}`,
        cap: limit,
      },
    ];
    if (limit > 60) {
      endpoints.push({
        url: "https://api.sejutacita.id/v1/job-portal/job?page=2&limit=100",
        cap: limit,
      });
    }
    if (limit > 140) {
      endpoints.push({
        url: "https://api.sejutacita.id/v1/job-portal/job?page=3&limit=100",
        cap: limit,
      });
    }
    if (limit > 220) {
      endpoints.push({
        url: "https://api.sejutacita.id/v1/job-portal/job?page=4&limit=100",
        cap: limit,
      });
    }

    const jobs: RawScrapedJob[] = [];
    const seenIds = new Set<string>();
    let sawAnyOk = false;
    let lastErrorStatus: string | null = null;

    try {
      for (const { url: endpoint, cap } of endpoints) {
        if (jobs.length >= limit) {
          break;
        }

        const response = await politeFetch(endpoint, {
          allowedHosts: this.allowedHosts,
          timeoutMs: options.timeoutMs,
          delayMs: options.requestDelayMs,
          fetchImpl: options.fetchImpl,
          dnsLookup: options.dnsLookup,
          logger: options.logger,
        });

        if (!response.ok) {
          lastErrorStatus = `HTTP ${response.status}`;
          warnings.push(`Dealls returned HTTP ${response.status}`);
          continue;
        }

        sawAnyOk = true;
        const json: unknown = await response.json();
        const rawItems = extractDeallsItems(json);
        if (rawItems.length === 0) {
          continue;
        }

        for (const rawEntry of rawItems) {
          if (jobs.length >= limit || jobs.length >= cap) {
            break;
          }
          const parsed = deallsJobSchema.safeParse(rawEntry);
          if (!parsed.success) {
            warnings.push("Skipped malformed Dealls job entry");
            continue;
          }
          const item = parsed.data;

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

          jobs.push({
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
            postedAt: firstNonEmpty(item.publishedAt, item.createdAt),
          });
        }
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
