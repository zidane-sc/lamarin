-- LamarIn AI CV Builder Migration:
-- 1. Support `source_type = 'builder'` and structured `builder_json` state on `public.cv_profiles`
-- 2. Support `cv_builder` in `public.ai_usage_logs` and `public.ai_feature_configs` (default 35 credits)

-- ==============================================================================
-- 1. CV Profiles Builder Expansion (`public.cv_profiles`)
-- ==============================================================================

ALTER TABLE public.cv_profiles
  DROP CONSTRAINT IF EXISTS chk_cv_profiles_source_type;

ALTER TABLE public.cv_profiles
  ADD CONSTRAINT chk_cv_profiles_source_type CHECK (
    source_type IN ('pdf', 'text', 'preset', 'builder')
  );

ALTER TABLE public.cv_profiles
  ADD COLUMN IF NOT EXISTS builder_json jsonb;

-- ==============================================================================
-- 2. AI Usage Logs & Feature Configs (`cv_builder`)
-- ==============================================================================

ALTER TABLE public.ai_usage_logs
  DROP CONSTRAINT IF EXISTS chk_ai_usage_logs_action_type;

ALTER TABLE public.ai_usage_logs
  ADD CONSTRAINT chk_ai_usage_logs_action_type CHECK (
    action_type IN ('cv_review', 'nl_search', 'deep_match', 'cv_builder')
  );

ALTER TABLE public.ai_feature_configs
  DROP CONSTRAINT IF EXISTS chk_ai_feature_configs_key;

ALTER TABLE public.ai_feature_configs
  ADD CONSTRAINT chk_ai_feature_configs_key CHECK (
    feature_key IN ('cv_review', 'deep_match', 'nl_search', 'cv_builder')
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
VALUES (
  'cv_builder',
  true,
  35,
  NULL,
  0.15,
  3200,
  3,
  10,
  NULL,
  NULL
)
ON CONFLICT (feature_key) DO NOTHING;
