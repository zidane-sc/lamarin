import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { isForeignLocationJob, isOutOfScopeJobListing } from "../normalizer/classifier";
import { PORTAL_HOST_ALLOWLIST, redactScraperErrorMessage } from "../polite-http";
import type {
  AdapterFetchOptions,
  AdapterFetchResult,
  JobScraperAdapter,
  RawScrapedJob,
} from "../types";
import { clampAdapterLimit, MAX_PER_COMPANY_PER_PORTAL } from "./shared";

const execFileAsync = promisify(execFile);

const DEFAULT_PLAYWRIGHT_HARVEST_TIMEOUT_MS = 25 * 60 * 1000;
const DEFAULT_PYTHON_BIN_CANDIDATES = [
  process.env.JOBSTREET_PYTHON_BIN,
  process.env.VIRTUAL_ENV ? path.join(process.env.VIRTUAL_ENV, "bin", "python") : undefined,
  "/home/schomeserver/job-scraper-test/.venv/bin/python",
  "python3",
] as const;

const jobstreetHarvestItemSchema = z.object({
  externalId: z.string().min(1),
  sourceUrl: z.string().url(),
  title: z.string().min(1),
  companyName: z.string().min(1),
  companyLogoUrl: z.string().url().optional().nullable(),
  locationRaw: z.string().optional().nullable(),
  salaryText: z.string().optional().nullable(),
  workTypeText: z.string().optional().nullable(),
  workModeHint: z.string().optional().nullable(),
  categoryHint: z.string().optional().nullable(),
  descriptionRaw: z.string().min(20),
  postedAt: z.string().optional().nullable(),
  isFeatured: z.boolean().optional(),
});

const jobstreetHarvestEnvelopeSchema = z.object({
  status: z.enum(["success", "partial", "failed"]),
  warnings: z.array(z.string()).default([]),
  errorSummary: z.string().nullable().default(null),
  jobs: z.array(jobstreetHarvestItemSchema).default([]),
});

export type JobstreetHarvestItem = z.infer<typeof jobstreetHarvestItemSchema>;

export interface JobstreetAdapterDeps {
  runHarvester?: (options: { limit: number; timeoutMs: number }) => Promise<string>;
}

function resolveJobstreetPythonBin(): string {
  for (const candidate of DEFAULT_PYTHON_BIN_CANDIDATES) {
    if (!candidate) {
      continue;
    }
    const trimmed = candidate.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.includes(path.sep)) {
      if (existsSync(trimmed)) {
        return trimmed;
      }
    } else {
      return trimmed;
    }
  }
  return "python3";
}

function resolveJobstreetScriptPath(): string {
  const custom = process.env.JOBSTREET_PLAYWRIGHT_SCRIPT?.trim();
  if (custom) {
    return custom;
  }
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, "../../scripts/jobstreet_playwright_harvest.py");
}

function normalizeJobstreetWorkMode(hint: string | null | undefined): string | null {
  if (!hint) {
    return null;
  }
  const lower = hint.toLowerCase();
  if (lower.includes("hibrid") || lower.includes("hybrid")) {
    return "hybrid";
  }
  if (lower.includes("remote") || lower.includes("jarak jauh") || lower.includes("dari rumah")) {
    return "remote";
  }
  if (lower.includes("di kantor") || lower.includes("on-site") || lower.includes("onsite")) {
    return "onsite";
  }
  return hint;
}

function normalizeJobstreetEmploymentType(hint: string | null | undefined): string | null {
  if (!hint) {
    return null;
  }
  const lower = hint.toLowerCase();
  if (lower.includes("magang") || lower.includes("intern")) {
    return "internship";
  }
  if (lower.includes("kontrak") || lower.includes("contract")) {
    return "contract";
  }
  if (lower.includes("paruh waktu") || lower.includes("part")) {
    return "part_time";
  }
  if (lower.includes("lepas") || lower.includes("freelance") || lower.includes("casual")) {
    return "freelance";
  }
  if (lower.includes("penuh") || lower.includes("full")) {
    return "full_time";
  }
  return hint;
}

function parseJobstreetDate(raw: string | null | undefined): Date | null {
  if (!raw?.trim()) {
    return null;
  }
  const ms = Date.parse(raw.trim());
  if (!Number.isFinite(ms)) {
    return null;
  }
  const nowMs = Date.now();
  return new Date(Math.min(ms, nowMs));
}

export function normalizeJobstreetUrl(sourceUrl: string, externalId: string): string {
  try {
    const parsed = new URL(sourceUrl);
    if (PORTAL_HOST_ALLOWLIST.jobstreet.includes(parsed.hostname.toLowerCase())) {
      return `https://id.jobstreet.com/id/job/${encodeURIComponent(externalId.trim())}`;
    }
  } catch {
    // fallback below
  }
  return `https://id.jobstreet.com/id/job/${encodeURIComponent(externalId.trim())}`;
}

export async function runDefaultJobstreetHarvester(options: {
  limit: number;
  timeoutMs: number;
}): Promise<string> {
  const pythonBin = resolveJobstreetPythonBin();
  const scriptPath = resolveJobstreetScriptPath();
  if (!existsSync(scriptPath)) {
    throw new Error(`JobStreet Playwright script not found at ${scriptPath}`);
  }

  const { stdout } = await execFileAsync(pythonBin, [scriptPath, `--limit=${options.limit}`], {
    timeout: options.timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
  });
  return stdout;
}

export function createJobstreetAdapter(deps: JobstreetAdapterDeps = {}): JobScraperAdapter {
  const runHarvester = deps.runHarvester ?? runDefaultJobstreetHarvester;

  return {
    portal: "jobstreet",
    displayName: "JobStreet",
    allowedHosts: PORTAL_HOST_ALLOWLIST.jobstreet,

    async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
      const limit = Math.min(clampAdapterLimit(options.limit), 3000);
      const timeoutMs =
        options.timeoutMs && options.timeoutMs > 60_000
          ? options.timeoutMs
          : DEFAULT_PLAYWRIGHT_HARVEST_TIMEOUT_MS;

      try {
        const stdout = await runHarvester({ limit, timeoutMs });
        const parsedJson: unknown = JSON.parse(stdout);
        const envelope = jobstreetHarvestEnvelopeSchema.safeParse(parsedJson);
        if (!envelope.success) {
          return {
            jobs: [],
            status: "failed",
            warnings: ["JobStreet Playwright harvester returned invalid JSON payload"],
            errorSummary: "JobStreet Playwright harvester output schema mismatch",
          };
        }

        const data = envelope.data;
        const warnings = [...data.warnings];
        const jobs: RawScrapedJob[] = [];
        const seenIds = new Set<string>();
        const companyCounts = new Map<string, number>();

        for (const item of data.jobs) {
          if (jobs.length >= limit) {
            break;
          }
          const externalId = item.externalId.trim();
          const title = item.title.trim();
          const companyName = item.companyName.trim();
          if (!externalId || !title || !companyName || seenIds.has(externalId)) {
            continue;
          }

          const locationRaw = item.locationRaw?.trim() || "Indonesia";
          if (
            isForeignLocationJob({ sourcePortal: "jobstreet", locationRaw }) ||
            isOutOfScopeJobListing({ title, categoryHint: item.categoryHint ?? null })
          ) {
            continue;
          }

          const companyKey = companyName.toLowerCase();
          const currentCount = companyCounts.get(companyKey) ?? 0;
          if (currentCount >= MAX_PER_COMPANY_PER_PORTAL) {
            continue;
          }

          seenIds.add(externalId);
          companyCounts.set(companyKey, currentCount + 1);

          jobs.push({
            sourcePortal: "jobstreet",
            externalId,
            sourceUrl: normalizeJobstreetUrl(item.sourceUrl, externalId),
            title,
            companyName,
            companyLogoUrl: item.companyLogoUrl ?? null,
            locationRaw,
            descriptionRaw: item.descriptionRaw.trim(),
            workModeHint: normalizeJobstreetWorkMode(item.workModeHint),
            employmentTypeHint: normalizeJobstreetEmploymentType(item.workTypeText),
            categoryHint: item.categoryHint?.trim() || null,
            salaryText: item.salaryText?.trim() || null,
            postedAt: parseJobstreetDate(item.postedAt),
            isFeatured: Boolean(item.isFeatured),
          });
        }

        if (jobs.length === 0) {
          return {
            jobs: [],
            status: "failed",
            warnings,
            errorSummary: data.errorSummary ?? "JobStreet harvested 0 eligible jobs",
          };
        }

        return {
          jobs,
          status: data.status === "failed" ? "partial" : data.status,
          warnings,
          errorSummary: data.errorSummary ?? undefined,
        };
      } catch (error) {
        const message = redactScraperErrorMessage(error);
        return {
          jobs: [],
          status: "failed",
          warnings: [`JobStreet Playwright harvester failed: ${message}`],
          errorSummary: `JobStreet failed (${message})`,
        };
      }
    },
  };
}

export const jobstreetAdapter = createJobstreetAdapter();
