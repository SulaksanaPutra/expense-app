-- Revoke default write/DDL privileges held by `anon` and `PUBLIC` on public schema relations
-- to satisfy [DB-08] in verifications/tier1/db/pg-catalog-contracts.sql.

SET lock_timeout = '1s';
SET statement_timeout = '5s';

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public
  FROM anon, PUBLIC;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLES FROM anon, PUBLIC;
