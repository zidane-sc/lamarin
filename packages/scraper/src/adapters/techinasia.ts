import * as cheerio from "cheerio";
import { z } from "zod";
import { PORTAL_HOST_ALLOWLIST, politeFetch, redactScraperErrorMessage } from "../polite-http";
import type {
  AdapterFetchOptions,
  AdapterFetchResult,
  JobScraperAdapter,
  RawScrapedJob,
} from "../types";
import { clampAdapterLimit, firstNonEmpty, trimTrailingChar } from "./shared";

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

export const techinasiaAdapter: JobScraperAdapter = {
  portal: "techinasia",
  displayName: "Tech in Asia",
  allowedHosts: PORTAL_HOST_ALLOWLIST.techinasia,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const endpoint = "https://www.techinasia.com/jobs";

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
      if (isJsChallenge(response.status, html)) {
        return {
          jobs: [],
          warnings: ["Tech in Asia protected by JS challenge — skipped politely"],
          status: "partial",
          errorSummary: `JS challenge / HTTP ${response.status}`,
        };
      }

      if (!response.ok) {
        return {
          jobs: [],
          warnings: [`Tech in Asia returned HTTP ${response.status}`],
          status: "failed",
          errorSummary: `HTTP ${response.status}`,
        };
      }

      const jobs = parseTechInAsiaHtml(html, limit);
      if (jobs.length === 0) {
        return {
          jobs: [],
          warnings: ["No valid Tech in Asia job items extracted"],
          status: "partial",
          errorSummary: "No valid Tech in Asia job items extracted",
        };
      }

      return {
        jobs,
        warnings: [],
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
