-- LamarIn M0 Production Indexes, Auth Sync Triggers, Column Locks, RLS, & Private Storage Bucket

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ==============================================================================
-- 1. Production Partial, Composite, HNSW, GIN, & Integrity Indexes
-- ==============================================================================

-- 1a. Partial composite index for active catalog keyset pagination
CREATE INDEX IF NOT EXISTS idx_jobs_active_keyset
  ON public.jobs (is_featured DESC, last_seen_at DESC, id DESC)
  WHERE status = 'active';

-- 1b. Partial index per cluster + common filters (active jobs only)
CREATE INDEX IF NOT EXISTS idx_jobs_active_cluster_filters
  ON public.jobs (
    category_cluster,
    employment_type,
    work_mode,
    is_featured DESC,
    last_seen_at DESC,
    id DESC
  )
  WHERE status = 'active';

-- 1c. Partial HNSW cosine index for non-null active job vectors
CREATE INDEX IF NOT EXISTS idx_jobs_active_embedding_hnsw
  ON public.jobs USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE status = 'active' AND embedding IS NOT NULL;

-- 1d. Partial GIN index for required skills & trigram index for title + company search
CREATE INDEX IF NOT EXISTS idx_jobs_active_skills_gin
  ON public.jobs USING gin (required_skills)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_search_trgm
  ON public.jobs USING gin ((title || ' ' || company_name) gin_trgm_ops)
  WHERE status = 'active';

-- 1e. CV profile indexes + max 1 active CV per user integrity constraint
CREATE INDEX IF NOT EXISTS idx_cv_profiles_user_active_created
  ON public.cv_profiles (user_id, is_active DESC, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cv_profiles_one_active_per_user
  ON public.cv_profiles (user_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_cv_profiles_user_file_hash
  ON public.cv_profiles (user_id, file_sha256)
  WHERE file_sha256 IS NOT NULL;

-- 1f. Covering index for O(log N) AI quota lookup
CREATE INDEX IF NOT EXISTS idx_ai_usage_quota_lookup
  ON public.ai_usage_logs (user_id, action_type, created_at DESC);

-- 1g. Tracker & cover letter hot paths
CREATE INDEX IF NOT EXISTS idx_saved_apps_user_board
  ON public.saved_applications (user_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_saved_apps_user_updated_id
  ON public.saved_applications (user_id, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_cover_letters_user_created
  ON public.cover_letters (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cover_letters_user_job
  ON public.cover_letters (user_id, job_id, created_at DESC);

-- 1h. Scrape runs, feedback & rate limit buckets housekeeping indexes
CREATE INDEX IF NOT EXISTS idx_scrape_runs_portal_latest
  ON public.scrape_runs (source_portal, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_exhibition_feedback_created
  ON public.exhibition_feedback (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_expires_at
  ON public.rate_limit_buckets (expires_at);

-- ==============================================================================
-- 2. Security & Lifecycle Functions & Triggers
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_set_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_jobs_set_updated_at ON public.jobs;
CREATE TRIGGER trg_jobs_set_updated_at
  BEFORE UPDATE ON public.jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_cv_profiles_set_updated_at ON public.cv_profiles;
CREATE TRIGGER trg_cv_profiles_set_updated_at
  BEFORE UPDATE ON public.cv_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_cover_letters_set_updated_at ON public.cover_letters;
CREATE TRIGGER trg_cover_letters_set_updated_at
  BEFORE UPDATE ON public.cover_letters
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_saved_applications_set_updated_at ON public.saved_applications;
CREATE TRIGGER trg_saved_applications_set_updated_at
  BEFORE UPDATE ON public.saved_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Strict verified-user check pinned against search_path hijacking
CREATE OR REPLACE FUNCTION public.is_verified_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = auth.uid()
      AND u.email_confirmed_at IS NOT NULL
  );
$$;

REVOKE ALL ON FUNCTION public.is_verified_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_verified_user() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.is_verified_user() AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin_user() TO anon, authenticated, service_role;

-- Sync auth.users insert & email confirmation updates into public.profiles
CREATE OR REPLACE FUNCTION public.handle_auth_user_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    avatar_url,
    email_verified_at,
    created_at,
    updated_at
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')), ''),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', '')), ''),
    NEW.email_confirmed_at,
    COALESCE(NEW.created_at, now()),
    now()
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
    email_verified_at = NEW.email_confirmed_at,
    updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_auth_user_sync();

DROP TRIGGER IF EXISTS on_auth_user_updated ON auth.users;
CREATE TRIGGER on_auth_user_updated
  AFTER UPDATE OF email, email_confirmed_at, raw_user_meta_data ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_auth_user_sync();

-- Lock profiles.role & profiles.email_verified_at against client privilege escalation
CREATE OR REPLACE FUNCTION public.guard_profiles_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  jwt_role text := COALESCE(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF current_user IN ('anon', 'authenticated')
    OR (
      jwt_role IN ('anon', 'authenticated')
      AND current_user NOT IN ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role')
    )
  THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Forbidden: profiles.role cannot be modified by client'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.email_verified_at IS DISTINCT FROM OLD.email_verified_at THEN
      RAISE EXCEPTION 'Forbidden: profiles.email_verified_at cannot be modified by client'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_guard_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_profiles_guard_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profiles_sensitive_columns();

-- ==============================================================================
-- 3. Table Grants & Row Level Security (All 10 Tables)
-- ==============================================================================

-- Revoke default/stale grants first so re-running migrations is strictly idempotent.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    GRANT SELECT ON public.jobs TO anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;

    -- profiles: select own/admin; client updates strictly scoped to safe profile fields
    GRANT SELECT ON public.profiles TO authenticated;
    GRANT UPDATE (full_name, avatar_url, preferred_city, preferred_work_mode, preferred_clusters)
      ON public.profiles TO authenticated;

    GRANT SELECT, INSERT, UPDATE, DELETE ON public.jobs TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.scrape_runs TO authenticated;

    -- Server-gated tables: writes & cv_profiles locked-vs-unlocked DTO projections
    -- go through Next.js API server routes via Drizzle/service_role.
    GRANT SELECT ON public.job_match_reviews TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.cover_letters TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_applications TO authenticated;
    GRANT SELECT ON public.ai_usage_logs TO authenticated;
    GRANT SELECT ON public.exhibition_feedback TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
  END IF;
END $$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scrape_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cv_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_match_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cover_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exhibition_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;

-- Server-only lock on cv_profiles & rate_limit_buckets (0 policies for anon/authenticated)
REVOKE ALL ON public.cv_profiles, public.rate_limit_buckets FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.cv_profiles, public.rate_limit_buckets FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.cv_profiles, public.rate_limit_buckets FROM authenticated;
  END IF;
END $$;

-- profiles policies
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id OR public.is_admin_user());

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- jobs policies
DROP POLICY IF EXISTS "jobs_select_active_or_admin" ON public.jobs;
CREATE POLICY "jobs_select_active_or_admin"
  ON public.jobs
  FOR SELECT
  TO anon, authenticated
  USING (status = 'active' OR public.is_admin_user());

DROP POLICY IF EXISTS "jobs_insert_admin" ON public.jobs;
CREATE POLICY "jobs_insert_admin"
  ON public.jobs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin_user());

DROP POLICY IF EXISTS "jobs_update_admin" ON public.jobs;
CREATE POLICY "jobs_update_admin"
  ON public.jobs
  FOR UPDATE
  TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());

DROP POLICY IF EXISTS "jobs_delete_admin" ON public.jobs;
CREATE POLICY "jobs_delete_admin"
  ON public.jobs
  FOR DELETE
  TO authenticated
  USING (public.is_admin_user());

-- scrape_runs policies (full access restricted to admin/service_role; public /status goes via server API)
DROP POLICY IF EXISTS "scrape_runs_admin_all" ON public.scrape_runs;
CREATE POLICY "scrape_runs_admin_all"
  ON public.scrape_runs
  FOR ALL
  TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());

-- cv_profiles policies (server-only via Drizzle/service_role to enforce Share-to-Unlock DTO gating)
DROP POLICY IF EXISTS "cv_profiles_verified_owner_all" ON public.cv_profiles;

-- job_match_reviews policies (verified owner read-only; writes go via server API routes)
DROP POLICY IF EXISTS "job_match_reviews_verified_owner_all" ON public.job_match_reviews;
DROP POLICY IF EXISTS "job_match_reviews_verified_owner_select" ON public.job_match_reviews;
CREATE POLICY "job_match_reviews_verified_owner_select"
  ON public.job_match_reviews
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id AND public.is_verified_user());

-- cover_letters policies (verified owner only)
DROP POLICY IF EXISTS "cover_letters_verified_owner_all" ON public.cover_letters;
CREATE POLICY "cover_letters_verified_owner_all"
  ON public.cover_letters
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id AND public.is_verified_user())
  WITH CHECK (auth.uid() = user_id AND public.is_verified_user());

-- saved_applications policies (verified owner only)
DROP POLICY IF EXISTS "saved_applications_verified_owner_all" ON public.saved_applications;
CREATE POLICY "saved_applications_verified_owner_all"
  ON public.saved_applications
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id AND public.is_verified_user())
  WITH CHECK (auth.uid() = user_id AND public.is_verified_user());

-- ai_usage_logs policies (verified owner read-only; writes go via server API routes)
DROP POLICY IF EXISTS "ai_usage_logs_verified_owner_select" ON public.ai_usage_logs;
CREATE POLICY "ai_usage_logs_verified_owner_select"
  ON public.ai_usage_logs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id AND public.is_verified_user());

DROP POLICY IF EXISTS "ai_usage_logs_verified_owner_insert" ON public.ai_usage_logs;

-- exhibition_feedback policies (admin read-only; public writes go via rate-limited server API route)
DROP POLICY IF EXISTS "exhibition_feedback_public_insert" ON public.exhibition_feedback;

DROP POLICY IF EXISTS "exhibition_feedback_admin_select" ON public.exhibition_feedback;
CREATE POLICY "exhibition_feedback_admin_select"
  ON public.exhibition_feedback
  FOR SELECT
  TO authenticated
  USING (public.is_admin_user());

-- ==============================================================================
-- 4. Private Storage Bucket `cv-files` & Object RLS
-- ==============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('cv-files', 'cv-files', false, 5242880, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'storage'
      AND c.relname = 'objects'
      AND c.relrowsecurity = true
  ) THEN
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  END IF;

  DROP POLICY IF EXISTS "cv_files_verified_owner_select" ON storage.objects;
  CREATE POLICY "cv_files_verified_owner_select"
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
      bucket_id = 'cv-files'
      AND public.is_verified_user()
      AND split_part(name, '/', 1) = auth.uid()::text
      AND name ~ ('^' || auth.uid()::text || E'/[0-9a-f-]{36}\\.pdf$')
    );

  DROP POLICY IF EXISTS "cv_files_verified_owner_insert" ON storage.objects;
  CREATE POLICY "cv_files_verified_owner_insert"
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
      bucket_id = 'cv-files'
      AND public.is_verified_user()
      AND split_part(name, '/', 1) = auth.uid()::text
      AND name ~ ('^' || auth.uid()::text || E'/[0-9a-f-]{36}\\.pdf$')
    );

  DROP POLICY IF EXISTS "cv_files_verified_owner_update" ON storage.objects;
  CREATE POLICY "cv_files_verified_owner_update"
    ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (
      bucket_id = 'cv-files'
      AND public.is_verified_user()
      AND split_part(name, '/', 1) = auth.uid()::text
      AND name ~ ('^' || auth.uid()::text || E'/[0-9a-f-]{36}\\.pdf$')
    )
    WITH CHECK (
      bucket_id = 'cv-files'
      AND public.is_verified_user()
      AND split_part(name, '/', 1) = auth.uid()::text
      AND name ~ ('^' || auth.uid()::text || E'/[0-9a-f-]{36}\\.pdf$')
    );

  DROP POLICY IF EXISTS "cv_files_verified_owner_delete" ON storage.objects;
  CREATE POLICY "cv_files_verified_owner_delete"
    ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
      bucket_id = 'cv-files'
      AND public.is_verified_user()
      AND split_part(name, '/', 1) = auth.uid()::text
      AND name ~ ('^' || auth.uid()::text || E'/[0-9a-f-]{36}\\.pdf$')
    );
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE WARNING 'Skipping storage.objects RLS policies (apply via Supabase Dashboard -> Storage -> Policies if needed): %', SQLERRM;
END $$;
