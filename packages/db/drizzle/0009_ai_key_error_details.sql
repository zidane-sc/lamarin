-- LamarIn AI Key Error Details Migration:
-- Store sanitized upstream error message on `public.gemini_key_events` for faster incident tracing.

ALTER TABLE public.gemini_key_events
  ADD COLUMN IF NOT EXISTS error_message text;
