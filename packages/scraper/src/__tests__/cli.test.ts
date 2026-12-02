import { describe, expect, it, vi } from "vitest";
import { parseCliArgs, runCli } from "../cli";
import { DEFAULT_PIPELINE_LIMIT, DEFAULT_REEMBED_LIMIT } from "../pipeline";

describe("scraper CLI argument parsing and dispatch", () => {
  it("parses default run command and flags", () => {
    expect(parseCliArgs([])).toEqual({
      command: "run",
      portals: ["remotive", "karirhub", "kalibrr", "dealls", "glints", "techinasia"],
      limit: DEFAULT_PIPELINE_LIMIT,
      dryRun: false,
      skipEmbedding: false,
      triggeredBy: "cron",
    });

    expect(parseCliArgs(["--portal=dealls,glints", "--limit=15", "--dry-run"])).toEqual({
      command: "run",
      portals: ["dealls", "glints"],
      limit: 15,
      dryRun: true,
      skipEmbedding: false,
      triggeredBy: "cron",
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
});
