-- LamarIn Job-Seeker Single-Facet Keyset Indexes (active jobs):
-- Eliminates skip-scans and quicksorts when filtering by work_mode (e.g., mode=remote),
-- employment_type (e.g., type=internship), or experience_level (e.g., level=fresh_grad)
-- under default featured_recent ordering.

CREATE INDEX IF NOT EXISTS idx_jobs_active_work_mode_keyset
  ON public.jobs USING btree (work_mode, is_featured DESC, last_seen_at DESC, id DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_employment_type_keyset
  ON public.jobs USING btree (employment_type, is_featured DESC, last_seen_at DESC, id DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_experience_level_keyset
  ON public.jobs USING btree (experience_level, is_featured DESC, last_seen_at DESC, id DESC)
  WHERE status = 'active';
