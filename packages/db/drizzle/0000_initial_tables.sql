-- LamarIn M0 Initial Schema Migration
-- Matches packages/db/src/schema/index.ts 1-to-1

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY NOT NULL,
  email text NOT NULL,
  full_name text,
  avatar_url text,
  email_verified_at timestamptz,
  role text NOT NULL DEFAULT 'user',
  preferred_city text,
  preferred_work_mode text,
  preferred_clusters text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_id_auth_users_fk FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT chk_profiles_role CHECK (role IN ('user', 'admin')),
  CONSTRAINT chk_profiles_preferred_work_mode CHECK (
    preferred_work_mode IS NULL OR preferred_work_mode IN ('remote', 'hybrid', 'onsite')
  )
);

CREATE TABLE IF NOT EXISTS public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  source_portal text NOT NULL,
  external_id text NOT NULL,
  source_url text NOT NULL UNIQUE,
  content_hash text NOT NULL,
  title text NOT NULL,
  company_name text NOT NULL,
  company_logo_url text,
  location_raw text,
  city text,
  work_mode text NOT NULL DEFAULT 'onsite',
  employment_type text NOT NULL DEFAULT 'full_time',
  category_cluster text NOT NULL,
  experience_level text NOT NULL DEFAULT 'fresh_grad',
  salary_min integer,
  salary_max integer,
  salary_currency text NOT NULL DEFAULT 'IDR',
  description_raw text NOT NULL,
  summary_short text,
  required_skills text[] NOT NULL DEFAULT '{}'::text[],
  preferred_skills text[] NOT NULL DEFAULT '{}'::text[],
  requirements_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  embedding vector(768),
  embedding_model text NOT NULL DEFAULT 'gemini-embedding-001:768:v1',
  is_featured boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active',
  posted_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  scraped_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_jobs_source_external UNIQUE (source_portal, external_id),
  CONSTRAINT chk_jobs_work_mode CHECK (work_mode IN ('remote', 'hybrid', 'onsite')),
  CONSTRAINT chk_jobs_employment_type CHECK (
    employment_type IN ('internship', 'full_time', 'part_time', 'contract', 'freelance')
  ),
  CONSTRAINT chk_jobs_category_cluster CHECK (
    category_cluster IN (
      'software-it',
      'data-analytics',
      'uiux-design',
      'digital-marketing',
      'product-ops',
      'finance-admin'
    )
  ),
  CONSTRAINT chk_jobs_experience_level CHECK (
    experience_level IN ('intern', 'fresh_grad', 'junior', 'mid', 'senior')
  ),
  CONSTRAINT chk_jobs_status CHECK (status IN ('active', 'archived'))
);

CREATE TABLE IF NOT EXISTS public.scrape_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  triggered_by text NOT NULL,
  triggered_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  github_run_id text,
  source_portal text NOT NULL,
  status text NOT NULL,
  jobs_found integer NOT NULL DEFAULT 0,
  jobs_inserted integer NOT NULL DEFAULT 0,
  jobs_updated integer NOT NULL DEFAULT 0,
  jobs_archived integer NOT NULL DEFAULT 0,
  vector_indexed_count integer NOT NULL DEFAULT 0,
  error_summary text,
  logs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CONSTRAINT chk_scrape_runs_triggered_by CHECK (triggered_by IN ('cron', 'manual')),
  CONSTRAINT chk_scrape_runs_status CHECK (
    status IN ('queued', 'running', 'success', 'partial', 'failed')
  )
);

CREATE TABLE IF NOT EXISTS public.cv_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'CV Utama',
  target_role text,
  target_role_source text NOT NULL DEFAULT 'auto_detected',
  source_type text NOT NULL DEFAULT 'pdf',
  preset_key text,
  storage_path text,
  file_name text,
  file_size_bytes integer,
  file_sha256 text,
  share_unlocked_at timestamptz,
  share_channel text,
  raw_text text NOT NULL,
  parsed_json jsonb NOT NULL,
  review_json jsonb NOT NULL,
  embedding vector(768) NOT NULL,
  embedding_model text NOT NULL DEFAULT 'gemini-embedding-001:768:v1',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_cv_profiles_target_role_source CHECK (
    target_role_source IN ('user', 'auto_detected')
  ),
  CONSTRAINT chk_cv_profiles_source_type CHECK (source_type IN ('pdf', 'text', 'preset')),
  CONSTRAINT chk_cv_profiles_share_channel CHECK (
    share_channel IS NULL OR share_channel IN ('png_download', 'linkedin', 'x', 'copy_text')
  )
);

CREATE TABLE IF NOT EXISTS public.job_match_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  cv_profile_id uuid NOT NULL REFERENCES public.cv_profiles(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  overall_score smallint NOT NULL,
  vector_score smallint NOT NULL,
  skill_score smallint NOT NULL,
  fit_score smallint NOT NULL,
  matched_skills text[] NOT NULL DEFAULT '{}'::text[],
  missing_skills text[] NOT NULL DEFAULT '{}'::text[],
  deep_advice_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_job_match_reviews_cv_job UNIQUE (cv_profile_id, job_id),
  CONSTRAINT chk_job_match_reviews_overall_score CHECK (overall_score BETWEEN 0 AND 100),
  CONSTRAINT chk_job_match_reviews_vector_score CHECK (vector_score BETWEEN 0 AND 100),
  CONSTRAINT chk_job_match_reviews_skill_score CHECK (skill_score BETWEEN 0 AND 100),
  CONSTRAINT chk_job_match_reviews_fit_score CHECK (fit_score BETWEEN 0 AND 100)
);

CREATE TABLE IF NOT EXISTS public.cover_letters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  cv_profile_id uuid REFERENCES public.cv_profiles(id) ON DELETE SET NULL,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  tone text NOT NULL DEFAULT 'semi-formal',
  language text NOT NULL DEFAULT 'id',
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_cover_letters_tone CHECK (tone IN ('formal', 'semi-formal', 'startup')),
  CONSTRAINT chk_cover_letters_language CHECK (language IN ('id', 'en'))
);

CREATE TABLE IF NOT EXISTS public.saved_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'saved',
  notes text NOT NULL DEFAULT '',
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_saved_applications_user_job UNIQUE (user_id, job_id),
  CONSTRAINT chk_saved_applications_status CHECK (
    status IN ('saved', 'applied', 'interview', 'offer', 'rejected')
  )
);

CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action_type text NOT NULL,
  status text NOT NULL,
  latency_ms integer,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_ai_usage_logs_action_type CHECK (
    action_type IN ('cv_review', 'nl_search', 'deep_match')
  ),
  CONSTRAINT chk_ai_usage_logs_status CHECK (
    status IN ('success', 'fallback', 'rate_limited', 'error')
  )
);

CREATE TABLE IF NOT EXISTS public.exhibition_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  visitor_name text NOT NULL,
  visitor_role text NOT NULL,
  rating_usability smallint NOT NULL,
  rating_ui smallint NOT NULL,
  rating_business_value smallint NOT NULL,
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_exhibition_feedback_usability CHECK (rating_usability BETWEEN 1 AND 5),
  CONSTRAINT chk_exhibition_feedback_ui CHECK (rating_ui BETWEEN 1 AND 5),
  CONSTRAINT chk_exhibition_feedback_business_value CHECK (rating_business_value BETWEEN 1 AND 5)
);

CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  bucket_key text PRIMARY KEY NOT NULL,
  hits integer NOT NULL,
  expires_at timestamptz NOT NULL,
  lock_token text
);

ALTER TABLE public.rate_limit_buckets
  ADD COLUMN IF NOT EXISTS lock_token text;
