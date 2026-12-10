import * as cheerio from "cheerio";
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
  firstNonEmpty,
  MAX_PER_COMPANY_PER_PORTAL,
  trimTrailingChar,
} from "./shared";

const KITALULUS_KEYWORDS = [
  "software",
  "developer",
  "frontend",
  "backend",
  "fullstack",
  "qa",
  "devops",
  "data",
  "analyst",
  "ui ux",
  "graphic design",
  "digital marketing",
  "content creator",
  "social media",
  "seo",
  "product manager",
  "project manager",
  "finance",
  "accounting",
  "tax",
  "hrd",
  "admin",
] as const;

const KITALULUS_PROMO_SLUG_OR_TITLE_REGEX =
  /(?:misi[-\s]+seru|dapatkan[-\s]+reward|seri[-\s]+(?:i|ii|iii|iv|v|vi|vii|viii|ix|x)\b)/i;

const KITALULUS_HOST_LIVE_REGEX = /\b(?:host\s+live|live\s+host|live\s+streaming|entertaiment)\b/i;

const kitalulusJobPostingSchema = z
  .object({
    "@type": z.union([z.string(), z.array(z.string())]).optional(),
    title: z.string().optional().nullable(),
    description: z.string().optional().nullable(),
    datePosted: z.string().optional().nullable(),
    validThrough: z.string().optional().nullable(),
    employmentType: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .nullable(),
    jobLocationType: z.string().optional().nullable(),
    hiringOrganization: z
      .object({
        name: z.string().optional().nullable(),
        logo: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    jobLocation: z
      .union([
        z
          .object({
            address: z
              .object({
                addressLocality: z.string().optional().nullable(),
                addressRegion: z.string().optional().nullable(),
                addressCountry: z.string().optional().nullable(),
              })
              .passthrough()
              .optional()
              .nullable(),
          })
          .passthrough(),
        z.array(z.unknown()),
      ])
      .optional()
      .nullable(),
    baseSalary: z
      .object({
        currency: z.string().optional().nullable(),
        value: z
          .object({
            unitText: z.string().optional().nullable(),
            value: z.union([z.number(), z.string()]).optional().nullable(),
            minValue: z.union([z.number(), z.string()]).optional().nullable(),
            maxValue: z.union([z.number(), z.string()]).optional().nullable(),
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

function extractSlugFromHref(href: string): string | null {
  try {
    const parsed = new URL(href, "https://www.kitalulus.com");
    if (parsed.hostname !== "www.kitalulus.com" && parsed.hostname !== "kitalulus.com") {
      return null;
    }
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length < 3 || segments[0] !== "lowongan" || segments[1] !== "detail") {
      return null;
    }
    const slug = segments[2]?.trim() ?? "";
    if (!slug || KITALULUS_PROMO_SLUG_OR_TITLE_REGEX.test(slug)) {
      return null;
    }
    return trimTrailingChar(slug, "/");
  } catch {
    return null;
  }
}

function slugToTitleHint(slug: string): string {
  return slug
    .replace(/-[a-z0-9]{4}$/i, "")
    .replace(/-/g, " ")
    .trim();
}

export function extractKitaLulusDetailLinks(html: string): Array<{
  slug: string;
  canonicalUrl: string;
  titleHint: string;
}> {
  const $ = cheerio.load(html);
  const results: Array<{ slug: string; canonicalUrl: string; titleHint: string }> = [];
  const seen = new Set<string>();

  $('a[href*="/lowongan/detail/"]').each((_idx, el) => {
    const href = $(el).attr("href");
    if (!href) {
      return undefined;
    }
    const slug = extractSlugFromHref(href);
    if (!slug || seen.has(slug)) {
      return undefined;
    }
    const titleHint = slugToTitleHint(slug);
    if (
      KITALULUS_PROMO_SLUG_OR_TITLE_REGEX.test(titleHint) ||
      KITALULUS_HOST_LIVE_REGEX.test(titleHint) ||
      isOutOfScopeJobListing({ title: titleHint })
    ) {
      return undefined;
    }

    seen.add(slug);
    results.push({
      slug,
      canonicalUrl: `https://www.kitalulus.com/lowongan/detail/${encodeURIComponent(slug)}`,
      titleHint,
    });
    return undefined;
  });

  return results;
}

export function parseKitaLulusDetailHtml(
  html: string,
  slug: string,
  canonicalUrl: string,
): RawScrapedJob | null {
  const $ = cheerio.load(html);
  let matchedPosting: z.infer<typeof kitalulusJobPostingSchema> | null = null;

  $('script[type="application/ld+json"]').each((_idx, el) => {
    const raw = $(el).text().trim();
    if (!raw) {
      return undefined;
    }
    try {
      const parsedJson: unknown = JSON.parse(raw);
      const candidates = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
      for (const candidate of candidates) {
        const validated = kitalulusJobPostingSchema.safeParse(candidate);
        if (!validated.success) {
          continue;
        }
        const typeVal = Array.isArray(validated.data["@type"])
          ? validated.data["@type"].join(" ")
          : (validated.data["@type"] ?? "");
        if (typeVal.toLowerCase().includes("jobposting") && validated.data.title) {
          matchedPosting = validated.data;
          return false;
        }
      }
    } catch {
      // Ignore invalid JSON-LD blocks
    }
    return undefined;
  });

  if (!matchedPosting) {
    return null;
  }

  const item: z.infer<typeof kitalulusJobPostingSchema> = matchedPosting;
  const title = firstNonEmpty(item.title);
  if (!title) {
    return null;
  }

  if (
    KITALULUS_PROMO_SLUG_OR_TITLE_REGEX.test(title) ||
    KITALULUS_HOST_LIVE_REGEX.test(title) ||
    isOutOfScopeJobListing({ title })
  ) {
    return null;
  }

  if (item.validThrough) {
    const expiryMs = Date.parse(item.validThrough);
    if (Number.isFinite(expiryMs) && expiryMs < Date.now()) {
      return null;
    }
  }

  const companyName = firstNonEmpty(item.hiringOrganization?.name) ?? "Perusahaan di KitaLulus";
  if (companyName.toLowerCase() === "kitalulus" && /\bmisi\b/i.test(title)) {
    return null;
  }

  const rawLogo = firstNonEmpty(item.hiringOrganization?.logo);
  const companyLogoUrl =
    rawLogo && !rawLogo.includes("/images/vacancy/job-posting-banner") ? rawLogo : null;

  const locationObj =
    item.jobLocation && !Array.isArray(item.jobLocation) ? item.jobLocation : null;
  const locationRaw =
    [
      firstNonEmpty(locationObj?.address?.addressLocality),
      firstNonEmpty(locationObj?.address?.addressRegion),
      "Indonesia",
    ]
      .filter(Boolean)
      .join(", ") || "Indonesia";

  if (isForeignLocationJob({ sourcePortal: "kitalulus", locationRaw })) {
    return null;
  }

  let salaryMin: number | null = null;
  let salaryMax: number | null = null;
  let salaryCurrency: string | null = null;
  const baseCurrency = item.baseSalary?.currency?.toUpperCase() ?? null;
  const salaryVal = item.baseSalary?.value;
  const unitText = salaryVal?.unitText?.toUpperCase() ?? "MONTH";
  if (baseCurrency === "IDR" && unitText === "MONTH" && salaryVal) {
    const rawMin = firstFiniteNumber(salaryVal.minValue, salaryVal.value);
    const rawMax = firstFiniteNumber(salaryVal.maxValue, salaryVal.value);
    if (rawMin !== null && rawMin >= 100_000) {
      salaryMin = Math.round(rawMin);
    }
    if (rawMax !== null && rawMax >= 100_000) {
      salaryMax = Math.round(rawMax);
    }
    if (salaryMin !== null || salaryMax !== null) {
      salaryCurrency = "IDR";
    }
  }

  const employmentTypeHint = Array.isArray(item.employmentType)
    ? item.employmentType.join(" ")
    : firstNonEmpty(item.employmentType);

  const workModeHint = item.jobLocationType?.toUpperCase() === "TELECOMMUTE" ? "remote" : null;

  return {
    sourcePortal: "kitalulus",
    externalId: slug,
    sourceUrl: canonicalUrl,
    title,
    companyName,
    companyLogoUrl,
    locationRaw,
    descriptionRaw:
      firstNonEmpty(item.description) ?? `${title} di ${companyName} (${locationRaw}).`,
    workModeHint,
    employmentTypeHint,
    salaryMin,
    salaryMax,
    salaryCurrency,
    postedAt: firstNonEmpty(item.datePosted),
    expiresAt: firstNonEmpty(item.validThrough),
  };
}

export const kitalulusAdapter: JobScraperAdapter = {
  portal: "kitalulus",
  displayName: "KitaLulus",
  allowedHosts: PORTAL_HOST_ALLOWLIST.kitalulus,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const maxCandidates = Math.min(limit, 320);
    const keywords = limit <= 20 ? KITALULUS_KEYWORDS.slice(0, 2) : KITALULUS_KEYWORDS;
    const warnings: string[] = [];

    const candidates: Array<{ slug: string; canonicalUrl: string }> = [];
    const seenSlugs = new Set<string>();
    let sawAnyOk = false;
    let lastErrorStatus: string | null = null;
    let consecutiveErrors = 0;

    try {
      for (const kw of keywords) {
        if (candidates.length >= maxCandidates) {
          break;
        }
        const searchUrl = `https://www.kitalulus.com/lowongan?keyword=${encodeURIComponent(kw)}`;
        const response = await politeFetch(searchUrl, {
          allowedHosts: this.allowedHosts,
          timeoutMs: options.timeoutMs,
          delayMs: options.requestDelayMs ?? ([450, 850] as const),
          userAgent: options.userAgent,
          fetchImpl: options.fetchImpl,
          dnsLookup: options.dnsLookup,
          logger: options.logger,
        });

        if (!response.ok) {
          lastErrorStatus = `HTTP ${response.status}`;
          warnings.push(`KitaLulus returned HTTP ${response.status}`);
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
        const html = await response.text();
        const links = extractKitaLulusDetailLinks(html);
        for (const link of links) {
          if (candidates.length >= maxCandidates) {
            break;
          }
          if (seenSlugs.has(link.slug)) {
            continue;
          }
          seenSlugs.add(link.slug);
          candidates.push({ slug: link.slug, canonicalUrl: link.canonicalUrl });
        }
      }

      if (!sawAnyOk && candidates.length === 0) {
        return {
          jobs: [],
          warnings,
          status: "failed",
          errorSummary: lastErrorStatus
            ? `KitaLulus failed (${lastErrorStatus})`
            : "KitaLulus failed to respond",
        };
      }

      const jobs: RawScrapedJob[] = [];
      const companyCounts = new Map<string, number>();
      let detailFailCount = 0;

      for (const candidate of candidates) {
        if (jobs.length >= limit) {
          break;
        }
        if (detailFailCount >= 5) {
          break;
        }

        try {
          const detailRes = await politeFetch(candidate.canonicalUrl, {
            allowedHosts: this.allowedHosts,
            timeoutMs: options.timeoutMs,
            delayMs: options.requestDelayMs ?? ([200, 420] as const),
            userAgent: options.userAgent,
            fetchImpl: options.fetchImpl,
            dnsLookup: options.dnsLookup,
            logger: options.logger,
          });
          if (!detailRes.ok) {
            detailFailCount += 1;
            continue;
          }

          detailFailCount = 0;
          const html = await detailRes.text();
          const mapped = parseKitaLulusDetailHtml(html, candidate.slug, candidate.canonicalUrl);
          if (!mapped) {
            continue;
          }

          const companyKey = mapped.companyName.toLowerCase();
          const currentCount = companyCounts.get(companyKey) ?? 0;
          if (currentCount >= MAX_PER_COMPANY_PER_PORTAL) {
            continue;
          }
          companyCounts.set(companyKey, currentCount + 1);
          jobs.push(mapped);
        } catch {
          detailFailCount += 1;
        }
      }

      if (detailFailCount > 0) {
        warnings.push(`KitaLulus detail fetch failed for ${detailFailCount} pages`);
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
