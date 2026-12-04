import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sqlCalls = vi.hoisted(() => [] as Array<{ kind: string; sql: string; params?: unknown[] }>);

vi.mock("postgres", () => {
  const factory = vi.fn(() => {
    const fn = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      sqlCalls.push({ kind: "tagged", sql: strings.join("?"), params: values });
      return [];
    });

    const tx = {
      unsafe: vi.fn(async (query: string, params?: unknown[]) => {
        sqlCalls.push({ kind: "txUnsafe", sql: query, params });
        return [];
      }),
    };

    return Object.assign(fn, {
      unsafe: vi.fn(async (query: string, params?: unknown[]) => {
        sqlCalls.push({ kind: "unsafe", sql: query, params });
        return [];
      }),
      begin: vi.fn(async (cb: (txArg: typeof tx) => Promise<void>) => {
        await cb(tx);
      }),
      end: vi.fn(async () => undefined),
    });
  });

  return { default: factory };
});

import { runMigrations } from "../migrate";

describe("security hardening migration & migration runner", () => {
  const originalDirectUrl = process.env.DIRECT_URL;

  beforeEach(() => {
    sqlCalls.length = 0;
    process.env.DIRECT_URL = "postgres://postgres:postgres@127.0.0.1:5432/lamarin_test";
  });

  afterEach(() => {
    vi.clearAllMocks();
    if (originalDirectUrl === undefined) {
      delete process.env.DIRECT_URL;
    } else {
      process.env.DIRECT_URL = originalDirectUrl;
    }
  });

  it("0002_security_hardening_rls.sql locks migrations, revokes PostgREST tables, tightens bucket limit to 3MB, and drops storage client policies idempotently", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(currentDir, "../../drizzle/0002_security_hardening_rls.sql");
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("ALTER TABLE public._lamarin_migrations ENABLE ROW LEVEL SECURITY;");
    expect(sqlText).toContain("REVOKE ALL ON public._lamarin_migrations FROM PUBLIC;");
    expect(sqlText).toContain("REVOKE ALL ON public._lamarin_migrations FROM anon;");
    expect(sqlText).toContain("REVOKE ALL ON public._lamarin_migrations FROM authenticated;");

    expect(sqlText).toContain("ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;");
    expect(sqlText).toContain("ALTER TABLE public.cover_letters ENABLE ROW LEVEL SECURITY;");
    expect(sqlText).toContain("ALTER TABLE public.saved_applications ENABLE ROW LEVEL SECURITY;");
    expect(sqlText).toContain(
      "REVOKE ALL ON public.jobs, public.cover_letters, public.saved_applications FROM PUBLIC;",
    );
    expect(sqlText).toContain(
      "REVOKE ALL ON public.jobs, public.cover_letters, public.saved_applications FROM anon;",
    );
    expect(sqlText).toContain(
      "REVOKE ALL ON public.jobs, public.cover_letters, public.saved_applications FROM authenticated;",
    );
    expect(sqlText).toContain(
      "GRANT ALL ON public.jobs, public.cover_letters, public.saved_applications TO service_role;",
    );

    expect(sqlText).toContain(
      'DROP POLICY IF EXISTS "jobs_select_active_or_admin" ON public.jobs;',
    );
    expect(sqlText).toContain('DROP POLICY IF EXISTS "jobs_insert_admin" ON public.jobs;');
    expect(sqlText).toContain('DROP POLICY IF EXISTS "jobs_update_admin" ON public.jobs;');
    expect(sqlText).toContain('DROP POLICY IF EXISTS "jobs_delete_admin" ON public.jobs;');
    expect(sqlText).toContain(
      'DROP POLICY IF EXISTS "cover_letters_verified_owner_all" ON public.cover_letters;',
    );
    expect(sqlText).toContain(
      'DROP POLICY IF EXISTS "saved_applications_verified_owner_all" ON public.saved_applications;',
    );

    expect(sqlText).toContain("IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')");
    expect(sqlText).toContain("IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')");
    expect(sqlText).toContain("IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role')");

    expect(sqlText).toContain("3145728");
    expect(sqlText).toContain("'cv-files'");
    expect(sqlText).toContain(
      'DROP POLICY IF EXISTS "cv_files_verified_owner_select" ON storage.objects;',
    );
    expect(sqlText).toContain(
      'DROP POLICY IF EXISTS "cv_files_verified_owner_insert" ON storage.objects;',
    );
    expect(sqlText).toContain(
      'DROP POLICY IF EXISTS "cv_files_verified_owner_update" ON storage.objects;',
    );
    expect(sqlText).toContain(
      'DROP POLICY IF EXISTS "cv_files_verified_owner_delete" ON storage.objects;',
    );
    expect(sqlText).toContain("WHEN insufficient_privilege THEN");
  });

  it("runMigrations enables RLS and revokes PUBLIC/anon/authenticated access on public._lamarin_migrations immediately after creation", async () => {
    const summary = await runMigrations();

    expect(summary.applied).toEqual([
      "0000_initial_tables.sql",
      "0001_extensions_indexes_rls.sql",
      "0002_security_hardening_rls.sql",
    ]);

    expect(sqlCalls[0]?.sql).toContain("CREATE TABLE IF NOT EXISTS public._lamarin_migrations");
    const ledgerHardening = sqlCalls[1]?.sql ?? "";
    expect(ledgerHardening).toContain(
      "ALTER TABLE public._lamarin_migrations ENABLE ROW LEVEL SECURITY",
    );
    expect(ledgerHardening).toContain("REVOKE ALL ON public._lamarin_migrations FROM PUBLIC");
    expect(ledgerHardening).toContain("IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')");
    expect(ledgerHardening).toContain(
      "IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')",
    );
    expect(ledgerHardening).toContain(
      "IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role')",
    );
  });
});
