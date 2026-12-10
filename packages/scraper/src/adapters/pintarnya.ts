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
  firstFiniteNumber,
  firstIdString,
  firstNonEmpty,
  MAX_PER_COMPANY_PER_PORTAL,
  normalizeSkillEntries,
} from "./shared";

const PINTARNYA_HOST_LIVE_REGEX =
  /\b(?:host\s+live|live\s+host|live\s+streaming|live\s+entertaint?)\b/i;

const PINTARNYA_SEARCH_KEYWORDS = [
  "developer",
  "software",
  "programmer",
  "engineer",
  "data",
  "analyst",
  "ui ux",
  "desain",
  "digital marketing",
  "content",
  "finance",
  "accounting",
  "audit",
  "product",
  "hrd",
] as const;

const PINTARNYA_WHITE_COLLAR_CATEGORY_IDS = [17, 15, 20, 14, 22] as const;

const pintarnyaNamedSchema = z
  .object({
    id: z.union([z.number(), z.string()]).optional().nullable(),
    name: z.string().optional().nullable(),
  })
  .passthrough();

const pintarnyaEmployerSchema = z
  .object({
    id: z.union([z.number(), z.string()]).optional().nullable(),
    name: z.string().optional().nullable(),
    about: z.string().optional().nullable(),
    logo_url: z.string().optional().nullable(),
  })
  .passthrough();

const pintarnyaJobItemSchema = z
  .object({
    id: z.union([z.number(), z.string()]).optional().nullable(),
    slug: z.string().optional().nullable(),
    title: z.string().optional().nullable(),
    status: z.number().optional().nullable(),
    job_category_id: z.number().optional().nullable(),
    job_category: pintarnyaNamedSchema.optional().nullable(),
    type_of_employments: z.array(pintarnyaNamedSchema).optional().nullable(),
    type_of_work: pintarnyaNamedSchema.optional().nullable(),
    min_salary: z.union([z.number(), z.string()]).optional().nullable(),
    max_salary: z.union([z.number(), z.string()]).optional().nullable(),
    min_education_level: pintarnyaNamedSchema.optional().nullable(),
    years_of_experience: z.number().optional().nullable(),
    published_at: z.string().optional().nullable(),
    created_at: z.string().optional().nullable(),
    expired_at: z.string().optional().nullable(),
    employer: pintarnyaEmployerSchema.optional().nullable(),
    province: pintarnyaNamedSchema.optional().nullable(),
    city: pintarnyaNamedSchema.optional().nullable(),
    skills: z.array(pintarnyaNamedSchema).optional().nullable(),
  })
  .passthrough();

const pintarnyaListEnvelopeSchema = z
  .object({
    data: z
      .object({
        list: z.array(z.unknown()).optional(),
        pagination: z
          .object({
            page: z.number().optional().nullable(),
            total_page: z.number().optional().nullable(),
            total_data: z.number().optional().nullable(),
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

const pintarnyaNextDataSchema = z
  .object({
    props: z
      .object({
        pageProps: z
          .object({
            jobData: z
              .object({
                description: z.string().optional().nullable(),
                min_requirements: z.string().optional().nullable(),
                skills: z.array(pintarnyaNamedSchema).optional().nullable(),
              })
              .passthrough()
              .optional()
              .nullable(),
            jsonLd: z
              .object({
                description: z.string().optional().nullable(),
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

type PintarnyaJobItem = z.infer<typeof pintarnyaJobItemSchema>;

function isPintarnyaNonTargetTitle(title: string, categoryHint: string | null): boolean {
  if (PINTARNYA_HOST_LIVE_REGEX.test(title)) {
    return true;
  }
  return isOutOfScopeJobListing({ title, categoryHint });
}

function isPintarnyaExpired(expiredAt: string | null | undefined): boolean {
  if (!expiredAt) {
    return false;
  }
  const ms = Date.parse(expiredAt);
  return Number.isFinite(ms) && ms < Date.now();
}

export function extractPintarnyaDetailDescription(html: string): {
  description: string | null;
  qualificationsText: string | null;
  skills: string[];
} {
  const $ = cheerio.load(html);
  const nextRaw = $("script#__NEXT_DATA__").text().trim();
  if (nextRaw) {
    try {
      const parsed = pintarnyaNextDataSchema.safeParse(JSON.parse(nextRaw));
      if (parsed.success) {
        const pageProps = parsed.data.props?.pageProps;
        const jobData = pageProps?.jobData;
        const jsonLd = pageProps?.jsonLd;
        const description = firstNonEmpty(jobData?.description, jsonLd?.description);
        const qualificationsText = firstNonEmpty(jobData?.min_requirements);
        const skills = normalizeSkillEntries(jobData?.skills ?? []);
        if (description || qualificationsText || skills.length > 0) {
          return { description, qualificationsText, skills };
        }
      }
    } catch {
      // Fallback to JSON-LD tag below
    }
  }

  let ldDescription: string | null = null;
  $('script[type="application/ld+json"]').each((_idx, el) => {
    const raw = $(el).text().trim();
    if (!raw?.includes("JobPosting")) {
      return undefined;
    }
    try {
      const obj = JSON.parse(raw) as { description?: unknown };
      if (typeof obj.description === "string" && obj.description.trim()) {
        ldDescription = obj.description.trim();
        return false;
      }
    } catch {
      // Ignore malformed JSON-LD
    }
    return undefined;
  });

  return {
    description: ldDescription,
    qualificationsText: null,
    skills: [],
  };
}

function buildPintarnyaFallbackDescription(
  item: PintarnyaJobItem,
  companyName: string,
  locationRaw: string,
  skills: readonly string[],
): string {
  const parts = [
    `${item.title?.trim() ?? "Lowongan"} di ${companyName}.`,
    `Lokasi: ${locationRaw}.`,
    item.job_category?.name ? `Kategori: ${item.job_category.name}.` : null,
    item.min_education_level?.name ? `Pendidikan minimal: ${item.min_education_level.name}.` : null,
    skills.length > 0 ? `Keahlian: ${skills.join(", ")}.` : null,
    firstNonEmpty(item.employer?.about)
      ? `Tentang perusahaan: ${item.employer?.about?.trim()}`
      : null,
  ].filter(Boolean);
  return parts.join("\n");
}

function buildCanonicalPintarnyaUrl(item: PintarnyaJobItem, externalId: string): string {
  const slug = firstNonEmpty(item.slug);
  if (slug) {
    return `https://pintarnya.com/lowongan/${encodeURIComponent(slug)}`;
  }
  return `https://pintarnya.com/lowongan/${encodeURIComponent(externalId)}`;
}

export const pintarnyaAdapter: JobScraperAdapter = {
  portal: "pintarnya",
  displayName: "Pintarnya",
  allowedHosts: PORTAL_HOST_ALLOWLIST.pintarnya,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const maxCandidates = Math.min(limit, 360);
    const warnings: string[] = [];

    const endpoints: string[] = [];
    if (limit <= 20) {
      endpoints.push(
        "https://api.pintarnya.com/api/pk/job?page=1&page_size=20&search=developer",
        "https://api.pintarnya.com/api/pk/job?page=1&page_size=20&job_category=17",
      );
    } else {
      const searchPages = limit > 250 ? 2 : 1;
      for (const kw of PINTARNYA_SEARCH_KEYWORDS) {
        for (let page = 1; page <= searchPages; page += 1) {
          endpoints.push(
            `https://api.pintarnya.com/api/pk/job?page=${page}&page_size=20&search=${encodeURIComponent(kw)}`,
          );
        }
      }
      const categoryPages = limit > 250 ? 6 : 3;
      for (const catId of PINTARNYA_WHITE_COLLAR_CATEGORY_IDS) {
        for (let page = 1; page <= categoryPages; page += 1) {
          endpoints.push(
            `https://api.pintarnya.com/api/pk/job?page=${page}&page_size=20&job_category=${catId}`,
          );
        }
      }
    }

    const candidates: PintarnyaJobItem[] = [];
    const seenIds = new Set<string>();
    const companyCounts = new Map<string, number>();
    let sawAnyOk = false;
    let lastErrorStatus: string | null = null;
    let consecutiveErrors = 0;

    try {
      for (const endpoint of endpoints) {
        if (candidates.length >= maxCandidates) {
          break;
        }

        const response = await politeFetch(endpoint, {
          allowedHosts: this.allowedHosts,
          timeoutMs: options.timeoutMs,
          delayMs: options.requestDelayMs ?? ([400, 750] as const),
          userAgent: options.userAgent,
          fetchImpl: options.fetchImpl,
          dnsLookup: options.dnsLookup,
          logger: options.logger,
        });

        if (!response.ok) {
          lastErrorStatus = `HTTP ${response.status}`;
          warnings.push(`Pintarnya returned HTTP ${response.status}`);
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
        const envelope = pintarnyaListEnvelopeSchema.safeParse(json);
        const rawList = envelope.success ? (envelope.data.data?.list ?? []) : [];

        for (const rawItem of rawList) {
          if (candidates.length >= maxCandidates) {
            break;
          }
          const parsed = pintarnyaJobItemSchema.safeParse(rawItem);
          if (!parsed.success) {
            continue;
          }
          const item = parsed.data;
          if (item.status !== undefined && item.status !== null && item.status !== 2) {
            continue;
          }
          if (isPintarnyaExpired(item.expired_at)) {
            continue;
          }

          const externalId = firstIdString(item.id);
          const title = firstNonEmpty(item.title);
          if (!externalId || !title || seenIds.has(externalId)) {
            continue;
          }

          const categoryHint = firstNonEmpty(item.job_category?.name);
          if (isPintarnyaNonTargetTitle(title, categoryHint)) {
            continue;
          }

          const companyName = firstNonEmpty(item.employer?.name) ?? "Perusahaan di Pintarnya";
          const companyKey = companyName.toLowerCase();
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
            ? `Pintarnya failed (${lastErrorStatus})`
            : "Pintarnya failed to respond",
        };
      }

      const jobs: RawScrapedJob[] = [];
      let detailFailCount = 0;

      for (const item of candidates) {
        if (jobs.length >= limit) {
          break;
        }
        const externalId = firstIdString(item.id);
        const title = firstNonEmpty(item.title);
        if (!externalId || !title) {
          continue;
        }

        const sourceUrl = buildCanonicalPintarnyaUrl(item, externalId);
        const companyName = firstNonEmpty(item.employer?.name) ?? "Perusahaan di Pintarnya";
        const locationRaw =
          [firstNonEmpty(item.city?.name), firstNonEmpty(item.province?.name), "Indonesia"]
            .filter(Boolean)
            .join(", ") || "Indonesia";

        let detailDesc: string | null = null;
        let qualificationsText: string | null = null;
        let detailSkills: string[] = [];

        if (detailFailCount < 5) {
          try {
            const detailRes = await politeFetch(sourceUrl, {
              allowedHosts: this.allowedHosts,
              timeoutMs: options.timeoutMs,
              delayMs: options.requestDelayMs ?? ([180, 380] as const),
              userAgent: options.userAgent,
              fetchImpl: options.fetchImpl,
              dnsLookup: options.dnsLookup,
              logger: options.logger,
            });
            if (detailRes.ok) {
              const html = await detailRes.text();
              const extracted = extractPintarnyaDetailDescription(html);
              detailDesc = extracted.description;
              qualificationsText = extracted.qualificationsText;
              detailSkills = extracted.skills;
              detailFailCount = 0;
            } else {
              detailFailCount += 1;
            }
          } catch {
            detailFailCount += 1;
          }
        }

        const listSkills = normalizeSkillEntries(item.skills ?? []);
        const rawSkills = [...new Set([...listSkills, ...detailSkills])];
        const minSal = firstFiniteNumber(item.min_salary);
        const maxSal = firstFiniteNumber(item.max_salary);
        const salaryMin = minSal !== null && minSal >= 100_000 ? Math.round(minSal) : null;
        const salaryMax = maxSal !== null && maxSal >= 100_000 ? Math.round(maxSal) : null;

        const employmentTypeHint =
          normalizeSkillEntries(item.type_of_employments ?? []).join(" ") || null;

        const descriptionRaw =
          firstNonEmpty(detailDesc) ??
          buildPintarnyaFallbackDescription(item, companyName, locationRaw, rawSkills);

        jobs.push({
          sourcePortal: "pintarnya",
          externalId,
          sourceUrl,
          title,
          companyName,
          companyLogoUrl: firstNonEmpty(item.employer?.logo_url),
          locationRaw,
          descriptionRaw,
          qualificationsText,
          rawSkills,
          workModeHint: firstNonEmpty(item.type_of_work?.name),
          employmentTypeHint,
          categoryHint: firstNonEmpty(item.job_category?.name),
          salaryMin,
          salaryMax,
          salaryCurrency: salaryMin !== null || salaryMax !== null ? "IDR" : null,
          postedAt: firstNonEmpty(item.published_at, item.created_at),
          expiresAt: firstNonEmpty(item.expired_at),
        });
      }

      if (detailFailCount > 0) {
        warnings.push(`Pintarnya detail enrichment skipped/failed for ${detailFailCount} requests`);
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
