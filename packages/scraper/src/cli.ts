import { appendFileSync, realpathSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  closeDbClients,
  getPlatformQuotaSnapshot,
  PLATFORM_QUOTA_WARNING_RATIO,
  type PlatformQuotaSnapshot,
  SUPABASE_FREE_DB_BYTES,
  SUPABASE_FREE_STORAGE_BYTES,
} from "@lamarin/db";
import { type MonitoringAlertEvent, sendTelegramMonitoringAlert } from "@lamarin/db/telegram";
import { parsePortalList } from "./adapters/index";
import {
  DEFAULT_PIPELINE_LIMIT,
  DEFAULT_REEMBED_LIMIT,
  DEFAULT_SCRAPER_CONCURRENCY,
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
import {
  DEFAULT_CRON_SLOTS_UTC,
  DEFAULT_MAX_JITTER_MINUTES,
  evaluateDailyScheduleGate,
  type ScheduleGateDecision,
  type ScheduleGateDependencies,
  type ScheduleGateOptions,
} from "./schedule-gate";
import type {
  PipelineRunOptions,
  PipelineRunSummary,
  PortalKey,
  ReembedOptions,
  ReembedResult,
  ScrapeTriggerSource,
} from "./types";

export type CliCommand = "run" | "reembed" | "housekeeping" | "gate";

export type ParsedCliInvocation =
  | {
      command: "run";
      portals: PortalKey[];
      limit: number;
      dryRun: boolean;
      skipEmbedding: boolean;
      triggeredBy: ScrapeTriggerSource;
      concurrency: number;
      shufflePortals: boolean;
      staggerMaxMs: number;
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
    }
  | {
      command: "gate";
      slotsUtc: number[];
      maxJitterMinutes: number;
      applyJitter: boolean;
      dryRun: boolean;
      portals: PortalKey[];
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
  runScheduleGate?: (
    options?: ScheduleGateOptions,
    deps?: ScheduleGateDependencies,
  ) => Promise<ScheduleGateDecision>;
  sleepFn?: (ms: number) => Promise<void>;
  getQuotaSnapshot?: () => Promise<PlatformQuotaSnapshot | null>;
  sendAlert?: (event: MonitoringAlertEvent) => Promise<boolean>;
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

function parseNonNegativeIntFlag(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid --${name} value "${raw}": expected non-negative integer`);
  }
  return parsed;
}

function parseSlotsFlag(raw: string | undefined): number[] {
  if (raw === undefined || !raw.trim()) {
    return [...DEFAULT_CRON_SLOTS_UTC];
  }
  const slots: number[] = [];
  for (const token of raw.split(",")) {
    const trimmed = token.trim();
    if (!trimmed) {
      continue;
    }
    const hour = Number(trimmed);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      throw new Error(`Invalid --slots hour "${trimmed}": expected integer 0..23`);
    }
    if (!slots.includes(hour)) {
      slots.push(hour);
    }
  }
  if (slots.length === 0) {
    throw new Error("Invalid --slots value: expected at least one UTC hour 0..23");
  }
  return slots;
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
    positionalCommand !== "housekeeping" &&
    positionalCommand !== "gate"
  ) {
    throw new Error(
      `Unknown scraper command "${positionalCommand}". Use "run", "reembed", "housekeeping", or "gate".`,
    );
  }

  const wantsReembed = positionalCommand === "reembed" || hasFlag(args, "--reembed");
  const wantsHousekeeping = positionalCommand === "housekeeping" || hasFlag(args, "--housekeeping");
  const wantsGate = positionalCommand === "gate" || hasFlag(args, "--gate");

  const modeCount = Number(wantsReembed) + Number(wantsHousekeeping) + Number(wantsGate);
  if (modeCount > 1) {
    throw new Error(
      "Cannot combine reembed, housekeeping, or gate commands in a single invocation.",
    );
  }

  if (wantsGate) {
    const portalRaw = getFlagValue(args, "--portal");
    const portals = portalRaw ? parsePortalList(portalRaw) : [];
    return {
      command: "gate",
      slotsUtc: parseSlotsFlag(getFlagValue(args, "--slots")),
      maxJitterMinutes: parseNonNegativeIntFlag(
        getFlagValue(args, "--max-jitter-minutes"),
        DEFAULT_MAX_JITTER_MINUTES,
        "max-jitter-minutes",
      ),
      applyJitter: hasFlag(args, "--apply-jitter"),
      dryRun: hasFlag(args, "--dry-run"),
      portals,
    };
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
  const concurrency = parsePositiveIntFlag(
    getFlagValue(args, "--concurrency"),
    DEFAULT_SCRAPER_CONCURRENCY,
    "concurrency",
  );
  const shufflePortals = hasFlag(args, "--shuffle-portals");
  const defaultStaggerMs = shufflePortals && concurrency > 1 ? 8000 : 0;
  const staggerMaxMs = parseNonNegativeIntFlag(
    getFlagValue(args, "--stagger-max-ms"),
    defaultStaggerMs,
    "stagger-max-ms",
  );

  return {
    command: "run",
    portals,
    limit,
    dryRun,
    skipEmbedding,
    triggeredBy,
    concurrency,
    shufflePortals,
    staggerMaxMs,
  };
}

function formatMiB(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function formatPct(value: number, limit: number): number {
  if (limit <= 0) {
    return 0;
  }
  return Math.round((value / limit) * 100);
}

function buildGithubRunUrl(): string | undefined {
  const runId = process.env.GITHUB_RUN_ID?.trim();
  const repo = process.env.GITHUB_REPOSITORY?.trim();
  if (!runId || !repo) {
    return undefined;
  }
  return `https://github.com/${repo}/actions/runs/${runId}`;
}

export async function checkPlatformQuotasAndSendDigest(
  deps: Pick<CliDependencies, "getQuotaSnapshot" | "sendAlert"> = {},
): Promise<PlatformQuotaSnapshot | null> {
  const usingDefaultSnapshot = !deps.getQuotaSnapshot;
  const readSnapshot = deps.getQuotaSnapshot ?? (() => getPlatformQuotaSnapshot("direct"));
  const sendAlert = deps.sendAlert ?? sendTelegramMonitoringAlert;
  let snapshot: PlatformQuotaSnapshot | null = null;
  try {
    snapshot = await readSnapshot().catch(() => null);
  } finally {
    if (usingDefaultSnapshot) {
      await closeDbClients().catch(() => {});
    }
  }
  if (!snapshot) {
    return null;
  }

  let hasWarning = false;

  if (
    snapshot.dbSizeBytes !== null &&
    snapshot.dbSizeBytes >= snapshot.dbLimitBytes * PLATFORM_QUOTA_WARNING_RATIO
  ) {
    hasWarning = true;
    const sizeMb = formatMiB(snapshot.dbSizeBytes);
    const limitMb = Math.round(snapshot.dbLimitBytes / (1024 * 1024));
    const pct = formatPct(snapshot.dbSizeBytes, snapshot.dbLimitBytes);
    await sendAlert({
      category: "db_storage",
      title: `Supabase DB Storage ${pct}% (${sizeMb} MB / ${limitMb} MB)`,
      fingerprint: "supabase-db-storage-warning",
      detail: `Ukuran DB saat ini ${sizeMb} MB mendekati batas ${limitMb} MB Free Tier. Pertimbangkan housekeeping/arsip lebih agresif.`,
    });
  }

  if (snapshot.storageTrackedBytes >= snapshot.storageLimitBytes * PLATFORM_QUOTA_WARNING_RATIO) {
    hasWarning = true;
    const sizeMb = formatMiB(snapshot.storageTrackedBytes);
    const limitMb = Math.round(snapshot.storageLimitBytes / (1024 * 1024));
    const pct = formatPct(snapshot.storageTrackedBytes, snapshot.storageLimitBytes);
    await sendAlert({
      category: "db_storage",
      title: `Supabase Object Storage ${pct}% (${sizeMb} MB / ${limitMb} MB)`,
      fingerprint: "supabase-object-storage-warning",
      detail: `Total file CV (${formatMiB(snapshot.cvStorageBytes)} MB) + bukti misi (${formatMiB(snapshot.missionProofStorageBytes)} MB) mendekati batas ${limitMb} MB Free Tier.`,
    });
  }

  if (snapshot.newSignups24h >= snapshot.brevoDailyLimitEstimate * PLATFORM_QUOTA_WARNING_RATIO) {
    hasWarning = true;
    await sendAlert({
      category: "platform_digest",
      title: `Pendaftaran 24j (${snapshot.newSignups24h}/${snapshot.brevoDailyLimitEstimate}) Mendekati Batas Harian Brevo`,
      fingerprint: "brevo-daily-signup-proxy-warning",
      detail: `Tercatat ${snapshot.newSignups24h} akun baru dalam 24 jam terakhir. Pantau kuota SMTP harian Brevo Free Tier agar email verifikasi tidak tertahan.`,
    });
  }

  if (snapshot.gemini429_24h > 0 || snapshot.geminiAuthErrors24h > 0) {
    hasWarning = true;
  }

  const dbSummary =
    snapshot.dbSizeBytes !== null
      ? `${formatMiB(snapshot.dbSizeBytes)}/${Math.round(snapshot.dbLimitBytes / (1024 * 1024))} MB (${formatPct(snapshot.dbSizeBytes, snapshot.dbLimitBytes)}%)`
      : `tidak terbaca/${Math.round(SUPABASE_FREE_DB_BYTES / (1024 * 1024))} MB`;
  const storageSummary = `${formatMiB(snapshot.storageTrackedBytes)}/${Math.round(SUPABASE_FREE_STORAGE_BYTES / (1024 * 1024))} MB (${formatPct(snapshot.storageTrackedBytes, snapshot.storageLimitBytes)}%)`;
  const geminiSummary =
    snapshot.geminiAuthErrors24h > 0
      ? `${snapshot.gemini429_24h} (auth err: ${snapshot.geminiAuthErrors24h})`
      : `${snapshot.gemini429_24h}`;

  await sendAlert({
    category: "platform_digest",
    title: hasWarning
      ? "Ringkasan Kuota Platform Harian (Perlu Perhatian)"
      : "Ringkasan Kuota Platform Harian",
    fingerprint: "daily-platform-quota-digest",
    detail: [
      `DB Supabase: ${dbSummary}`,
      `Storage (CV+Misi): ${storageSummary}`,
      `Gemini 429 (24j): ${geminiSummary}`,
      `Signup 24j (proxy Brevo): ${snapshot.newSignups24h}/${snapshot.brevoDailyLimitEstimate}`,
      `Loker aktif: ${snapshot.activeJobs}`,
    ].join(" | "),
  });

  return snapshot;
}

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
  deps: CliDependencies = {},
): Promise<void> {
  const parsed = parseCliArgs(argv);
  const print = deps.logOutput ?? ((text: string) => console.log(text));

  if (parsed.command === "gate") {
    const evaluateGate = deps.runScheduleGate ?? evaluateDailyScheduleGate;
    const sleepFn = deps.sleepFn ?? ((ms: number) => delay(ms));
    const gateDeps: ScheduleGateDependencies =
      parsed.dryRun && !process.env.DIRECT_URL?.trim()
        ? { hasCronRunSince: async () => false }
        : {};
    const decision = await evaluateGate(
      {
        slotsUtc: parsed.slotsUtc,
        maxJitterMinutes: parsed.maxJitterMinutes,
        portals: parsed.portals.length > 0 ? parsed.portals : undefined,
      },
      gateDeps,
    );

    const githubOutputPath = process.env.GITHUB_OUTPUT?.trim();
    if (!parsed.dryRun && githubOutputPath) {
      appendFileSync(
        githubOutputPath,
        `should_run=${decision.shouldRun}\njitter_ms=${decision.jitterMs}\n`,
        "utf8",
      );
    }

    print(
      JSON.stringify(
        {
          command: "gate",
          dryRun: parsed.dryRun,
          ...decision,
        },
        null,
        2,
      ),
    );

    if (!parsed.dryRun && parsed.applyJitter && decision.shouldRun && decision.jitterMs > 0) {
      console.info(
        JSON.stringify({
          level: "info",
          message: `Applying randomized schedule jitter (${decision.jitterMinutes} min)`,
          jitterMs: decision.jitterMs,
        }),
      );
      await sleepFn(decision.jitterMs);
    }
    return;
  }

  if (parsed.command === "housekeeping") {
    const runTask = deps.runHousekeepingTask ?? runHousekeeping;
    const result = await runTask({ dryRun: parsed.dryRun });
    const quotaSnapshot = !parsed.dryRun
      ? await checkPlatformQuotasAndSendDigest({
          getQuotaSnapshot: deps.getQuotaSnapshot,
          sendAlert: deps.sendAlert,
        })
      : null;
    print(
      JSON.stringify(
        {
          command: "housekeeping",
          ...result,
          ...(quotaSnapshot?.dbSizeBytes !== null && quotaSnapshot?.dbSizeBytes !== undefined
            ? { dbSizeBytes: quotaSnapshot.dbSizeBytes }
            : {}),
          ...(quotaSnapshot !== null
            ? { storageTrackedBytes: quotaSnapshot.storageTrackedBytes }
            : {}),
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
    concurrency: parsed.concurrency,
    shufflePortals: parsed.shufflePortals,
    staggerStartMs: parsed.staggerMaxMs > 0 ? ([0, parsed.staggerMaxMs] as const) : undefined,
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
