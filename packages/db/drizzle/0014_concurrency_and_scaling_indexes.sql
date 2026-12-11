-- LamarIn Concurrency, Auth Sync, & Scaling Indexes Migration:
-- 1. Sync `auth.users.banned_until` into `public.profiles.banned_until` so fast local JWT
--    verification (`getClaims()`) + 1 DB profile lookup enforces account suspension immediately
--    without remote HTTP `auth.getUser()` round-trips on high-concurrency routes.
-- 2. Add composite/partial indexes for growing datasets across `jobs`, `cv_profiles`,
--    `credit_referrals`, and `mission_submissions`.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS banned_until timestamptz;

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
    banned_until,
    created_at,
    updated_at
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')), ''),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', '')), ''),
    NEW.email_confirmed_at,
    NEW.banned_until,
    COALESCE(NEW.created_at, now()),
    now()
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
    email_verified_at = NEW.email_confirmed_at,
    banned_until = NEW.banned_until,
    updated_at = now();

  RETURN NEW;
END;
$$;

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
    IF NEW.banned_until IS DISTINCT FROM OLD.banned_until THEN
      RAISE EXCEPTION 'Forbidden: profiles.banned_until cannot be modified by client'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'auth' AND table_name = 'users'
  ) THEN
    DROP TRIGGER IF EXISTS on_auth_user_updated ON auth.users;
    CREATE TRIGGER on_auth_user_updated
      AFTER UPDATE OF email, email_confirmed_at, banned_until, raw_user_meta_data ON auth.users
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_auth_user_sync();

    UPDATE public.profiles p
    SET banned_until = u.banned_until,
        updated_at = now()
    FROM auth.users u
    WHERE p.id = u.id
      AND p.banned_until IS DISTINCT FROM u.banned_until;
  END IF;
END
$$;

-- Scaling indexes for AI hybrid search & growing user tables
CREATE INDEX IF NOT EXISTS idx_jobs_active_cluster_work_mode_keyset
  ON public.jobs USING btree (category_cluster, work_mode, is_featured DESC, last_seen_at DESC, id DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_work_mode_vector
  ON public.jobs USING btree (work_mode)
  WHERE status = 'active' AND embedding IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cv_profiles_user_unlocked
  ON public.cv_profiles USING btree (user_id, created_at DESC)
  WHERE share_unlocked_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_credit_referrals_invitee
  ON public.credit_referrals USING btree (invitee_user_id);

CREATE INDEX IF NOT EXISTS idx_mission_submissions_user_mission_created
  ON public.mission_submissions USING btree (user_id, mission_key, created_at DESC);
