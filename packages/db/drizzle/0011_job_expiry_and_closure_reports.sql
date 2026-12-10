-- Job expiry tracking (`jobs.expires_at`) and community closure reports (`public.job_closure_reports`).

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_jobs_active_expires_at
  ON public.jobs USING btree (expires_at)
  WHERE status = 'active' AND expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.job_closure_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  reporter_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reporter_fingerprint text NOT NULL,
  reason text NOT NULL DEFAULT 'closed_on_portal',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_job_closure_reports_reason
    CHECK (reason IN ('closed_on_portal', 'broken_link', 'duplicate', 'other')),
  CONSTRAINT chk_job_closure_reports_fingerprint
    CHECK (length(btrim(reporter_fingerprint)) > 0),
  CONSTRAINT chk_job_closure_reports_note_len
    CHECK (note IS NULL OR length(note) <= 300)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_job_closure_reports_job_fingerprint
  ON public.job_closure_reports USING btree (job_id, reporter_fingerprint);

CREATE INDEX IF NOT EXISTS idx_job_closure_reports_job_created
  ON public.job_closure_reports USING btree (job_id, created_at DESC);

ALTER TABLE public.job_closure_reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.job_closure_reports FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.job_closure_reports FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.job_closure_reports FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON public.job_closure_reports TO service_role;
  END IF;
END $$;
