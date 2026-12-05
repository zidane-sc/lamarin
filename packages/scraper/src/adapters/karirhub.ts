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
} from "./shared";

const skillItemSchema = z.union([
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

const karirhubCompanySchema = z
  .object({
    name: z.string().optional().nullable(),
    company_name: z.string().optional().nullable(),
    logo: z.string().optional().nullable(),
    logo_url: z.string().optional().nullable(),
  })
  .passthrough();

const karirhubVacancySchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional().nullable(),
    vacancy_id: z.union([z.string(), z.number()]).optional().nullable(),
    uuid: z.string().optional().nullable(),
    title: z.string().optional().nullable(),
    vacancy_name: z.string().optional().nullable(),
    name: z.string().optional().nullable(),
    position: z.string().optional().nullable(),
    company_name: z.string().optional().nullable(),
    company_logo_uri: z.string().optional().nullable(),
    company_logo: z.string().optional().nullable(),
    company_logo_url: z.string().optional().nullable(),
    company: karirhubCompanySchema.optional().nullable(),
    city_name: z.string().optional().nullable(),
    regency_name: z.string().optional().nullable(),
    province_name: z.string().optional().nullable(),
    location: z.string().optional().nullable(),
    description: z.string().optional().nullable(),
    job_description: z.string().optional().nullable(),
    vacancy_description: z.string().optional().nullable(),
    requirements: z.string().optional().nullable(),
    qualifications: z.string().optional().nullable(),
    requirement: z.string().optional().nullable(),
    job_function_name: z.string().optional().nullable(),
    job_function: z.string().optional().nullable(),
    function_name: z.string().optional().nullable(),
    category: z.string().optional().nullable(),
    industry_name: z.string().optional().nullable(),
    industry: z.string().optional().nullable(),
    sector_name: z.string().optional().nullable(),
    education_name: z.string().optional().nullable(),
    min_education: z.string().optional().nullable(),
    education: z.string().optional().nullable(),
    work_type: z.string().optional().nullable(),
    work_mode: z.string().optional().nullable(),
    working_type: z.string().optional().nullable(),
    employment_type: z.string().optional().nullable(),
    job_type: z.string().optional().nullable(),
    job_type_name: z.string().optional().nullable(),
    status_name: z.string().optional().nullable(),
    min_salary_amount: z.union([z.number(), z.string()]).optional().nullable(),
    max_salary_amount: z.union([z.number(), z.string()]).optional().nullable(),
    min_salary_currency: z.string().optional().nullable(),
    max_salary_currency: z.string().optional().nullable(),
    min_salary: z.union([z.number(), z.string()]).optional().nullable(),
    salary_min: z.union([z.number(), z.string()]).optional().nullable(),
    max_salary: z.union([z.number(), z.string()]).optional().nullable(),
    salary_max: z.union([z.number(), z.string()]).optional().nullable(),
    salary_text: z.string().optional().nullable(),
    salary: z.string().optional().nullable(),
    skills: z.array(skillItemSchema).optional().nullable(),
    published_at: z.union([z.string(), z.number()]).optional().nullable(),
    created_at: z.union([z.string(), z.number()]).optional().nullable(),
    posted_at: z.union([z.string(), z.number()]).optional().nullable(),
  })
  .passthrough();

function parseKarirhubTimestamp(...values: Array<string | number | null | undefined>): Date | null {
  for (const val of values) {
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      const ms = val > 1_000_000_000_000 ? val : val * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        // Clamp malformed far-future timestamps from external feeds to current time
        return d.getTime() > Date.now() + 86_400_000 ? new Date() : d;
      }
    }
    if (typeof val === "string" && val.trim().length > 0) {
      const num = Number(val.trim());
      if (Number.isFinite(num) && num > 0) {
        const ms = num > 1_000_000_000_000 ? num : num * 1000;
        const d = new Date(ms);
        if (!Number.isNaN(d.getTime())) {
          return d.getTime() > Date.now() + 86_400_000 ? new Date() : d;
        }
      }
      const parsed = Date.parse(val.trim());
      if (!Number.isNaN(parsed)) {
        return new Date(parsed);
      }
    }
  }
  return null;
}

type KarirhubVacancy = z.infer<typeof karirhubVacancySchema>;

const karirhubEnvelopeSchema = z.union([
  z.array(z.unknown()),
  z
    .object({
      data: z
        .union([z.array(z.unknown()), z.object({ data: z.array(z.unknown()) }).passthrough()])
        .optional(),
      vacancies: z.array(z.unknown()).optional(),
    })
    .passthrough(),
]);

function extractKarirhubItems(payload: unknown): unknown[] {
  const parsed = karirhubEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    return [];
  }
  const value = parsed.data;
  if (Array.isArray(value)) {
    return value;
  }
  if (Array.isArray(value.data)) {
    return value.data;
  }
  if (value.data && !Array.isArray(value.data) && Array.isArray(value.data.data)) {
    return value.data.data;
  }
  if (Array.isArray(value.vacancies)) {
    return value.vacancies;
  }
  return [];
}

function buildSynthesizedDescription(
  item: KarirhubVacancy,
  title: string,
  companyName: string,
  skills: readonly string[],
): string {
  const rawDescription = firstNonEmpty(
    item.description,
    item.job_description,
    item.vacancy_description,
  );
  if (rawDescription && rawDescription.length >= 25) {
    return rawDescription;
  }

  const jobFunction = firstNonEmpty(item.job_function_name, item.job_function, item.function_name);
  const industry = firstNonEmpty(item.industry_name, item.industry, item.sector_name);
  const city = firstNonEmpty(item.city_name, item.regency_name, item.location);
  const province = firstNonEmpty(item.province_name);
  const education = firstNonEmpty(item.education_name, item.min_education, item.education);

  const parts: string[] = [`Lowongan ${title} di ${companyName}.`];
  if (jobFunction || industry) {
    parts.push(`Bidang pekerjaan: ${[jobFunction, industry].filter(Boolean).join(" — ")}.`);
  }
  if (city || province) {
    parts.push(`Lokasi penempatan: ${[city, province].filter(Boolean).join(", ")}.`);
  }
  if (education) {
    parts.push(`Kualifikasi pendidikan: ${education}.`);
  }
  if (skills.length > 0) {
    parts.push(`Keahlian terkait: ${skills.join(", ")}.`);
  }

  return parts.join(" ");
}

export const karirhubAdapter: JobScraperAdapter = {
  portal: "karirhub",
  displayName: "Karirhub Kemnaker",
  allowedHosts: PORTAL_HOST_ALLOWLIST.karirhub,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const warnings: string[] = [];
    const internQuota = Math.min(35, Math.max(10, Math.ceil(limit * 0.35)));
    const endpoints: Array<{ url: string; cap: number }> = [
      {
        url: `https://api.kemnaker.go.id/karirhub/catalogue/v1/industrial-vacancies?page=1&limit=${Math.min(limit, 25)}&keyword=internship`,
        cap: Math.min(limit, Math.ceil(internQuota * 0.6)),
      },
      {
        url: `https://api.kemnaker.go.id/karirhub/catalogue/v1/industrial-vacancies?page=1&limit=${Math.min(limit, 25)}&keyword=magang`,
        cap: internQuota,
      },
      {
        url: `https://api.kemnaker.go.id/karirhub/catalogue/v1/industrial-vacancies?page=1&limit=${Math.min(limit, 40)}`,
        cap: limit,
      },
    ];
    if (limit > 40) {
      endpoints.push({
        url: "https://api.kemnaker.go.id/karirhub/catalogue/v1/industrial-vacancies?page=2&limit=40",
        cap: limit,
      });
    }
    if (limit > 80) {
      endpoints.push({
        url: "https://api.kemnaker.go.id/karirhub/catalogue/v1/industrial-vacancies?page=3&limit=40",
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
          warnings.push(`Karirhub returned HTTP ${response.status}`);
          continue;
        }

        sawAnyOk = true;
        const json: unknown = await response.json();
        const rawItems = extractKarirhubItems(json);
        if (rawItems.length === 0) {
          continue;
        }

        for (const rawEntry of rawItems) {
          if (jobs.length >= limit || jobs.length >= cap) {
            break;
          }
          const parsed = karirhubVacancySchema.safeParse(rawEntry);
          if (!parsed.success) {
            warnings.push("Skipped malformed Karirhub vacancy entry");
            continue;
          }
          const item = parsed.data;

          const externalId = firstIdString(item.id, item.vacancy_id, item.uuid);
          const title = firstNonEmpty(item.title, item.vacancy_name, item.name, item.position);
          if (!externalId || !title) {
            warnings.push("Skipped Karirhub entry missing id or title");
            continue;
          }
          if (seenIds.has(externalId)) {
            continue;
          }
          seenIds.add(externalId);

          const companyName =
            firstNonEmpty(item.company_name, item.company?.name, item.company?.company_name) ??
            "Perusahaan Mitra Kemnaker";
          const companyLogoUrl = firstNonEmpty(
            item.company_logo_uri,
            item.company_logo,
            item.company_logo_url,
            item.company?.logo,
            item.company?.logo_url,
          );

          const city = firstNonEmpty(item.city_name, item.regency_name, item.location);
          const province = firstNonEmpty(item.province_name);
          const locationRaw = [city, province].filter(Boolean).join(", ") || "Indonesia";

          const rawSkills = normalizeSkillEntries(item.skills);
          const descriptionRaw = buildSynthesizedDescription(item, title, companyName, rawSkills);
          const qualificationsText = firstNonEmpty(
            item.requirements,
            item.qualifications,
            item.requirement,
          );

          const jobFunction = firstNonEmpty(
            item.job_function_name,
            item.job_function,
            item.category,
          );
          const industry = firstNonEmpty(item.industry_name, item.industry);
          const salaryMin = firstFiniteNumber(
            item.min_salary_amount,
            item.min_salary,
            item.salary_min,
          );
          const salaryMax = firstFiniteNumber(
            item.max_salary_amount,
            item.max_salary,
            item.salary_max,
          );
          const salaryCurrency = firstNonEmpty(item.min_salary_currency, item.max_salary_currency);
          const salaryText = firstNonEmpty(item.salary_text, item.salary);

          const sourceUrl = `https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/${encodeURIComponent(externalId)}`;

          jobs.push({
            sourcePortal: "karirhub",
            externalId,
            sourceUrl,
            title,
            companyName,
            companyLogoUrl,
            locationRaw,
            descriptionRaw,
            qualificationsText,
            rawSkills,
            workModeHint: firstNonEmpty(item.work_type, item.work_mode, item.working_type),
            employmentTypeHint: firstNonEmpty(
              item.job_type_name,
              item.employment_type,
              item.job_type,
              item.status_name,
            ),
            categoryHint: [jobFunction, industry].filter(Boolean).join(" ") || null,
            salaryText,
            salaryMin,
            salaryMax,
            salaryCurrency: salaryCurrency ?? "IDR",
            postedAt: parseKarirhubTimestamp(item.published_at, item.created_at, item.posted_at),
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
          warnings: warnings.length > 0 ? warnings : ["Karirhub returned 0 industrial vacancies"],
          status: "partial",
          errorSummary: "Empty Karirhub payload",
        };
      }

      return {
        jobs,
        warnings,
        status: "success",
      };
    } catch (error) {
      const message =
        error instanceof Error ? redactScraperErrorMessage(error) : "Unknown Karirhub error";
      options.logger?.error("Karirhub adapter failed", { error: message });
      return {
        jobs: [],
        warnings: [message],
        status: "failed",
        errorSummary: message,
      };
    }
  },
};
