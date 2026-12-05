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
  isIndonesiaEligibleRemoteLocation,
  sanitizeSlugSegment,
  trimTrailingChar,
} from "./shared";

const remotiveJobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  url: z.string().optional().nullable(),
  title: z.string(),
  company_name: z.string(),
  company_logo: z.string().optional().nullable(),
  company_logo_url: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  tags: z.array(z.string()).optional().nullable(),
  job_type: z.string().optional().nullable(),
  publication_date: z.string().optional().nullable(),
  candidate_required_location: z.string().optional().nullable(),
  salary: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
});

const remotiveResponseSchema = z.object({
  jobs: z.array(z.unknown()),
});

function buildCanonicalRemotiveUrl(
  rawUrl: string | null | undefined,
  id: string,
  title: string,
): string {
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (
        parsed.protocol === "https:" &&
        (parsed.hostname === "remotive.com" || parsed.hostname === "www.remotive.com")
      ) {
        parsed.hostname = "remotive.com";
        parsed.search = "";
        parsed.hash = "";
        const normalizedPath = trimTrailingChar(parsed.pathname, "/") || "/";
        parsed.pathname = normalizedPath;
        return parsed.toString();
      }
    } catch {
      // Fallback to canonical URL below
    }
  }
  const slug = sanitizeSlugSegment(title.toLowerCase()) || "job";
  return `https://remotive.com/remote-jobs/all/${slug}-${encodeURIComponent(id)}`;
}

export const remotiveAdapter: JobScraperAdapter = {
  portal: "remotive",
  displayName: "Remotive",
  allowedHosts: PORTAL_HOST_ALLOWLIST.remotive,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const requestedLimit = clampAdapterLimit(options.limit);
    const limit = Math.min(requestedLimit, 30);
    const fetchLimit = Math.min(Math.max(requestedLimit * 2, 60), 120);
    const warnings: string[] = [];
    const endpoint = `https://remotive.com/api/remote-jobs?limit=${fetchLimit}`;

    try {
      const response = await politeFetch(endpoint, {
        allowedHosts: this.allowedHosts,
        timeoutMs: options.timeoutMs,
        delayMs: options.requestDelayMs,
        fetchImpl: options.fetchImpl,
        dnsLookup: options.dnsLookup,
        logger: options.logger,
      });

      if (!response.ok) {
        return {
          jobs: [],
          warnings: [`Remotive returned HTTP ${response.status}`],
          status: "failed",
          errorSummary: `HTTP ${response.status}`,
        };
      }

      const json: unknown = await response.json();
      const envelope = remotiveResponseSchema.safeParse(json);
      if (!envelope.success) {
        return {
          jobs: [],
          warnings: ["Remotive response payload did not contain expected jobs array"],
          status: "failed",
          errorSummary: "Invalid Remotive JSON envelope",
        };
      }

      const jobs: RawScrapedJob[] = [];
      for (const item of envelope.data.jobs) {
        if (jobs.length >= limit) {
          break;
        }
        const parsed = remotiveJobSchema.safeParse(item);
        if (!parsed.success) {
          warnings.push("Skipped malformed Remotive job entry");
          continue;
        }
        const row = parsed.data;
        const externalId = String(row.id).trim();
        if (!externalId || !row.title.trim()) {
          continue;
        }
        if (!isIndonesiaEligibleRemoteLocation(row.candidate_required_location)) {
          continue;
        }

        jobs.push({
          sourcePortal: "remotive",
          externalId,
          sourceUrl: buildCanonicalRemotiveUrl(row.url, externalId, row.title),
          title: row.title.trim(),
          companyName: row.company_name.trim() || "Remote Company",
          companyLogoUrl: row.company_logo_url ?? row.company_logo ?? null,
          locationRaw: row.candidate_required_location?.trim() || "Remote Global",
          descriptionRaw: row.description ?? "",
          rawSkills: row.tags ?? [],
          workModeHint: "remote",
          employmentTypeHint: row.job_type ?? "full_time",
          categoryHint: row.category ?? null,
          salaryText: row.salary ?? null,
          postedAt: row.publication_date ?? null,
        });
      }

      return {
        jobs,
        warnings,
        status: jobs.length === 0 ? "partial" : "success",
        ...(jobs.length === 0 ? { errorSummary: "No valid Remotive job items extracted" } : {}),
      };
    } catch (error) {
      const message =
        error instanceof Error ? redactScraperErrorMessage(error) : "Unknown Remotive error";
      options.logger?.error("Remotive adapter failed", { error: message });
      return {
        jobs: [],
        warnings: [message],
        status: "failed",
        errorSummary: message,
      };
    }
  },
};
