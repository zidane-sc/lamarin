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
  sanitizeSlugSegment,
} from "./shared";

const kalibrrCompanySchema = z
  .object({
    name: z.string().optional().nullable(),
    url_slug: z.string().optional().nullable(),
    code: z.string().optional().nullable(),
    slug: z.string().optional().nullable(),
    logo: z.string().optional().nullable(),
    logo_120x120: z.string().optional().nullable(),
    logo_small: z.string().optional().nullable(),
  })
  .passthrough();

const kalibrrGoogleLocationSchema = z
  .object({
    formatted_address: z.string().optional().nullable(),
    city: z.string().optional().nullable(),
    address_components: z
      .object({
        city: z.string().optional().nullable(),
        region: z.string().optional().nullable(),
        country: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
  })
  .passthrough();

const kalibrrSkillSchema = z.union([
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

const kalibrrJobSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional().nullable(),
    slug: z.string().optional().nullable(),
    name: z.string().optional().nullable(),
    title: z.string().optional().nullable(),
    company_name: z.string().optional().nullable(),
    company_logo: z.string().optional().nullable(),
    company_info: kalibrrCompanySchema.optional().nullable(),
    company: kalibrrCompanySchema.optional().nullable(),
    location: z.string().optional().nullable(),
    city_name: z.string().optional().nullable(),
    city: z.string().optional().nullable(),
    google_location: kalibrrGoogleLocationSchema.optional().nullable(),
    description: z.string().optional().nullable(),
    qualifications: z.string().optional().nullable(),
    work_from_home: z.boolean().optional().nullable(),
    is_work_from_home: z.boolean().optional().nullable(),
    is_hybrid: z.boolean().optional().nullable(),
    work_setup: z.string().optional().nullable(),
    work_mode: z.string().optional().nullable(),
    tenure: z.string().optional().nullable(),
    employment_type: z.string().optional().nullable(),
    function: z.string().optional().nullable(),
    job_function: z.string().optional().nullable(),
    category: z.string().optional().nullable(),
    base_salary: z.union([z.number(), z.string()]).optional().nullable(),
    salary_min: z.union([z.number(), z.string()]).optional().nullable(),
    maximum_salary: z.union([z.number(), z.string()]).optional().nullable(),
    salary_max: z.union([z.number(), z.string()]).optional().nullable(),
    salary_currency: z.string().optional().nullable(),
    skills: z.array(kalibrrSkillSchema).optional().nullable(),
    activation_date: z.string().optional().nullable(),
    application_end_date: z.string().optional().nullable(),
    created_at: z.string().optional().nullable(),
    updated_at: z.string().optional().nullable(),
  })
  .passthrough();

const kalibrrEnvelopeSchema = z
  .object({
    jobs: z.array(z.unknown()),
  })
  .passthrough();

function extractKalibrrLocation(item: z.infer<typeof kalibrrJobSchema>): string | null {
  const direct = firstNonEmpty(item.location, item.city_name, item.city);
  if (direct) {
    return direct;
  }

  const googleLoc = item.google_location;
  if (!googleLoc) {
    return null;
  }

  const components = googleLoc.address_components;
  if (components) {
    const formatted = [
      firstNonEmpty(components.city, components.region),
      firstNonEmpty(components.country),
    ]
      .filter(Boolean)
      .join(", ");
    if (formatted) {
      return formatted;
    }
  }

  return firstNonEmpty(googleLoc.formatted_address, googleLoc.city);
}

function buildKalibrrSourceUrl(
  companySlug: string | null,
  id: string,
  jobSlug: string | null,
): string {
  const safeId = encodeURIComponent(id);
  const safeCompany = companySlug ? sanitizeSlugSegment(companySlug) : "";
  const safeJobSlug = jobSlug ? sanitizeSlugSegment(jobSlug) : "";

  if (safeCompany && safeJobSlug) {
    return `https://www.kalibrr.com/c/${encodeURIComponent(safeCompany)}/jobs/${safeId}/${encodeURIComponent(safeJobSlug)}`;
  }
  return `https://www.kalibrr.com/jobs/${safeId}`;
}

export const kalibrrAdapter: JobScraperAdapter = {
  portal: "kalibrr",
  displayName: "Kalibrr",
  allowedHosts: PORTAL_HOST_ALLOWLIST.kalibrr,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const warnings: string[] = [];
    const internQuota = Math.min(limit, Math.max(10, Math.ceil(limit * 0.45)));
    const entryQuota = Math.min(limit, Math.max(internQuota, Math.ceil(limit * 0.8)));
    const endpoints: Array<{ url: string; cap: number; internOnly?: boolean }> = [
      {
        url: `https://www.kalibrr.com/kjs/job_board/search?limit=${Math.min(limit, 50)}&offset=0&country=Indonesia&text=Intern`,
        cap: internQuota,
        internOnly: true,
      },
    ];
    if (internQuota > 25) {
      endpoints.push(
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=0&country=Indonesia&text=Internship",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=50&country=Indonesia&text=Intern",
          cap: internQuota,
          internOnly: true,
        },
      );
    }
    if (internQuota > 50) {
      endpoints.push(
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=100&country=Indonesia&text=Intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=150&country=Indonesia&text=Intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=200&country=Indonesia&text=Intern",
          cap: internQuota,
          internOnly: true,
        },
      );
    }
    if (internQuota > 120) {
      endpoints.push(
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=250&country=Indonesia&text=Intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=300&country=Indonesia&text=Intern",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=50&country=Indonesia&text=Internship",
          cap: internQuota,
          internOnly: true,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=50&country=Indonesia&text=Magang",
          cap: Math.min(limit, internQuota + 20),
          internOnly: true,
        },
      );
    }
    endpoints.push({
      url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=0&country=Indonesia&text=Magang",
      cap: Math.min(limit, internQuota + 20),
      internOnly: true,
    });
    if (limit > 30) {
      endpoints.push(
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=0&country=Indonesia&text=Junior",
          cap: entryQuota,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=0&country=Indonesia&text=Fresh%20Graduate",
          cap: entryQuota,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=50&country=Indonesia&text=Fresh%20Graduate",
          cap: entryQuota,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=0&country=Indonesia&text=Management%20Trainee",
          cap: entryQuota,
        },
      );
    }
    if (limit > 250) {
      endpoints.push(
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=50&country=Indonesia&text=Junior",
          cap: entryQuota,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=100&country=Indonesia&text=Junior",
          cap: entryQuota,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=100&country=Indonesia&text=Fresh%20Graduate",
          cap: entryQuota,
        },
        {
          url: "https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=50&country=Indonesia&text=Management%20Trainee",
          cap: entryQuota,
        },
        ...[
          "Software",
          "Developer",
          "Frontend",
          "Backend",
          "Fullstack",
          "Mobile",
          "QA",
          "Data",
          "Design",
          "UI%20UX",
          "Product",
          "Marketing",
          "Content",
          "Social%20Media",
          "Finance",
          "Accounting",
          "Tax",
          "Desk%20Collector",
          "Desk%20Collection",
          "Telecollector",
          "Analyst",
          "Operations",
          "Sales",
          "Human%20Resources",
          "Recruitment",
          "Jakarta",
          "Bandung",
          "Surabaya",
          "Yogyakarta",
          "Bali",
          "Medan",
          "Tangerang",
          "Bekasi",
          "Remote",
        ].flatMap((kw) => [
          {
            url: `https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=0&country=Indonesia&text=${kw}`,
            cap: limit,
          },
          ...(limit > 900
            ? [
                {
                  url: `https://www.kalibrr.com/kjs/job_board/search?limit=50&offset=50&country=Indonesia&text=${kw}`,
                  cap: limit,
                },
              ]
            : []),
        ]),
      );
    }

    const generalOffsets = Math.min(55, Math.max(1, Math.ceil(limit / 25)));
    const endpointConfigs: Array<{
      url: string;
      cap: number;
      internOnly?: boolean;
      isGeneral?: boolean;
    }> = [...endpoints];
    for (let page = 0; page < generalOffsets; page += 1) {
      endpointConfigs.push({
        url: `https://www.kalibrr.com/kjs/job_board/search?limit=${Math.min(limit, 50)}&offset=${page * 50}&country=Indonesia`,
        cap: limit,
        isGeneral: true,
      });
    }

    const jobs: RawScrapedJob[] = [];
    const fallbackJobs: RawScrapedJob[] = [];
    const seenIds = new Set<string>();
    const companyCounts = new Map<string, number>();
    let sawAnyOk = false;
    let lastErrorStatus: string | null = null;
    let consecutiveEmptyGeneral = 0;
    let consecutiveHttpErrors = 0;

    const pushIfWithinCompanyCap = (record: RawScrapedJob): boolean => {
      const compKey = record.companyName.trim().toLowerCase();
      if (limit > MAX_PER_COMPANY_PER_PORTAL && compKey) {
        const count = companyCounts.get(compKey) ?? 0;
        if (count >= MAX_PER_COMPANY_PER_PORTAL) {
          return false;
        }
        companyCounts.set(compKey, count + 1);
      }
      jobs.push(record);
      return true;
    };

    try {
      for (const { url: endpoint, cap, internOnly, isGeneral } of endpointConfigs) {
        if (jobs.length >= limit) {
          break;
        }
        if (internOnly && jobs.length >= cap) {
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
          warnings.push(`Kalibrr returned HTTP ${response.status}`);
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
        const envelope = kalibrrEnvelopeSchema.safeParse(json);
        if (!envelope.success || envelope.data.jobs.length === 0) {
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

        for (const rawEntry of envelope.data.jobs) {
          if (jobs.length >= limit || jobs.length >= cap) {
            break;
          }
          const parsed = kalibrrJobSchema.safeParse(rawEntry);
          if (!parsed.success) {
            warnings.push("Skipped malformed Kalibrr entry");
            continue;
          }
          const item = parsed.data;

          const externalId = firstIdString(item.id);
          const title = firstNonEmpty(item.name, item.title);
          if (!externalId || !title) {
            warnings.push("Skipped Kalibrr entry missing id or title");
            continue;
          }
          if (seenIds.has(externalId)) {
            continue;
          }
          seenIds.add(externalId);

          const companyInfo = item.company_info ?? item.company;
          const companyName = firstNonEmpty(item.company_name, companyInfo?.name) ?? "Perusahaan";
          const companySlug = firstNonEmpty(
            companyInfo?.url_slug,
            companyInfo?.code,
            companyInfo?.slug,
          );
          const companyLogoUrl = firstNonEmpty(
            item.company_logo,
            companyInfo?.logo,
            companyInfo?.logo_120x120,
            companyInfo?.logo_small,
          );

          const sourceUrl = buildKalibrrSourceUrl(
            companySlug,
            externalId,
            firstNonEmpty(item.slug),
          );

          const isHybrid = item.is_hybrid === true;
          const isWfh = item.work_from_home === true || item.is_work_from_home === true;
          const workModeHint = isHybrid
            ? "hybrid"
            : isWfh
              ? "remote"
              : firstNonEmpty(item.work_setup, item.work_mode);

          const descriptionRaw = firstNonEmpty(item.description) ?? `${title} at ${companyName}.`;
          const qualificationsText = firstNonEmpty(item.qualifications);

          const extractedLocation = extractKalibrrLocation(item);
          const locationRaw = extractedLocation ?? "Indonesia";
          const rawSalaryMin = firstFiniteNumber(item.base_salary, item.salary_min);
          const rawSalaryMax = firstFiniteNumber(item.maximum_salary, item.salary_max);
          const rawCurrency = (firstNonEmpty(item.salary_currency) ?? "IDR").toUpperCase();
          const isIndonesiaLocation =
            extractedLocation !== null && /\bindonesia\b/i.test(extractedLocation);
          const hasUntrustedPhpSalary = rawCurrency === "PHP" && isIndonesiaLocation;
          const salaryMin = hasUntrustedPhpSalary ? null : rawSalaryMin;
          const salaryMax = hasUntrustedPhpSalary ? null : rawSalaryMax;
          const salaryCurrency = hasUntrustedPhpSalary ? "IDR" : rawCurrency;

          const rawSkills = normalizeSkillEntries(item.skills);
          const functionHint = firstNonEmpty(item.function, item.job_function, item.category);
          const employmentTypeHint = firstNonEmpty(item.tenure, item.employment_type);

          const record: RawScrapedJob = {
            sourcePortal: "kalibrr",
            externalId,
            sourceUrl,
            title,
            companyName,
            companyLogoUrl,
            locationRaw,
            descriptionRaw,
            qualificationsText,
            rawSkills,
            workModeHint,
            employmentTypeHint,
            categoryHint: functionHint,
            salaryMin,
            salaryMax,
            salaryCurrency,
            postedAt: firstNonEmpty(item.activation_date, item.created_at, item.updated_at),
            expiresAt: firstNonEmpty(item.application_end_date),
          };

          if (
            limit > MAX_PER_COMPANY_PER_PORTAL &&
            (isOutOfScopeJobListing(record) ||
              isForeignLocationJob({ sourcePortal: "kalibrr", locationRaw: record.locationRaw }))
          ) {
            continue;
          }

          if (
            internOnly &&
            !/\b(?:internship|intern|internsip|magang|pkl|co-op|apprentice)\b/i.test(
              `${title} ${employmentTypeHint ?? ""}`,
            )
          ) {
            fallbackJobs.push(record);
            continue;
          }

          pushIfWithinCompanyCap(record);
        }
      }

      if (jobs.length < limit && fallbackJobs.length > 0) {
        for (const item of fallbackJobs) {
          if (jobs.length >= limit) {
            break;
          }
          pushIfWithinCompanyCap(item);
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
          warnings: warnings.length > 0 ? warnings : ["Kalibrr search returned 0 jobs"],
          status: "partial",
          errorSummary: "Empty Kalibrr jobs list",
        };
      }

      return {
        jobs,
        warnings,
        status: "success",
      };
    } catch (error) {
      const message =
        error instanceof Error ? redactScraperErrorMessage(error) : "Unknown Kalibrr error";
      options.logger?.error("Kalibrr adapter failed", { error: message });
      return {
        jobs: [],
        warnings: [message],
        status: "failed",
        errorSummary: message,
      };
    }
  },
};
