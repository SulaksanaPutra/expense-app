-- Security Hardening: Enforce internal-only notification hrefs
-- Cleans any existing external or protocol-relative hrefs and adds an idempotent CHECK constraint.

UPDATE public.notifications
SET href = NULL
WHERE href IS NOT NULL
  AND (href NOT LIKE '/%' OR href LIKE '//%');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'notifications_href_internal_chk'
      AND conrelid = 'public.notifications'::regclass
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_href_internal_chk
      CHECK (href IS NULL OR (href LIKE '/%' AND href NOT LIKE '//%'));
  END IF;
END $$;
