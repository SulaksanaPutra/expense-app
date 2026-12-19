BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(6);

-- 1. Every public base/partitioned table has RLS enabled.
SELECT is_empty(
  $$
    SELECT c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND (NOT c.relrowsecurity OR c.relpersistence = 'u')
  $$,
  'all public tables are logged and have RLS enabled'
);

-- 2. Role anon holds zero effective write/DDL privileges on public relations.
SELECT is_empty(
  $$
    SELECT c.relname || ':' || priv
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS priv
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND pg_catalog.has_table_privilege('anon', c.oid, priv)
  $$,
  'anon holds zero write/DDL privileges on public relations'
);

-- 3. No SECURITY DEFINER function in public is executable by anon.
SELECT is_empty(
  $$
    SELECT p.proname
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
  $$,
  'no SECURITY DEFINER function in public is executable by anon'
);

-- 4. Every SECURITY DEFINER function in public pins search_path.
SELECT is_empty(
  $$
    SELECT p.proname
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND (
        p.proconfig IS NULL
        OR NOT EXISTS (
          SELECT 1
          FROM unnest(p.proconfig) AS cfg
          WHERE lower(cfg) LIKE 'search_path=%'
        )
      )
  $$,
  'all SECURITY DEFINER functions in public pin search_path'
);

-- 5. No RLS policy in public targets anon or public roles.
SELECT is_empty(
  $$
    SELECT tablename || '.' || policyname
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND ('public' = ANY(roles) OR 'anon' = ANY(roles))
  $$,
  'no RLS policy in public targets anon or public'
);

-- 6. Every FK in public referencing auth.users declares ON DELETE CASCADE or SET NULL.
SELECT is_empty(
  $$
    SELECT con.conname
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class src_tbl ON src_tbl.oid = con.conrelid
    JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src_tbl.relnamespace
    JOIN pg_catalog.pg_class ref_tbl ON ref_tbl.oid = con.confrelid
    JOIN pg_catalog.pg_namespace ref_ns ON ref_ns.oid = ref_tbl.relnamespace
    WHERE con.contype = 'f'
      AND src_ns.nspname = 'public'
      AND ref_ns.nspname = 'auth'
      AND ref_tbl.relname = 'users'
      AND con.confdeltype NOT IN ('c', 'n')
  $$,
  'all FKs referencing auth.users declare ON DELETE CASCADE or SET NULL'
);

SELECT * FROM finish();

ROLLBACK;
