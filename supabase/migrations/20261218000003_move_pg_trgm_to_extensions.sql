-- squawk-disable-assume-in-transaction
-- Move pg_trgm out of public schema into extensions schema (0014_extension_in_public).

SET lock_timeout = '1s';
SET statement_timeout = '5s';

CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO postgres, authenticated, service_role;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm' AND n.nspname = 'public'
  ) THEN
    EXECUTE 'ALTER EXTENSION pg_trgm SET SCHEMA extensions';
  END IF;
END
$$;

CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA extensions;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_description_trgm
  ON public.expenses USING gin (description extensions.gin_trgm_ops)
  WHERE deleted_at IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_category_trgm
  ON public.expenses USING gin (category extensions.gin_trgm_ops)
  WHERE deleted_at IS NULL;
