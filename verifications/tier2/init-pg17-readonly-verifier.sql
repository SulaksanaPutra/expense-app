-- verifications/tier2/init-pg17-readonly-verifier.sql
-- Staging/preview PostgreSQL 17 must boot with:
--   -c shared_preload_libraries=pg_stat_statements
-- Initializes read-only `verifier_ro` and unprivileged `explain_ro` roles with
-- strict read-only transactions, 2s/5s statement timeouts, and revoked access
-- to sensitive schemas (auth, storage) and dangerous functions (Audit C-26).
--
-- Supply passwords via psql variables at runtime (never commit real passwords):
--   psql -v verifier_ro_password="$VERIFIER_RO_PASSWORD" -f verifications/tier2/init-pg17-readonly-verifier.sql

CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
CREATE EXTENSION IF NOT EXISTS hypopg;

SELECT set_config('app.verifier_ro_password', :'verifier_ro_password', false);

DO $$
DECLARE
  v_password text := current_setting('app.verifier_ro_password', true);
BEGIN
  IF v_password IS NULL OR length(trim(v_password)) = 0 THEN
    RAISE EXCEPTION 'psql variable verifier_ro_password must be provided at runtime';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'verifier_ro') THEN
    EXECUTE format('CREATE ROLE verifier_ro LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', v_password);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'explain_ro') THEN
    EXECUTE format('CREATE ROLE explain_ro LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', v_password);
  END IF;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- verifier_ro: read-only monitoring role for pg_stat_statements & metadata
GRANT CONNECT ON DATABASE ledgersplit_staging TO verifier_ro;
GRANT USAGE ON SCHEMA public TO verifier_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO verifier_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO verifier_ro;
GRANT pg_monitor TO verifier_ro;
ALTER ROLE verifier_ro SET default_transaction_read_only = on;
ALTER ROLE verifier_ro SET statement_timeout = '5s';

-- explain_ro: strictly unprivileged role for EXPLAIN / HypoPG sandboxing (Audit C-26)
GRANT CONNECT ON DATABASE ledgersplit_staging TO explain_ro;
GRANT USAGE ON SCHEMA public TO explain_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO explain_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO explain_ro;

REVOKE ALL ON SCHEMA auth FROM explain_ro;
REVOKE ALL ON SCHEMA storage FROM explain_ro;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM explain_ro;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA auth FROM explain_ro;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA storage FROM explain_ro;
REVOKE EXECUTE ON FUNCTION pg_catalog.lo_import(text) FROM explain_ro;
REVOKE EXECUTE ON FUNCTION pg_catalog.lo_export(oid, text) FROM explain_ro;
REVOKE EXECUTE ON FUNCTION pg_catalog.pg_terminate_backend(integer) FROM explain_ro;
REVOKE EXECUTE ON FUNCTION pg_catalog.set_config(text, text, boolean) FROM explain_ro;

ALTER ROLE explain_ro SET default_transaction_read_only = on;
ALTER ROLE explain_ro SET statement_timeout = '2s';
ALTER ROLE explain_ro SET lock_timeout = '1s';
