-- verifications/tier2/init-pg17-readonly-verifier.sql
-- Staging/preview PostgreSQL 17 must boot with:
--   -c shared_preload_libraries=pg_stat_statements
-- Initializes read-only verifier_ro role with pg_monitor, strict read-only
-- transactions, and a 5-second statement timeout for grounded Tier 2/3 audits.
--
-- Supply the password via a psql variable at runtime (never commit a real staging password):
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
    EXECUTE format('CREATE ROLE verifier_ro LOGIN PASSWORD %L', v_password);
  END IF;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;

GRANT CONNECT ON DATABASE ledgersplit_staging TO verifier_ro;
GRANT USAGE ON SCHEMA public TO verifier_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO verifier_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO verifier_ro;
GRANT pg_monitor TO verifier_ro;

ALTER ROLE verifier_ro SET default_transaction_read_only = on;
ALTER ROLE verifier_ro SET statement_timeout = '5s';
