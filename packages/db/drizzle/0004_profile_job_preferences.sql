-- LamarIn Extended User Job Preferences Migration:
-- Adds multiple target roles, employment types, experience levels, optional minimum salary indicator,
-- and salary-disclosed prioritization preference on `public.profiles`.

-- ==============================================================================
-- 1. Additive Columns on `public.profiles`
-- ==============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS preferred_roles text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS preferred_employment_types text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS preferred_experience_levels text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS preferred_salary_min integer,
  ADD COLUMN IF NOT EXISTS prefer_salary_disclosed boolean NOT NULL DEFAULT false;

-- ==============================================================================
-- 2. Idempotent Integrity Constraints
-- ==============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_profiles_preferred_roles_max'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_preferred_roles_max
      CHECK (cardinality(preferred_roles) <= 5);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_profiles_preferred_employment_types'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_preferred_employment_types
      CHECK (
        preferred_employment_types <@ ARRAY[
          'internship',
          'full_time',
          'part_time',
          'contract',
          'freelance'
        ]::text[]
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_profiles_preferred_experience_levels'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_preferred_experience_levels
      CHECK (
        preferred_experience_levels <@ ARRAY[
          'intern',
          'fresh_grad',
          'junior',
          'mid',
          'senior'
        ]::text[]
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_profiles_preferred_salary_min'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_preferred_salary_min
      CHECK (
        preferred_salary_min IS NULL
        OR (preferred_salary_min >= 0 AND preferred_salary_min <= 1000000000)
      );
  END IF;
END $$;

-- ==============================================================================
-- 3. Scoped Column-Level Update Grant for `authenticated`
-- ==============================================================================
-- Preserves existing guard_profiles_sensitive_columns() trigger and prevents
-- updates to sensitive columns (`role`, `email_verified_at`).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT UPDATE (
      preferred_roles,
      preferred_employment_types,
      preferred_experience_levels,
      preferred_salary_min,
      prefer_salary_disclosed
    ) ON public.profiles TO authenticated;
  END IF;
END $$;
