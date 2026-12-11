-- Canonical job deduplication (`public.jobs.canonical_key`, `source_portals`, `portal_links`)
-- and per-portal source tracking table (`public.job_portal_listings`).

-- ==============================================================================
-- 1. Deterministic Canonical Key Helper (mirrors TypeScript computeJobCanonicalKey)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.compute_job_canonical_key(
  p_source_portal text,
  p_external_id text,
  p_title text,
  p_company_name text,
  p_city text,
  p_work_mode text
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_portal text := lower(btrim(COALESCE(p_source_portal, '')));
  v_ext text := btrim(COALESCE(p_external_id, ''));
  v_norm_title text;
  v_raw_company text;
  v_clean_company text;
  v_stripped_company text;
  v_norm_company text;
  v_city_clean text;
  v_norm_loc text;
BEGIN
  IF v_portal IN ('manual', 'partner') THEN
    RETURN 'direct:' || v_portal || ':' || v_ext;
  END IF;

  v_norm_title := regexp_replace(lower(btrim(COALESCE(p_title, ''))), '\s+', ' ', 'g');
  v_raw_company := regexp_replace(lower(btrim(COALESCE(p_company_name, ''))), '\s+', ' ', 'g');
  v_clean_company := btrim(regexp_replace(regexp_replace(v_raw_company, '[.,]+', ' ', 'g'), '\s+', ' ', 'g'));
  v_stripped_company := btrim(
    regexp_replace(
      regexp_replace(
        regexp_replace(v_clean_company, '^(?:pt|cv|ud|yayasan|koperasi)\s+', '', 'i'),
        '\s+tbk$',
        '',
        'i'
      ),
      '\s+',
      ' ',
      'g'
    )
  );
  v_norm_company := CASE WHEN v_stripped_company <> '' THEN v_stripped_company ELSE v_raw_company END;

  v_city_clean := regexp_replace(lower(btrim(COALESCE(p_city, ''))), '\s+', ' ', 'g');
  v_norm_loc := CASE
    WHEN COALESCE(p_work_mode, 'onsite') = 'remote' AND (v_city_clean = '' OR v_city_clean LIKE 'remote%') THEN 'remote'
    WHEN v_city_clean <> '' THEN v_city_clean
    ELSE 'indonesia'
  END;

  RETURN encode(
    sha256(convert_to(v_norm_title || '|' || v_norm_company || '|' || v_norm_loc, 'UTF8')),
    'hex'
  );
END;
$$;

-- ==============================================================================
-- 2. Per-Portal Listings Table (`public.job_portal_listings`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.job_portal_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  source_portal text NOT NULL,
  external_id text NOT NULL,
  source_url text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  posted_at timestamptz,
  expires_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  scraped_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_job_portal_listings_source_external UNIQUE (source_portal, external_id),
  CONSTRAINT uq_job_portal_listings_source_url UNIQUE (source_url),
  CONSTRAINT chk_job_portal_listings_status CHECK (status IN ('active', 'archived'))
);

CREATE INDEX IF NOT EXISTS idx_job_portal_listings_job_status_seen
  ON public.job_portal_listings (job_id, status, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_job_portal_listings_portal_status_seen
  ON public.job_portal_listings (source_portal, status, last_seen_at DESC);

DROP TRIGGER IF EXISTS trg_job_portal_listings_set_updated_at ON public.job_portal_listings;
CREATE TRIGGER trg_job_portal_listings_set_updated_at
  BEFORE UPDATE ON public.job_portal_listings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.job_portal_listings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_portal_listings FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.job_portal_listings FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.job_portal_listings FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON public.job_portal_listings TO service_role;
  END IF;
END $$;

-- ==============================================================================
-- 3. Add Canonical & Multi-Portal Columns to `public.jobs`
-- ==============================================================================

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS canonical_key text,
  ADD COLUMN IF NOT EXISTS source_portals text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS portal_links jsonb NOT NULL DEFAULT '[]'::jsonb;

-- ==============================================================================
-- 4. Backfill & Merge Existing Duplicate Jobs (idempotent if already canonical)
-- ==============================================================================

DO $$
DECLARE
  v_needs_backfill boolean;
BEGIN
  PERFORM set_config('statement_timeout', '0', true);

  SELECT EXISTS (
    SELECT 1 FROM public.jobs WHERE canonical_key IS NULL
  ) INTO v_needs_backfill;

  IF v_needs_backfill THEN
    CREATE TEMP TABLE _tmp_job_canonical ON COMMIT DROP AS
    WITH computed AS (
      SELECT
        j.id,
        j.source_portal,
        j.external_id,
        j.source_url,
        j.status,
        j.is_featured,
        j.salary_min,
        j.salary_max,
        j.salary_currency,
        length(j.description_raw)::int AS description_length,
        (j.embedding IS NOT NULL) AS has_embedding,
        j.embedding_model,
        j.posted_at,
        j.expires_at,
        j.last_seen_at,
        j.scraped_at,
        j.created_at,
        j.updated_at,
        public.compute_job_canonical_key(
          j.source_portal,
          j.external_id,
          j.title,
          j.company_name,
          j.city,
          j.work_mode
        ) AS canonical_key
      FROM public.jobs j
    ),
    ranked AS (
      SELECT
        c.*,
        first_value(c.id) OVER (
          PARTITION BY c.canonical_key
          ORDER BY
            CASE WHEN c.status = 'active' THEN 0 ELSE 1 END ASC,
            c.is_featured DESC,
            (
              (c.salary_min IS NOT NULL OR c.salary_max IS NOT NULL)
              AND NOT (c.source_portal = 'kalibrr' AND upper(c.salary_currency) = 'PHP')
              AND NOT (upper(c.salary_currency) = 'IDR' AND COALESCE(c.salary_max, c.salary_min, 0) < 100000)
            ) DESC,
            c.description_length DESC,
            c.has_embedding DESC,
            c.last_seen_at DESC,
            c.id DESC
        ) AS winner_id
      FROM computed c
    )
    SELECT * FROM ranked;

    CREATE INDEX _tmp_job_canonical_winner_idx ON _tmp_job_canonical (winner_id);
    CREATE INDEX _tmp_job_canonical_id_idx ON _tmp_job_canonical (id);
    ANALYZE _tmp_job_canonical;

    -- Insert all listings (winners + merged siblings) into job_portal_listings
    INSERT INTO public.job_portal_listings (
      job_id,
      source_portal,
      external_id,
      source_url,
      status,
      posted_at,
      expires_at,
      last_seen_at,
      scraped_at,
      created_at,
      updated_at
    )
    SELECT
      t.winner_id,
      t.source_portal,
      t.external_id,
      t.source_url,
      t.status,
      t.posted_at,
      t.expires_at,
      t.last_seen_at,
      t.scraped_at,
      t.created_at,
      t.updated_at
    FROM _tmp_job_canonical t
    ON CONFLICT (source_portal, external_id) DO UPDATE
    SET
      job_id = EXCLUDED.job_id,
      source_url = EXCLUDED.source_url,
      status = EXCLUDED.status,
      posted_at = COALESCE(EXCLUDED.posted_at, public.job_portal_listings.posted_at),
      expires_at = COALESCE(EXCLUDED.expires_at, public.job_portal_listings.expires_at),
      last_seen_at = GREATEST(public.job_portal_listings.last_seen_at, EXCLUDED.last_seen_at),
      scraped_at = GREATEST(public.job_portal_listings.scraped_at, EXCLUDED.scraped_at);

    -- Re-point child foreign keys from loser rows to winner rows safely
    -- 4a. saved_applications (unique on user_id, job_id)
    DELETE FROM public.saved_applications sa
    USING _tmp_job_canonical m
    WHERE m.id <> m.winner_id
      AND sa.job_id = m.id
      AND EXISTS (
        SELECT 1
        FROM public.saved_applications existing
        WHERE existing.user_id = sa.user_id
          AND existing.job_id = m.winner_id
      );

    UPDATE public.saved_applications sa
    SET job_id = m.winner_id
    FROM _tmp_job_canonical m
    WHERE m.id <> m.winner_id
      AND sa.job_id = m.id;

    -- 4b. cover_letters
    UPDATE public.cover_letters cl
    SET job_id = m.winner_id
    FROM _tmp_job_canonical m
    WHERE m.id <> m.winner_id
      AND cl.job_id = m.id;

    -- 4c. job_match_reviews (unique on cv_profile_id, job_id)
    DELETE FROM public.job_match_reviews jmr
    USING _tmp_job_canonical m
    WHERE m.id <> m.winner_id
      AND jmr.job_id = m.id
      AND EXISTS (
        SELECT 1
        FROM public.job_match_reviews existing
        WHERE existing.cv_profile_id = jmr.cv_profile_id
          AND existing.job_id = m.winner_id
      );

    UPDATE public.job_match_reviews jmr
    SET job_id = m.winner_id
    FROM _tmp_job_canonical m
    WHERE m.id <> m.winner_id
      AND jmr.job_id = m.id;

    -- 4d. job_closure_reports (unique on job_id, reporter_fingerprint)
    DELETE FROM public.job_closure_reports jcr
    USING _tmp_job_canonical m
    WHERE m.id <> m.winner_id
      AND jcr.job_id = m.id
      AND EXISTS (
        SELECT 1
        FROM public.job_closure_reports existing
        WHERE existing.job_id = m.winner_id
          AND existing.reporter_fingerprint = jcr.reporter_fingerprint
      );

    UPDATE public.job_closure_reports jcr
    SET job_id = m.winner_id
    FROM _tmp_job_canonical m
    WHERE m.id <> m.winner_id
      AND jcr.job_id = m.id;

    -- Enrich winners with best sibling salary/embedding, canonical_key, source_portals, and portal_links
    WITH best_salary AS (
      SELECT DISTINCT ON (t.winner_id)
        t.winner_id,
        t.salary_min,
        t.salary_max,
        t.salary_currency
      FROM _tmp_job_canonical t
      WHERE (t.salary_min IS NOT NULL OR t.salary_max IS NOT NULL)
        AND NOT (t.source_portal = 'kalibrr' AND upper(t.salary_currency) = 'PHP')
        AND NOT (upper(t.salary_currency) = 'IDR' AND COALESCE(t.salary_max, t.salary_min, 0) < 100000)
      ORDER BY
        t.winner_id,
        CASE WHEN t.status = 'active' THEN 0 ELSE 1 END ASC,
        COALESCE(t.salary_max, t.salary_min, 0) DESC,
        t.last_seen_at DESC
    ),
    best_embedding_source AS (
      SELECT DISTINCT ON (t.winner_id)
        t.winner_id,
        t.id AS embedding_source_id,
        t.embedding_model
      FROM _tmp_job_canonical t
      WHERE t.has_embedding
      ORDER BY
        t.winner_id,
        CASE WHEN t.id = t.winner_id THEN 0 ELSE 1 END ASC,
        t.last_seen_at DESC
    ),
    group_agg AS (
      SELECT
        t.winner_id,
        max(t.last_seen_at) AS max_last_seen_at,
        min(t.posted_at) AS min_posted_at,
        bool_or(t.is_featured) AS any_featured
      FROM _tmp_job_canonical t
      GROUP BY t.winner_id
    ),
    winner_meta AS (
      SELECT
        t.winner_id,
        t.canonical_key,
        t.source_portal AS primary_portal,
        t.status AS winner_status,
        ga.max_last_seen_at,
        ga.min_posted_at,
        ga.any_featured
      FROM _tmp_job_canonical t
      INNER JOIN group_agg ga ON ga.winner_id = t.winner_id
      WHERE t.id = t.winner_id
    ),
    distinct_portal_listings AS (
      SELECT DISTINCT ON (jpl.job_id, jpl.source_portal)
        jpl.job_id,
        jpl.source_portal,
        jpl.source_url,
        jpl.last_seen_at,
        jpl.posted_at,
        wm.primary_portal
      FROM public.job_portal_listings jpl
      INNER JOIN winner_meta wm ON wm.winner_id = jpl.job_id
      WHERE (wm.winner_status = 'archived' OR jpl.status = 'active')
      ORDER BY
        jpl.job_id,
        jpl.source_portal,
        CASE WHEN jpl.status = 'active' THEN 0 ELSE 1 END ASC,
        jpl.last_seen_at DESC,
        jpl.id DESC
    ),
    aggregated_portals AS (
      SELECT
        dpl.job_id,
        array_agg(
          dpl.source_portal
          ORDER BY
            CASE WHEN dpl.source_portal = dpl.primary_portal THEN 0 ELSE 1 END ASC,
            dpl.last_seen_at DESC
        ) AS source_portals,
        jsonb_agg(
          jsonb_build_object(
            'portal', dpl.source_portal,
            'url', dpl.source_url,
            'lastSeenAt', to_char(dpl.last_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'postedAt', CASE
              WHEN dpl.posted_at IS NOT NULL
              THEN to_char(dpl.posted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              ELSE NULL
            END
          )
          ORDER BY
            CASE WHEN dpl.source_portal = dpl.primary_portal THEN 0 ELSE 1 END ASC,
            dpl.last_seen_at DESC
        ) AS portal_links
      FROM distinct_portal_listings dpl
      GROUP BY dpl.job_id
    )
    UPDATE public.jobs j
    SET
      canonical_key = wm.canonical_key,
      source_portals = COALESCE(ap.source_portals, ARRAY[j.source_portal]),
      portal_links = COALESCE(
        ap.portal_links,
        jsonb_build_array(
          jsonb_build_object(
            'portal', j.source_portal,
            'url', j.source_url,
            'lastSeenAt', to_char(j.last_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'postedAt', CASE
              WHEN j.posted_at IS NOT NULL
              THEN to_char(j.posted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              ELSE NULL
            END
          )
        )
      ),
      salary_min = COALESCE(
        CASE
          WHEN (j.salary_min IS NOT NULL OR j.salary_max IS NOT NULL)
            AND NOT (j.source_portal = 'kalibrr' AND upper(j.salary_currency) = 'PHP')
            AND NOT (upper(j.salary_currency) = 'IDR' AND COALESCE(j.salary_max, j.salary_min, 0) < 100000)
          THEN j.salary_min
          ELSE NULL
        END,
        bs.salary_min
      ),
      salary_max = COALESCE(
        CASE
          WHEN (j.salary_min IS NOT NULL OR j.salary_max IS NOT NULL)
            AND NOT (j.source_portal = 'kalibrr' AND upper(j.salary_currency) = 'PHP')
            AND NOT (upper(j.salary_currency) = 'IDR' AND COALESCE(j.salary_max, j.salary_min, 0) < 100000)
          THEN j.salary_max
          ELSE NULL
        END,
        bs.salary_max
      ),
      salary_currency = CASE
        WHEN (j.salary_min IS NULL AND j.salary_max IS NULL) AND bs.salary_currency IS NOT NULL
        THEN bs.salary_currency
        ELSE j.salary_currency
      END,
      embedding = COALESCE(j.embedding, src_e.embedding),
      embedding_model = CASE
        WHEN j.embedding IS NULL AND src_e.embedding IS NOT NULL THEN bes.embedding_model
        ELSE j.embedding_model
      END,
      is_featured = wm.any_featured,
      posted_at = COALESCE(j.posted_at, wm.min_posted_at),
      last_seen_at = GREATEST(j.last_seen_at, wm.max_last_seen_at)
    FROM winner_meta wm
    LEFT JOIN aggregated_portals ap ON ap.job_id = wm.winner_id
    LEFT JOIN best_salary bs ON bs.winner_id = wm.winner_id
    LEFT JOIN best_embedding_source bes ON bes.winner_id = wm.winner_id
    LEFT JOIN public.jobs src_e ON src_e.id = bes.embedding_source_id
    WHERE j.id = wm.winner_id;

    -- Delete merged duplicate rows
    DELETE FROM public.jobs j
    USING _tmp_job_canonical m
    WHERE j.id = m.id
      AND m.id <> m.winner_id;
  END IF;
END $$;

-- ==============================================================================
-- 5. Swap Unique Constraints & Add GIN Indexes on `source_portals`
-- ==============================================================================

ALTER TABLE public.jobs
  DROP CONSTRAINT IF EXISTS uq_jobs_source_external,
  DROP CONSTRAINT IF EXISTS jobs_source_url_key;

ALTER TABLE public.jobs
  ALTER COLUMN canonical_key SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.jobs'::regclass
      AND conname = 'uq_jobs_canonical_key'
  ) THEN
    ALTER TABLE public.jobs
      ADD CONSTRAINT uq_jobs_canonical_key UNIQUE (canonical_key);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_jobs_active_source_portals_gin
  ON public.jobs USING gin (source_portals)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_admin_source_portals_gin
  ON public.jobs USING gin (source_portals);
