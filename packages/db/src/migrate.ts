import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { resolvePgSslOption } from "./client";

const LEGACY_CLIENT_STORAGE_POLICIES = [
  "cv_files_verified_owner_select",
  "cv_files_verified_owner_insert",
  "cv_files_verified_owner_update",
  "cv_files_verified_owner_delete",
] as const;

export interface MigrationOptions {
  force?: boolean;
  includeLocalSupabaseCompat?: boolean;
  strictSecurityPolicies?: boolean;
}

export interface MigrationRunSummary {
  applied: string[];
  skipped: string[];
  warnings: string[];
  remainingStoragePolicies: string[];
}

export async function runMigrations(options: MigrationOptions = {}): Promise<MigrationRunSummary> {
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("Missing DIRECT_URL or DATABASE_URL environment variable");
  }

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const packageRoot = path.resolve(currentDir, "..");
  const drizzleDir = path.join(packageRoot, "drizzle");
  const compatScriptPath = path.join(packageRoot, "scripts", "init-local-supabase-compat.sql");

  const warnings: string[] = [];
  const ssl = resolvePgSslOption(url);

  const sql = postgres(url, {
    max: 1,
    prepare: false,
    connect_timeout: 15,
    ...(ssl !== undefined ? { ssl } : {}),
    onnotice: (notice) => {
      const severity = typeof notice.severity === "string" ? notice.severity.toUpperCase() : "";
      if (
        severity === "WARNING" ||
        severity === "ERROR" ||
        severity === "FATAL" ||
        severity === "PANIC"
      ) {
        const message = typeof notice.message === "string" ? notice.message : String(notice);
        const formatted = `[db:migrate] postgres ${severity}: ${message}`;
        warnings.push(formatted);
        console.warn(formatted);
      }
    },
  });

  const applied: string[] = [];
  const skipped: string[] = [];
  let remainingStoragePolicies: string[] = [];

  try {
    if (options.includeLocalSupabaseCompat) {
      const compatSql = await readFile(compatScriptPath, "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(compatSql);
      });
    }

    await sql`
      CREATE TABLE IF NOT EXISTS public._lamarin_migrations (
        filename text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `;

    await sql.unsafe(`
      ALTER TABLE public._lamarin_migrations ENABLE ROW LEVEL SECURITY;
      REVOKE ALL ON public._lamarin_migrations FROM PUBLIC;
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          REVOKE ALL ON public._lamarin_migrations FROM anon;
        END IF;

        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          REVOKE ALL ON public._lamarin_migrations FROM authenticated;
        END IF;

        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          GRANT ALL ON public._lamarin_migrations TO service_role;
        END IF;
      END $$;
    `);

    const existingRows = await sql<{ filename: string; checksum: string }[]>`
      SELECT filename, checksum
      FROM public._lamarin_migrations
    `;
    const appliedMap = new Map(existingRows.map((row) => [row.filename, row.checksum]));

    const entries = await readdir(drizzleDir);
    const migrationFiles = entries.filter((file) => file.endsWith(".sql")).sort();

    for (const filename of migrationFiles) {
      const fullPath = path.join(drizzleDir, filename);
      const content = await readFile(fullPath, "utf8");
      const checksum = createHash("sha256").update(content).digest("hex");
      const recordedChecksum = appliedMap.get(filename);

      if (!options.force && recordedChecksum === checksum) {
        skipped.push(filename);
        continue;
      }

      await sql.begin(async (tx) => {
        await tx.unsafe(content);
        await tx.unsafe(
          `INSERT INTO public._lamarin_migrations (filename, checksum, applied_at)
           VALUES ($1, $2, now())
           ON CONFLICT (filename) DO UPDATE
           SET checksum = EXCLUDED.checksum, applied_at = now()`,
          [filename, checksum],
        );
      });

      applied.push(filename);
    }

    const remainingPolicyRows = await sql<{ policyname: string }[]>`
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'storage'
        AND tablename = 'objects'
        AND policyname IN (
          'cv_files_verified_owner_select',
          'cv_files_verified_owner_insert',
          'cv_files_verified_owner_update',
          'cv_files_verified_owner_delete'
        )
    `;

    remainingStoragePolicies = remainingPolicyRows
      .map((row) => row.policyname)
      .filter((name): name is string =>
        (LEGACY_CLIENT_STORAGE_POLICIES as readonly string[]).includes(name),
      );

    if (remainingStoragePolicies.length > 0) {
      const securityWarning = `[db:migrate] SECURITY WARNING: Legacy direct-client storage.objects policies still present (${remainingStoragePolicies.join(", ")}). Remove them via Supabase Dashboard -> Storage -> Policies or run migration with storage owner privileges.`;
      warnings.push(securityWarning);
      console.warn(securityWarning);

      if (options.strictSecurityPolicies) {
        throw new Error(securityWarning);
      }
    }

    return { applied, skipped, warnings, remainingStoragePolicies };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const isCliEntry =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  const force = process.argv.includes("--force");
  const includeLocalSupabaseCompat = process.argv.includes("--local-compat");
  const strictSecurityPolicies = process.argv.includes("--strict-security");
  runMigrations({ force, includeLocalSupabaseCompat, strictSecurityPolicies })
    .then((summary) => {
      console.log(
        `[db:migrate] applied=${summary.applied.length} skipped=${summary.skipped.length} warnings=${summary.warnings.length}`,
      );
      if (summary.applied.length > 0) {
        console.log(`[db:migrate] applied files: ${summary.applied.join(", ")}`);
      }
    })
    .catch((error: unknown) => {
      console.error("[db:migrate] failed:", error);
      process.exitCode = 1;
    });
}
