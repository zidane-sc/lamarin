-- LamarIn Security Hardening Migration:
-- 1. Enable RLS & revoke direct access on public._lamarin_migrations
-- 2. Revoke direct PostgREST access on public.jobs, public.cover_letters, public.saved_applications
-- 3. Tighten cv-files storage bucket limit (5 MB -> 3 MB) & remove direct client storage.objects policies

-- ==============================================================================
-- 1. Internal Migration Ledger Table Lock (`public._lamarin_migrations`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public._lamarin_migrations (
  filename text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);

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

-- ==============================================================================
-- 2. Server-Only Lock on `public.jobs`, `public.cover_letters`, & `public.saved_applications`
-- ==============================================================================
-- All application reads/writes go through Next.js API routes via Drizzle/service_role,
-- preventing direct PostgREST access (including jobs.embedding & unprojected columns).

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cover_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_applications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.jobs, public.cover_letters, public.saved_applications FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.jobs, public.cover_letters, public.saved_applications FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.jobs, public.cover_letters, public.saved_applications FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON public.jobs, public.cover_letters, public.saved_applications TO service_role;
  END IF;
END $$;

DROP POLICY IF EXISTS "jobs_select_active_or_admin" ON public.jobs;
DROP POLICY IF EXISTS "jobs_insert_admin" ON public.jobs;
DROP POLICY IF EXISTS "jobs_update_admin" ON public.jobs;
DROP POLICY IF EXISTS "jobs_delete_admin" ON public.jobs;
DROP POLICY IF EXISTS "cover_letters_verified_owner_all" ON public.cover_letters;
DROP POLICY IF EXISTS "saved_applications_verified_owner_all" ON public.saved_applications;

-- ==============================================================================
-- 3. Tighten `cv-files` Bucket Limit (3 MB) & Drop Direct Client Storage Policies
-- ==============================================================================
-- Matches MAX_CV_PDF_BYTES (3 * 1024 * 1024 = 3145728). All CV uploads/deletions
-- go through Next.js API routes using service_role.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('cv-files', 'cv-files', false, 3145728, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  DROP POLICY IF EXISTS "cv_files_verified_owner_select" ON storage.objects;
  DROP POLICY IF EXISTS "cv_files_verified_owner_insert" ON storage.objects;
  DROP POLICY IF EXISTS "cv_files_verified_owner_update" ON storage.objects;
  DROP POLICY IF EXISTS "cv_files_verified_owner_delete" ON storage.objects;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE WARNING 'Skipping storage.objects RLS policy drops (apply via Supabase Dashboard -> Storage -> Policies if needed): %', SQLERRM;
END $$;
