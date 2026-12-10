import * as cheerio from "cheerio";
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
  firstNonEmpty,
  MAX_PER_COMPANY_PER_PORTAL,
  trimTrailingChar,
} from "./shared";

const CHALLENGE_MARKERS = [
  "cf-browser-verification",
  "just a moment",
  "enable javascript and cookies",
  "__cf_chl_",
  "checking your browser",
  "attention required!",
];

const jsonLdJobPostingSchema = z
  .object({
    "@type": z.union([z.string(), z.array(z.string())]).optional(),
    identifier: z
      .union([
        z.string(),
        z.object({ value: z.union([z.string(), z.number()]).optional() }).passthrough(),
      ])
      .optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    url: z.string().optional(),
    datePosted: z.string().optional(),
    validThrough: z.string().optional().nullable(),
    employmentType: z.union([z.string(), z.array(z.string())]).optional(),
    hiringOrganization: z
      .object({
        name: z.string().optional(),
        logo: z.string().optional(),
      })
      .passthrough()
      .optional(),
    jobLocation: z
      .union([
        z
          .object({
            address: z
              .object({
                addressLocality: z.string().optional(),
                addressRegion: z.string().optional(),
                addressCountry: z.string().optional(),
              })
              .passthrough()
              .optional(),
          })
          .passthrough(),
        z.array(z.unknown()),
      ])
      .optional(),
  })
  .passthrough();

function isJsChallenge(status: number, html: string): boolean {
  if (status === 403 || status === 429 || status === 503) {
    return true;
  }
  const lower = html.slice(0, 8000).toLowerCase();
  return CHALLENGE_MARKERS.some((marker) => lower.includes(marker));
}

function buildCanonicalTiaUrl(rawUrl: string | undefined, slugFallback: string): string {
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl, "https://www.techinasia.com");
      if (parsed.hostname === "www.techinasia.com" || parsed.hostname === "techinasia.com") {
        parsed.protocol = "https:";
        parsed.hostname = "www.techinasia.com";
        parsed.search = "";
        parsed.hash = "";
        parsed.pathname = trimTrailingChar(parsed.pathname, "/") || "/";
        return parsed.toString();
      }
    } catch {
      // Fallback below
    }
  }
  return `https://www.techinasia.com/jobs/${encodeURIComponent(slugFallback)}`;
}

export function parseTechInAsiaHtml(html: string, limit: number): RawScrapedJob[] {
  const $ = cheerio.load(html);
  const jobs: RawScrapedJob[] = [];
  const seenIds = new Set<string>();

  $('script[type="application/ld+json"]').each((_idx, el) => {
    if (jobs.length >= limit) {
      return false;
    }
    const rawJson = $(el).text().trim();
    if (!rawJson) {
      return undefined;
    }
    try {
      const parsedJson: unknown = JSON.parse(rawJson);
      const candidates = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
      for (const candidate of candidates) {
        if (jobs.length >= limit) {
          break;
        }
        const validated = jsonLdJobPostingSchema.safeParse(candidate);
        if (!validated.success) {
          continue;
        }
        const item = validated.data;
        const typeVal = Array.isArray(item["@type"])
          ? item["@type"].join(" ")
          : (item["@type"] ?? "");
        if (!typeVal.toLowerCase().includes("jobposting") || !item.title) {
          continue;
        }

        const idVal =
          typeof item.identifier === "string"
            ? item.identifier
            : item.identifier?.value !== undefined
              ? String(item.identifier.value)
              : null;
        const canonicalUrl = buildCanonicalTiaUrl(item.url, idVal ?? item.title);
        const externalId =
          idVal ?? canonicalUrl.split("/").filter(Boolean).pop() ?? `tia-${jobs.length + 1}`;
        if (seenIds.has(externalId)) {
          continue;
        }
        seenIds.add(externalId);

        const locationObj =
          item.jobLocation && !Array.isArray(item.jobLocation) ? item.jobLocation : null;
        const locationRaw =
          [
            locationObj?.address?.addressLocality,
            locationObj?.address?.addressRegion,
            locationObj?.address?.addressCountry,
          ]
            .filter(Boolean)
            .join(", ") || "Indonesia";

        const employmentTypeHint = Array.isArray(item.employmentType)
          ? item.employmentType.join(" ")
          : (item.employmentType ?? null);

        jobs.push({
          sourcePortal: "techinasia",
          externalId,
          sourceUrl: canonicalUrl,
          title: item.title.trim(),
          companyName: firstNonEmpty(item.hiringOrganization?.name) ?? "Startup Tech in Asia",
          companyLogoUrl: firstNonEmpty(item.hiringOrganization?.logo),
          locationRaw,
          descriptionRaw: item.description?.trim() || `${item.title.trim()} at Tech in Asia.`,
          employmentTypeHint,
          postedAt: item.datePosted ?? null,
          expiresAt: item.validThrough ?? null,
        });
      }
    } catch {
      // Ignore invalid JSON-LD blocks
    }
    return undefined;
  });

  if (jobs.length > 0) {
    return jobs;
  }

  $('a[href*="/jobs/"]').each((_idx, el) => {
    if (jobs.length >= limit) {
      return false;
    }
    const anchor = $(el);
    const href = anchor.attr("href");
    const title = anchor.text().replace(/\s+/g, " ").trim();
    if (!href || !title || title.length < 3 || href === "/jobs" || href === "/jobs/") {
      return undefined;
    }
    const canonicalUrl = buildCanonicalTiaUrl(href, title);
    const externalId = canonicalUrl.split("/").filter(Boolean).pop();
    if (!externalId || seenIds.has(externalId)) {
      return undefined;
    }
    seenIds.add(externalId);

    jobs.push({
      sourcePortal: "techinasia",
      externalId,
      sourceUrl: canonicalUrl,
      title,
      companyName: "Tech in Asia Partner",
      locationRaw: "Indonesia",
      descriptionRaw: `Lowongan ${title} terdaftar di Tech in Asia Jobs.`,
    });

    return undefined;
  });

  return jobs;
}

const TIA_BROWSER_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const tiaApiPostingSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    description: z.string().optional().nullable(),
    is_remote: z.boolean().optional().nullable(),
    work_arrangement: z.string().optional().nullable(),
    is_salary_visible: z.boolean().optional().nullable(),
    salary_min: z.union([z.number(), z.string()]).optional().nullable(),
    salary_max: z.union([z.number(), z.string()]).optional().nullable(),
    period: z.string().optional().nullable(),
    experience_min: z.number().optional().nullable(),
    experience_max: z.number().optional().nullable(),
    published_at: z.string().optional().nullable(),
    expires_at: z.string().optional().nullable(),
    expired_at: z.string().optional().nullable(),
    city: z
      .object({
        name: z.string().optional().nullable(),
        country: z
          .object({
            name: z.string().optional().nullable(),
          })
          .passthrough()
          .optional()
          .nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    company: z
      .object({
        name: z.string().optional().nullable(),
        entity: z
          .object({
            images: z
              .array(
                z
                  .object({
                    url: z.string().optional().nullable(),
                    type: z.string().optional().nullable(),
                  })
                  .passthrough(),
              )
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
    currency: z
      .object({
        currency_code: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    job_skills: z
      .array(
        z
          .object({
            name: z.string().optional().nullable(),
          })
          .passthrough(),
      )
      .optional()
      .nullable(),
    job_type: z
      .object({
        name: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    position: z
      .object({
        name: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
  })
  .passthrough();

const tiaApiEnvelopeSchema = z
  .object({
    data: z.array(z.unknown()),
  })
  .passthrough();

function toFinitePositiveNumber(value: number | string | null | undefined): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
  }
  return null;
}

export const techinasiaAdapter: JobScraperAdapter = {
  portal: "techinasia",
  displayName: "Tech in Asia",
  allowedHosts: PORTAL_HOST_ALLOWLIST.techinasia,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const maxPages = Math.min(25, Math.max(2, Math.ceil(limit / 15) + 2));
    const jobs: RawScrapedJob[] = [];
    const seenIds = new Set<string>();
    const companyCounts = new Map<string, number>();
    const warnings: string[] = [];

    const passes: Array<{ extraQuery: string; maxPages: number; isFiltered: boolean }> = [
      { extraQuery: "&experience_max=0", maxPages: 2, isFiltered: true },
      { extraQuery: "&experience_max=1", maxPages: 3, isFiltered: true },
      { extraQuery: "&experience_max=2", maxPages: 3, isFiltered: true },
      { extraQuery: "", maxPages, isFiltered: false },
    ];

    try {
      for (const pass of passes) {
        let consecutiveZeroAdded = 0;
        for (let page = 1; page <= pass.maxPages; page += 1) {
          if (jobs.length >= limit) {
            break;
          }

          const endpoint = `https://www.techinasia.com/api/2.0/job-postings?page=${page}&limit=25${pass.extraQuery}`;
          const response = await politeFetch(endpoint, {
            allowedHosts: this.allowedHosts,
            timeoutMs: options.timeoutMs,
            delayMs: options.requestDelayMs,
            headers: {
              "User-Agent": options.userAgent ?? TIA_BROWSER_USER_AGENT,
              Accept: "application/json, text/html;q=0.9, */*;q=0.8",
            },
            fetchImpl: options.fetchImpl,
            dnsLookup: options.dnsLookup,
            logger: options.logger,
          });

          const rawBody = await response.text();
          if (isJsChallenge(response.status, rawBody)) {
            if (jobs.length > 0) {
              warnings.push(`Tech in Asia stopped at page ${page} due to JS challenge`);
              break;
            }
            return {
              jobs: [],
              warnings: ["Tech in Asia protected by JS challenge — skipped politely"],
              status: "partial",
              errorSummary: `JS challenge / HTTP ${response.status}`,
            };
          }

          if (!response.ok) {
            if (jobs.length > 0) {
              warnings.push(`Tech in Asia page ${page} returned HTTP ${response.status}`);
              break;
            }
            return {
              jobs: [],
              warnings: [`Tech in Asia returned HTTP ${response.status}`],
              status: "failed",
              errorSummary: `HTTP ${response.status}`,
            };
          }

          if (rawBody.trimStart().startsWith("<")) {
            const htmlJobs = parseTechInAsiaHtml(rawBody, limit);
            if (htmlJobs.length === 0) {
              return {
                jobs: [],
                warnings: ["No valid Tech in Asia job items extracted"],
                status: "partial",
                errorSummary: "No valid Tech in Asia job items extracted",
              };
            }
            return {
              jobs: htmlJobs,
              warnings,
              status: "success",
            };
          }

          let parsedJson: unknown;
          try {
            parsedJson = JSON.parse(rawBody);
          } catch {
            warnings.push(`Tech in Asia page ${page} returned invalid JSON`);
            break;
          }

          const envelope = tiaApiEnvelopeSchema.safeParse(parsedJson);
          if (!envelope.success || envelope.data.data.length === 0) {
            break;
          }

          let addedInPage = 0;
          for (const entry of envelope.data.data) {
            if (jobs.length >= limit) {
              break;
            }
            const validated = tiaApiPostingSchema.safeParse(entry);
            if (!validated.success) {
              continue;
            }
            const item = validated.data;
            const externalId = item.id.trim();
            const title = item.title.trim();
            if (!externalId || !title || seenIds.has(externalId)) {
              continue;
            }

            const countryName = firstNonEmpty(item.city?.country?.name);
            const isIndonesia = countryName !== null && /\bindonesia\b/i.test(countryName);
            const isRemoteGlobal = Boolean(item.is_remote) && countryName === null;
            if (!isIndonesia && !isRemoteGlobal) {
              continue;
            }

            seenIds.add(externalId);
            addedInPage += 1;

            const cityName = firstNonEmpty(item.city?.name);
            const locationRaw =
              [cityName, countryName].filter(Boolean).join(", ") ||
              (item.is_remote ? "Remote Global" : "Indonesia");

            const companyName = firstNonEmpty(item.company?.name) ?? "Startup Tech in Asia";
            const avatarImage = item.company?.entity?.images?.find(
              (img) => img.type === "avatar" && img.url,
            );
            const companyLogoUrl = firstNonEmpty(avatarImage?.url);

            const rawSkills = (item.job_skills ?? [])
              .map((s) => firstNonEmpty(s.name))
              .filter((s): s is string => s !== null);

            const workModeHint =
              firstNonEmpty(item.work_arrangement) ?? (item.is_remote ? "remote" : null);
            const employmentTypeHint = firstNonEmpty(item.job_type?.name);
            const categoryHint = firstNonEmpty(item.position?.name);

            const showMonthlySalary =
              Boolean(item.is_salary_visible) &&
              (!item.period || item.period.toUpperCase() === "MONTHLY");
            const salaryMin = showMonthlySalary ? toFinitePositiveNumber(item.salary_min) : null;
            const salaryMax = showMonthlySalary ? toFinitePositiveNumber(item.salary_max) : null;
            const salaryCurrency = firstNonEmpty(item.currency?.currency_code) ?? "IDR";

            const expHintLine =
              typeof item.experience_min === "number" && item.experience_min === 0
                ? "Terbuka untuk fresh graduate / 0 tahun pengalaman."
                : typeof item.experience_min === "number" &&
                    item.experience_min >= 1 &&
                    typeof item.experience_max === "number" &&
                    item.experience_max <= 2
                  ? `Pengalaman kerja ${item.experience_min}–${item.experience_max} tahun (junior / entry level).`
                  : null;
            const descriptionRaw =
              [firstNonEmpty(item.description), expHintLine].filter(Boolean).join("\n\n") ||
              `Lowongan ${title} di ${companyName}.`;

            const record: RawScrapedJob = {
              sourcePortal: "techinasia",
              externalId,
              sourceUrl: `https://www.techinasia.com/jobs/${encodeURIComponent(externalId)}`,
              title,
              companyName,
              companyLogoUrl,
              locationRaw,
              descriptionRaw,
              rawSkills,
              workModeHint,
              employmentTypeHint,
              categoryHint,
              salaryMin,
              salaryMax,
              salaryCurrency,
              postedAt: firstNonEmpty(item.published_at),
              expiresAt: firstNonEmpty(item.expires_at, item.expired_at),
            };

            if (limit > MAX_PER_COMPANY_PER_PORTAL && isOutOfScopeJobListing(record)) {
              continue;
            }
            const compKey = companyName.trim().toLowerCase();
            if (limit > MAX_PER_COMPANY_PER_PORTAL && compKey) {
              const count = companyCounts.get(compKey) ?? 0;
              if (count >= MAX_PER_COMPANY_PER_PORTAL) {
                continue;
              }
              companyCounts.set(compKey, count + 1);
            }

            jobs.push(record);
          }

          if (pass.isFiltered) {
            if (envelope.data.data.length < 25 || addedInPage === 0) {
              break;
            }
          } else {
            if (page > 1 && envelope.data.data.length < 25) {
              break;
            }
            consecutiveZeroAdded = addedInPage === 0 ? consecutiveZeroAdded + 1 : 0;
            if (consecutiveZeroAdded >= 2) {
              break;
            }
          }
        }
        if (jobs.length >= limit) {
          break;
        }
      }

      if (jobs.length === 0) {
        return {
          jobs: [],
          warnings:
            warnings.length > 0
              ? warnings
              : ["No valid Tech in Asia Indonesia job items extracted"],
          status: "partial",
          errorSummary: "No valid Tech in Asia job items extracted",
        };
      }

      return {
        jobs,
        warnings,
        status: "success",
      };
    } catch (error) {
      const message =
        error instanceof Error ? redactScraperErrorMessage(error) : "Unknown Tech in Asia error";
      options.logger?.error("Tech in Asia adapter failed", { error: message });
      return {
        jobs: [],
        warnings: [message],
        status: "failed",
        errorSummary: message,
      };
    }
  },
};
