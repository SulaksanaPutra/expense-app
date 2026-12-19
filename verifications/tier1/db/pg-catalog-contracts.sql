-- verifications/tier1/db/pg-catalog-contracts.sql
--
-- Live PostgreSQL pg_catalog & information_schema contract assertions (C-20..C-24).
-- Replaces brittle static regex SQL migration parsing with authoritative catalog introspection
-- executed against an ephemeral migrated Postgres instance via:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f verifications/tier1/db/pg-catalog-contracts.sql

DO $$
DECLARE
  v_offenders text;
BEGIN
  -- 1. Every base/partitioned table in `public` MUST have RLS enabled and MUST NOT be UNLOGGED.
  SELECT string_agg(c.relname || ' (rls=' || c.relrowsecurity::text || ', persistence=' || c.relpersistence::text || ')', ', ')
    INTO v_offenders
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND (NOT c.relrowsecurity OR c.relpersistence = 'u');

  IF v_offenders IS NOT NULL THEN
    RAISE EXCEPTION '[DB-01] public table(s) missing RLS or declared UNLOGGED: %', v_offenders;
  END IF;

  -- 2. Every base/partitioned table in `public` with RLS enabled MUST have at least one policy.
  SELECT string_agg(c.relname, ', ')
    INTO v_offenders
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND c.relrowsecurity
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_policies p
      WHERE p.schemaname = 'public'
        AND p.tablename = c.relname
    );

  IF v_offenders IS NOT NULL THEN
    RAISE EXCEPTION '[DB-02] public table(s) have RLS enabled but zero policies: %', v_offenders;
  END IF;

  -- 3. Every standard view in `public` MUST enable `security_invoker = true`.
  SELECT string_agg(c.relname, ', ')
    INTO v_offenders
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'v'
    AND NOT (
      c.reloptions IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM unnest(c.reloptions) AS opt
        WHERE lower(opt) = 'security_invoker=true'
      )
    );

  IF v_offenders IS NOT NULL THEN
    RAISE EXCEPTION '[DB-03] public view(s) missing security_invoker=true: %', v_offenders;
  END IF;

  -- 4. Materialized views in `public` MUST NOT be granted SELECT to anon or authenticated.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated')) THEN
    SELECT string_agg(c.relname, ', ')
      INTO v_offenders
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'm'
      AND (
        (EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND has_table_privilege('anon', c.oid, 'SELECT'))
        OR (EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') AND has_table_privilege('authenticated', c.oid, 'SELECT'))
      );

    IF v_offenders IS NOT NULL THEN
      RAISE EXCEPTION '[DB-04] public materialized view(s) exposed to anon/authenticated: %', v_offenders;
    END IF;
  END IF;

  -- 5. Every SECURITY DEFINER function in `public` MUST pin `search_path` in proconfig
  --    and MUST NOT be executable by `anon`.
  SELECT string_agg(p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', ', ')
    INTO v_offenders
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
    );

  IF v_offenders IS NOT NULL THEN
    RAISE EXCEPTION '[DB-05] SECURITY DEFINER function(s) in public missing pinned search_path: %', v_offenders;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    SELECT string_agg(p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', ', ')
      INTO v_offenders
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND has_function_privilege('anon', p.oid, 'EXECUTE');

    IF v_offenders IS NOT NULL THEN
      RAISE EXCEPTION '[DB-06] SECURITY DEFINER function(s) in public executable by anon: %', v_offenders;
    END IF;
  END IF;

  -- 6. Monetary/currency columns MUST NOT use floating-point or PostgreSQL `money` types,
  --    and `*_cents` columns MUST use exact integer types (`bigint` or `integer`).
  SELECT string_agg(table_name || '.' || column_name || ' (' || data_type || ')', ', ')
    INTO v_offenders
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND (
      data_type IN ('money', 'real', 'double precision')
      OR (
        column_name ~ '(^|_)(cents|amount_cents|balance_cents|total_cents|net_cents)$'
        AND data_type NOT IN ('bigint', 'integer')
      )
    );

  IF v_offenders IS NOT NULL THEN
    RAISE EXCEPTION '[DB-07] Unsafe monetary column type(s) detected in public schema: %', v_offenders;
  END IF;

  -- 7. Role `anon` MUST NOT hold write or DDL privileges (including via PUBLIC or role inheritance)
  --    on any relation in `public` (tables, partitioned tables, views, matviews, foreign tables).
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    SELECT string_agg(c.relname || ':' || priv, ', ')
      INTO v_offenders
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS priv
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND pg_catalog.has_table_privilege('anon', c.oid, priv);

    IF v_offenders IS NOT NULL THEN
      RAISE EXCEPTION '[DB-08] Forbidden effective privilege(s) held by anon (direct, PUBLIC, or inherited) on public relations: %', v_offenders;
    END IF;
  END IF;

  -- 8. Foreign keys in `public` referencing `auth.users` MUST declare ON DELETE CASCADE or SET NULL
  --    so user account deletion is never blocked by orphaned constraints.
  SELECT string_agg(con.conname || ' on ' || src_tbl.relname || ' (confdeltype=' || con.confdeltype::text || ')', ', ')
    INTO v_offenders
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class src_tbl ON src_tbl.oid = con.conrelid
  JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src_tbl.relnamespace
  JOIN pg_catalog.pg_class ref_tbl ON ref_tbl.oid = con.confrelid
  JOIN pg_catalog.pg_namespace ref_ns ON ref_ns.oid = ref_tbl.relnamespace
  WHERE con.contype = 'f'
    AND src_ns.nspname = 'public'
    AND ref_ns.nspname = 'auth'
    AND ref_tbl.relname = 'users'
    AND con.confdeltype NOT IN ('c', 'n'); -- 'c' = CASCADE, 'n' = SET NULL

  IF v_offenders IS NOT NULL THEN
    RAISE EXCEPTION '[DB-09] FK(s) referencing auth.users lack ON DELETE CASCADE / SET NULL: %', v_offenders;
  END IF;

  -- 9. Live pg_catalog.pg_policies tenant-scoping assertion [DB-10]:
  --    Reject TO public / TO anon policies and tautological or non-tenant-scoped USING / WITH CHECK clauses.
  SELECT string_agg(tablename || '.' || policyname, ', ')
    INTO v_offenders
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public'
    AND (
      'public' = ANY(roles)
      OR 'anon' = ANY(roles)
      OR (
        qual IS NOT NULL
        AND (
          lower(btrim(qual)) IN ('true', '(true)', '1 = 1', '(1 = 1)')
          OR (
            qual !~* 'auth\.uid\s*\('
            AND qual !~* '(is_group_member|is_active_group_member|is_group_admin|has_group_access|user_in_group)\s*\('
          )
        )
      )
      OR (
        with_check IS NOT NULL
        AND (
          lower(btrim(with_check)) IN ('true', '(true)', '1 = 1', '(1 = 1)')
          OR (
            with_check !~* 'auth\.uid\s*\('
            AND with_check !~* '(is_group_member|is_active_group_member|is_group_admin|has_group_access|user_in_group)\s*\('
          )
        )
      )
    );

  IF v_offenders IS NOT NULL THEN
    RAISE EXCEPTION '[DB-10] Permissive or un-scoped RLS policy(ies) detected in pg_policies: %', v_offenders;
  END IF;
END $$;
