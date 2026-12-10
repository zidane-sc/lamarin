import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
  filterRestoreToc,
  isRemoteSupabaseHost,
  preparePgCliEnv,
  reassembleFileChunks,
  redactDbUrl,
  resolveInputParts,
  runCliCommand,
  sanitizeDbError,
  sha256File,
  stripPgRestrictMetaCommands,
  validateDumpToc,
} from "./core";

export interface RestoreCliOptions {
  inputPath: string;
  dryRun: boolean;
  clean: boolean;
  includeAuth: boolean;
  localCompat: boolean;
  allowRemote: boolean;
  confirmRestore: string | null;
  targetUrl?: string;
}

export function parseRestoreArgs(argv: readonly string[]): RestoreCliOptions {
  let inputPath = "";
  let dryRun = false;
  let clean = false;
  let includeAuth = false;
  let localCompat = false;
  let allowRemote = false;
  let confirmRestore: string | null = null;
  let targetUrl: string | undefined;

  for (const arg of argv) {
    if (arg.startsWith("--file=")) {
      inputPath = arg.slice("--file=".length).trim();
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--clean") {
      clean = true;
    } else if (arg === "--include-auth") {
      includeAuth = true;
    } else if (arg === "--local-compat") {
      localCompat = true;
    } else if (arg === "--allow-remote") {
      allowRemote = true;
    } else if (arg.startsWith("--confirm-restore=")) {
      confirmRestore = arg.slice("--confirm-restore=".length).trim();
    } else if (arg.startsWith("--target-url=")) {
      targetUrl = arg.slice("--target-url=".length).trim();
    }
  }

  if (!inputPath) {
    throw new Error(
      "Missing --file=<path-to-.tar.gz.enc-or-.part000-or-dir>. Example: pnpm db:restore -- --file=./backups/lamarin-backup.tar.gz.enc --dry-run",
    );
  }

  const baseCwd = process.env.INIT_CWD || process.cwd();
  return {
    inputPath: path.resolve(baseCwd, inputPath),
    dryRun,
    clean,
    includeAuth,
    localCompat,
    allowRemote,
    confirmRestore,
    targetUrl,
  };
}

const LOCAL_AUTH_COMPAT_DDL = `
ALTER TABLE auth.users
  ADD COLUMN IF NOT EXISTS instance_id uuid,
  ADD COLUMN IF NOT EXISTS aud text,
  ADD COLUMN IF NOT EXISTS role text,
  ADD COLUMN IF NOT EXISTS encrypted_password text,
  ADD COLUMN IF NOT EXISTS invited_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmation_token text,
  ADD COLUMN IF NOT EXISTS confirmation_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS recovery_token text,
  ADD COLUMN IF NOT EXISTS recovery_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_change_token_new text,
  ADD COLUMN IF NOT EXISTS email_change text,
  ADD COLUMN IF NOT EXISTS email_change_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_sign_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS raw_app_meta_data jsonb,
  ADD COLUMN IF NOT EXISTS is_super_admin boolean,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS phone_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS phone_change text,
  ADD COLUMN IF NOT EXISTS phone_change_token text,
  ADD COLUMN IF NOT EXISTS phone_change_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_change_token_current text,
  ADD COLUMN IF NOT EXISTS email_change_confirm_status smallint,
  ADD COLUMN IF NOT EXISTS banned_until timestamptz,
  ADD COLUMN IF NOT EXISTS reauthentication_token text,
  ADD COLUMN IF NOT EXISTS reauthentication_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_sso_user boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_anonymous boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS auth.identities (
  id uuid PRIMARY KEY,
  provider_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  identity_data jsonb NOT NULL,
  provider text NOT NULL,
  last_sign_in_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
);
`;

async function applyLocalSupabaseCompat(targetUrl: string): Promise<void> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const compatScriptPath = path.resolve(
    currentDir,
    "..",
    "..",
    "scripts",
    "init-local-supabase-compat.sql",
  );
  const compatSql = await readFile(compatScriptPath, "utf8");
  const ssl = resolvePgSslOption(targetUrl);
  const sql = postgres(targetUrl, {
    max: 1,
    prepare: false,
    connect_timeout: 15,
    ...(ssl !== undefined ? { ssl } : {}),
    onnotice: () => {},
  });

  try {
    await sql.begin(async (tx) => {
      await tx.unsafe("CREATE EXTENSION IF NOT EXISTS vector;");
      await tx.unsafe("CREATE EXTENSION IF NOT EXISTS pg_trgm;");
      await tx.unsafe(compatSql);
      await tx.unsafe(LOCAL_AUTH_COMPAT_DDL);
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

export async function runRestoreCli(options: RestoreCliOptions): Promise<{
  manifest: BackupManifest;
  restored: boolean;
}> {
  const encryptionKey = assertEncryptionPassphrase(process.env.BACKUP_ENCRYPTION_KEY);
  const parts = await resolveInputParts(options.inputPath);
  const workDir = await mkdtemp(path.join(os.tmpdir(), "lamarin-db-restore-"));

  try {
    let encryptedPath = parts[0] ?? "";
    if (parts.length > 1) {
      encryptedPath = path.join(workDir, "reassembled.tar.gz.enc");
      console.log(`[db:restore] reassembling ${parts.length} parts...`);
      await reassembleFileChunks(parts, encryptedPath);
    }

    const tarPath = path.join(workDir, "backup.tar.gz");
    await decryptFileOpenSsl(encryptedPath, tarPath, encryptionKey);

    const extractDir = path.join(workDir, "extracted");
    await mkdir(extractDir, { recursive: true });
    const untarRes = await runCliCommand("tar", ["-xzf", tarPath, "-C", extractDir]);
    if (untarRes.exitCode !== 0) {
      throw new Error(`tar extraction failed: ${untarRes.stderr.trim()}`);
    }

    const manifestRaw = await readFile(path.join(extractDir, "manifest.json"), "utf8");
    const manifest = JSON.parse(manifestRaw) as BackupManifest;
    const publicDumpPath = path.join(extractDir, manifest.publicDumpFilename);

    const actualPublicSha = await sha256File(publicDumpPath);
    if (actualPublicSha !== manifest.publicDumpSha256) {
      throw new Error(
        `SHA-256 mismatch for ${manifest.publicDumpFilename}: expected ${manifest.publicDumpSha256}, got ${actualPublicSha}`,
      );
    }

    const tocRes = await runCliCommand("pg_restore", ["--list", publicDumpPath]);
    if (tocRes.exitCode !== 0) {
      throw new Error(`pg_restore --list failed: ${tocRes.stderr.trim()}`);
    }
    const tocValidation = validateDumpToc(tocRes.stdout);
    if (!tocValidation.ok) {
      throw new Error(
        `Backup TOC verification failed: missing tables ${tocValidation.missingTables.join(", ")}`,
      );
    }

    console.log(
      `[db:restore] verified archive: created=${manifest.createdAtUtc}, tocEntries=${tocValidation.lineCount}, jobs=${manifest.tableCounts.jobs ?? "n/a"}, profiles=${manifest.tableCounts.profiles ?? "n/a"}`,
    );

    if (options.dryRun) {
      console.log("[db:restore] --dry-run enabled; no database changes were applied.");
      return { manifest, restored: false };
    }

    const targetUrl = assertDirectBackupUrl(
      options.targetUrl ?? process.env.DIRECT_URL ?? process.env.DATABASE_URL,
    );

    if (
      isRemoteSupabaseHost(targetUrl) &&
      (!options.allowRemote || options.confirmRestore !== "LAMARIN_RESTORE")
    ) {
      throw new Error(
        "Refusing to restore directly to a remote Supabase host without both --allow-remote and --confirm-restore=LAMARIN_RESTORE.",
      );
    }

    if (options.localCompat && isRemoteSupabaseHost(targetUrl)) {
      throw new Error("--local-compat cannot be used against a remote Supabase host.");
    }

    console.log(`[db:restore] restoring public schema to ${redactDbUrl(targetUrl)}...`);
    const pgEnv = await preparePgCliEnv(targetUrl);

    try {
      if (options.localCompat) {
        await applyLocalSupabaseCompat(targetUrl);
        console.log("[db:restore] initialized local Supabase compatibility schema and extensions");
      }

      if (options.includeAuth && manifest.authDumpFilename) {
        const authSqlPath = path.join(extractDir, manifest.authDumpFilename);
        if (manifest.authDumpSha256) {
          const actualAuthSha = await sha256File(authSqlPath);
          if (actualAuthSha !== manifest.authDumpSha256) {
            throw new Error(`SHA-256 mismatch for ${manifest.authDumpFilename}`);
          }
        }
        const rawAuthSql = await readFile(authSqlPath, "utf8");
        const sanitizedAuthSqlPath = path.join(workDir, "auth-restore-sanitized.sql");
        await writeFile(sanitizedAuthSqlPath, stripPgRestrictMetaCommands(rawAuthSql), "utf8");

        const psqlRes = await runCliCommand(
          "psql",
          ["--set", "ON_ERROR_STOP=1", "--dbname", targetUrl, "--file", sanitizedAuthSqlPath],
          { env: pgEnv.env },
        );
        if (psqlRes.exitCode !== 0) {
          throw new Error(
            `auth SQL restore failed: ${sanitizeDbError(psqlRes.stderr.trim(), targetUrl)}`,
          );
        }
        console.log("[db:restore] restored optional auth.users/auth.identities rows");
      }

      const tocListPath = path.join(workDir, "restore-toc.list");
      await writeFile(tocListPath, filterRestoreToc(tocRes.stdout), "utf8");

      const restoreArgs = [
        "--no-owner",
        "--no-privileges",
        "--exit-on-error",
        "--use-list",
        tocListPath,
        "--dbname",
        targetUrl,
      ];
      if (options.clean) {
        restoreArgs.push("--clean", "--if-exists");
      }
      restoreArgs.push(publicDumpPath);

      const restoreRes = await runCliCommand("pg_restore", restoreArgs, { env: pgEnv.env });
      if (restoreRes.exitCode !== 0) {
        throw new Error(
          `pg_restore failed (exit ${restoreRes.exitCode}): ${sanitizeDbError(restoreRes.stderr.trim(), targetUrl)}`,
        );
      }
    } finally {
      await pgEnv.cleanup();
    }

    console.log("[db:restore] database restore completed successfully.");
    return { manifest, restored: true };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

const isCliEntry =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  const options = parseRestoreArgs(process.argv.slice(2));
  runRestoreCli(options).catch((error: unknown) => {
    console.error("[db:restore] failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
