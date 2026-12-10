import { mkdir, mkdtemp, readdir, rm, stat, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { resolvePgSslOption } from "../client";
import {
  assertDirectBackupUrl,
  assertEncryptionPassphrase,
  type BackupManifest,
  decryptFileOpenSsl,
  encryptFileOpenSsl,
  formatBytes,
  formatTelegramBackupSummary,
  LEAN_EXCLUDED_TABLES,
  parsePgMajorVersion,
  preparePgCliEnv,
  redactDbUrl,
  runCliCommand,
  SUMMARY_COUNT_TABLES,
  sanitizeDbError,
  sendTelegramDocument,
  sendTelegramMessage,
  sha256File,
  splitFileIntoChunks,
  TELEGRAM_MAX_CHUNK_BYTES,
  type TelegramConfig,
  validateDumpToc,
} from "./core";

export interface BackupCliOptions {
  outDir: string;
  telegram: boolean;
  lean: boolean;
  includeAuth: boolean;
  verifyDecrypt: boolean;
  keepLocal: number | null;
  notifyFailureReason: string | null;
}

export function parseBackupArgs(argv: readonly string[]): BackupCliOptions {
  const baseCwd = process.env.INIT_CWD || process.cwd();
  let outDir = path.resolve(baseCwd, "backups");
  let telegram = process.env.BACKUP_SEND_TELEGRAM === "true";
  let lean = process.env.BACKUP_LEAN === "true";
  let includeAuth = true;
  let verifyDecrypt = true;
  let keepLocal: number | null = null;
  let notifyFailureReason: string | null = null;

  for (const arg of argv) {
    if (arg.startsWith("--out-dir=")) {
      const val = arg.slice("--out-dir=".length).trim();
      if (val) {
        outDir = path.resolve(baseCwd, val);
      }
    } else if (arg === "--telegram") {
      telegram = true;
    } else if (arg === "--lean") {
      lean = true;
    } else if (arg === "--no-auth") {
      includeAuth = false;
    } else if (arg === "--no-verify") {
      verifyDecrypt = false;
    } else if (arg.startsWith("--keep-local=")) {
      const raw = Number(arg.slice("--keep-local=".length));
      if (!Number.isInteger(raw) || raw < 1) {
        throw new Error("--keep-local must be a positive integer");
      }
      keepLocal = raw;
    } else if (arg.startsWith("--notify-failure=")) {
      notifyFailureReason = arg.slice("--notify-failure=".length).trim() || "Unknown failure";
    }
  }

  return {
    outDir,
    telegram,
    lean,
    includeAuth,
    verifyDecrypt,
    keepLocal,
    notifyFailureReason,
  };
}

function resolveTelegramConfig(): TelegramConfig {
  const botToken = process.env.TELEGRAM_BACKUP_BOT_TOKEN?.trim() ?? "";
  const chatId = process.env.TELEGRAM_BACKUP_CHAT_ID?.trim() ?? "";
  if (!botToken || !chatId) {
    throw new Error(
      "Missing TELEGRAM_BACKUP_BOT_TOKEN or TELEGRAM_BACKUP_CHAT_ID environment variables.",
    );
  }

  const rawThreadId = process.env.TELEGRAM_BACKUP_THREAD_ID?.trim() ?? "";
  let messageThreadId: number | undefined;
  if (rawThreadId) {
    const parsed = Number(rawThreadId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new Error(
        "Invalid TELEGRAM_BACKUP_THREAD_ID: expected a positive integer topic thread ID.",
      );
    }
    messageThreadId = parsed;
  }

  return { botToken, chatId, messageThreadId };
}

function buildUtcTimestampSlug(date: Date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const min = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}-${hh}${min}${ss}Z`;
}

async function inspectDatabaseStats(directUrl: string): Promise<{
  serverVersion: string | null;
  tableCounts: Record<string, number | null>;
}> {
  const ssl = resolvePgSslOption(directUrl);
  const sql = postgres(directUrl, {
    max: 1,
    prepare: false,
    connect_timeout: 15,
    ...(ssl !== undefined ? { ssl } : {}),
    onnotice: () => {},
  });

  try {
    const versionRows = await sql<{ server_version: string }[]>`SHOW server_version`;
    const serverVersion = versionRows[0]?.server_version ?? null;
    const tableCounts: Record<string, number | null> = {};

    for (const table of SUMMARY_COUNT_TABLES) {
      try {
        const rows = await sql.unsafe<{ cnt: number }[]>(
          `SELECT count(*)::int AS cnt FROM public."${table}"`,
        );
        tableCounts[table] = rows[0]?.cnt ?? 0;
      } catch {
        tableCounts[table] = null;
      }
    }

    return { serverVersion, tableCounts };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function pruneLocalBackups(outDir: string, keepCount: number): Promise<void> {
  const entries = await readdir(outDir);
  const files = entries.filter((name) => /^lamarin-backup-.*\.tar\.gz\.enc$/i.test(name));
  const stats = await Promise.all(
    files.map(async (name) => {
      const fullPath = path.join(outDir, name);
      const info = await stat(fullPath);
      return { name, fullPath, mtimeMs: info.mtimeMs };
    }),
  );

  stats.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const toDelete = stats.slice(keepCount);
  for (const item of toDelete) {
    await unlink(item.fullPath);
    console.log(`[db:backup] pruned old local backup: ${item.name}`);
  }
}

export async function runBackupCli(options: BackupCliOptions): Promise<{
  encryptedArchivePath: string;
  manifest: BackupManifest;
  partCount: number;
}> {
  if (options.notifyFailureReason) {
    const tgConfig = resolveTelegramConfig();
    const runUrl =
      process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : undefined;
    const alertText = [
      "ALERT: LamarIn DB Backup GAGAL",
      `Waktu (UTC): ${new Date().toISOString()}`,
      `Alasan: ${options.notifyFailureReason}`,
      ...(runUrl ? [`Workflow run: ${runUrl}`] : []),
    ].join("\n");
    await sendTelegramMessage(tgConfig, alertText);
    throw new Error(`Sent failure notification: ${options.notifyFailureReason}`);
  }

  const directUrl = assertDirectBackupUrl(process.env.DIRECT_URL ?? process.env.DATABASE_URL);
  const encryptionKey = assertEncryptionPassphrase(process.env.BACKUP_ENCRYPTION_KEY);
  const telegramConfig = options.telegram ? resolveTelegramConfig() : null;

  console.log(`[db:backup] target=${redactDbUrl(directUrl)} lean=${options.lean}`);

  const pgVersionCheck = await runCliCommand("pg_dump", ["--version"]);
  if (pgVersionCheck.exitCode !== 0) {
    throw new Error(`pg_dump is not available: ${pgVersionCheck.stderr.trim()}`);
  }
  const pgClientVersion = pgVersionCheck.stdout.trim();
  const clientMajor = parsePgMajorVersion(pgClientVersion);

  const { serverVersion, tableCounts } = await inspectDatabaseStats(directUrl);
  const serverMajor = serverVersion ? parsePgMajorVersion(serverVersion) : null;
  if (clientMajor !== null && serverMajor !== null && clientMajor < serverMajor) {
    throw new Error(
      `pg_dump client major version (${clientMajor}) is older than PostgreSQL server (${serverMajor}). Install postgresql-client-${serverMajor} or newer.`,
    );
  }

  const stamp = buildUtcTimestampSlug();
  const workDir = await mkdtemp(path.join(os.tmpdir(), "lamarin-db-backup-"));
  const pgEnv = await preparePgCliEnv(directUrl);

  try {
    const publicDumpName = `lamarin-public-${stamp}.dump`;
    const publicDumpPath = path.join(workDir, publicDumpName);

    const dumpArgs = [
      "--format=custom",
      "--compress=9",
      "--schema=public",
      "--no-owner",
      "--no-privileges",
      "--file",
      publicDumpPath,
    ];
    if (options.lean) {
      for (const table of LEAN_EXCLUDED_TABLES) {
        dumpArgs.push(`--exclude-table-data=${table}`);
      }
    }
    dumpArgs.push(directUrl);

    const dumpRes = await runCliCommand("pg_dump", dumpArgs, { env: pgEnv.env });
    if (dumpRes.exitCode !== 0) {
      throw new Error(
        `pg_dump failed (exit ${dumpRes.exitCode}): ${sanitizeDbError(dumpRes.stderr.trim(), directUrl)}`,
      );
    }

    const publicStat = await stat(publicDumpPath);
    if (publicStat.size < 1024) {
      throw new Error(`pg_dump produced unexpectedly tiny file (${publicStat.size} bytes)`);
    }

    const tocRes = await runCliCommand("pg_restore", ["--list", publicDumpPath]);
    if (tocRes.exitCode !== 0) {
      throw new Error(`pg_restore --list failed: ${tocRes.stderr.trim()}`);
    }
    const tocValidation = validateDumpToc(tocRes.stdout);
    if (!tocValidation.ok) {
      throw new Error(
        `Dump TOC verification failed (lines=${tocValidation.lineCount}, missing=${tocValidation.missingTables.join(",")})`,
      );
    }

    const publicDumpSha256 = await sha256File(publicDumpPath);

    let authDumpName: string | null = null;
    let authDumpBytes: number | null = null;
    let authDumpSha256: string | null = null;

    if (options.includeAuth) {
      const candidateName = `lamarin-auth-${stamp}.sql`;
      const candidatePath = path.join(workDir, candidateName);
      const authRes = await runCliCommand(
        "pg_dump",
        [
          "--format=plain",
          "--data-only",
          "--column-inserts",
          "--on-conflict-do-nothing",
          "--no-owner",
          "--no-privileges",
          "--table=auth.users",
          "--table=auth.identities",
          "--file",
          candidatePath,
          directUrl,
        ],
        { env: pgEnv.env },
      );

      if (authRes.exitCode === 0) {
        const authStat = await stat(candidatePath);
        if (authStat.size > 0) {
          authDumpName = candidateName;
          authDumpBytes = authStat.size;
          authDumpSha256 = await sha256File(candidatePath);
        }
      } else {
        console.warn(
          `[db:backup] skipping optional auth snapshot (not accessible or non-Supabase DB): ${sanitizeDbError(authRes.stderr.trim(), directUrl).slice(0, 200)}`,
        );
      }
    }

    const manifest: BackupManifest = {
      version: 1,
      app: "lamarin",
      createdAtUtc: new Date().toISOString(),
      pgServerVersion: serverVersion,
      pgClientVersion,
      leanMode: options.lean,
      authIncluded: authDumpName !== null,
      publicDumpFilename: publicDumpName,
      publicDumpBytes: publicStat.size,
      publicDumpSha256,
      authDumpFilename: authDumpName,
      authDumpBytes,
      authDumpSha256,
      tableCounts,
    };

    await writeFile(path.join(workDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");

    const archiveMembers = ["manifest.json", publicDumpName];
    if (authDumpName) {
      archiveMembers.push(authDumpName);
    }

    const tarName = `lamarin-backup-${stamp}.tar.gz`;
    const tarPath = path.join(workDir, tarName);
    const tarRes = await runCliCommand("tar", ["-czf", tarPath, ...archiveMembers], {
      cwd: workDir,
    });
    if (tarRes.exitCode !== 0) {
      throw new Error(`tar creation failed: ${tarRes.stderr.trim()}`);
    }

    await mkdir(options.outDir, { recursive: true });
    const encryptedPath = path.join(options.outDir, `${tarName}.enc`);
    await encryptFileOpenSsl(tarPath, encryptedPath, encryptionKey);

    if (options.verifyDecrypt) {
      const verifyTarPath = path.join(workDir, "verify-decrypt.tar.gz");
      await decryptFileOpenSsl(encryptedPath, verifyTarPath, encryptionKey);
      const listRes = await runCliCommand("tar", ["-tzf", verifyTarPath]);
      if (listRes.exitCode !== 0) {
        throw new Error(
          `Encrypted backup verification failed (tar -tzf): ${listRes.stderr.trim()}`,
        );
      }
      const entries = new Set(listRes.stdout.split(/\r?\n/).map((s) => s.trim()));
      if (!entries.has("manifest.json") || !entries.has(publicDumpName)) {
        throw new Error("Encrypted backup archive is missing expected manifest or dump files");
      }
      console.log("[db:backup] decrypt + tar integrity verification passed");
    }

    const encStat = await stat(encryptedPath);
    const encSha256 = await sha256File(encryptedPath);

    let partCount = 1;
    if (telegramConfig) {
      const chunkDir = path.join(workDir, "telegram-chunks");
      const parts = await splitFileIntoChunks(encryptedPath, TELEGRAM_MAX_CHUNK_BYTES, chunkDir);
      partCount = parts.length;

      for (let i = 0; i < parts.length; i += 1) {
        const partPath = parts[i];
        if (!partPath) {
          continue;
        }
        const partStat = await stat(partPath);
        const partSha = await sha256File(partPath);
        const caption = [
          `LamarIn DB Backup (${stamp})`,
          `Part ${i + 1}/${parts.length} | ${formatBytes(partStat.size)}`,
          `SHA-256: ${partSha}`,
        ].join("\n");
        await sendTelegramDocument(telegramConfig, partPath, caption);
        console.log(
          `[db:backup] sent Telegram part ${i + 1}/${parts.length}: ${path.basename(partPath)}`,
        );
      }

      const runUrl =
        process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
          ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
          : undefined;
      const summaryText = formatTelegramBackupSummary({
        manifest,
        encryptedBytes: encStat.size,
        encryptedSha256: encSha256,
        partCount,
        runUrl,
      });
      await sendTelegramMessage(telegramConfig, summaryText);
      console.log("[db:backup] sent Telegram summary message");
    }

    if (options.keepLocal !== null) {
      await pruneLocalBackups(options.outDir, options.keepLocal);
    }

    console.log(
      `[db:backup] completed: ${encryptedPath} (${formatBytes(encStat.size)}, sha256=${encSha256})`,
    );

    return {
      encryptedArchivePath: encryptedPath,
      manifest,
      partCount,
    };
  } finally {
    await pgEnv.cleanup();
    await rm(workDir, { recursive: true, force: true });
  }
}

const isCliEntry =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  const options = parseBackupArgs(process.argv.slice(2));
  runBackupCli(options).catch((error: unknown) => {
    console.error("[db:backup] failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
