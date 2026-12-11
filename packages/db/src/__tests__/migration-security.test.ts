import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockControl = vi.hoisted(() => ({
  sqlCalls: [] as Array<{ kind: string; sql: string; params?: unknown[] }>,
  postgresOptions: [] as Array<{ url: string; options: Record<string, unknown> }>,
  remainingPolicies: [] as Array<{ policyname: string }>,
  noticeToEmit: null as { severity: string; message: string } | null,
}));

vi.mock("postgres", () => {
  const factory = vi.fn((url: string, options: Record<string, unknown>) => {
    mockControl.postgresOptions.push({ url, options });
    const onnotice = options.onnotice as ((notice: Record<string, unknown>) => void) | undefined;

    const fn = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const joined = strings.join("?");
      mockControl.sqlCalls.push({ kind: "tagged", sql: joined, params: values });
      if (joined.includes("FROM pg_policies")) {
        return mockControl.remainingPolicies;
      }
      return [];
    });

    const tx = {
      unsafe: vi.fn(async (query: string, params?: unknown[]) => {
        mockControl.sqlCalls.push({ kind: "txUnsafe", sql: query, params });
        if (mockControl.noticeToEmit && query.includes("cv_files_verified_owner_select")) {
          onnotice?.(mockControl.noticeToEmit);
        }
        return [];
      }),
    };

    return Object.assign(fn, {
      unsafe: vi.fn(async (query: string, params?: unknown[]) => {
        mockControl.sqlCalls.push({ kind: "unsafe", sql: query, params });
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
    mockControl.sqlCalls.length = 0;
    mockControl.postgresOptions.length = 0;
    mockControl.remainingPolicies = [];
    mockControl.noticeToEmit = null;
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

  it("0003_query_cache_and_key_monitoring.sql locks query_embedding_cache & gemini_key_events with RLS and key_sha8 constraint", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(
      currentDir,
      "../../drizzle/0003_query_cache_and_key_monitoring.sql",
    );
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("CREATE TABLE IF NOT EXISTS public.query_embedding_cache");
    expect(sqlText).toContain("CREATE TABLE IF NOT EXISTS public.gemini_key_events");
    expect(sqlText).toContain("key_sha8 ~ '^[0-9a-f]{8}$'");
    expect(sqlText).toContain(
      "ALTER TABLE public.query_embedding_cache ENABLE ROW LEVEL SECURITY;",
    );
    expect(sqlText).toContain("ALTER TABLE public.gemini_key_events ENABLE ROW LEVEL SECURITY;");
    expect(sqlText).toContain(
      "REVOKE ALL ON public.query_embedding_cache, public.gemini_key_events FROM PUBLIC;",
    );
    expect(sqlText).toContain(
      "REVOKE ALL ON public.query_embedding_cache, public.gemini_key_events FROM anon;",
    );
    expect(sqlText).toContain(
      "REVOKE ALL ON public.query_embedding_cache, public.gemini_key_events FROM authenticated;",
    );
    expect(sqlText).toContain(
      "GRANT ALL ON public.query_embedding_cache, public.gemini_key_events TO service_role;",
    );
  });

  it("0004_profile_job_preferences.sql adds constrained preference columns and scoped column-level grants", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(
      currentDir,
      "../../drizzle/0004_profile_job_preferences.sql",
    );
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("ALTER TABLE public.profiles");
    expect(sqlText).toContain("ADD COLUMN IF NOT EXISTS preferred_roles");
    expect(sqlText).toContain("ADD COLUMN IF NOT EXISTS preferred_employment_types");
    expect(sqlText).toContain("ADD COLUMN IF NOT EXISTS preferred_experience_levels");
    expect(sqlText).toContain("ADD COLUMN IF NOT EXISTS preferred_salary_min");
    expect(sqlText).toContain("ADD COLUMN IF NOT EXISTS prefer_salary_disclosed");
    expect(sqlText).toContain("chk_profiles_preferred_roles_max");
    expect(sqlText).toContain("chk_profiles_preferred_employment_types");
    expect(sqlText).toContain("chk_profiles_preferred_experience_levels");
    expect(sqlText).toContain("chk_profiles_preferred_salary_min");
    expect(sqlText).toContain("IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')");
    expect(sqlText).toContain("ON public.profiles TO authenticated;");
  });

  it("0005_credit_system.sql locks all 6 credit tables with RLS, server-only grants, and private mission-proofs bucket", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(currentDir, "../../drizzle/0005_credit_system.sql");
    const sqlText = await readFile(migrationPath, "utf8");

    for (const table of [
      "credit_wallets",
      "credit_transactions",
      "mission_claims",
      "mission_submissions",
      "credit_referrals",
      "credit_orders",
    ]) {
      expect(sqlText).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(sqlText).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
      expect(sqlText).toContain(`public.${table}`);
    }

    expect(sqlText).toContain("chk_credit_wallets_balance CHECK (balance >= 0)");
    expect(sqlText).toContain("uq_mission_submissions_active_user_mission");
    expect(sqlText).toContain("uq_mission_submissions_active_proof_sha256");
    expect(sqlText).toContain("uq_credit_referrals_canonical_email_rewarded");
    expect(sqlText).toContain("'mission-proofs'");
    expect(sqlText).toContain("3145728");
    expect(sqlText).toContain("FROM PUBLIC;");
    expect(sqlText).toContain("FROM anon;");
    expect(sqlText).toContain("FROM authenticated;");
    expect(sqlText).toContain("TO service_role;");
  });

  it("0006_admin_suite.sql locks admin_audit_logs with server-only RLS and adds admin indexes", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(currentDir, "../../drizzle/0006_admin_suite.sql");
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("CREATE TABLE IF NOT EXISTS public.admin_audit_logs");
    expect(sqlText).toContain("ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;");
    expect(sqlText).toContain("REVOKE ALL ON public.admin_audit_logs FROM PUBLIC;");
    expect(sqlText).toContain("REVOKE ALL ON public.admin_audit_logs FROM anon;");
    expect(sqlText).toContain("REVOKE ALL ON public.admin_audit_logs FROM authenticated;");
    expect(sqlText).toContain("GRANT ALL ON public.admin_audit_logs TO service_role;");
    expect(sqlText).toContain("idx_profiles_created_at_id");
    expect(sqlText).toContain("idx_jobs_admin_last_seen_id");
  });

  it("0007_ai_control_center.sql locks ai_feature_configs with RLS, seeds defaults, and expands audit checks", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(currentDir, "../../drizzle/0007_ai_control_center.sql");
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("CREATE TABLE IF NOT EXISTS public.ai_feature_configs");
    expect(sqlText).toContain("ALTER TABLE public.ai_feature_configs ENABLE ROW LEVEL SECURITY;");
    expect(sqlText).toContain("REVOKE ALL ON public.ai_feature_configs FROM PUBLIC;");
    expect(sqlText).toContain("REVOKE ALL ON public.ai_feature_configs FROM anon;");
    expect(sqlText).toContain("REVOKE ALL ON public.ai_feature_configs FROM authenticated;");
    expect(sqlText).toContain("GRANT ALL ON public.ai_feature_configs TO service_role;");
    expect(sqlText).toContain("'ai.config_update'");
    expect(sqlText).toContain("'ai.deep_match_reset'");
    expect(sqlText).toContain("idx_cv_profiles_created_id");
    expect(sqlText).toContain("idx_job_match_reviews_deep_created");
  });

  it("0008_admin_polish_ops.sql adds topup_refund tx_type and expands audit log checks", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(currentDir, "../../drizzle/0008_admin_polish_ops.sql");
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("'topup_refund'");
    expect(sqlText).toContain("'credit.order_sync'");
    expect(sqlText).toContain("'admin.csv_export'");
    expect(sqlText).toContain("'ai.logs_cleanup'");
    expect(sqlText).toContain("'credit_order'");
    expect(sqlText).toContain("'export'");
  });

  it("0009_ai_key_error_details.sql adds error_message column to gemini_key_events", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(currentDir, "../../drizzle/0009_ai_key_error_details.sql");
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("ALTER TABLE public.gemini_key_events");
    expect(sqlText).toContain("ADD COLUMN IF NOT EXISTS error_message text");
  });

  it("0010_jobs_performance_indexes.sql creates jobs sorting, trigram search, missing-embedding, and FK indexes", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(
      currentDir,
      "../../drizzle/0010_jobs_performance_indexes.sql",
    );
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("idx_jobs_active_newest");
    expect(sqlText).toContain("idx_jobs_active_salary_desc");
    expect(sqlText).toContain("idx_jobs_active_cluster_keyset");
    expect(sqlText).toContain("idx_jobs_admin_search_trgm");
    expect(sqlText).toContain("idx_saved_apps_job_id");
  });

  it("0011_job_expiry_and_closure_reports.sql adds expires_at and locks job_closure_reports with RLS", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(
      currentDir,
      "../../drizzle/0011_job_expiry_and_closure_reports.sql",
    );
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("ADD COLUMN IF NOT EXISTS expires_at timestamptz");
    expect(sqlText).toContain("idx_jobs_active_expires_at");
    expect(sqlText).toContain("CREATE TABLE IF NOT EXISTS public.job_closure_reports");
    expect(sqlText).toContain("ALTER TABLE public.job_closure_reports ENABLE ROW LEVEL SECURITY;");
    expect(sqlText).toContain("REVOKE ALL ON public.job_closure_reports FROM PUBLIC;");
    expect(sqlText).toContain("GRANT ALL ON public.job_closure_reports TO service_role;");
  });

  it("0012_canonical_jobs_dedup.sql adds canonical_key, portal_links, and locks job_portal_listings with RLS", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(currentDir, "../../drizzle/0012_canonical_jobs_dedup.sql");
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("CREATE OR REPLACE FUNCTION public.compute_job_canonical_key");
    expect(sqlText).toContain("CREATE TABLE IF NOT EXISTS public.job_portal_listings");
    expect(sqlText).toContain("ALTER TABLE public.job_portal_listings ENABLE ROW LEVEL SECURITY;");
    expect(sqlText).toContain("REVOKE ALL ON public.job_portal_listings FROM PUBLIC;");
    expect(sqlText).toContain("GRANT ALL ON public.job_portal_listings TO service_role;");
    expect(sqlText).toContain("uq_jobs_canonical_key");
    expect(sqlText).toContain("idx_jobs_active_source_portals_gin");
    expect(sqlText).toContain("idx_jobs_admin_source_portals_gin");
  });

  it("0013_job_seeker_filter_indexes.sql creates active single-facet keyset indexes", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(
      currentDir,
      "../../drizzle/0013_job_seeker_filter_indexes.sql",
    );
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("idx_jobs_active_work_mode_keyset");
    expect(sqlText).toContain("idx_jobs_active_employment_type_keyset");
    expect(sqlText).toContain("idx_jobs_active_experience_level_keyset");
  });

  it("0014_concurrency_and_scaling_indexes.sql syncs banned_until and creates scaling indexes", async () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(
      currentDir,
      "../../drizzle/0014_concurrency_and_scaling_indexes.sql",
    );
    const sqlText = await readFile(migrationPath, "utf8");

    expect(sqlText).toContain("ADD COLUMN IF NOT EXISTS banned_until timestamptz");
    expect(sqlText).toContain("idx_jobs_active_cluster_work_mode_keyset");
    expect(sqlText).toContain("idx_jobs_active_work_mode_vector");
    expect(sqlText).toContain("idx_cv_profiles_user_unlocked");
    expect(sqlText).toContain("idx_credit_referrals_invitee");
    expect(sqlText).toContain("idx_mission_submissions_user_mission_created");

    const builderMigrationPath = path.resolve(currentDir, "../../drizzle/0015_cv_builder.sql");
    const builderSql = await readFile(builderMigrationPath, "utf8");
    expect(builderSql).toContain("source_type IN ('pdf', 'text', 'preset', 'builder')");
    expect(builderSql).toContain("ADD COLUMN IF NOT EXISTS builder_json jsonb");
    expect(builderSql).toContain(
      "action_type IN ('cv_review', 'nl_search', 'deep_match', 'cv_builder')",
    );
    expect(builderSql).toContain(
      "feature_key IN ('cv_review', 'deep_match', 'nl_search', 'cv_builder')",
    );
    expect(builderSql).toMatch(/\(\s*'cv_builder',\s*true,\s*35,/);
  });

  it("runMigrations enables RLS and revokes PUBLIC/anon/authenticated access on public._lamarin_migrations immediately after creation", async () => {
    const summary = await runMigrations();

    expect(summary.applied).toEqual([
      "0000_initial_tables.sql",
      "0001_extensions_indexes_rls.sql",
      "0002_security_hardening_rls.sql",
      "0003_query_cache_and_key_monitoring.sql",
      "0004_profile_job_preferences.sql",
      "0005_credit_system.sql",
      "0006_admin_suite.sql",
      "0007_ai_control_center.sql",
      "0008_admin_polish_ops.sql",
      "0009_ai_key_error_details.sql",
      "0010_jobs_performance_indexes.sql",
      "0011_job_expiry_and_closure_reports.sql",
      "0012_canonical_jobs_dedup.sql",
      "0013_job_seeker_filter_indexes.sql",
      "0014_concurrency_and_scaling_indexes.sql",
      "0015_cv_builder.sql",
    ]);

    expect(mockControl.sqlCalls[0]?.sql).toContain(
      "CREATE TABLE IF NOT EXISTS public._lamarin_migrations",
    );
    const ledgerHardening = mockControl.sqlCalls[1]?.sql ?? "";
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
    expect(summary.warnings).toEqual([]);
    expect(summary.remainingStoragePolicies).toEqual([]);
  });

  it("surfaces Postgres WARNING notices, reports lingering storage policies, enforces strictSecurityPolicies, and defaults remote URLs to ssl: require", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.DIRECT_URL = "postgresql://postgres:secret@db.example.supabase.co:5432/postgres";
    mockControl.noticeToEmit = {
      severity: "WARNING",
      message: "Skipping storage.objects RLS policy drops: must be owner of table objects",
    };
    mockControl.remainingPolicies = [
      { policyname: "cv_files_verified_owner_select" },
      { policyname: "cv_files_verified_owner_insert" },
    ];

    try {
      const summary = await runMigrations();
      expect(mockControl.postgresOptions[0]?.options).toMatchObject({ ssl: "require" });
      expect(summary.remainingStoragePolicies).toEqual([
        "cv_files_verified_owner_select",
        "cv_files_verified_owner_insert",
      ]);
      expect(summary.warnings.some((w) => w.includes("postgres WARNING"))).toBe(true);
      expect(summary.warnings.some((w) => w.includes("SECURITY WARNING"))).toBe(true);
      expect(warnSpy).toHaveBeenCalled();

      await expect(runMigrations({ strictSecurityPolicies: true })).rejects.toThrow(
        /Legacy direct-client storage\.objects policies still present/,
      );
    } finally {
      warnSpy.mockRestore();
    }
  });
});
