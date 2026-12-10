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
    locations: z.array(z.string()).optional().nullable(),
    show_salary: z.boolean().optional().nullable(),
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
    expires_at: z.union([z.string(), z.number()]).optional().nullable(),
  })
  .passthrough();

function parseKarirhubTimestampValue(
  val: string | number | null | undefined,
  allowFuture: boolean,
): Date | null {
  let ms: number | null = null;
  if (typeof val === "number" && Number.isFinite(val) && val > 0) {
    ms = val > 1_000_000_000_000 ? val : val * 1000;
  } else if (typeof val === "string" && val.trim().length > 0) {
    const num = Number(val.trim());
    if (Number.isFinite(num) && num > 0) {
      ms = num > 1_000_000_000_000 ? num : num * 1000;
    } else {
      const parsed = Date.parse(val.trim());
      if (!Number.isNaN(parsed)) {
        ms = parsed;
      }
    }
  }
  if (ms === null || !Number.isFinite(ms)) {
    return null;
  }
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) {
    return null;
  }
  if (!allowFuture && d.getTime() > Date.now() + 86_400_000) {
    // Clamp malformed far-future posted_at timestamps from external feeds to current time
    return new Date();
  }
  return d;
}

function parseKarirhubTimestamp(...values: Array<string | number | null | undefined>): Date | null {
  for (const val of values) {
    const parsed = parseKarirhubTimestampValue(val, false);
    if (parsed) {
      return parsed;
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

const karirhubCitySchema = z
  .object({
    id: z.string(),
    name: z.string(),
  })
  .passthrough();

const karirhubCitiesEnvelopeSchema = z
  .object({
    data: z.array(z.unknown()),
    meta: z
      .object({
        last_page: z.number().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
  })
  .passthrough();

export function buildKarirhubJobSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "lowongan";
}

function extractKarirhubCityIds(locations: readonly string[] | null | undefined): string[] {
  if (!locations || locations.length === 0) {
    return [];
  }
  const ids: string[] = [];
  for (const loc of locations) {
    if (typeof loc === "string" && loc.startsWith("city:")) {
      const id = loc.slice("city:".length).trim();
      if (id) {
        ids.push(id);
      }
    }
  }
  return ids;
}

async function fetchKarirhubCityMap(
  options: AdapterFetchOptions,
  allowedHosts: readonly string[],
): Promise<Map<string, string>> {
  const cityMap = new Map<string, string>();
  const delayMs = options.requestDelayMs ?? 150;

  try {
    let lastPage = 6;
    for (let page = 1; page <= Math.min(lastPage, 8); page += 1) {
      const response = await politeFetch(
        `https://api.kemnaker.go.id/karirhub/onboarding/v2/cities?page=${page}&limit=100`,
        {
          allowedHosts,
          timeoutMs: options.timeoutMs,
          delayMs,
          userAgent: options.userAgent,
          fetchImpl: options.fetchImpl,
          dnsLookup: options.dnsLookup,
          logger: options.logger,
        },
      );
      if (!response.ok) {
        break;
      }
      const json: unknown = await response.json();
      const parsed = karirhubCitiesEnvelopeSchema.safeParse(json);
      if (!parsed.success || parsed.data.data.length === 0) {
        break;
      }
      if (
        typeof parsed.data.meta?.last_page === "number" &&
        Number.isFinite(parsed.data.meta.last_page) &&
        parsed.data.meta.last_page > 0
      ) {
        lastPage = parsed.data.meta.last_page;
      } else if (options.fetchImpl) {
        lastPage = 1;
      }

      for (const entry of parsed.data.data) {
        const city = karirhubCitySchema.safeParse(entry);
        if (city.success && city.data.name.trim()) {
          cityMap.set(city.data.id.trim(), city.data.name.trim());
        }
      }
    }
  } catch (err) {
    options.logger?.warn("Karirhub city lookup skipped", {
      error: err instanceof Error ? redactScraperErrorMessage(err) : "Unknown error",
    });
  }

  return cityMap;
}

function buildSynthesizedDescription(
  item: KarirhubVacancy,
  title: string,
  companyName: string,
  skills: readonly string[],
  resolvedCity: string | null = null,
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
  const city = firstNonEmpty(item.city_name, item.regency_name, item.location, resolvedCity);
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
    const internQuota = Math.min(limit, Math.max(10, Math.ceil(limit * 0.45)));
    const entryQuota = Math.min(limit, Math.max(internQuota, Math.ceil(limit * 0.8)));
    const internshipCap = Math.min(limit, Math.max(Math.ceil(internQuota * 0.5), 40));
    const endpoints: Array<{ url: string; cap: number; internOnly?: boolean }> = [
      {
        url: `https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=1&limit=${Math.min(limit, 40)}&keyword=internship`,
        cap: internshipCap,
      },
      {
        url: `https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=1&limit=${Math.min(limit, 40)}&keyword=magang`,
        cap: internQuota,
      },
    ];
    if (internQuota > 40) {
      endpoints.push(
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=2&limit=40&keyword=internship",
          cap: internQuota,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=1&limit=40&keyword=pkl",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=1&limit=40&keyword=intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=2&limit=40&keyword=intern",
          cap: internQuota,
          internOnly: true,
        },
      );
    }
    if (internQuota > 80) {
      endpoints.push(
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=3&limit=40&keyword=internship",
          cap: internQuota,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=4&limit=40&keyword=internship",
          cap: internQuota,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=2&limit=40&keyword=magang",
          cap: internQuota,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=3&limit=40&keyword=magang",
          cap: internQuota,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=2&limit=40&keyword=pkl",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=3&limit=40&keyword=intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=4&limit=40&keyword=intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=5&limit=40&keyword=intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=6&limit=40&keyword=intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=7&limit=40&keyword=intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=8&limit=40&keyword=intern",
          cap: internQuota,
          internOnly: true,
        },
      );
    }
    if (limit > 30) {
      endpoints.push(
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=1&limit=40&keyword=junior",
          cap: entryQuota,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=2&limit=40&keyword=junior",
          cap: entryQuota,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=3&limit=40&keyword=junior",
          cap: entryQuota,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=1&limit=40&keyword=fresh%20graduate",
          cap: entryQuota,
        },
        {
          url: "https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=1&limit=40&keyword=management%20trainee",
          cap: entryQuota,
        },
      );
    }
    if (limit > 250) {
      const deepClusterPages = limit > 3000 ? [1, 2, 3] : [1, 2];
      const deepSecondaryPages = limit > 3000 ? [1, 2] : [1];
      const extraKeywords = [
        { kw: "internship", pages: limit > 3000 ? [5, 6] : [], cap: internQuota },
        { kw: "magang", pages: limit > 3000 ? [4, 5] : [], cap: internQuota },
        { kw: "junior", pages: limit > 3000 ? [4, 5, 6, 7] : [4, 5], cap: entryQuota },
        { kw: "fresh%20graduate", pages: limit > 3000 ? [2, 3, 4] : [2, 3], cap: entryQuota },
        { kw: "management%20trainee", pages: limit > 3000 ? [2, 3] : [2], cap: entryQuota },
        { kw: "software", pages: deepClusterPages, cap: limit },
        { kw: "developer", pages: deepClusterPages, cap: limit },
        { kw: "programmer", pages: deepSecondaryPages, cap: limit },
        { kw: "frontend", pages: deepSecondaryPages, cap: limit },
        { kw: "backend", pages: deepSecondaryPages, cap: limit },
        { kw: "fullstack", pages: deepSecondaryPages, cap: limit },
        { kw: "mobile", pages: deepSecondaryPages, cap: limit },
        { kw: "qa", pages: deepSecondaryPages, cap: limit },
        { kw: "devops", pages: deepSecondaryPages, cap: limit },
        { kw: "data", pages: deepClusterPages, cap: limit },
        { kw: "analyst", pages: deepClusterPages, cap: limit },
        { kw: "ui", pages: deepSecondaryPages, cap: limit },
        { kw: "ux", pages: deepSecondaryPages, cap: limit },
        { kw: "design", pages: deepClusterPages, cap: limit },
        { kw: "product", pages: deepSecondaryPages, cap: limit },
        { kw: "project", pages: deepSecondaryPages, cap: limit },
        { kw: "digital", pages: deepSecondaryPages, cap: limit },
        { kw: "marketing", pages: deepClusterPages, cap: limit },
        { kw: "social%20media", pages: deepSecondaryPages, cap: limit },
        { kw: "content", pages: deepSecondaryPages, cap: limit },
        { kw: "finance", pages: deepClusterPages, cap: limit },
        { kw: "accounting", pages: deepClusterPages, cap: limit },
        { kw: "tax", pages: deepSecondaryPages, cap: limit },
        { kw: "audit", pages: deepSecondaryPages, cap: limit },
        { kw: "desk%20collector", pages: deepSecondaryPages, cap: limit },
        { kw: "desk%20collection", pages: deepSecondaryPages, cap: limit },
        { kw: "telecollector", pages: deepSecondaryPages, cap: limit },
        { kw: "hr", pages: deepSecondaryPages, cap: limit },
        { kw: "recruitment", pages: deepSecondaryPages, cap: limit },
        { kw: "admin", pages: deepClusterPages, cap: limit },
        { kw: "operations", pages: deepSecondaryPages, cap: limit },
        { kw: "supply%20chain", pages: deepSecondaryPages, cap: limit },
        { kw: "business%20development", pages: deepSecondaryPages, cap: limit },
      ];
      for (const { kw, pages, cap } of extraKeywords) {
        for (const p of pages) {
          endpoints.push({
            url: `https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=${p}&limit=40&keyword=${kw}`,
            cap,
          });
        }
      }
    }
    const generalPages = Math.min(400, Math.max(20, Math.ceil(limit / 18)));
    const endpointConfigs: Array<{
      url: string;
      cap: number;
      internOnly?: boolean;
      isGeneral?: boolean;
    }> = [...endpoints];
    for (let page = 1; page <= generalPages; page += 1) {
      endpointConfigs.push({
        url: `https://api.kemnaker.go.id/karirhub/vacancy/v2/published-industrial-vacancies?page=${page}&limit=${Math.min(limit, 40)}`,
        cap: limit,
        isGeneral: true,
      });
    }

    const collectedItems: KarirhubVacancy[] = [];
    const seenIds = new Set<string>();
    const companyCounts = new Map<string, number>();
    let sawAnyOk = false;
    let lastErrorStatus: string | null = null;
    let consecutiveEmptyGeneral = 0;
    let consecutiveHttpErrors = 0;

    try {
      for (const { url: endpoint, cap, internOnly, isGeneral } of endpointConfigs) {
        if (collectedItems.length >= limit) {
          break;
        }
        if (internOnly && collectedItems.length >= cap) {
          continue;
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
          warnings.push(`Karirhub returned HTTP ${response.status}`);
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
        const rawItems = extractKarirhubItems(json);
        if (rawItems.length === 0) {
          if (isGeneral) {
            consecutiveEmptyGeneral += 1;
            if (consecutiveEmptyGeneral >= 2) {
              break;
            }
          }
          continue;
        }
        if (isGeneral) {
          consecutiveEmptyGeneral = 0;
        }

        for (const rawEntry of rawItems) {
          if (collectedItems.length >= limit || collectedItems.length >= cap) {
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
          if (internOnly) {
            const jobTypeHint = firstNonEmpty(
              item.job_type_name,
              item.employment_type,
              item.job_type,
              item.status_name,
            );
            if (
              !/\b(?:internship|intern|internsip|magang|pkl|kampus\s+merdeka|msib)\b/i.test(
                `${title} ${jobTypeHint ?? ""}`,
              )
            ) {
              continue;
            }
          }
          if (seenIds.has(externalId)) {
            continue;
          }
          seenIds.add(externalId);
          if (limit > MAX_PER_COMPANY_PER_PORTAL && isOutOfScopeJobListing({ title })) {
            continue;
          }
          const companyKey = (
            firstNonEmpty(item.company_name, item.company?.name, item.company?.company_name) ?? ""
          ).toLowerCase();
          if (limit > MAX_PER_COMPANY_PER_PORTAL && companyKey) {
            const count = companyCounts.get(companyKey) ?? 0;
            if (count >= MAX_PER_COMPANY_PER_PORTAL) {
              continue;
            }
            companyCounts.set(companyKey, count + 1);
          }
          collectedItems.push(item);
        }
      }

      if (!sawAnyOk && collectedItems.length === 0) {
        return {
          jobs: [],
          warnings,
          status: "failed",
          errorSummary: lastErrorStatus ?? "HTTP failure",
        };
      }

      if (collectedItems.length === 0) {
        return {
          jobs: [],
          warnings: warnings.length > 0 ? warnings : ["Karirhub returned 0 industrial vacancies"],
          status: "partial",
          errorSummary: "Empty Karirhub payload",
        };
      }

      const needsCityLookup = collectedItems.some(
        (item) =>
          !firstNonEmpty(item.city_name, item.regency_name, item.location) &&
          extractKarirhubCityIds(item.locations).length > 0,
      );
      const cityMap = needsCityLookup
        ? await fetchKarirhubCityMap(options, this.allowedHosts)
        : new Map<string, string>();

      const jobs: RawScrapedJob[] = [];
      for (const item of collectedItems) {
        const externalId = firstIdString(item.id, item.vacancy_id, item.uuid);
        const title = firstNonEmpty(item.title, item.vacancy_name, item.name, item.position);
        if (!externalId || !title) {
          continue;
        }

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

        const resolvedCityFromIds =
          extractKarirhubCityIds(item.locations)
            .map((cid) => cityMap.get(cid))
            .find((name): name is string => Boolean(name && name.trim().length > 0)) ?? null;
        const city = firstNonEmpty(
          item.city_name,
          item.regency_name,
          item.location,
          resolvedCityFromIds,
        );
        const province = firstNonEmpty(item.province_name);
        const locationRaw = [city, province].filter(Boolean).join(", ") || "Indonesia";

        const rawSkills = normalizeSkillEntries(item.skills);
        const descriptionRaw = buildSynthesizedDescription(
          item,
          title,
          companyName,
          rawSkills,
          city,
        );
        const qualificationsText = firstNonEmpty(
          item.requirements,
          item.qualifications,
          item.requirement,
        );

        const jobFunction = firstNonEmpty(item.job_function_name, item.job_function, item.category);
        const industry = firstNonEmpty(item.industry_name, item.industry);
        const rawSalaryMin = firstFiniteNumber(
          item.min_salary_amount,
          item.min_salary,
          item.salary_min,
        );
        const rawSalaryMax = firstFiniteNumber(
          item.max_salary_amount,
          item.max_salary,
          item.salary_max,
        );
        const salaryMin =
          item.show_salary === false || rawSalaryMin === null || rawSalaryMin <= 0
            ? null
            : rawSalaryMin;
        const salaryMax =
          item.show_salary === false || rawSalaryMax === null || rawSalaryMax <= 0
            ? null
            : rawSalaryMax;
        const salaryCurrency = firstNonEmpty(item.min_salary_currency, item.max_salary_currency);
        const salaryText =
          item.show_salary === false ? null : firstNonEmpty(item.salary_text, item.salary);

        const slugPrefix = buildKarirhubJobSlug(title);
        const sourceUrl = `https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/${slugPrefix}-${encodeURIComponent(externalId)}`;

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
          expiresAt: parseKarirhubTimestampValue(item.expires_at, true),
        });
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
