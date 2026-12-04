import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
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

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
  deps: CliDependencies = {},
): Promise<void> {
  const parsed = parseCliArgs(argv);
  const print = deps.logOutput ?? ((text: string) => console.log(text));

  if (parsed.command === "housekeeping") {
    const runTask = deps.runHousekeepingTask ?? runHousekeeping;
    const result = await runTask({ dryRun: parsed.dryRun });
    print(
      JSON.stringify(
        {
          command: "housekeeping",
          ...result,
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
  runCli().catch((error: unknown) => {
    console.error("[scraper-cli] failed:", redactScraperErrorMessage(error));
    process.exitCode = 1;
  });
}
