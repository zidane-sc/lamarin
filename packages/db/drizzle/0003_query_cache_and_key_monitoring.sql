-- LamarIn Shared Query Embedding Cache & Gemini Key Telemetry Migration:
-- 1. Shared cross-instance L2 cache (`public.query_embedding_cache`) storing SHA-256 hashes (no raw query PII)
-- 2. Gemini key health telemetry (`public.gemini_key_events`) storing 8-char SHA-256 fingerprints only
-- 3. Time-range index on `public.ai_usage_logs` for admin monitoring aggregations
-- 4. Server-only RLS + REVOKE PUBLIC/anon/authenticated access on both new tables

-- ==============================================================================
-- 1. Shared Query Embedding Cache (`public.query_embedding_cache`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.query_embedding_cache (
  cache_key text PRIMARY KEY NOT NULL,
  embedding vector(768) NOT NULL,
  embedding_model text NOT NULL DEFAULT 'gemini-embedding-001:768:v1',
  hit_count integer NOT NULL DEFAULT 0,
  last_hit_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT chk_query_embedding_cache_hit_count CHECK (hit_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_query_embedding_cache_expires_at
  ON public.query_embedding_cache (expires_at);

CREATE INDEX IF NOT EXISTS idx_query_embedding_cache_lru
  ON public.query_embedding_cache (last_hit_at ASC, created_at ASC);

-- ==============================================================================
-- 2. Gemini API Key Health Telemetry (`public.gemini_key_events`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.gemini_key_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  key_sha8 text NOT NULL,
  event_type text NOT NULL,
  model text NOT NULL,
  operation text NOT NULL DEFAULT 'unknown',
  http_status smallint,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_gemini_key_events_key_sha8 CHECK (key_sha8 ~ '^[0-9a-f]{8}$'),
  CONSTRAINT chk_gemini_key_events_event_type CHECK (
    event_type IN ('ok', '429_daily', '429_rate', 'auth_error', 'error')
  )
);

CREATE INDEX IF NOT EXISTS idx_gemini_key_events_created_at
  ON public.gemini_key_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_gemini_key_events_key_created
  ON public.gemini_key_events (key_sha8, created_at DESC);

-- ==============================================================================
-- 3. Admin AI Usage Monitoring Index (`public.ai_usage_logs`)
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_created_at
  ON public.ai_usage_logs (created_at DESC);

-- ==============================================================================
-- 4. Server-Only Lock (RLS + Role Grants)
-- ==============================================================================

ALTER TABLE public.query_embedding_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gemini_key_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.query_embedding_cache, public.gemini_key_events FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.query_embedding_cache, public.gemini_key_events FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.query_embedding_cache, public.gemini_key_events FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON public.query_embedding_cache, public.gemini_key_events TO service_role;
  END IF;
END $$;
