-- LamarIn AI Control Center Migration:
-- 1. Server-only `public.ai_feature_configs` table for dynamic AI feature toggles, pricing, models, and limits
-- 2. Expanded `admin_audit_logs` CHECK constraints for AI management actions
-- 3. Operational admin query indexes for CV reviews, Deep Match caches, Search L2 cache, and AI usage logs

-- ==============================================================================
-- 1. Dynamic AI Feature Configuration (`public.ai_feature_configs`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.ai_feature_configs (
  feature_key text PRIMARY KEY NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  credit_cost integer NOT NULL,
  gemini_model text,
  temperature double precision,
  max_output_tokens integer,
  burst_limit_per_min integer NOT NULL,
  daily_quota_limit integer,
  maintenance_message text,
  custom_guidance text,
  updated_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_ai_feature_configs_key CHECK (
    feature_key IN ('cv_review', 'deep_match', 'nl_search')
  ),
  CONSTRAINT chk_ai_feature_configs_credit_cost CHECK (
    credit_cost BETWEEN 0 AND 1000
  ),
  CONSTRAINT chk_ai_feature_configs_temperature CHECK (
    temperature IS NULL OR (temperature >= 0 AND temperature <= 2)
  ),
  CONSTRAINT chk_ai_feature_configs_max_tokens CHECK (
    max_output_tokens IS NULL OR (max_output_tokens BETWEEN 256 AND 8192)
  ),
  CONSTRAINT chk_ai_feature_configs_burst_limit CHECK (
    burst_limit_per_min BETWEEN 1 AND 120
  ),
  CONSTRAINT chk_ai_feature_configs_daily_limit CHECK (
    daily_quota_limit IS NULL OR (daily_quota_limit BETWEEN 1 AND 5000)
  )
);

INSERT INTO public.ai_feature_configs (
  feature_key,
  is_enabled,
  credit_cost,
  gemini_model,
  temperature,
  max_output_tokens,
  burst_limit_per_min,
  daily_quota_limit,
  maintenance_message,
  custom_guidance
)
VALUES
  ('cv_review', true, 25, NULL, 0.1, 2500, 5, 15, NULL, NULL),
  ('deep_match', true, 3, NULL, 0.25, 1200, 5, NULL, NULL, NULL),
  ('nl_search', true, 5, NULL, NULL, NULL, 6, NULL, NULL, NULL)
ON CONFLICT (feature_key) DO NOTHING;

-- ==============================================================================
-- 2. Expand Admin Audit Log Constraints (`public.admin_audit_logs`)
-- ==============================================================================

ALTER TABLE public.admin_audit_logs
  DROP CONSTRAINT IF EXISTS chk_admin_audit_logs_action;

ALTER TABLE public.admin_audit_logs
  ADD CONSTRAINT chk_admin_audit_logs_action CHECK (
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
      'scraper.trigger',
      'ai.config_update',
      'ai.cache_cleanup',
      'ai.cache_delete',
      'ai.key_events_cleanup',
      'ai.cv_reembed',
      'ai.cv_unlock_share',
      'ai.cv_delete',
      'ai.deep_match_reset'
    )
  );

ALTER TABLE public.admin_audit_logs
  DROP CONSTRAINT IF EXISTS chk_admin_audit_logs_target_type;

ALTER TABLE public.admin_audit_logs
  ADD CONSTRAINT chk_admin_audit_logs_target_type CHECK (
    target_type IN (
      'job',
      'user',
      'mission_submission',
      'feedback',
      'scraper',
      'ai_config',
      'ai_cache',
      'cv_profile',
      'job_match_review'
    )
  );

-- ==============================================================================
-- 3. Operational Admin Indexes
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_cv_profiles_created_id
  ON public.cv_profiles (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_job_match_reviews_created_id
  ON public.job_match_reviews (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_job_match_reviews_deep_created
  ON public.job_match_reviews (created_at DESC, id DESC)
  WHERE deep_advice_json IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_query_embedding_cache_expires_hits
  ON public.query_embedding_cache (expires_at DESC, hit_count DESC, last_hit_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_action_status_created
  ON public.ai_usage_logs (action_type, status, created_at DESC, id DESC);

-- ==============================================================================
-- 4. Server-Only Lock (RLS + Revoke PUBLIC/anon/authenticated)
-- ==============================================================================

ALTER TABLE public.ai_feature_configs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ai_feature_configs FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.ai_feature_configs FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.ai_feature_configs FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON public.ai_feature_configs TO service_role;
  END IF;
END $$;
