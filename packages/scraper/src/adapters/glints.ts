import * as cheerio from "cheerio";
import { PORTAL_HOST_ALLOWLIST, politeFetch, redactScraperErrorMessage } from "../polite-http";
import type {
  AdapterFetchOptions,
  AdapterFetchResult,
  JobScraperAdapter,
  RawScrapedJob,
} from "../types";
import { clampAdapterLimit, sanitizeSlugSegment } from "./shared";

const CHALLENGE_MARKERS = [
  "cf-browser-verification",
  "just a moment",
  "enable javascript and cookies",
  "__cf_chl_",
  "attention required!",
];

function isBotChallengePage(status: number, html: string): boolean {
  if (status === 403 || status === 429 || status === 503) {
    return true;
  }
  const lower = html.slice(0, 8000).toLowerCase();
  return CHALLENGE_MARKERS.some((marker) => lower.includes(marker));
}

function parseGlintsJobUrl(href: string): {
  externalId: string;
  canonicalUrl: string;
} | null {
  try {
    const parsed = new URL(href, "https://glints.com");
    if (parsed.hostname !== "glints.com" && parsed.hostname !== "www.glints.com") {
      return null;
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    const jobsIndex = segments.indexOf("jobs");
    if (jobsIndex === -1) {
      return null;
    }

    const afterJobs = segments.slice(jobsIndex + 1);
    if (afterJobs.length >= 2) {
      const slug = sanitizeSlugSegment(afterJobs[0] ?? "job") || "job";
      const externalId = afterJobs[afterJobs.length - 1]?.trim() ?? "";
      if (!externalId) {
        return null;
      }
      return {
        externalId,
        canonicalUrl: `https://glints.com/id/opportunities/jobs/${encodeURIComponent(slug)}/${encodeURIComponent(externalId)}`,
      };
    }

    if (afterJobs.length === 1) {
      const externalId = afterJobs[0]?.trim() ?? "";
      if (!externalId || externalId === "explore") {
        return null;
      }
      return {
        externalId,
        canonicalUrl: `https://glints.com/id/opportunities/jobs/${encodeURIComponent(externalId)}`,
      };
    }

    return null;
  } catch {
    return null;
  }
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function cleanGlintsCompanyName(rawCompanyName: string, locationRaw: string): string {
  const company = collapseWhitespace(rawCompanyName);
  const location = collapseWhitespace(locationRaw);
  if (!company) {
    return "";
  }
  if (!location || company.length <= location.length) {
    return company;
  }

  if (company.endsWith(location)) {
    const prefix = company.slice(0, company.length - location.length);
    // Only strip when glued directly without whitespace/delimiter so names like "PT Bank Indonesia" stay intact
    if (prefix.length >= 2 && !/[\s\-–—|,•·/]$/.test(prefix)) {
      const cleaned = prefix.trim();
      if (cleaned.length >= 2) {
        return cleaned;
      }
    }
  }

  return company;
}

export function parseGlintsHtml(html: string, limit: number): RawScrapedJob[] {
  const $ = cheerio.load(html);
  const jobs: RawScrapedJob[] = [];
  const seenExternalIds = new Set<string>();

  const cardSelectors = [
    '[class*="CompactJobCard"]',
    '[data-testid="job-card"]',
    ".job-search-results_job-card_link",
    "article",
  ];

  let cardNodes = $(cardSelectors.join(", "));
  if (cardNodes.length === 0) {
    cardNodes = $('a[href*="/id/opportunities/jobs/"]').parent();
  }

  const companySelectors = [
    '[data-cy="company_name_job_card"]',
    'a[href*="/companies/"]',
    '[class*="CompanyName"]',
    'a[class*="CompanyLink"]',
    '[class*="CompanyLink"]',
  ];

  cardNodes.each((_idx, el) => {
    if (jobs.length >= limit) {
      return false;
    }

    const card = $(el);
    const linkEl = card.is('a[href*="/id/opportunities/jobs/"]')
      ? card
      : card.find('a[href*="/id/opportunities/jobs/"]').first();

    const href = linkEl.attr("href");
    if (!href) {
      return undefined;
    }

    const parsedUrl = parseGlintsJobUrl(href);
    if (!parsedUrl || seenExternalIds.has(parsedUrl.externalId)) {
      return undefined;
    }

    const title =
      linkEl.attr("title")?.trim() ||
      linkEl.find("h2, h3, [class*='JobTitle']").text().trim() ||
      linkEl.text().trim();
    if (!title || title.length < 2) {
      return undefined;
    }

    seenExternalIds.add(parsedUrl.externalId);

    const locationRaw =
      collapseWhitespace(card.find('[data-cy="location_job_card"]').first().text()) ||
      collapseWhitespace(card.find('[class*="Location"]').first().text()) ||
      "Indonesia";

    let companyName = "";
    for (const selector of companySelectors) {
      const match = card.find(selector).first();
      if (match.length === 0) {
        continue;
      }
      const cloned = match.clone();
      cloned.find('[data-cy="location_job_card"], [class*="Location"]').remove();
      const cleaned = cleanGlintsCompanyName(cloned.text(), locationRaw);
      if (cleaned) {
        companyName = cleaned;
        break;
      }
    }
    if (!companyName) {
      companyName = "Perusahaan Mitra Glints";
    }

    const salaryText =
      card.find('[class*="Salary"], [data-cy*="salary"]').first().text().trim() || null;

    const tags: string[] = [];
    card.find('[class*="Tag"], [class*="Skill"], [class*="Chip"]').each((_i, tagEl) => {
      const text = $(tagEl).text().trim();
      if (text && text.length <= 40) {
        tags.push(text);
      }
    });

    const cardSnippet = card.text().replace(/\s+/g, " ").trim();
    const descriptionRaw =
      `Lowongan ${title} di ${companyName} (${locationRaw}).` +
      (tags.length > 0 ? ` Keahlian dan kategori: ${tags.join(", ")}.` : "") +
      (cardSnippet.length > title.length + 10
        ? ` Ringkasan kartu: ${cardSnippet.slice(0, 400)}`
        : "");

    jobs.push({
      sourcePortal: "glints",
      externalId: parsedUrl.externalId,
      sourceUrl: parsedUrl.canonicalUrl,
      title,
      companyName,
      locationRaw,
      descriptionRaw,
      rawSkills: tags,
      salaryText,
      workModeHint: `${title} ${locationRaw} ${tags.join(" ")}`,
      employmentTypeHint: `${title} ${tags.join(" ")}`,
    });

    return undefined;
  });

  return jobs;
}

export const glintsAdapter: JobScraperAdapter = {
  portal: "glints",
  displayName: "Glints",
  allowedHosts: PORTAL_HOST_ALLOWLIST.glints,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const endpoint = "https://glints.com/id/opportunities/jobs/explore?country=ID";

    try {
      const response = await politeFetch(endpoint, {
        allowedHosts: this.allowedHosts,
        timeoutMs: options.timeoutMs,
        delayMs: options.requestDelayMs,
        fetchImpl: options.fetchImpl,
        dnsLookup: options.dnsLookup,
        logger: options.logger,
      });

      const html = await response.text();
      if (isBotChallengePage(response.status, html)) {
        return {
          jobs: [],
          warnings: [
            `Glints protected by bot challenge (HTTP ${response.status}) — skipped politely`,
          ],
          status: "partial",
          errorSummary: `JS challenge / HTTP ${response.status}`,
        };
      }

      if (!response.ok) {
        return {
          jobs: [],
          warnings: [`Glints returned HTTP ${response.status}`],
          status: "failed",
          errorSummary: `HTTP ${response.status}`,
        };
      }

      const jobs = parseGlintsHtml(html, limit);
      if (jobs.length === 0) {
        return {
          jobs: [],
          warnings: ["Glints HTML loaded with 0 extractable job cards"],
          status: "partial",
          errorSummary: "No extractable Glints job cards",
        };
      }

      return {
        jobs,
        warnings: [],
        status: "success",
      };
    } catch (error) {
      const message =
        error instanceof Error ? redactScraperErrorMessage(error) : "Unknown Glints error";
      options.logger?.error("Glints adapter failed", { error: message });
      return {
        jobs: [],
        warnings: [message],
        status: "failed",
        errorSummary: message,
      };
    }
  },
};
