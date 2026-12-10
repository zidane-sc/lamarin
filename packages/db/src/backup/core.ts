import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, openAsBlob } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * 45 MiB safety cap per Telegram document upload (Telegram Bot API hard limit is 50 MB).
 */
export const TELEGRAM_MAX_CHUNK_BYTES = 45 * 1024 * 1024;

export const MIN_ENCRYPTION_KEY_LENGTH = 16;

export const REQUIRED_PUBLIC_TABLES = [
  "jobs",
  "profiles",
  "credit_wallets",
  "_lamarin_migrations",
] as const;

export const LEAN_EXCLUDED_TABLES = [
  "public.query_embedding_cache",
  "public.rate_limit_buckets",
  "public.gemini_key_events",
] as const;

export const SUMMARY_COUNT_TABLES = [
  "jobs",
  "profiles",
  "cv_profiles",
  "saved_applications",
  "cover_letters",
  "credit_wallets",
  "credit_orders",
  "scrape_runs",
] as const;

export interface BackupManifest {
  version: 1;
  app: "lamarin";
  createdAtUtc: string;
  pgServerVersion: string | null;
  pgClientVersion: string;
  leanMode: boolean;
  authIncluded: boolean;
  publicDumpFilename: string;
  publicDumpBytes: number;
  publicDumpSha256: string;
  authDumpFilename: string | null;
  authDumpBytes: number | null;
  authDumpSha256: string | null;
  tableCounts: Record<string, number | null>;
}

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface PgCliEnvResult {
  env: NodeJS.ProcessEnv;
  cleanup: () => Promise<void>;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  messageThreadId?: number;
  apiBaseUrl?: string;
}

export function redactDbUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.password) {
      parsed.password = "***";
    }
    return parsed.toString();
  } catch {
    return "[invalid-postgres-url]";
  }
}

export function sanitizeDbError(message: string, rawUrl: string): string {
  let sanitized = message.split(rawUrl).join(redactDbUrl(rawUrl));
  try {
    const parsed = new URL(rawUrl);
    if (parsed.password) {
      sanitized = sanitized.split(parsed.password).join("***");
      const decodedPass = decodeURIComponent(parsed.password);
      if (decodedPass) {
        sanitized = sanitized.split(decodedPass).join("***");
      }
    }
  } catch {
    // ignore URL parse error
  }
  return sanitized;
}

export function assertDirectBackupUrl(rawUrl: string | undefined): string {
  const url = rawUrl?.trim();
  if (!url) {
    throw new Error(
      "Missing DIRECT_URL (Session Pooler / direct Postgres URL on port 5432 is required for pg_dump/pg_restore).",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid DIRECT_URL: expected a valid postgresql:// connection string.");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(`Invalid DIRECT_URL protocol "${parsed.protocol}": expected postgresql://.`);
  }

  const pgbouncer = parsed.searchParams.get("pgbouncer")?.trim().toLowerCase();
  if (parsed.port === "6543" || pgbouncer === "true" || pgbouncer === "1") {
    throw new Error(
      "DIRECT_URL points to PgBouncer/Supavisor transaction pooler (port 6543 / pgbouncer=true). Use Session Pooler port 5432 or a direct Postgres URL instead.",
    );
  }

  return url;
}

export function isRemoteSupabaseHost(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host.endsWith(".supabase.co") || host.endsWith(".pooler.supabase.com");
  } catch {
    return false;
  }
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, "");
  return (
    normalized.length === 0 ||
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

/**
 * Prepares libpq environment variables (including optional temporary CA PEM file from PG_SSL_CA_CERT)
 * so pg_dump / pg_restore / psql match the TLS rules used by `@lamarin/db`.
 */
export async function preparePgCliEnv(
  directUrl: string,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Promise<PgCliEnvResult> {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  let tempCertDir: string | null = null;

  const parsed = new URL(directUrl);
  const urlSslMode = parsed.searchParams.get("sslmode")?.trim().toLowerCase() ?? "";
  const isDisabled = urlSslMode === "disable";

  const inlineCa = baseEnv.PG_SSL_CA_CERT?.trim();
  if (inlineCa && !isDisabled) {
    const unescaped = inlineCa.replace(/\\n/g, "\n");
    const pem = unescaped.includes("-----BEGIN ")
      ? unescaped
      : Buffer.from(inlineCa, "base64").toString("utf8");

    if (!pem.includes("-----BEGIN ")) {
      throw new Error(
        "Invalid PG_SSL_CA_CERT: expected PEM or base64-encoded PEM CA certificate bundle.",
      );
    }

    tempCertDir = await mkdtemp(path.join(os.tmpdir(), "lamarin-pg-ca-"));
    const certPath = path.join(tempCertDir, "root-ca.crt");
    await writeFile(certPath, pem, { encoding: "utf8", mode: 0o600 });
    env.PGSSLROOTCERT = certPath;
    if (!urlSslMode && !env.PGSSLMODE) {
      env.PGSSLMODE = "verify-full";
    }
  } else if (!urlSslMode && !env.PGSSLMODE && !isLoopbackHostname(parsed.hostname)) {
    env.PGSSLMODE = "require";
  }

  return {
    env,
    cleanup: async () => {
      if (tempCertDir) {
        await rm(tempCertDir, { recursive: true, force: true });
      }
    },
  };
}

export async function runCliCommand(
  command: string,
  args: readonly string[],
  options: {
    env?: NodeJS.ProcessEnv;
    cwd?: string;
    maxStdoutBytes?: number;
  } = {},
): Promise<CommandResult> {
  const maxBytes = options.maxStdoutBytes ?? 8 * 1024 * 1024;
  return new Promise<CommandResult>((resolve, reject) => {
    const child = spawn(command, args, {
      env: options.env ?? process.env,
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutLen = 0;

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdoutLen < maxBytes) {
        stdoutChunks.push(chunk);
        stdoutLen += chunk.length;
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });

    child.on("error", (err) => {
      reject(new Error(`Failed to execute "${command}": ${err.message}`));
    });

    child.on("close", (code) => {
      resolve({
        exitCode: code ?? 1,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
      });
    });
  });
}

export function parsePgMajorVersion(versionOutput: string): number | null {
  const match = /(\d+)(?:\.\d+)?/.exec(versionOutput.trim());
  if (!match) {
    return null;
  }
  const major = Number(match[1]);
  return Number.isFinite(major) ? major : null;
}

export function validateDumpToc(
  tocOutput: string,
  requiredTables: readonly string[] = REQUIRED_PUBLIC_TABLES,
): { ok: boolean; missingTables: string[]; lineCount: number } {
  const lines = tocOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith(";"));

  const missingTables: string[] = [];
  for (const table of requiredTables) {
    const escaped = table.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`TABLE(?:\\s+DATA)?\\s+public\\s+${escaped}(?:\\s|$)`, "i");
    if (!lines.some((line) => pattern.test(line))) {
      missingTables.push(table);
    }
  }

  return {
    ok: lines.length > 0 && missingTables.length === 0,
    missingTables,
    lineCount: lines.length,
  };
}

/**
 * Strips `SCHEMA - public` and `COMMENT - SCHEMA public` TOC entries so `pg_restore`
 * can restore cleanly into an existing `public` schema without failing on `CREATE SCHEMA public`
 * or `DROP SCHEMA public` (e.g. when `pgvector` extension already lives in `public`).
 */
export function filterRestoreToc(tocOutput: string): string {
  return tocOutput
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(";")) {
        return false;
      }
      return !/\b(?:COMMENT\s+-\s+)?SCHEMA\s+(?:-\s+)?public(?:\s|$)/i.test(trimmed);
    })
    .join("\n")
    .concat("\n");
}

/**
 * Removes PostgreSQL 17.6+/18 `pg_dump` `\restrict` and `\unrestrict` psql meta-commands
 * when restoring onto older `psql` clients (e.g. local PostgreSQL 17.5) after SHA-256 verification.
 */
export function stripPgRestrictMetaCommands(sqlText: string): string {
  return sqlText
    .split(/\r?\n/)
    .filter((line) => !/^\\(?:un)?restrict\s+[A-Za-z0-9_-]+\s*$/.test(line))
    .join("\n");
}

export async function sha256File(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

export function assertEncryptionPassphrase(passphrase: string | undefined): string {
  const key = passphrase?.trim() ?? "";
  if (key.length < MIN_ENCRYPTION_KEY_LENGTH) {
    throw new Error(
      `BACKUP_ENCRYPTION_KEY must be set and at least ${MIN_ENCRYPTION_KEY_LENGTH} characters long.`,
    );
  }
  return key;
}

export async function encryptFileOpenSsl(
  inputPath: string,
  outputPath: string,
  passphrase: string,
): Promise<void> {
  const key = assertEncryptionPassphrase(passphrase);
  const result = await runCliCommand(
    "openssl",
    [
      "enc",
      "-aes-256-cbc",
      "-pbkdf2",
      "-iter",
      "200000",
      "-md",
      "sha256",
      "-salt",
      "-in",
      inputPath,
      "-out",
      outputPath,
      "-pass",
      "env:LAMARIN_BACKUP_ENC_KEY",
    ],
    {
      env: {
        ...process.env,
        LAMARIN_BACKUP_ENC_KEY: key,
      },
    },
  );

  if (result.exitCode !== 0) {
    throw new Error(`OpenSSL encryption failed (exit ${result.exitCode}): ${result.stderr.trim()}`);
  }
}

export async function decryptFileOpenSsl(
  inputPath: string,
  outputPath: string,
  passphrase: string,
): Promise<void> {
  const key = assertEncryptionPassphrase(passphrase);
  const result = await runCliCommand(
    "openssl",
    [
      "enc",
      "-d",
      "-aes-256-cbc",
      "-pbkdf2",
      "-iter",
      "200000",
      "-md",
      "sha256",
      "-in",
      inputPath,
      "-out",
      outputPath,
      "-pass",
      "env:LAMARIN_BACKUP_ENC_KEY",
    ],
    {
      env: {
        ...process.env,
        LAMARIN_BACKUP_ENC_KEY: key,
      },
    },
  );

  if (result.exitCode !== 0) {
    throw new Error(
      `OpenSSL decryption failed (check BACKUP_ENCRYPTION_KEY): ${result.stderr.trim()}`,
    );
  }
}

export async function splitFileIntoChunks(
  filePath: string,
  maxChunkBytes: number = TELEGRAM_MAX_CHUNK_BYTES,
  outputDir?: string,
): Promise<string[]> {
  if (!Number.isInteger(maxChunkBytes) || maxChunkBytes <= 0) {
    throw new Error("maxChunkBytes must be a positive integer");
  }

  const info = await stat(filePath);
  if (info.size <= maxChunkBytes) {
    return [filePath];
  }

  const targetDir = outputDir ?? path.dirname(filePath);
  await mkdir(targetDir, { recursive: true });
  const baseName = path.basename(filePath);
  const partPaths: string[] = [];

  const totalParts = Math.ceil(info.size / maxChunkBytes);
  const padWidth = Math.max(3, String(totalParts).length);

  await new Promise<void>((resolve, reject) => {
    const readStream = createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    let partIndex = 0;
    let bytesInCurrentPart = 0;
    let currentOut: ReturnType<typeof createWriteStream> | null = null;

    const openNextPart = () => {
      const suffix = String(partIndex).padStart(padWidth, "0");
      const partPath = path.join(targetDir, `${baseName}.part${suffix}`);
      partPaths.push(partPath);
      partIndex += 1;
      bytesInCurrentPart = 0;
      currentOut = createWriteStream(partPath);
      currentOut.on("error", reject);
    };

    const closeCurrentOut = (): Promise<void> =>
      new Promise<void>((res, rej) => {
        if (!currentOut) {
          res();
          return;
        }
        const streamToClose = currentOut;
        currentOut = null;
        streamToClose.end(() => res());
        streamToClose.on("error", rej);
      });

    const writeChunk = async (chunk: Buffer) => {
      let offset = 0;
      while (offset < chunk.length) {
        if (!currentOut) {
          openNextPart();
        }
        const remaining = maxChunkBytes - bytesInCurrentPart;
        const sliceEnd = Math.min(chunk.length, offset + remaining);
        const slice = chunk.subarray(offset, sliceEnd);
        const stream = currentOut;
        if (!stream) {
          throw new Error("Unexpected missing output stream");
        }
        if (!stream.write(slice)) {
          await new Promise<void>((res) => stream.once("drain", res));
        }
        bytesInCurrentPart += slice.length;
        offset = sliceEnd;
        if (bytesInCurrentPart >= maxChunkBytes) {
          await closeCurrentOut();
        }
      }
    };

    readStream.on("data", (chunk: string | Buffer) => {
      readStream.pause();
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      writeChunk(buf)
        .then(() => readStream.resume())
        .catch(reject);
    });

    readStream.on("error", reject);
    readStream.on("end", () => {
      closeCurrentOut().then(resolve).catch(reject);
    });
  });

  return partPaths;
}

export async function reassembleFileChunks(
  partPaths: readonly string[],
  outputPath: string,
): Promise<void> {
  if (partPaths.length === 0) {
    throw new Error("No backup chunk files provided");
  }

  const sorted = [...partPaths].sort((a, b) => a.localeCompare(b, "en"));
  await mkdir(path.dirname(outputPath), { recursive: true });
  const out = createWriteStream(outputPath);

  try {
    for (const partPath of sorted) {
      await new Promise<void>((resolve, reject) => {
        const inp = createReadStream(partPath);
        inp.on("error", reject);
        inp.on("end", resolve);
        inp.pipe(out, { end: false });
      });
    }
    await new Promise<void>((resolve, reject) => {
      out.end(() => resolve());
      out.on("error", reject);
    });
  } catch (err) {
    out.destroy();
    throw err;
  }
}

export async function resolveInputParts(inputPath: string): Promise<string[]> {
  const info = await stat(inputPath);
  if (info.isDirectory()) {
    const entries = await readdir(inputPath);
    const parts = entries
      .filter((name) => /\.tar\.gz\.enc\.part\d+$/i.test(name))
      .sort((a, b) => a.localeCompare(b, "en"))
      .map((name) => path.join(inputPath, name));
    if (parts.length > 0) {
      return parts;
    }
    const single = entries
      .filter((name) => /\.tar\.gz\.enc$/i.test(name))
      .sort((a, b) => a.localeCompare(b, "en"))
      .map((name) => path.join(inputPath, name));
    if (single.length === 1 && single[0]) {
      return [single[0]];
    }
    throw new Error(`No unique backup (.tar.gz.enc or .part*) found in directory: ${inputPath}`);
  }

  const partMatch = /^(.*\.tar\.gz\.enc)\.part\d+$/i.exec(inputPath);
  if (partMatch?.[1]) {
    const dir = path.dirname(inputPath);
    const basePrefix = `${path.basename(partMatch[1])}.part`;
    const entries = await readdir(dir);
    const parts = entries
      .filter((name) => name.startsWith(basePrefix))
      .sort((a, b) => a.localeCompare(b, "en"))
      .map((name) => path.join(dir, name));
    if (parts.length === 0) {
      throw new Error(`No backup parts found matching prefix ${basePrefix}`);
    }
    return parts;
  }

  return [inputPath];
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB"] as const;
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return `${value.toFixed(2)} ${units[unitIdx]}`;
}

export function formatTelegramBackupSummary(params: {
  manifest: BackupManifest;
  encryptedBytes: number;
  encryptedSha256: string;
  partCount: number;
  runUrl?: string;
}): string {
  const { manifest, encryptedBytes, encryptedSha256, partCount, runUrl } = params;
  const countsLines = Object.entries(manifest.tableCounts).map(([table, count]) => {
    const val = count === null ? "n/a" : count.toLocaleString("en-US");
    return `• ${table}: ${val}`;
  });

  const lines = [
    "LamarIn DB Backup Sukses",
    `Waktu (UTC): ${manifest.createdAtUtc}`,
    `Mode: ${manifest.leanMode ? "Lean (tanpa tabel cache)" : "Full public"} | Auth snapshot: ${manifest.authIncluded ? "Ya" : "Tidak"}`,
    `PG Server: ${manifest.pgServerVersion ?? "unknown"} | Client: ${manifest.pgClientVersion}`,
    `Ukuran terenkripsi: ${formatBytes(encryptedBytes)} (${partCount} file)`,
    `SHA-256 (.enc): ${encryptedSha256}`,
    "",
    "Ringkasan baris tabel:",
    ...countsLines,
  ];

  if (runUrl) {
    lines.push("", `Workflow run: ${runUrl}`);
  }

  return lines.join("\n");
}

function sanitizeTelegramError(message: string, botToken: string): string {
  if (!botToken) {
    return message;
  }
  return message.split(botToken).join("[REDACTED_BOT_TOKEN]");
}

async function fetchTelegramWithRetry(
  url: string,
  init: RequestInit,
  botToken: string,
  maxAttempts = 3,
): Promise<void> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let retryable = true;
    let retryAfterSec = attempt * 3;

    try {
      const response = await fetch(url, init);
      const bodyText = await response.text();
      if (response.ok) {
        return;
      }

      try {
        const parsed = JSON.parse(bodyText) as {
          description?: string;
          parameters?: { retry_after?: number };
        };
        if (typeof parsed.parameters?.retry_after === "number") {
          retryAfterSec = Math.min(30, Math.max(1, parsed.parameters.retry_after));
        }
      } catch {
        // Non-JSON response body
      }

      const safeBody = sanitizeTelegramError(bodyText.slice(0, 400), botToken);
      lastError = new Error(`Telegram API HTTP ${response.status}: ${safeBody}`);
      retryable = response.status === 429 || response.status >= 500;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      lastError = new Error(sanitizeTelegramError(message, botToken));
      retryable = true;
    }

    if (!retryable) {
      throw lastError;
    }

    if (attempt < maxAttempts) {
      await new Promise((res) => setTimeout(res, retryAfterSec * 1000));
    }
  }

  throw lastError ?? new Error("Telegram API request failed");
}

export async function sendTelegramMessage(config: TelegramConfig, text: string): Promise<void> {
  const baseUrl = (config.apiBaseUrl ?? "https://api.telegram.org").replace(/\/+$/, "");
  const endpoint = `${baseUrl}/bot${config.botToken}/sendMessage`;

  await fetchTelegramWithRetry(
    endpoint,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: config.chatId,
        ...(config.messageThreadId !== undefined
          ? { message_thread_id: config.messageThreadId }
          : {}),
        text: text.slice(0, 4000),
        disable_web_page_preview: true,
      }),
    },
    config.botToken,
  );
}

export async function sendTelegramDocument(
  config: TelegramConfig,
  filePath: string,
  caption?: string,
): Promise<void> {
  const baseUrl = (config.apiBaseUrl ?? "https://api.telegram.org").replace(/\/+$/, "");
  const endpoint = `${baseUrl}/bot${config.botToken}/sendDocument`;
  const fileBlob = await openAsBlob(filePath);
  const form = new FormData();
  form.append("chat_id", config.chatId);
  if (config.messageThreadId !== undefined) {
    form.append("message_thread_id", String(config.messageThreadId));
  }
  form.append("document", fileBlob, path.basename(filePath));
  if (caption) {
    form.append("caption", caption.slice(0, 1024));
  }

  await fetchTelegramWithRetry(
    endpoint,
    {
      method: "POST",
      body: form,
    },
    config.botToken,
  );
}
