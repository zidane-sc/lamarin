import { describe, expect, it, vi } from "vitest";
import { parsePortalList } from "../adapters/index";
import { checkPlatformQuotasAndSendDigest, parseCliArgs, runCli } from "../cli";
import {
  DEFAULT_PIPELINE_LIMIT,
  DEFAULT_REEMBED_LIMIT,
  DEFAULT_SCRAPER_CONCURRENCY,
} from "../pipeline";
import { DEFAULT_CRON_SLOTS_UTC, DEFAULT_MAX_JITTER_MINUTES } from "../schedule-gate";
import { PORTAL_KEYS } from "../types";

describe("scraper CLI argument parsing and dispatch", () => {
  it("parses default run command and flags", () => {
    expect(parseCliArgs([])).toEqual({
      command: "run",
      portals: [...PORTAL_KEYS],
      limit: DEFAULT_PIPELINE_LIMIT,
      dryRun: false,
      skipEmbedding: false,
      triggeredBy: "cron",
      concurrency: DEFAULT_SCRAPER_CONCURRENCY,
      shufflePortals: false,
      staggerMaxMs: 0,
    });

    expect(parseCliArgs(["--portal=dealls,glints", "--limit=15", "--dry-run"])).toEqual({
      command: "run",
      portals: ["dealls", "glints"],
      limit: 15,
      dryRun: true,
      skipEmbedding: false,
      triggeredBy: "cron",
      concurrency: DEFAULT_SCRAPER_CONCURRENCY,
      shufflePortals: false,
      staggerMaxMs: 0,
    });

    expect(
      parseCliArgs(["run", "--concurrency=3", "--shuffle-portals", "--stagger-max-ms=2500"]),
    ).toEqual({
      command: "run",
      portals: [...PORTAL_KEYS],
      limit: DEFAULT_PIPELINE_LIMIT,
      dryRun: false,
      skipEmbedding: false,
      triggeredBy: "cron",
      concurrency: 3,
      shufflePortals: true,
      staggerMaxMs: 2500,
    });
  });

  it("handles --portal=all and --triggered-by=cron|manual cleanly", () => {
    expect(parsePortalList("all")).toEqual([...PORTAL_KEYS]);
    expect(parsePortalList(" ALL ")).toEqual([...PORTAL_KEYS]);

    expect(parseCliArgs(["--portal=all", "--triggered-by=manual"])).toEqual({
      command: "run",
      portals: [...PORTAL_KEYS],
      limit: DEFAULT_PIPELINE_LIMIT,
      dryRun: false,
      skipEmbedding: false,
      triggeredBy: "manual",
      concurrency: DEFAULT_SCRAPER_CONCURRENCY,
      shufflePortals: false,
      staggerMaxMs: 0,
    });

    expect(parseCliArgs(["--triggered-by", "MANUAL", "--limit", "12"])).toEqual({
      command: "run",
      portals: [...PORTAL_KEYS],
      limit: 12,
      dryRun: false,
      skipEmbedding: false,
      triggeredBy: "manual",
      concurrency: DEFAULT_SCRAPER_CONCURRENCY,
      shufflePortals: false,
      staggerMaxMs: 0,
    });

    expect(parseCliArgs(["--triggered-by=cron"])).toEqual({
      command: "run",
      portals: [...PORTAL_KEYS],
      limit: DEFAULT_PIPELINE_LIMIT,
      dryRun: false,
      skipEmbedding: false,
      triggeredBy: "cron",
      concurrency: DEFAULT_SCRAPER_CONCURRENCY,
      shufflePortals: false,
      staggerMaxMs: 0,
    });

    expect(() => parseCliArgs(["--triggered-by=webhook"])).toThrow(/Invalid --triggered-by/);
  });

  it("parses gate subcommand and dispatches randomized jitter sleep when selected", async () => {
    expect(parseCliArgs(["gate"])).toEqual({
      command: "gate",
      slotsUtc: [...DEFAULT_CRON_SLOTS_UTC],
      maxJitterMinutes: DEFAULT_MAX_JITTER_MINUTES,
      applyJitter: false,
      dryRun: false,
      portals: [],
    });

    expect(
      parseCliArgs([
        "gate",
        "--slots=23,7,16",
        "--max-jitter-minutes=20",
        "--portal=foundit,jobstreet",
        "--apply-jitter",
      ]),
    ).toEqual({
      command: "gate",
      slotsUtc: [23, 7, 16],
      maxJitterMinutes: 20,
      applyJitter: true,
      dryRun: false,
      portals: ["foundit", "jobstreet"],
    });

    const sleepFn = vi.fn(async () => undefined);
    const logs: string[] = [];
    await runCli(["gate", "--slots=23,7,16", "--max-jitter-minutes=20", "--apply-jitter"], {
      runScheduleGate: async () => ({
        shouldRun: true,
        reason: "matched_random_slot",
        wibDateKey: "2026-12-11",
        currentSlotUtc: 7,
        currentSlotWib: 14,
        targetSlotUtc: 7,
        targetSlotWib: 14,
        isFallbackSlot: false,
        jitterMs: 120_000,
        jitterMinutes: 2,
        dayStartUtc: "2026-12-10T17:00:00.000Z",
      }),
      sleepFn,
      logOutput: (text) => logs.push(text),
    });

    expect(sleepFn).toHaveBeenCalledWith(120_000);
    expect(JSON.parse(logs[0] ?? "{}")).toMatchObject({
      command: "gate",
      shouldRun: true,
      reason: "matched_random_slot",
    });
  });

  it("supports both positional reembed and --reembed flag with --limit=N and --dry-run", () => {
    expect(parseCliArgs(["reembed", "--limit=50", "--dry-run"])).toEqual({
      command: "reembed",
      portals: [],
      limit: 50,
      force: false,
      dryRun: true,
    });

    expect(parseCliArgs(["--reembed", "--limit=50", "--dry-run", "--force"])).toEqual({
      command: "reembed",
      portals: [],
      limit: 50,
      force: true,
      dryRun: true,
    });

    expect(parseCliArgs(["run", "--reembed", "--portal=kalibrr"])).toEqual({
      command: "reembed",
      portals: ["kalibrr"],
      limit: DEFAULT_REEMBED_LIMIT,
      force: false,
      dryRun: false,
    });
  });

  it("supports standalone --housekeeping and positional housekeeping flags", () => {
    expect(parseCliArgs(["--housekeeping"])).toEqual({
      command: "housekeeping",
      dryRun: false,
    });

    expect(parseCliArgs(["--housekeeping", "--dry-run"])).toEqual({
      command: "housekeeping",
      dryRun: true,
    });

    expect(parseCliArgs(["housekeeping"])).toEqual({
      command: "housekeeping",
      dryRun: false,
    });
  });

  it("rejects conflicting commands and invalid limit values", () => {
    expect(() => parseCliArgs(["--reembed", "--housekeeping"])).toThrow(/Cannot combine/);
    expect(() => parseCliArgs(["unknown"])).toThrow(/Unknown scraper command/);
    expect(() => parseCliArgs(["--reembed", "--limit=0"])).toThrow(/Invalid --limit/);
  });

  it("dispatches --reembed and --housekeeping via runCli without running scraper pipeline", async () => {
    const runPipeline = vi.fn();
    const runReembed = vi.fn(async () => ({ scanned: 3, updated: 0, failed: 0 }));
    const runHousekeepingTask = vi.fn(async () => ({
      rateLimitsCleaned: 4,
      orphanCvsDeleted: 2,
      dryRun: false,
    }));
    const logs: string[] = [];

    await runCli(["--reembed", "--limit=50", "--dry-run"], {
      runPipeline,
      runReembed,
      runHousekeepingTask,
      logOutput: (text) => logs.push(text),
    });

    expect(runPipeline).not.toHaveBeenCalled();
    expect(runReembed).toHaveBeenCalledWith({
      limit: 50,
      force: false,
      dryRun: true,
      portal: undefined,
      portals: undefined,
    });

    await runCli(["--housekeeping"], {
      runPipeline,
      runReembed,
      runHousekeepingTask,
      logOutput: (text) => logs.push(text),
    });

    expect(runPipeline).not.toHaveBeenCalled();
    expect(runHousekeepingTask).toHaveBeenCalledWith({ dryRun: false });
    expect(JSON.parse(logs[1] ?? "{}")).toEqual({
      command: "housekeeping",
      rateLimitsCleaned: 4,
      orphanCvsDeleted: 2,
      dryRun: false,
    });
  });

  it("dispatches run command with --portal=all and --triggered-by=manual to runPipeline", async () => {
    const runPipeline = vi.fn(async () => ({
      portals: [],
      totalFound: 0,
      totalInserted: 0,
      totalUpdated: 0,
      totalArchived: 0,
      totalVectorIndexed: 0,
      rateLimitsCleaned: 0,
      orphanCvsDeleted: 0,
      revalidated: false,
      dryRun: false,
    }));
    const logs: string[] = [];

    await runCli(["--portal=all", "--limit=10", "--triggered-by=manual"], {
      runPipeline,
      logOutput: (text) => logs.push(text),
    });

    expect(runPipeline).toHaveBeenCalledTimes(1);
    expect(runPipeline).toHaveBeenCalledWith(
      expect.objectContaining({
        portals: [...PORTAL_KEYS],
        limit: 10,
        dryRun: false,
        skipEmbedding: false,
        triggeredBy: "manual",
      }),
    );
    expect(JSON.parse(logs[0] ?? "{}")).toMatchObject({
      command: "run",
      dryRun: false,
    });
  });

  it("sends daily quota digest and threshold warnings when DB, Storage, or signup proxy >= 80%", async () => {
    const alerts: Array<{ category: string; title: string; fingerprint: string; detail?: string }> =
      [];

    const snapshot = await checkPlatformQuotasAndSendDigest({
      getQuotaSnapshot: async () => ({
        dbSizeBytes: 420 * 1024 * 1024,
        dbLimitBytes: 500 * 1024 * 1024,
        storageTrackedBytes: 850 * 1024 * 1024,
        cvStorageBytes: 750 * 1024 * 1024,
        missionProofStorageBytes: 100 * 1024 * 1024,
        storageLimitBytes: 1024 * 1024 * 1024,
        gemini429_24h: 3,
        geminiAuthErrors24h: 0,
        newSignups24h: 250,
        brevoDailyLimitEstimate: 300,
        activeJobs: 880,
      }),
      sendAlert: async (event) => {
        alerts.push(event);
        return true;
      },
    });

    expect(snapshot?.activeJobs).toBe(880);
    expect(alerts.map((a) => a.fingerprint)).toEqual([
      "supabase-db-storage-warning",
      "supabase-object-storage-warning",
      "brevo-daily-signup-proxy-warning",
      "daily-platform-quota-digest",
    ]);
    expect(alerts[3]?.title).toContain("Perlu Perhatian");
    expect(alerts[3]?.detail).toContain("DB Supabase: 420.0/500 MB (84%)");
    expect(alerts[3]?.detail).toContain("Storage (CV+Misi): 850.0/1024 MB (83%)");
    expect(alerts[3]?.detail).toContain("Gemini 429 (24j): 3");
    expect(alerts[3]?.detail).toContain("Signup 24j (proxy Brevo): 250/300");
  });
});
