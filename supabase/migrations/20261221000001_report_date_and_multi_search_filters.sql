-- Prune legacy report_templates without spec_json.filterControls and add
-- p_date_from, p_date_to, and p_search_fields to run_expense_report_query RPC.
SET lock_timeout = '1s';
SET statement_timeout = '5s';

DELETE FROM public.report_templates
WHERE NOT (spec_json ? 'filterControls');

DROP FUNCTION IF EXISTS public.run_expense_report_query(
  UUID[], TEXT[], TEXT[], UUID[], TEXT[], BOOLEAN, TEXT,
  TEXT[], TEXT[], TEXT, TEXT, INTEGER, INTEGER, BOOLEAN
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
  p_page INTEGER DEFAULT 1,
  p_page_size INTEGER DEFAULT 25,
  p_export BOOLEAN DEFAULT FALSE,
  p_date_from DATE DEFAULT NULL,
  p_date_to DATE DEFAULT NULL,
  p_search_fields TEXT[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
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
  v_search_fields TEXT[] := ARRAY['description']::TEXT[];
  v_page INTEGER;
  v_page_size INTEGER;
  v_is_export BOOLEAN;
  v_offset INTEGER;
  v_limit INTEGER;
  v_rows JSONB := '[]'::jsonb;
  v_total_count INTEGER := 0;
  v_truncated BOOLEAN := FALSE;
  v_last_synced_at TIMESTAMPTZ := NULL;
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

  IF p_search_fields IS NOT NULL AND COALESCE(array_length(p_search_fields, 1), 0) > 0 THEN
    v_search_fields := p_search_fields;
  END IF;

  v_page := GREATEST(COALESCE(p_page, 1), 1);
  v_page_size := LEAST(GREATEST(COALESCE(p_page_size, 25), 1), 100);
  v_is_export := COALESCE(p_export, FALSE);

  IF v_dim_count = 0 THEN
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
        AND (p_date_from IS NULL OR er.expense_date >= p_date_from)
        AND (p_date_to IS NULL OR er.expense_date <= p_date_to)
        AND (p_categories IS NULL OR COALESCE(array_length(p_categories, 1), 0) = 0 OR er.category = ANY(p_categories))
        AND (p_paid_by_ids IS NULL OR COALESCE(array_length(p_paid_by_ids, 1), 0) = 0 OR er.paid_by = ANY(p_paid_by_ids))
        AND (p_split_methods IS NULL OR COALESCE(array_length(p_split_methods, 1), 0) = 0 OR er.split_method = ANY(p_split_methods))
        AND (p_is_locked IS NULL OR er.is_locked = p_is_locked)
        AND (
          v_desc_pattern IS NULL
          OR (
            ('description' = ANY(v_search_fields) AND er.description ILIKE v_desc_pattern ESCAPE '\')
            OR ('category' = ANY(v_search_fields) AND er.category ILIKE v_desc_pattern ESCAPE '\')
            OR ('cycleSlug' = ANY(v_search_fields) AND er.cycle_slug ILIKE v_desc_pattern ESCAPE '\')
            OR (
              'amountCents' = ANY(v_search_fields)
              AND (
                (er.amount_cents / 100.0)::TEXT ILIKE v_desc_pattern ESCAPE '\'
                OR er.amount_cents::TEXT ILIKE v_desc_pattern ESCAPE '\'
              )
            )
          )
        )
    ),
    meta_sync AS (
      SELECT MAX(f.synced_at) AS last_synced_at
      FROM filtered f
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
      (SELECT c.total_count FROM counted c),
      COALESCE(
        (SELECT jsonb_agg(p.row_obj ORDER BY p.rn ASC) FROM paged p),
        '[]'::jsonb
      )
    INTO v_last_synced_at, v_total_count, v_rows;

    v_truncated := v_is_export AND (v_total_count > v_max_export_rows);
  ELSE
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
        AND (p_date_from IS NULL OR er.expense_date >= p_date_from)
        AND (p_date_to IS NULL OR er.expense_date <= p_date_to)
        AND (p_categories IS NULL OR COALESCE(array_length(p_categories, 1), 0) = 0 OR er.category = ANY(p_categories))
        AND (p_paid_by_ids IS NULL OR COALESCE(array_length(p_paid_by_ids, 1), 0) = 0 OR er.paid_by = ANY(p_paid_by_ids))
        AND (p_split_methods IS NULL OR COALESCE(array_length(p_split_methods, 1), 0) = 0 OR er.split_method = ANY(p_split_methods))
        AND (p_is_locked IS NULL OR er.is_locked = p_is_locked)
        AND (
          v_desc_pattern IS NULL
          OR (
            ('description' = ANY(v_search_fields) AND er.description ILIKE v_desc_pattern ESCAPE '\')
            OR ('category' = ANY(v_search_fields) AND er.category ILIKE v_desc_pattern ESCAPE '\')
            OR ('cycleSlug' = ANY(v_search_fields) AND er.cycle_slug ILIKE v_desc_pattern ESCAPE '\')
            OR (
              'amountCents' = ANY(v_search_fields)
              AND (
                (er.amount_cents / 100.0)::TEXT ILIKE v_desc_pattern ESCAPE '\'
                OR er.amount_cents::TEXT ILIKE v_desc_pattern ESCAPE '\'
              )
            )
          )
        )
    ),
    meta_sync AS (
      SELECT MAX(f.synced_at) AS last_synced_at
      FROM filtered f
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
      (SELECT c.total_count FROM counted c),
      COALESCE(
        (SELECT jsonb_agg(p.row_obj ORDER BY p.rn ASC) FROM paged p),
        '[]'::jsonb
      )
    INTO v_last_synced_at, v_total_count, v_rows;

    v_truncated := (v_total_count > v_max_grouped_buckets);
  END IF;

  RETURN jsonb_build_object(
    'rows', v_rows,
    'total_count', v_total_count,
    'truncated', v_truncated,
    'last_synced_at', v_last_synced_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_expense_report_query(
  UUID[], TEXT[], TEXT[], UUID[], TEXT[], BOOLEAN, TEXT,
  TEXT[], TEXT[], TEXT, TEXT, INTEGER, INTEGER, BOOLEAN,
  DATE, DATE, TEXT[]
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.run_expense_report_query(
  UUID[], TEXT[], TEXT[], UUID[], TEXT[], BOOLEAN, TEXT,
  TEXT[], TEXT[], TEXT, TEXT, INTEGER, INTEGER, BOOLEAN,
  DATE, DATE, TEXT[]
) TO authenticated;
