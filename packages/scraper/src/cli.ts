import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getDatabaseSizeBytes } from "@lamarin/db";
import { sendTelegramMonitoringAlert } from "@lamarin/db/telegram";
import { parsePortalList } from "./adapters/index";
import {
  DEFAULT_PIPELINE_LIMIT,
  DEFAULT_REEMBED_LIMIT,
  type HousekeepingDependencies,
  type HousekeepingOptions,
  type HousekeepingResult,
  type PipelineDependencies,
  type ReembedDependencies,
  redactScraperErrorMessage,
  reembedJobs,
  runHousekeeping,
  runScraperPipeline,
} from "./pipeline";
import type {
  PipelineRunOptions,
  PipelineRunSummary,
  PortalKey,
  ReembedOptions,
  ReembedResult,
  ScrapeTriggerSource,
} from "./types";

export type CliCommand = "run" | "reembed" | "housekeeping";

export type ParsedCliInvocation =
  | {
      command: "run";
      portals: PortalKey[];
      limit: number;
      dryRun: boolean;
      skipEmbedding: boolean;
      triggeredBy: ScrapeTriggerSource;
    }
  | {
      command: "reembed";
      portals: PortalKey[];
      limit: number;
      force: boolean;
      dryRun: boolean;
    }
  | {
      command: "housekeeping";
      dryRun: boolean;
    };

export interface CliDependencies {
  runPipeline?: (
    options?: PipelineRunOptions,
    deps?: PipelineDependencies,
  ) => Promise<PipelineRunSummary>;
  runReembed?: (options?: ReembedOptions, deps?: ReembedDependencies) => Promise<ReembedResult>;
  runHousekeepingTask?: (
    options?: HousekeepingOptions,
    deps?: HousekeepingDependencies,
  ) => Promise<HousekeepingResult>;
  logOutput?: (jsonText: string) => void;
}

function getFlagValue(args: readonly string[], flagName: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg) {
      continue;
    }
    if (arg.startsWith(`${flagName}=`)) {
      return arg.slice(flagName.length + 1);
    }
    if (arg === flagName) {
      const next = args[i + 1];
      if (next && !next.startsWith("--")) {
        return next;
      }
    }
  }
  return undefined;
}

function hasFlag(args: readonly string[], flagName: string): boolean {
  return args.includes(flagName);
}

function parsePositiveIntFlag(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid --${name} value "${raw}": expected positive integer`);
  }
  return parsed;
}

function parseTriggeredBy(raw: string | undefined): ScrapeTriggerSource {
  if (raw === undefined) {
    return "cron";
  }
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized === "cron") {
    return "cron";
  }
  if (normalized === "manual") {
    return "manual";
  }
  throw new Error(`Invalid --triggered-by value "${raw}": expected "cron" or "manual"`);
}

export function parseCliArgs(argv: readonly string[]): ParsedCliInvocation {
  const firstArg = argv[0];
  const hasPositionalCommand = firstArg !== undefined && !firstArg.startsWith("--");
  const positionalCommand = hasPositionalCommand ? firstArg : null;
  const args = hasPositionalCommand ? argv.slice(1) : argv;

  if (
    positionalCommand !== null &&
    positionalCommand !== "run" &&
    positionalCommand !== "reembed" &&
    positionalCommand !== "housekeeping"
  ) {
    throw new Error(
      `Unknown scraper command "${positionalCommand}". Use "run", "reembed", or "housekeeping".`,
    );
  }

  const wantsReembed = positionalCommand === "reembed" || hasFlag(args, "--reembed");
  const wantsHousekeeping = positionalCommand === "housekeeping" || hasFlag(args, "--housekeeping");

  if (wantsReembed && wantsHousekeeping) {
    throw new Error("Cannot combine reembed and housekeeping commands in a single invocation.");
  }

  if (wantsHousekeeping) {
    return {
      command: "housekeeping",
      dryRun: hasFlag(args, "--dry-run"),
    };
  }

  if (wantsReembed) {
    const portalRaw = getFlagValue(args, "--portal");
    const portals = portalRaw ? parsePortalList(portalRaw) : [];
    const limit = parsePositiveIntFlag(
      getFlagValue(args, "--limit"),
      DEFAULT_REEMBED_LIMIT,
      "limit",
    );
    const force = hasFlag(args, "--force");
    const dryRun = hasFlag(args, "--dry-run");

    return {
      command: "reembed",
      portals,
      limit,
      force,
      dryRun,
    };
  }

  const portalRaw = getFlagValue(args, "--portal");
  const portals: PortalKey[] = parsePortalList(portalRaw);
  const limit = parsePositiveIntFlag(
    getFlagValue(args, "--limit"),
    DEFAULT_PIPELINE_LIMIT,
    "limit",
  );
  const dryRun = hasFlag(args, "--dry-run");
  const skipEmbedding = hasFlag(args, "--skip-embed");
  const triggeredBy = parseTriggeredBy(getFlagValue(args, "--triggered-by"));

  return {
    command: "run",
    portals,
    limit,
    dryRun,
    skipEmbedding,
    triggeredBy,
  };
}

const SUPABASE_FREE_TIER_DB_BYTES = 500 * 1024 * 1024;
const DB_STORAGE_WARNING_BYTES = 400 * 1024 * 1024;

function buildGithubRunUrl(): string | undefined {
  const runId = process.env.GITHUB_RUN_ID?.trim();
  const repo = process.env.GITHUB_REPOSITORY?.trim();
  if (!runId || !repo) {
    return undefined;
  }
  return `https://github.com/${repo}/actions/runs/${runId}`;
}

async function checkAndAlertDbStorageSize(): Promise<number | null> {
  const sizeBytes = await getDatabaseSizeBytes().catch(() => null);
  if (sizeBytes !== null && sizeBytes >= DB_STORAGE_WARNING_BYTES) {
    const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(1);
    const limitMb = Math.round(SUPABASE_FREE_TIER_DB_BYTES / (1024 * 1024));
    const pct = Math.round((sizeBytes / SUPABASE_FREE_TIER_DB_BYTES) * 100);
    await sendTelegramMonitoringAlert({
      category: "db_storage",
      title: `Supabase DB Storage ${pct}% (${sizeMb} MB / ${limitMb} MB)`,
      fingerprint: "supabase-db-storage-warning",
      detail: `Ukuran DB saat ini ${sizeMb} MB mendekati batas ${limitMb} MB Free Tier. Pertimbangkan housekeeping/arsip lebih agresif.`,
    });
  }
  return sizeBytes;
}

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
  deps: CliDependencies = {},
): Promise<void> {
  const parsed = parseCliArgs(argv);
  const print = deps.logOutput ?? ((text: string) => console.log(text));

  if (parsed.command === "housekeeping") {
    const runTask = deps.runHousekeepingTask ?? runHousekeeping;
    const result = await runTask({ dryRun: parsed.dryRun });
    const dbSizeBytes = !parsed.dryRun ? await checkAndAlertDbStorageSize() : null;
    print(
      JSON.stringify(
        {
          command: "housekeeping",
          ...result,
          ...(dbSizeBytes !== null ? { dbSizeBytes } : {}),
        },
        null,
        2,
      ),
    );
    return;
  }

  if (parsed.command === "reembed") {
    const runTask = deps.runReembed ?? reembedJobs;
    const result = await runTask({
      limit: parsed.limit,
      force: parsed.force,
      dryRun: parsed.dryRun,
      portal: parsed.portals[0],
      portals: parsed.portals.length > 0 ? parsed.portals : undefined,
    });

    print(
      JSON.stringify(
        {
          command: "reembed",
          dryRun: parsed.dryRun,
          ...result,
        },
        null,
        2,
      ),
    );
    if (!parsed.dryRun && result.failed > 0 && result.updated === 0) {
      process.exitCode = 1;
    }
    return;
  }

  const runTask = deps.runPipeline ?? runScraperPipeline;
  const summary = await runTask({
    portals: parsed.portals,
    limit: parsed.limit,
    dryRun: parsed.dryRun,
    skipEmbedding: parsed.skipEmbedding,
    triggeredBy: parsed.triggeredBy,
    githubRunId: process.env.GITHUB_RUN_ID ?? null,
  });

  print(
    JSON.stringify(
      {
        command: "run",
        dryRun: summary.dryRun,
        totalFound: summary.totalFound,
        totalInserted: summary.totalInserted,
        totalUpdated: summary.totalUpdated,
        totalArchived: summary.totalArchived,
        totalVectorIndexed: summary.totalVectorIndexed,
        rateLimitsCleaned: summary.rateLimitsCleaned,
        orphanCvsDeleted: summary.orphanCvsDeleted,
        revalidated: summary.revalidated,
        portals: summary.portals.map((p) => ({
          portal: p.portal,
          status: p.status,
          found: p.jobsFound,
          inserted: p.jobsInserted,
          updated: p.jobsUpdated,
          archived: p.jobsArchived,
          vectors: p.vectorIndexedCount,
          skippedUnchanged: p.skippedUnchangedCount,
          deduped: p.deduplicatedCount,
          error: p.errorSummary ? redactScraperErrorMessage(p.errorSummary) : null,
        })),
      },
      null,
      2,
    ),
  );

  const issuePortals = summary.portals.filter(
    (portal) => portal.status === "failed" || portal.status === "partial",
  );
  if (!parsed.dryRun && issuePortals.length > 0) {
    const runUrl = buildGithubRunUrl();
    const issueDetails = issuePortals
      .map((portal) => {
        const err = portal.errorSummary
          ? redactScraperErrorMessage(portal.errorSummary)
          : "no detail";
        return `${portal.portal}(${portal.status}): ${err}`;
      })
      .join(" | ");
    await sendTelegramMonitoringAlert({
      category: "scraper",
      title: `Scraper ${issuePortals.length}/${summary.portals.length} portal bermasalah`,
      fingerprint: `scraper:${issuePortals.map((p) => `${p.portal}:${p.status}`).join(",")}`,
      detail: `${issueDetails}${runUrl ? ` | Run: ${runUrl}` : ""}`,
    });
  }

  const allFailed =
    summary.portals.length > 0 && summary.portals.every((portal) => portal.status === "failed");
  if (allFailed) {
    process.exitCode = 1;
  }
}

function isCliEntrypoint(): boolean {
  const entryPath = process.argv[1];
  if (!entryPath) {
    return false;
  }
  try {
    return realpathSync(entryPath) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isCliEntrypoint()) {
  runCli().catch(async (error: unknown) => {
    const safeErr = redactScraperErrorMessage(error);
    console.error("[scraper-cli] failed:", safeErr);
    const runUrl = buildGithubRunUrl();
    await sendTelegramMonitoringAlert({
      category: "scraper",
      title: "Scraper CLI Unhandled Crash",
      fingerprint: `scraper-cli-crash:${safeErr.slice(0, 80)}`,
      detail: `${safeErr}${runUrl ? ` | Run: ${runUrl}` : ""}`,
    });
    process.exitCode = 1;
  });
}
