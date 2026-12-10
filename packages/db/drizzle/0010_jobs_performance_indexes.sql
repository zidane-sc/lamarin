-- LamarIn Jobs & Job-Seeker Performance Indexes Migration:
-- Eliminates sequential scans on catalog sorts (`newest`, `salary_desc`),
-- `listSimilarJobs` cluster keyset lookup, trigram `title`/`city`/admin search,
-- missing-embedding lookups, and reverse-FK lookups by `job_id`/`user_id`.

-- 1. Job-Seeker Catalog Sort & Cluster Keyset Indexes (active jobs)
CREATE INDEX IF NOT EXISTS idx_jobs_active_newest
  ON public.jobs USING btree ((COALESCE(posted_at, last_seen_at)) DESC, last_seen_at DESC, id DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_salary_desc
  ON public.jobs USING btree (
    ((salary_max IS NOT NULL OR salary_min IS NOT NULL)) DESC,
    (COALESCE(salary_max, salary_min, 0)) DESC,
    is_featured DESC,
    last_seen_at DESC,
    id DESC
  )
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_cluster_keyset
  ON public.jobs USING btree (category_cluster, is_featured DESC, last_seen_at DESC, id DESC)
  WHERE status = 'active';

-- 2. Trigram Search Indexes for Job-Seeker (`title`, `city`) & Admin Search
CREATE INDEX IF NOT EXISTS idx_jobs_active_title_trgm
  ON public.jobs USING gin (title gin_trgm_ops)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_city_trgm
  ON public.jobs USING gin (city gin_trgm_ops)
  WHERE status = 'active' AND city IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_jobs_admin_search_trgm
  ON public.jobs USING gin ((title || ' ' || company_name || ' ' || COALESCE(city, '')) gin_trgm_ops);

-- 3. Admin & Scraper Operational Indexes on `jobs`
CREATE INDEX IF NOT EXISTS idx_jobs_missing_embedding
  ON public.jobs USING btree (last_seen_at DESC, id DESC)
  WHERE embedding IS NULL;

CREATE INDEX IF NOT EXISTS idx_jobs_portal_last_seen
  ON public.jobs USING btree (source_portal, last_seen_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_jobs_created_id
  ON public.jobs USING btree (created_at DESC, id DESC);

-- 4. Missing Reverse-Lookup / FK Indexes on Relational Job Tables
CREATE INDEX IF NOT EXISTS idx_job_match_reviews_job_id
  ON public.job_match_reviews USING btree (job_id);

CREATE INDEX IF NOT EXISTS idx_job_match_reviews_user_created
  ON public.job_match_reviews USING btree (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_saved_apps_job_id
  ON public.saved_applications USING btree (job_id);

CREATE INDEX IF NOT EXISTS idx_cover_letters_job_id
  ON public.cover_letters USING btree (job_id);
