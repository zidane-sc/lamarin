-- LamarIn Credit System, Missions, Manual YouTube Proof Queue, Referrals, & Midtrans Orders
-- Strictly server-only RLS + REVOKE PUBLIC/anon/authenticated + private `mission-proofs` bucket.

-- ==============================================================================
-- 1. Credit Wallets (`public.credit_wallets`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.credit_wallets (
  user_id uuid PRIMARY KEY NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  balance integer NOT NULL DEFAULT 0,
  lifetime_earned integer NOT NULL DEFAULT 0,
  lifetime_spent integer NOT NULL DEFAULT 0,
  referral_code text NOT NULL UNIQUE,
  current_checkin_streak integer NOT NULL DEFAULT 0,
  last_checkin_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_credit_wallets_balance CHECK (balance >= 0),
  CONSTRAINT chk_credit_wallets_lifetime_earned CHECK (lifetime_earned >= 0),
  CONSTRAINT chk_credit_wallets_lifetime_spent CHECK (lifetime_spent >= 0),
  CONSTRAINT chk_credit_wallets_streak CHECK (current_checkin_streak >= 0),
  CONSTRAINT chk_credit_wallets_referral_code CHECK (referral_code ~ '^LMR-[A-Z0-9]{6,10}$')
);

DROP TRIGGER IF EXISTS trg_credit_wallets_set_updated_at ON public.credit_wallets;
CREATE TRIGGER trg_credit_wallets_set_updated_at
  BEFORE UPDATE ON public.credit_wallets
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ==============================================================================
-- 2. Immutable Credit Ledger (`public.credit_transactions`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.credit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tx_type text NOT NULL,
  amount integer NOT NULL,
  balance_after integer NOT NULL,
  description text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  reference_type text,
  reference_id text,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_credit_transactions_type CHECK (
    tx_type IN (
      'mission_reward',
      'daily_checkin',
      'referral_inviter',
      'referral_invitee',
      'topup_purchase',
      'ai_spend',
      'ai_refund',
      'admin_adjustment'
    )
  ),
  CONSTRAINT chk_credit_transactions_amount CHECK (amount <> 0),
  CONSTRAINT chk_credit_transactions_balance_after CHECK (balance_after >= 0),
  CONSTRAINT chk_credit_transactions_ref_type CHECK (
    reference_type IS NULL
    OR reference_type IN (
      'ai_action',
      'mission',
      'checkin',
      'referral',
      'credit_order',
      'mission_submission',
      'admin'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_credit_transactions_user_created
  ON public.credit_transactions (user_id, created_at DESC, id DESC);

-- ==============================================================================
-- 3. Mission Claims (`public.mission_claims`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.mission_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mission_key text NOT NULL,
  period_key text NOT NULL DEFAULT 'once',
  credits_awarded integer NOT NULL,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_mission_claims_user_key_period UNIQUE (user_id, mission_key, period_key),
  CONSTRAINT chk_mission_claims_key CHECK (
    mission_key IN (
      'signup_verified',
      'complete_profile',
      'share_cv_score',
      'youtube_engagement',
      'daily_checkin',
      'referral_invitee'
    )
  ),
  CONSTRAINT chk_mission_claims_credits CHECK (credits_awarded > 0)
);

CREATE INDEX IF NOT EXISTS idx_mission_claims_user_created
  ON public.mission_claims (user_id, created_at DESC);

-- ==============================================================================
-- 4. Manual Mission Proof Submissions (`public.mission_submissions`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.mission_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mission_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  proof_storage_path text NOT NULL,
  proof_mime_type text NOT NULL,
  proof_size_bytes integer NOT NULL,
  proof_sha256 text NOT NULL,
  user_note text,
  reviewed_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  rejection_reason text,
  credits_awarded integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_mission_submissions_key CHECK (mission_key IN ('youtube_engagement')),
  CONSTRAINT chk_mission_submissions_status CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT chk_mission_submissions_mime CHECK (
    proof_mime_type IN ('image/png', 'image/jpeg', 'image/webp')
  ),
  CONSTRAINT chk_mission_submissions_size CHECK (
    proof_size_bytes > 0 AND proof_size_bytes <= 3145728
  ),
  CONSTRAINT chk_mission_submissions_sha256 CHECK (proof_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_mission_submissions_credits CHECK (credits_awarded >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mission_submissions_active_user_mission
  ON public.mission_submissions (user_id, mission_key)
  WHERE status IN ('pending', 'approved');

CREATE UNIQUE INDEX IF NOT EXISTS uq_mission_submissions_active_proof_sha256
  ON public.mission_submissions (mission_key, proof_sha256)
  WHERE status IN ('pending', 'approved');

CREATE INDEX IF NOT EXISTS idx_mission_submissions_admin_queue
  ON public.mission_submissions (status, created_at ASC);

DROP TRIGGER IF EXISTS trg_mission_submissions_set_updated_at ON public.mission_submissions;
CREATE TRIGGER trg_mission_submissions_set_updated_at
  BEFORE UPDATE ON public.mission_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ==============================================================================
-- 5. Referrals (`public.credit_referrals`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.credit_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  inviter_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invitee_user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  invitee_canonical_email text NOT NULL,
  referral_code_used text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  inviter_credits integer NOT NULL DEFAULT 15,
  invitee_credits integer NOT NULL DEFAULT 5,
  rewarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_credit_referrals_not_self CHECK (inviter_user_id <> invitee_user_id),
  CONSTRAINT chk_credit_referrals_status CHECK (status IN ('pending', 'rewarded', 'rejected')),
  CONSTRAINT chk_credit_referrals_inviter_credits CHECK (inviter_credits >= 0),
  CONSTRAINT chk_credit_referrals_invitee_credits CHECK (invitee_credits >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_credit_referrals_canonical_email_rewarded
  ON public.credit_referrals (invitee_canonical_email)
  WHERE status = 'rewarded';

CREATE INDEX IF NOT EXISTS idx_credit_referrals_inviter_status
  ON public.credit_referrals (inviter_user_id, status, created_at DESC);

-- ==============================================================================
-- 6. Top-Up Orders (`public.credit_orders`)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.credit_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  order_id text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  package_key text NOT NULL,
  credits_amount integer NOT NULL,
  gross_amount_idr integer NOT NULL,
  status text NOT NULL DEFAULT 'created',
  midtrans_snap_token text,
  midtrans_redirect_url text,
  midtrans_transaction_id text,
  payment_type text,
  raw_notification_json jsonb,
  paid_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_credit_orders_package CHECK (
    package_key IN ('mini', 'starter', 'pejuang', 'allout')
  ),
  CONSTRAINT chk_credit_orders_credits CHECK (credits_amount > 0),
  CONSTRAINT chk_credit_orders_gross CHECK (gross_amount_idr > 0),
  CONSTRAINT chk_credit_orders_status CHECK (
    status IN ('created', 'pending', 'paid', 'failed', 'expired', 'canceled', 'refunded')
  )
);

CREATE INDEX IF NOT EXISTS idx_credit_orders_user_created
  ON public.credit_orders (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_credit_orders_status_created
  ON public.credit_orders (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_credit_orders_set_updated_at ON public.credit_orders;
CREATE TRIGGER trg_credit_orders_set_updated_at
  BEFORE UPDATE ON public.credit_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ==============================================================================
-- 7. Private Storage Bucket for Mission Screenshots (`mission-proofs`)
-- ==============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'mission-proofs',
  'mission-proofs',
  false,
  3145728,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ==============================================================================
-- 8. Server-Only Lock (RLS + Revoke PUBLIC/anon/authenticated)
-- ==============================================================================

ALTER TABLE public.credit_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
  public.credit_wallets,
  public.credit_transactions,
  public.mission_claims,
  public.mission_submissions,
  public.credit_referrals,
  public.credit_orders
FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON
      public.credit_wallets,
      public.credit_transactions,
      public.mission_claims,
      public.mission_submissions,
      public.credit_referrals,
      public.credit_orders
    FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON
      public.credit_wallets,
      public.credit_transactions,
      public.mission_claims,
      public.mission_submissions,
      public.credit_referrals,
      public.credit_orders
    FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON
      public.credit_wallets,
      public.credit_transactions,
      public.mission_claims,
      public.mission_submissions,
      public.credit_referrals,
      public.credit_orders
    TO service_role;
  END IF;
END $$;
