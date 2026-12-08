-- LamarIn Admin Suite Migration:
-- 1. Immutable server-only `public.admin_audit_logs` table with RLS & service_role-only grants
-- 2. Operational admin query indexes for users, jobs, and global credit ledger

-- ==============================================================================
-- 1. Admin Activity Audit Logs (`public.admin_audit_logs`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  admin_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_email text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  target_label text NOT NULL,
  summary text NOT NULL,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_admin_audit_logs_action CHECK (
    action IN (
      'job.create',
      'job.update',
      'job.delete',
      'job.bulk_update',
      'job.bulk_delete',
      'job.reembed',
      'user.credit_adjust',
      'user.role_change',
      'user.auth_moderate',
      'mission.approve',
      'mission.reject',
      'feedback.delete',
      'scraper.trigger'
    )
  ),
  CONSTRAINT chk_admin_audit_logs_target_type CHECK (
    target_type IN ('job', 'user', 'mission_submission', 'feedback', 'scraper')
  )
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created
  ON public.admin_audit_logs (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_action_created
  ON public.admin_audit_logs (action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target
  ON public.admin_audit_logs (target_type, target_id, created_at DESC);

-- ==============================================================================
-- 2. Admin Operational Query Indexes
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_profiles_created_at_id
  ON public.profiles (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_role
  ON public.profiles (role);

CREATE INDEX IF NOT EXISTS idx_jobs_admin_last_seen_id
  ON public.jobs (last_seen_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_credit_transactions_created_id
  ON public.credit_transactions (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_credit_transactions_type_created
  ON public.credit_transactions (tx_type, created_at DESC);

-- ==============================================================================
-- 3. Server-Only Lock (RLS + Revoke PUBLIC/anon/authenticated)
-- ==============================================================================

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.admin_audit_logs FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.admin_audit_logs FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.admin_audit_logs FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON public.admin_audit_logs TO service_role;
  END IF;
END $$;
