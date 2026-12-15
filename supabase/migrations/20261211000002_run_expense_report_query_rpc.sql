-- LedgerSplit AI Reports SECURITY INVOKER Query RPC & Analytical Indexes (Issue #238 / ADR-0012)
-- Maintains the minimal high-leverage composite analytical index set on public.expense_reports
-- and creates public.run_expense_report_query(...) as a SECURITY INVOKER PL/pgSQL function
-- with strict RLS inheritance, single-snapshot MATERIALIZED CTE execution (eliminating
-- double-scan I/O and READ COMMITTED MVCC skew between KPIs and rows), 0..3 allowlisted
-- groupBy dimensions, mandatory ISO-4217 currency partitioning, 3-state lock aggregation,
-- deterministic KPIs, bounded statement timeout (5000ms), and strict pagination/export caps.

-- ============================================================================
-- 1. Composite analytical indexes on public.expense_reports
-- ============================================================================
-- Existing indexes from 20261208000002 already cover (group_id, cycle_slug, expense_date DESC),
-- (group_id, is_locked), and (group_id, expense_date DESC). Drop the redundant
-- (group_id, cycle_slug, currency, expense_date DESC) index where currency has no filter
-- predicate and retain only the high-leverage category/payer composite index.

DROP INDEX IF EXISTS public.idx_expense_reports_group_cycle_currency_date;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expense_reports_group_cycle_category_payer
  ON public.expense_reports(group_id, cycle_slug, category, paid_by);

-- ============================================================================
-- 2. SECURITY INVOKER analytical report RPC: public.run_expense_report_query
-- ============================================================================

DROP FUNCTION IF EXISTS public.run_expense_report_query(
  UUID[], TEXT[], TEXT[], UUID[], TEXT, BOOLEAN, TEXT,
  TEXT[], TEXT[], TEXT, TEXT, TEXT[], INTEGER, INTEGER, BOOLEAN
);

CREATE OR REPLACE FUNCTION public.run_expense_report_query(
  p_group_ids UUID[] DEFAULT NULL,
  p_cycle_slugs TEXT[] DEFAULT NULL,
  p_categories TEXT[] DEFAULT NULL,
  p_paid_by_ids UUID[] DEFAULT NULL,
  p_split_methods TEXT[] DEFAULT NULL,
  p_is_locked BOOLEAN DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_group_by TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_metrics TEXT[] DEFAULT ARRAY['SUM_AMOUNT', 'COUNT']::TEXT[],
  p_sort_field TEXT DEFAULT 'expense_date',
  p_sort_direction TEXT DEFAULT 'DESC',
  p_kpis TEXT[] DEFAULT ARRAY['TOTAL_SPEND', 'TOP_SPENDER', 'LOCK_COVERAGE']::TEXT[],
  p_page INTEGER DEFAULT 1,
  p_page_size INTEGER DEFAULT 25,
  p_export BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_raw_dim TEXT;
  v_dims TEXT[] := ARRAY[]::TEXT[];
  v_dim_count INTEGER := 0;
  v_dim1 TEXT := NULL;
  v_dim2 TEXT := NULL;
  v_dim3 TEXT := NULL;
  v_sort_field TEXT;
  v_sort_dir TEXT;
  v_desc_pattern TEXT := NULL;
  v_kpis TEXT[];
  v_page INTEGER;
  v_page_size INTEGER;
  v_is_export BOOLEAN;
  v_offset INTEGER;
  v_limit INTEGER;
  v_rows JSONB := '[]'::jsonb;
  v_total_count INTEGER := 0;
  v_truncated BOOLEAN := FALSE;
  v_last_synced_at TIMESTAMPTZ := NULL;
  v_summary JSONB := '[]'::jsonb;
  v_max_grouped_buckets CONSTANT INTEGER := 500;
  v_max_export_rows CONSTANT INTEGER := 10000;
BEGIN
  SET LOCAL statement_timeout = '5000ms';

  IF p_group_by IS NOT NULL THEN
    FOREACH v_raw_dim IN ARRAY p_group_by LOOP
      IF v_raw_dim IS NULL OR btrim(v_raw_dim) = '' THEN
        CONTINUE;
      END IF;
      IF v_raw_dim NOT IN ('group_id', 'paid_by', 'category', 'cycle_slug', 'split_method', 'is_locked') THEN
        RAISE EXCEPTION 'Unsupported group_by dimension: %', v_raw_dim
          USING ERRCODE = 'P0001';
      END IF;
      IF NOT (v_raw_dim = ANY(v_dims)) THEN
        v_dims := array_append(v_dims, v_raw_dim);
      END IF;
    END LOOP;
  END IF;

  v_dim_count := COALESCE(array_length(v_dims, 1), 0);
  IF v_dim_count > 3 THEN
    RAISE EXCEPTION 'group_by supports at most 3 dimensions'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_dim_count >= 1 THEN
    v_dim1 := v_dims[1];
  END IF;
  IF v_dim_count >= 2 THEN
    v_dim2 := v_dims[2];
  END IF;
  IF v_dim_count >= 3 THEN
    v_dim3 := v_dims[3];
  END IF;

  v_sort_dir := CASE WHEN UPPER(COALESCE(p_sort_direction, 'DESC')) = 'ASC' THEN 'ASC' ELSE 'DESC' END;

  v_sort_field := COALESCE(NULLIF(btrim(p_sort_field), ''), CASE WHEN v_dim_count > 0 THEN 'SUM_AMOUNT' ELSE 'expense_date' END);
  IF v_sort_field NOT IN (
    'expense_date',
    'amount_cents',
    'category',
    'description',
    'cycle_slug',
    'split_method',
    'is_locked',
    'currency',
    'SUM_AMOUNT',
    'COUNT',
    'AVG_AMOUNT',
    'MAX_EXPENSE_DATE'
  ) THEN
    v_sort_field := CASE WHEN v_dim_count > 0 THEN 'SUM_AMOUNT' ELSE 'expense_date' END;
  END IF;

  IF p_description IS NOT NULL AND btrim(p_description) <> '' THEN
    v_desc_pattern :=
      '%' ||
      replace(
        replace(
          replace(btrim(p_description), '\', '\\'),
          '%',
          '\%'
        ),
        '_',
        '\_'
      ) ||
      '%';
  END IF;

  v_kpis := COALESCE(p_kpis, ARRAY[]::TEXT[]);
  v_page := GREATEST(COALESCE(p_page, 1), 1);
  v_page_size := LEAST(GREATEST(COALESCE(p_page_size, 25), 1), 100);
  v_is_export := COALESCE(p_export, FALSE);

  IF v_dim_count = 0 THEN
    -- Itemized mode: single materialized snapshot shared by KPIs, total_count, and paged rows
    IF v_is_export THEN
      v_offset := 0;
      v_limit := v_max_export_rows;
    ELSE
      v_offset := (v_page - 1) * v_page_size;
      v_limit := v_page_size;
    END IF;

    WITH filtered AS MATERIALIZED (
      SELECT
        er.expense_id,
        er.group_id,
        er.cycle_slug,
        er.expense_date,
        er.description,
        er.category,
        er.paid_by,
        er.amount_cents,
        er.currency,
        er.split_method,
        er.is_locked,
        er.synced_at
      FROM public.expense_reports er
      WHERE (p_group_ids IS NULL OR er.group_id = ANY(p_group_ids))
        AND (p_cycle_slugs IS NULL OR er.cycle_slug = ANY(p_cycle_slugs))
        AND (p_categories IS NULL OR COALESCE(array_length(p_categories, 1), 0) = 0 OR er.category = ANY(p_categories))
        AND (p_paid_by_ids IS NULL OR COALESCE(array_length(p_paid_by_ids, 1), 0) = 0 OR er.paid_by = ANY(p_paid_by_ids))
        AND (p_split_methods IS NULL OR COALESCE(array_length(p_split_methods, 1), 0) = 0 OR er.split_method = ANY(p_split_methods))
        AND (p_is_locked IS NULL OR er.is_locked = p_is_locked)
        AND (v_desc_pattern IS NULL OR er.description ILIKE v_desc_pattern ESCAPE '\')
    ),
    meta_sync AS (
      SELECT
        MAX(f.synced_at) AS last_synced_at,
        COUNT(DISTINCT f.currency)::INTEGER AS currency_count
      FROM filtered f
    ),
    total_spend_kpis AS (
      SELECT
        1 AS sort_order,
        f.currency AS sort_currency,
        jsonb_build_object(
          'kpi_key', 'TOTAL_SPEND',
          'currency', f.currency,
          'amount_cents', COALESCE(SUM(f.amount_cents), 0)::BIGINT,
          'count', COUNT(*)::INTEGER,
          'locked_count', NULL,
          'total_count', NULL,
          'percentage', NULL,
          'entity_id', NULL,
          'other_currency_count', GREATEST(ms.currency_count - 1, 0)
        ) AS kpi_obj
      FROM filtered f
      CROSS JOIN meta_sync ms
      WHERE 'TOTAL_SPEND' = ANY(v_kpis)
      GROUP BY f.currency, ms.currency_count
    ),
    payer_totals AS (
      SELECT
        f.currency,
        f.paid_by,
        COALESCE(SUM(f.amount_cents), 0)::BIGINT AS amount_cents,
        COUNT(*)::INTEGER AS expense_count,
        ROW_NUMBER() OVER (
          PARTITION BY f.currency
          ORDER BY COALESCE(SUM(f.amount_cents), 0) DESC, f.paid_by::TEXT ASC
        ) AS rn
      FROM filtered f
      WHERE 'TOP_SPENDER' = ANY(v_kpis)
      GROUP BY f.currency, f.paid_by
    ),
    top_spender_kpis AS (
      SELECT
        2 AS sort_order,
        pt.currency AS sort_currency,
        jsonb_build_object(
          'kpi_key', 'TOP_SPENDER',
          'currency', pt.currency,
          'amount_cents', pt.amount_cents,
          'count', pt.expense_count,
          'locked_count', NULL,
          'total_count', NULL,
          'percentage', NULL,
          'entity_id', pt.paid_by::TEXT,
          'other_currency_count', GREATEST(ms.currency_count - 1, 0)
        ) AS kpi_obj
      FROM payer_totals pt
      CROSS JOIN meta_sync ms
      WHERE pt.rn = 1
    ),
    lock_coverage_kpis AS (
      SELECT
        3 AS sort_order,
        ''::TEXT AS sort_currency,
        jsonb_build_object(
          'kpi_key', 'LOCK_COVERAGE',
          'currency', NULL,
          'amount_cents', NULL,
          'count', COUNT(*) FILTER (WHERE f.is_locked)::INTEGER,
          'locked_count', COUNT(*) FILTER (WHERE f.is_locked)::INTEGER,
          'total_count', COUNT(*)::INTEGER,
          'percentage', ROUND((COUNT(*) FILTER (WHERE f.is_locked)::NUMERIC * 100) / NULLIF(COUNT(*), 0), 2),
          'entity_id', NULL,
          'other_currency_count', NULL
        ) AS kpi_obj
      FROM filtered f
      WHERE 'LOCK_COVERAGE' = ANY(v_kpis)
      HAVING COUNT(*) > 0
    ),
    all_kpis AS (
      SELECT sort_order, sort_currency, kpi_obj FROM total_spend_kpis
      UNION ALL
      SELECT sort_order, sort_currency, kpi_obj FROM top_spender_kpis
      UNION ALL
      SELECT sort_order, sort_currency, kpi_obj FROM lock_coverage_kpis
    ),
    counted AS (
      SELECT COUNT(*)::INTEGER AS total_count FROM filtered
    ),
    ordered AS (
      SELECT
        f.*,
        ROW_NUMBER() OVER (
          ORDER BY
            CASE WHEN v_sort_field = 'amount_cents' THEN f.currency END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'amount_cents' AND v_sort_dir = 'ASC' THEN f.amount_cents END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'amount_cents' AND v_sort_dir = 'DESC' THEN f.amount_cents END DESC NULLS LAST,
            CASE WHEN v_sort_field IN ('expense_date', 'MAX_EXPENSE_DATE') AND v_sort_dir = 'ASC' THEN f.expense_date END ASC NULLS LAST,
            CASE WHEN v_sort_field IN ('expense_date', 'MAX_EXPENSE_DATE') AND v_sort_dir = 'DESC' THEN f.expense_date END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'category' AND v_sort_dir = 'ASC' THEN f.category END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'category' AND v_sort_dir = 'DESC' THEN f.category END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'description' AND v_sort_dir = 'ASC' THEN f.description END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'description' AND v_sort_dir = 'DESC' THEN f.description END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'cycle_slug' AND v_sort_dir = 'ASC' THEN f.cycle_slug END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'cycle_slug' AND v_sort_dir = 'DESC' THEN f.cycle_slug END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'split_method' AND v_sort_dir = 'ASC' THEN f.split_method END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'split_method' AND v_sort_dir = 'DESC' THEN f.split_method END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'currency' AND v_sort_dir = 'ASC' THEN f.currency END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'currency' AND v_sort_dir = 'DESC' THEN f.currency END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'is_locked' AND v_sort_dir = 'ASC' THEN f.is_locked END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'is_locked' AND v_sort_dir = 'DESC' THEN f.is_locked END DESC NULLS LAST,
            f.expense_date DESC,
            f.expense_id ASC
        ) AS rn
      FROM filtered f
    ),
    paged AS (
      SELECT
        o.rn,
        jsonb_build_object(
          'expense_id', o.expense_id,
          'group_id', o.group_id,
          'cycle_slug', o.cycle_slug,
          'expense_date', o.expense_date,
          'description', o.description,
          'category', o.category,
          'paid_by', o.paid_by,
          'amount_cents', o.amount_cents,
          'currency', o.currency,
          'split_method', o.split_method,
          'is_locked', o.is_locked
        ) AS row_obj
      FROM ordered o
      WHERE o.rn > v_offset
        AND o.rn <= (v_offset + v_limit)
    )
    SELECT
      (SELECT ms.last_synced_at FROM meta_sync ms),
      COALESCE(
        (SELECT jsonb_agg(k.kpi_obj ORDER BY k.sort_order ASC, k.sort_currency ASC) FROM all_kpis k),
        '[]'::jsonb
      ),
      (SELECT c.total_count FROM counted c),
      COALESCE(
        (SELECT jsonb_agg(p.row_obj ORDER BY p.rn ASC) FROM paged p),
        '[]'::jsonb
      )
    INTO v_last_synced_at, v_summary, v_total_count, v_rows;

    v_truncated := v_is_export AND (v_total_count > v_max_export_rows);
  ELSE
    -- Grouped mode (1..3 allowlisted dimensions, mandatory ISO-4217 currency partitioning):
    -- single materialized snapshot shared by KPIs, total_count, and paged grouped buckets
    IF v_is_export THEN
      v_offset := 0;
      v_limit := v_max_grouped_buckets;
    ELSE
      v_offset := (v_page - 1) * v_page_size;
      v_limit := GREATEST(LEAST(v_page_size, v_max_grouped_buckets - v_offset), 0);
    END IF;

    WITH filtered AS MATERIALIZED (
      SELECT
        er.group_id,
        er.cycle_slug,
        er.expense_date,
        er.category,
        er.paid_by,
        er.amount_cents,
        er.currency,
        er.split_method,
        er.is_locked,
        er.synced_at,
        CASE v_dim1
          WHEN 'group_id' THEN er.group_id::TEXT
          WHEN 'paid_by' THEN er.paid_by::TEXT
          WHEN 'category' THEN er.category
          WHEN 'cycle_slug' THEN er.cycle_slug
          WHEN 'split_method' THEN er.split_method
          WHEN 'is_locked' THEN CASE WHEN er.is_locked THEN 'true' ELSE 'false' END
          ELSE NULL
        END AS d1,
        CASE v_dim2
          WHEN 'group_id' THEN er.group_id::TEXT
          WHEN 'paid_by' THEN er.paid_by::TEXT
          WHEN 'category' THEN er.category
          WHEN 'cycle_slug' THEN er.cycle_slug
          WHEN 'split_method' THEN er.split_method
          WHEN 'is_locked' THEN CASE WHEN er.is_locked THEN 'true' ELSE 'false' END
          ELSE NULL
        END AS d2,
        CASE v_dim3
          WHEN 'group_id' THEN er.group_id::TEXT
          WHEN 'paid_by' THEN er.paid_by::TEXT
          WHEN 'category' THEN er.category
          WHEN 'cycle_slug' THEN er.cycle_slug
          WHEN 'split_method' THEN er.split_method
          WHEN 'is_locked' THEN CASE WHEN er.is_locked THEN 'true' ELSE 'false' END
          ELSE NULL
        END AS d3
      FROM public.expense_reports er
      WHERE (p_group_ids IS NULL OR er.group_id = ANY(p_group_ids))
        AND (p_cycle_slugs IS NULL OR er.cycle_slug = ANY(p_cycle_slugs))
        AND (p_categories IS NULL OR COALESCE(array_length(p_categories, 1), 0) = 0 OR er.category = ANY(p_categories))
        AND (p_paid_by_ids IS NULL OR COALESCE(array_length(p_paid_by_ids, 1), 0) = 0 OR er.paid_by = ANY(p_paid_by_ids))
        AND (p_split_methods IS NULL OR COALESCE(array_length(p_split_methods, 1), 0) = 0 OR er.split_method = ANY(p_split_methods))
        AND (p_is_locked IS NULL OR er.is_locked = p_is_locked)
        AND (v_desc_pattern IS NULL OR er.description ILIKE v_desc_pattern ESCAPE '\')
    ),
    meta_sync AS (
      SELECT
        MAX(f.synced_at) AS last_synced_at,
        COUNT(DISTINCT f.currency)::INTEGER AS currency_count
      FROM filtered f
    ),
    total_spend_kpis AS (
      SELECT
        1 AS sort_order,
        f.currency AS sort_currency,
        jsonb_build_object(
          'kpi_key', 'TOTAL_SPEND',
          'currency', f.currency,
          'amount_cents', COALESCE(SUM(f.amount_cents), 0)::BIGINT,
          'count', COUNT(*)::INTEGER,
          'locked_count', NULL,
          'total_count', NULL,
          'percentage', NULL,
          'entity_id', NULL,
          'other_currency_count', GREATEST(ms.currency_count - 1, 0)
        ) AS kpi_obj
      FROM filtered f
      CROSS JOIN meta_sync ms
      WHERE 'TOTAL_SPEND' = ANY(v_kpis)
      GROUP BY f.currency, ms.currency_count
    ),
    payer_totals AS (
      SELECT
        f.currency,
        f.paid_by,
        COALESCE(SUM(f.amount_cents), 0)::BIGINT AS amount_cents,
        COUNT(*)::INTEGER AS expense_count,
        ROW_NUMBER() OVER (
          PARTITION BY f.currency
          ORDER BY COALESCE(SUM(f.amount_cents), 0) DESC, f.paid_by::TEXT ASC
        ) AS rn
      FROM filtered f
      WHERE 'TOP_SPENDER' = ANY(v_kpis)
      GROUP BY f.currency, f.paid_by
    ),
    top_spender_kpis AS (
      SELECT
        2 AS sort_order,
        pt.currency AS sort_currency,
        jsonb_build_object(
          'kpi_key', 'TOP_SPENDER',
          'currency', pt.currency,
          'amount_cents', pt.amount_cents,
          'count', pt.expense_count,
          'locked_count', NULL,
          'total_count', NULL,
          'percentage', NULL,
          'entity_id', pt.paid_by::TEXT,
          'other_currency_count', GREATEST(ms.currency_count - 1, 0)
        ) AS kpi_obj
      FROM payer_totals pt
      CROSS JOIN meta_sync ms
      WHERE pt.rn = 1
    ),
    lock_coverage_kpis AS (
      SELECT
        3 AS sort_order,
        ''::TEXT AS sort_currency,
        jsonb_build_object(
          'kpi_key', 'LOCK_COVERAGE',
          'currency', NULL,
          'amount_cents', NULL,
          'count', COUNT(*) FILTER (WHERE f.is_locked)::INTEGER,
          'locked_count', COUNT(*) FILTER (WHERE f.is_locked)::INTEGER,
          'total_count', COUNT(*)::INTEGER,
          'percentage', ROUND((COUNT(*) FILTER (WHERE f.is_locked)::NUMERIC * 100) / NULLIF(COUNT(*), 0), 2),
          'entity_id', NULL,
          'other_currency_count', NULL
        ) AS kpi_obj
      FROM filtered f
      WHERE 'LOCK_COVERAGE' = ANY(v_kpis)
      HAVING COUNT(*) > 0
    ),
    all_kpis AS (
      SELECT sort_order, sort_currency, kpi_obj FROM total_spend_kpis
      UNION ALL
      SELECT sort_order, sort_currency, kpi_obj FROM top_spender_kpis
      UNION ALL
      SELECT sort_order, sort_currency, kpi_obj FROM lock_coverage_kpis
    ),
    grouped AS (
      SELECT
        f.d1,
        f.d2,
        f.d3,
        f.currency,
        COALESCE(SUM(f.amount_cents), 0)::BIGINT AS sum_amount_cents,
        COUNT(*)::INTEGER AS expense_count,
        COALESCE(ROUND(AVG(f.amount_cents)), 0)::BIGINT AS avg_amount_cents,
        MAX(f.expense_date) AS max_expense_date,
        CASE
          WHEN BOOL_AND(f.is_locked) THEN 'ALL_LOCKED'
          WHEN BOOL_OR(f.is_locked) THEN 'PARTIAL'
          ELSE 'OPEN'
        END AS lock_state
      FROM filtered f
      GROUP BY f.d1, f.d2, f.d3, f.currency
    ),
    counted AS (
      SELECT COUNT(*)::INTEGER AS total_count FROM grouped
    ),
    ordered AS (
      SELECT
        g.*,
        ROW_NUMBER() OVER (
          ORDER BY
            CASE WHEN v_sort_field IN ('SUM_AMOUNT', 'amount_cents', 'AVG_AMOUNT') THEN g.currency END ASC NULLS LAST,
            CASE WHEN v_sort_field IN ('SUM_AMOUNT', 'amount_cents') AND v_sort_dir = 'ASC' THEN g.sum_amount_cents END ASC NULLS LAST,
            CASE WHEN v_sort_field IN ('SUM_AMOUNT', 'amount_cents') AND v_sort_dir = 'DESC' THEN g.sum_amount_cents END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'AVG_AMOUNT' AND v_sort_dir = 'ASC' THEN g.avg_amount_cents END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'AVG_AMOUNT' AND v_sort_dir = 'DESC' THEN g.avg_amount_cents END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'COUNT' AND v_sort_dir = 'ASC' THEN g.expense_count END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'COUNT' AND v_sort_dir = 'DESC' THEN g.expense_count END DESC NULLS LAST,
            CASE WHEN v_sort_field IN ('MAX_EXPENSE_DATE', 'expense_date') AND v_sort_dir = 'ASC' THEN g.max_expense_date END ASC NULLS LAST,
            CASE WHEN v_sort_field IN ('MAX_EXPENSE_DATE', 'expense_date') AND v_sort_dir = 'DESC' THEN g.max_expense_date END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'currency' AND v_sort_dir = 'ASC' THEN g.currency END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'currency' AND v_sort_dir = 'DESC' THEN g.currency END DESC NULLS LAST,
            CASE WHEN v_sort_field = 'is_locked' AND v_sort_dir = 'ASC' THEN
              CASE g.lock_state WHEN 'OPEN' THEN 0 WHEN 'PARTIAL' THEN 1 ELSE 2 END
            END ASC NULLS LAST,
            CASE WHEN v_sort_field = 'is_locked' AND v_sort_dir = 'DESC' THEN
              CASE g.lock_state WHEN 'OPEN' THEN 0 WHEN 'PARTIAL' THEN 1 ELSE 2 END
            END DESC NULLS LAST,
            CASE
              WHEN v_sort_field IN ('category', 'cycle_slug', 'split_method') AND v_sort_dir = 'ASC' THEN
                CASE
                  WHEN v_dim1 = v_sort_field THEN g.d1
                  WHEN v_dim2 = v_sort_field THEN g.d2
                  WHEN v_dim3 = v_sort_field THEN g.d3
                  ELSE NULL
                END
            END ASC NULLS LAST,
            CASE
              WHEN v_sort_field IN ('category', 'cycle_slug', 'split_method') AND v_sort_dir = 'DESC' THEN
                CASE
                  WHEN v_dim1 = v_sort_field THEN g.d1
                  WHEN v_dim2 = v_sort_field THEN g.d2
                  WHEN v_dim3 = v_sort_field THEN g.d3
                  ELSE NULL
                END
            END DESC NULLS LAST,
            g.currency ASC,
            g.d1 ASC NULLS LAST,
            g.d2 ASC NULLS LAST,
            g.d3 ASC NULLS LAST
        ) AS rn
      FROM grouped g
    ),
    paged AS (
      SELECT
        o.rn,
        (
          jsonb_build_object(
            'currency', o.currency,
            'sum_amount_cents', o.sum_amount_cents,
            'expense_count', o.expense_count,
            'avg_amount_cents', o.avg_amount_cents,
            'max_expense_date', o.max_expense_date,
            'lock_state', o.lock_state
          )
          || CASE
               WHEN v_dim1 = 'is_locked' THEN jsonb_build_object('is_locked', o.d1 = 'true')
               WHEN v_dim1 IS NOT NULL THEN jsonb_build_object(v_dim1, o.d1)
               ELSE '{}'::jsonb
             END
          || CASE
               WHEN v_dim2 = 'is_locked' THEN jsonb_build_object('is_locked', o.d2 = 'true')
               WHEN v_dim2 IS NOT NULL THEN jsonb_build_object(v_dim2, o.d2)
               ELSE '{}'::jsonb
             END
          || CASE
               WHEN v_dim3 = 'is_locked' THEN jsonb_build_object('is_locked', o.d3 = 'true')
               WHEN v_dim3 IS NOT NULL THEN jsonb_build_object(v_dim3, o.d3)
               ELSE '{}'::jsonb
             END
        ) AS row_obj
      FROM ordered o
      WHERE o.rn > v_offset
        AND o.rn <= (v_offset + v_limit)
    )
    SELECT
      (SELECT ms.last_synced_at FROM meta_sync ms),
      COALESCE(
        (SELECT jsonb_agg(k.kpi_obj ORDER BY k.sort_order ASC, k.sort_currency ASC) FROM all_kpis k),
        '[]'::jsonb
      ),
      (SELECT c.total_count FROM counted c),
      COALESCE(
        (SELECT jsonb_agg(p.row_obj ORDER BY p.rn ASC) FROM paged p),
        '[]'::jsonb
      )
    INTO v_last_synced_at, v_summary, v_total_count, v_rows;

    v_truncated := (v_total_count > v_max_grouped_buckets);
  END IF;

  RETURN jsonb_build_object(
    'rows', v_rows,
    'total_count', v_total_count,
    'truncated', v_truncated,
    'last_synced_at', v_last_synced_at,
    'summary', v_summary
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_expense_report_query(
  UUID[], TEXT[], TEXT[], UUID[], TEXT[], BOOLEAN, TEXT,
  TEXT[], TEXT[], TEXT, TEXT, TEXT[], INTEGER, INTEGER, BOOLEAN
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.run_expense_report_query(
  UUID[], TEXT[], TEXT[], UUID[], TEXT[], BOOLEAN, TEXT,
  TEXT[], TEXT[], TEXT, TEXT, TEXT[], INTEGER, INTEGER, BOOLEAN
) TO authenticated;
