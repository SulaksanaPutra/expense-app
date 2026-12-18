-- squawk-disable-assume-in-transaction
-- Move pg_trgm out of public schema into extensions schema (0014_extension_in_public)
-- without using ALTER EXTENSION ... SET SCHEMA (Squawk ban-set-schema).

SET lock_timeout = '1s';
SET statement_timeout = '5s';

DROP INDEX CONCURRENTLY IF EXISTS public.idx_expenses_description_trgm;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_expenses_category_trgm;
DROP EXTENSION IF EXISTS pg_trgm;

CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO postgres, authenticated, service_role;
CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA extensions;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_description_trgm
  ON public.expenses USING gin (description extensions.gin_trgm_ops)
  WHERE deleted_at IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_category_trgm
  ON public.expenses USING gin (category extensions.gin_trgm_ops)
  WHERE deleted_at IS NULL;
