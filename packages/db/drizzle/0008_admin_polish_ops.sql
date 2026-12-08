-- LamarIn Admin Polish & Ops Migration:
-- 1. Add `topup_refund` transaction type for Midtrans refund/chargeback credit clawbacks
-- 2. Expand `admin_audit_logs` CHECK constraints for order sync, CSV export audit, and AI log retention cleanup

-- ==============================================================================
-- 1. Credit Transactions Type Expansion (`public.credit_transactions`)
-- ==============================================================================

ALTER TABLE public.credit_transactions
  DROP CONSTRAINT IF EXISTS chk_credit_transactions_type;

ALTER TABLE public.credit_transactions
  ADD CONSTRAINT chk_credit_transactions_type CHECK (
    tx_type IN (
      'mission_reward',
      'daily_checkin',
      'referral_inviter',
      'referral_invitee',
      'topup_purchase',
      'topup_refund',
      'ai_spend',
      'ai_refund',
      'admin_adjustment'
    )
  );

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
      'credit.order_sync',
      'feedback.delete',
      'scraper.trigger',
      'admin.csv_export',
      'ai.config_update',
      'ai.cache_cleanup',
      'ai.cache_delete',
      'ai.key_events_cleanup',
      'ai.logs_cleanup',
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
      'credit_order',
      'feedback',
      'scraper',
      'export',
      'ai_config',
      'ai_cache',
      'cv_profile',
      'job_match_review'
    )
  );
