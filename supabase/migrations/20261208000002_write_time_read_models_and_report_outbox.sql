-- LedgerSplit Write-Time Materialized Read Models & Monotonic Report Outbox (Issue #203 / ADR-0011 Rule #19)
-- Creates:
--   1. public.group_balances        (tenant read-only RLS)
--   2. public.group_debts           (tenant read-only RLS)
--   3. public.group_cycle_summaries (tenant read-only RLS)
--   4. public.expense_reports       (lean flat normalized export projection, tenant read-only RLS)
--   5. public.report_outbox         (monotonic BIGINT identity outbox, RLS enabled with zero authenticated policies)
-- Performs deterministic historical backfill strictly in Group.base_currency and verifies Domain Invariant #10.

-- ============================================================================
-- 1. Create public.group_balances
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.group_balances (
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  currency VARCHAR(3) NOT NULL
    CONSTRAINT group_balances_currency_iso_chk CHECK (currency ~ '^[A-Z]{3}$'),
  balance_cents BIGINT NOT NULL DEFAULT 0,
  unsettled_expense_count INTEGER NOT NULL DEFAULT 0
    CONSTRAINT group_balances_unsettled_count_non_neg_chk CHECK (unsettled_expense_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_balances_user_group
  ON public.group_balances(user_id, group_id);

CREATE INDEX IF NOT EXISTS idx_group_balances_group_nonzero
  ON public.group_balances(group_id)
  WHERE balance_cents <> 0;

DROP TRIGGER IF EXISTS trg_group_balances_updated_at ON public.group_balances;
CREATE TRIGGER trg_group_balances_updated_at
  BEFORE UPDATE ON public.group_balances
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.group_balances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_balances_select_members" ON public.group_balances;
CREATE POLICY "group_balances_select_members"
  ON public.group_balances
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(group_id));

-- ============================================================================
-- 2. Create public.group_debts
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.group_debts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  payer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  amount_cents BIGINT NOT NULL
    CONSTRAINT group_debts_amount_pos_chk CHECK (amount_cents > 0),
  currency VARCHAR(3) NOT NULL
    CONSTRAINT group_debts_currency_iso_chk CHECK (currency ~ '^[A-Z]{3}$'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT group_debts_distinct_participants_chk CHECK (payer_id <> recipient_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_group_debts_group_payer_recipient
  ON public.group_debts(group_id, payer_id, recipient_id);

CREATE INDEX IF NOT EXISTS idx_group_debts_payer_group
  ON public.group_debts(payer_id, group_id);

CREATE INDEX IF NOT EXISTS idx_group_debts_recipient_group
  ON public.group_debts(recipient_id, group_id);

DROP TRIGGER IF EXISTS trg_group_debts_updated_at ON public.group_debts;
CREATE TRIGGER trg_group_debts_updated_at
  BEFORE UPDATE ON public.group_debts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.group_debts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_debts_select_members" ON public.group_debts;
CREATE POLICY "group_debts_select_members"
  ON public.group_debts
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(group_id));

-- ============================================================================
-- 3. Create public.group_cycle_summaries
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.group_cycle_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  billing_cycle_id UUID REFERENCES public.billing_cycles(id) ON DELETE CASCADE,
  cycle_slug TEXT NOT NULL
    CONSTRAINT group_cycle_summaries_cycle_slug_chk CHECK (cycle_slug ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  currency VARCHAR(3) NOT NULL
    CONSTRAINT group_cycle_summaries_currency_iso_chk CHECK (currency ~ '^[A-Z]{3}$'),
  total_expenses_cents BIGINT NOT NULL DEFAULT 0,
  total_settled_cents BIGINT NOT NULL DEFAULT 0
    CONSTRAINT group_cycle_summaries_settled_non_neg_chk CHECK (total_settled_cents >= 0),
  transaction_count INTEGER NOT NULL DEFAULT 0
    CONSTRAINT group_cycle_summaries_tx_count_non_neg_chk CHECK (transaction_count >= 0),
  category_totals JSONB NOT NULL DEFAULT '[]'::jsonb
    CONSTRAINT group_cycle_summaries_category_totals_array_chk CHECK (jsonb_typeof(category_totals) = 'array'),
  member_totals JSONB NOT NULL DEFAULT '[]'::jsonb
    CONSTRAINT group_cycle_summaries_member_totals_array_chk CHECK (jsonb_typeof(member_totals) = 'array'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT group_cycle_summaries_group_cycle_slug_uniq UNIQUE (group_id, cycle_slug)
);

CREATE INDEX IF NOT EXISTS idx_group_cycle_summaries_billing_cycle_id
  ON public.group_cycle_summaries(billing_cycle_id)
  WHERE billing_cycle_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_group_cycle_summaries_cycle_slug_group
  ON public.group_cycle_summaries(cycle_slug, group_id);

DROP TRIGGER IF EXISTS trg_group_cycle_summaries_updated_at ON public.group_cycle_summaries;
CREATE TRIGGER trg_group_cycle_summaries_updated_at
  BEFORE UPDATE ON public.group_cycle_summaries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.group_cycle_summaries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_cycle_summaries_select_members" ON public.group_cycle_summaries;
CREATE POLICY "group_cycle_summaries_select_members"
  ON public.group_cycle_summaries
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(group_id));

-- ============================================================================
-- 4. Create public.expense_reports (lean normalized export projection)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.expense_reports (
  expense_id UUID PRIMARY KEY REFERENCES public.expenses(id) ON DELETE CASCADE,
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  cycle_slug TEXT NOT NULL
    CONSTRAINT expense_reports_cycle_slug_chk CHECK (cycle_slug ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  expense_date TIMESTAMPTZ NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  paid_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  amount_cents BIGINT NOT NULL
    CONSTRAINT expense_reports_amount_pos_chk CHECK (amount_cents > 0),
  currency VARCHAR(3) NOT NULL
    CONSTRAINT expense_reports_currency_iso_chk CHECK (currency ~ '^[A-Z]{3}$'),
  split_method TEXT NOT NULL
    CONSTRAINT expense_reports_split_method_chk CHECK (
      split_method IN ('EQUAL', 'PERCENTAGE', 'EXACT', 'SHARES')
    ),
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expense_reports_group_cycle_date
  ON public.expense_reports(group_id, cycle_slug, expense_date DESC);

CREATE INDEX IF NOT EXISTS idx_expense_reports_group_is_locked
  ON public.expense_reports(group_id, is_locked);

CREATE INDEX IF NOT EXISTS idx_expense_reports_group_date
  ON public.expense_reports(group_id, expense_date DESC);

ALTER TABLE public.expense_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "expense_reports_select_members" ON public.expense_reports;
CREATE POLICY "expense_reports_select_members"
  ON public.expense_reports
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(group_id));

-- ============================================================================
-- 5. Create public.report_outbox (monotonic causal outbox, internal-only RLS)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.report_outbox (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type TEXT NOT NULL
    CONSTRAINT report_outbox_event_type_chk CHECK (
      event_type IN ('EXPENSE_CREATED', 'EXPENSE_UPDATED', 'EXPENSE_DELETED', 'EXPENSES_LOCKED')
    ),
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CONSTRAINT report_outbox_status_chk CHECK (
      status IN ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED')
    ),
  claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_report_outbox_status_id
  ON public.report_outbox(status, id)
  WHERE status IN ('PENDING', 'PROCESSING');

CREATE INDEX IF NOT EXISTS idx_report_outbox_status_claimed_at
  ON public.report_outbox(status, claimed_at)
  WHERE status = 'PROCESSING';

ALTER TABLE public.report_outbox ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.report_outbox FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.group_balances, public.group_debts, public.group_cycle_summaries, public.expense_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.group_balances, public.group_debts, public.group_cycle_summaries, public.expense_reports TO authenticated;

-- ============================================================================
-- 6. Deterministic cycle helpers & read-model recomputation helper
-- ============================================================================

CREATE OR REPLACE FUNCTION public.compute_cycle_slug(
  p_ts TIMESTAMPTZ,
  p_cycle_reset_day INTEGER
)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_utc_date DATE;
  v_anchor INTEGER;
  v_year INTEGER;
  v_month INTEGER;
  v_day INTEGER;
BEGIN
  IF p_ts IS NULL THEN
    RETURN NULL;
  END IF;
  v_utc_date := (p_ts AT TIME ZONE 'UTC')::DATE;
  v_anchor := LEAST(GREATEST(COALESCE(p_cycle_reset_day, 1), 1), 28);
  v_year := EXTRACT(YEAR FROM v_utc_date)::INTEGER;
  v_month := EXTRACT(MONTH FROM v_utc_date)::INTEGER;
  v_day := EXTRACT(DAY FROM v_utc_date)::INTEGER;

  IF v_day < v_anchor THEN
    v_month := v_month - 1;
    IF v_month < 1 THEN
      v_month := 12;
      v_year := v_year - 1;
    END IF;
  END IF;

  RETURN lpad(v_year::TEXT, 4, '0') || '-' || lpad(v_month::TEXT, 2, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_cycle_date_range(
  p_cycle_slug TEXT,
  p_cycle_reset_day INTEGER
)
RETURNS TABLE (
  period_start DATE,
  period_end DATE
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_year INTEGER;
  v_month INTEGER;
  v_anchor INTEGER;
BEGIN
  v_year := split_part(p_cycle_slug, '-', 1)::INTEGER;
  v_month := split_part(p_cycle_slug, '-', 2)::INTEGER;
  v_anchor := LEAST(GREATEST(COALESCE(p_cycle_reset_day, 1), 1), 28);

  period_start := make_date(v_year, v_month, v_anchor);
  period_end := ((period_start + INTERVAL '1 month')::DATE - 1);
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.recompute_group_read_models(
  p_group_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base_currency VARCHAR(3);
  v_cycle_reset_day INTEGER;
  v_debtor_ids UUID[] := ARRAY[]::UUID[];
  v_debtor_amts BIGINT[] := ARRAY[]::BIGINT[];
  v_creditor_ids UUID[] := ARRAY[]::UUID[];
  v_creditor_amts BIGINT[] := ARRAY[]::BIGINT[];
  v_rec RECORD;
  v_cycle_rec RECORD;
  v_period_start DATE;
  v_period_end DATE;
  v_billing_cycle_id UUID;
  v_total_expenses_cents BIGINT;
  v_total_settled_cents BIGINT;
  v_transaction_count INTEGER;
  v_category_totals JSONB;
  v_member_totals JSONB;
  i INTEGER;
  j INTEGER;
  v_best_d INTEGER;
  v_best_d_amt BIGINT;
  v_best_c INTEGER;
  v_best_c_amt BIGINT;
  v_transfer BIGINT;
BEGIN
  SELECT g.base_currency, COALESCE(g.cycle_reset_day, 1)
  INTO v_base_currency, v_cycle_reset_day
  FROM public.groups g
  WHERE g.id = p_group_id
  FOR UPDATE;

  IF v_base_currency IS NULL THEN
    RETURN;
  END IF;

  -- --------------------------------------------------------------------------
  -- 6a. Materialize public.group_balances strictly in Group.base_currency
  -- --------------------------------------------------------------------------
  DELETE FROM public.group_balances
  WHERE group_id = p_group_id;

  WITH participants AS (
    SELECT gm.user_id
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id

    UNION

    SELECT e.paid_by AS user_id
    FROM public.expenses e
    WHERE e.group_id = p_group_id
      AND e.deleted_at IS NULL

    UNION

    SELECT (item->>'user_id')::UUID AS user_id
    FROM public.expenses e
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(e.split_breakdown) = 'array' THEN e.split_breakdown
        ELSE '[]'::jsonb
      END
    ) AS item
    WHERE e.group_id = p_group_id
      AND e.deleted_at IS NULL
      AND (item->>'user_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

    UNION

    SELECT ea.paid_by AS user_id
    FROM public.expense_adjustments ea
    WHERE ea.group_id = p_group_id

    UNION

    SELECT (item->>'user_id')::UUID AS user_id
    FROM public.expense_adjustments ea
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(ea.split_breakdown) = 'array' THEN ea.split_breakdown
        ELSE '[]'::jsonb
      END
    ) AS item
    WHERE ea.group_id = p_group_id
      AND (item->>'user_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

    UNION

    SELECT s.payer_id AS user_id
    FROM public.settlements s
    WHERE s.group_id = p_group_id
      AND s.status = 'CONFIRMED'

    UNION

    SELECT s.recipient_id AS user_id
    FROM public.settlements s
    WHERE s.group_id = p_group_id
      AND s.status = 'CONFIRMED'
  ),
  valid_participants AS (
    SELECT p.user_id
    FROM participants p
    JOIN public.users u ON u.id = p.user_id
  ),
  ledger_deltas AS (
    SELECT e.paid_by AS user_id, e.amount_cents::BIGINT AS delta_cents
    FROM public.expenses e
    WHERE e.group_id = p_group_id
      AND e.deleted_at IS NULL

    UNION ALL

    SELECT (item->>'user_id')::UUID AS user_id, -((item->>'share_cents')::BIGINT) AS delta_cents
    FROM public.expenses e
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(e.split_breakdown) = 'array' THEN e.split_breakdown
        ELSE '[]'::jsonb
      END
    ) AS item
    WHERE e.group_id = p_group_id
      AND e.deleted_at IS NULL
      AND (item->>'user_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

    UNION ALL

    SELECT ea.paid_by AS user_id, ea.delta_cents::BIGINT AS delta_cents
    FROM public.expense_adjustments ea
    WHERE ea.group_id = p_group_id

    UNION ALL

    SELECT (item->>'user_id')::UUID AS user_id, -((item->>'share_cents')::BIGINT) AS delta_cents
    FROM public.expense_adjustments ea
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(ea.split_breakdown) = 'array' THEN ea.split_breakdown
        ELSE '[]'::jsonb
      END
    ) AS item
    WHERE ea.group_id = p_group_id
      AND (item->>'user_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

    UNION ALL

    SELECT s.payer_id AS user_id, s.amount_cents::BIGINT AS delta_cents
    FROM public.settlements s
    WHERE s.group_id = p_group_id
      AND s.status = 'CONFIRMED'

    UNION ALL

    SELECT s.recipient_id AS user_id, -(s.amount_cents::BIGINT) AS delta_cents
    FROM public.settlements s
    WHERE s.group_id = p_group_id
      AND s.status = 'CONFIRMED'
  ),
  net_balances AS (
    SELECT
      ld.user_id,
      COALESCE(SUM(ld.delta_cents), 0)::BIGINT AS balance_cents
    FROM ledger_deltas ld
    GROUP BY ld.user_id
  ),
  unsettled_involvement AS (
    SELECT e.id AS expense_id, e.paid_by AS user_id
    FROM public.expenses e
    WHERE e.group_id = p_group_id
      AND e.deleted_at IS NULL
      AND e.is_locked = FALSE

    UNION

    SELECT e.id AS expense_id, (item->>'user_id')::UUID AS user_id
    FROM public.expenses e
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(e.split_breakdown) = 'array' THEN e.split_breakdown
        ELSE '[]'::jsonb
      END
    ) AS item
    WHERE e.group_id = p_group_id
      AND e.deleted_at IS NULL
      AND e.is_locked = FALSE
      AND (item->>'user_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  unsettled_counts AS (
    SELECT
      ui.user_id,
      COUNT(DISTINCT ui.expense_id)::INTEGER AS unsettled_expense_count
    FROM unsettled_involvement ui
    GROUP BY ui.user_id
  )
  INSERT INTO public.group_balances (
    group_id,
    user_id,
    currency,
    balance_cents,
    unsettled_expense_count,
    updated_at
  )
  SELECT
    p_group_id,
    vp.user_id,
    v_base_currency,
    COALESCE(nb.balance_cents, 0)::BIGINT,
    COALESCE(uc.unsettled_expense_count, 0)::INTEGER,
    NOW()
  FROM valid_participants vp
  LEFT JOIN net_balances nb ON nb.user_id = vp.user_id
  LEFT JOIN unsettled_counts uc ON uc.user_id = vp.user_id
  ON CONFLICT (group_id, user_id) DO UPDATE
  SET
    currency = EXCLUDED.currency,
    balance_cents = EXCLUDED.balance_cents,
    unsettled_expense_count = EXCLUDED.unsettled_expense_count,
    updated_at = EXCLUDED.updated_at;

  -- --------------------------------------------------------------------------
  -- 6b. Materialize public.group_debts via deterministic bipartite simplification
  -- --------------------------------------------------------------------------
  DELETE FROM public.group_debts
  WHERE group_id = p_group_id;

  FOR v_rec IN
    SELECT gb.user_id, (-gb.balance_cents)::BIGINT AS amount_cents
    FROM public.group_balances gb
    WHERE gb.group_id = p_group_id
      AND gb.balance_cents < 0
    ORDER BY (-gb.balance_cents) DESC, gb.user_id::TEXT ASC
  LOOP
    v_debtor_ids := array_append(v_debtor_ids, v_rec.user_id);
    v_debtor_amts := array_append(v_debtor_amts, v_rec.amount_cents);
  END LOOP;

  FOR v_rec IN
    SELECT gb.user_id, gb.balance_cents::BIGINT AS amount_cents
    FROM public.group_balances gb
    WHERE gb.group_id = p_group_id
      AND gb.balance_cents > 0
    ORDER BY gb.balance_cents DESC, gb.user_id::TEXT ASC
  LOOP
    v_creditor_ids := array_append(v_creditor_ids, v_rec.user_id);
    v_creditor_amts := array_append(v_creditor_amts, v_rec.amount_cents);
  END LOOP;

  -- Pass 1: exact-magnitude pairwise matching to minimize transfer count
  IF array_length(v_debtor_ids, 1) IS NOT NULL AND array_length(v_creditor_ids, 1) IS NOT NULL THEN
    FOR i IN 1..array_length(v_debtor_ids, 1) LOOP
      IF v_debtor_amts[i] <= 0 THEN
        CONTINUE;
      END IF;
      FOR j IN 1..array_length(v_creditor_ids, 1) LOOP
        IF v_creditor_amts[j] = v_debtor_amts[i] AND v_creditor_ids[j] <> v_debtor_ids[i] THEN
          v_transfer := v_debtor_amts[i];
          v_debtor_amts[i] := 0;
          v_creditor_amts[j] := 0;
          INSERT INTO public.group_debts (
            group_id,
            payer_id,
            recipient_id,
            amount_cents,
            currency,
            updated_at
          )
          VALUES (
            p_group_id,
            v_debtor_ids[i],
            v_creditor_ids[j],
            v_transfer,
            v_base_currency,
            NOW()
          );
          EXIT;
        END IF;
      END LOOP;
    END LOOP;
  END IF;

  -- Pass 2: greedy largest-debtor to largest-creditor matching
  LOOP
    v_best_d := NULL;
    v_best_d_amt := 0;
    IF array_length(v_debtor_ids, 1) IS NOT NULL THEN
      FOR i IN 1..array_length(v_debtor_ids, 1) LOOP
        IF v_debtor_amts[i] > v_best_d_amt
           OR (
             v_debtor_amts[i] = v_best_d_amt
             AND v_best_d_amt > 0
             AND v_debtor_ids[i]::TEXT < v_debtor_ids[v_best_d]::TEXT
           )
        THEN
          v_best_d := i;
          v_best_d_amt := v_debtor_amts[i];
        END IF;
      END LOOP;
    END IF;

    v_best_c := NULL;
    v_best_c_amt := 0;
    IF array_length(v_creditor_ids, 1) IS NOT NULL THEN
      FOR j IN 1..array_length(v_creditor_ids, 1) LOOP
        IF v_creditor_amts[j] > v_best_c_amt
           OR (
             v_creditor_amts[j] = v_best_c_amt
             AND v_best_c_amt > 0
             AND v_creditor_ids[j]::TEXT < v_creditor_ids[v_best_c]::TEXT
           )
        THEN
          v_best_c := j;
          v_best_c_amt := v_creditor_amts[j];
        END IF;
      END LOOP;
    END IF;

    EXIT WHEN v_best_d IS NULL OR v_best_c IS NULL OR v_best_d_amt <= 0 OR v_best_c_amt <= 0;

    v_transfer := LEAST(v_best_d_amt, v_best_c_amt);
    IF v_debtor_ids[v_best_d] <> v_creditor_ids[v_best_c] AND v_transfer > 0 THEN
      INSERT INTO public.group_debts (
        group_id,
        payer_id,
        recipient_id,
        amount_cents,
        currency,
        updated_at
      )
      VALUES (
        p_group_id,
        v_debtor_ids[v_best_d],
        v_creditor_ids[v_best_c],
        v_transfer,
        v_base_currency,
        NOW()
      );
    END IF;

    v_debtor_amts[v_best_d] := v_debtor_amts[v_best_d] - v_transfer;
    v_creditor_amts[v_best_c] := v_creditor_amts[v_best_c] - v_transfer;
  END LOOP;

  -- --------------------------------------------------------------------------
  -- 6c. Materialize public.group_cycle_summaries linked to public.billing_cycles
  -- --------------------------------------------------------------------------
  DELETE FROM public.group_cycle_summaries
  WHERE group_id = p_group_id;

  FOR v_cycle_rec IN
    SELECT DISTINCT cycle_slug
    FROM (
      SELECT public.compute_cycle_slug((bc.period_start::TIMESTAMP AT TIME ZONE 'UTC'), v_cycle_reset_day) AS cycle_slug
      FROM public.billing_cycles bc
      WHERE bc.group_id = p_group_id

      UNION

      SELECT public.compute_cycle_slug(e.expense_date, v_cycle_reset_day) AS cycle_slug
      FROM public.expenses e
      WHERE e.group_id = p_group_id
        AND e.deleted_at IS NULL

      UNION

      SELECT public.compute_cycle_slug(ea.adjusted_at, v_cycle_reset_day) AS cycle_slug
      FROM public.expense_adjustments ea
      WHERE ea.group_id = p_group_id

      UNION

      SELECT public.compute_cycle_slug(s.settled_at, v_cycle_reset_day) AS cycle_slug
      FROM public.settlements s
      WHERE s.group_id = p_group_id
        AND s.status = 'CONFIRMED'
    ) all_cycles
    WHERE cycle_slug IS NOT NULL
    ORDER BY cycle_slug ASC
  LOOP
    SELECT r.period_start, r.period_end
    INTO v_period_start, v_period_end
    FROM public.compute_cycle_date_range(v_cycle_rec.cycle_slug, v_cycle_reset_day) r;

    INSERT INTO public.billing_cycles (
      group_id,
      period_start,
      period_end,
      status
    )
    VALUES (
      p_group_id,
      v_period_start,
      v_period_end,
      'OPEN'
    )
    ON CONFLICT (group_id, period_start, period_end) DO NOTHING;

    SELECT bc.id
    INTO v_billing_cycle_id
    FROM public.billing_cycles bc
    WHERE bc.group_id = p_group_id
      AND bc.period_start = v_period_start
      AND bc.period_end = v_period_end
    LIMIT 1;

    WITH cycle_events AS (
      SELECT
        e.category,
        e.paid_by,
        e.amount_cents::BIGINT AS amount_cents,
        e.split_breakdown
      FROM public.expenses e
      WHERE e.group_id = p_group_id
        AND e.deleted_at IS NULL
        AND e.expense_date >= (v_period_start::TIMESTAMP AT TIME ZONE 'UTC')
        AND e.expense_date < ((v_period_end + 1)::TIMESTAMP AT TIME ZONE 'UTC')

      UNION ALL

      SELECT
        target_e.category,
        ea.paid_by,
        ea.delta_cents::BIGINT AS amount_cents,
        ea.split_breakdown
      FROM public.expense_adjustments ea
      JOIN public.expenses target_e ON target_e.id = ea.expense_id
      WHERE ea.group_id = p_group_id
        AND ea.adjusted_at >= (v_period_start::TIMESTAMP AT TIME ZONE 'UTC')
        AND ea.adjusted_at < ((v_period_end + 1)::TIMESTAMP AT TIME ZONE 'UTC')
    ),
    totals AS (
      SELECT
        COALESCE(SUM(ce.amount_cents), 0)::BIGINT AS total_expenses_cents,
        COUNT(*)::INTEGER AS transaction_count
      FROM cycle_events ce
    ),
    grouped_categories AS (
      SELECT
        ce.category,
        COALESCE(SUM(ce.amount_cents), 0)::BIGINT AS amount_cents,
        COUNT(*)::INTEGER AS transaction_count
      FROM cycle_events ce
      GROUP BY ce.category
    ),
    category_json AS (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'category', gc.category,
            'amount_cents', gc.amount_cents,
            'transaction_count', gc.transaction_count
          )
          ORDER BY gc.amount_cents DESC, gc.category ASC
        ),
        '[]'::jsonb
      ) AS category_totals
      FROM grouped_categories gc
    ),
    member_flows AS (
      SELECT
        ce.paid_by AS user_id,
        ce.amount_cents::BIGINT AS paid_cents,
        0::BIGINT AS share_cents
      FROM cycle_events ce

      UNION ALL

      SELECT
        (item->>'user_id')::UUID AS user_id,
        0::BIGINT AS paid_cents,
        (item->>'share_cents')::BIGINT AS share_cents
      FROM cycle_events ce
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(ce.split_breakdown) = 'array' THEN ce.split_breakdown
          ELSE '[]'::jsonb
        END
      ) AS item
      WHERE (item->>'user_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    ),
    grouped_members AS (
      SELECT
        mf.user_id,
        COALESCE(SUM(mf.paid_cents), 0)::BIGINT AS paid_cents,
        COALESCE(SUM(mf.share_cents), 0)::BIGINT AS share_cents
      FROM member_flows mf
      GROUP BY mf.user_id
    ),
    member_json AS (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'user_id', gm.user_id,
            'paid_cents', gm.paid_cents,
            'share_cents', gm.share_cents
          )
          ORDER BY gm.user_id::TEXT ASC
        ),
        '[]'::jsonb
      ) AS member_totals
      FROM grouped_members gm
    )
    SELECT
      t.total_expenses_cents,
      t.transaction_count,
      cj.category_totals,
      mj.member_totals
    INTO
      v_total_expenses_cents,
      v_transaction_count,
      v_category_totals,
      v_member_totals
    FROM totals t
    CROSS JOIN category_json cj
    CROSS JOIN member_json mj;

    SELECT COALESCE(SUM(s.amount_cents), 0)::BIGINT
    INTO v_total_settled_cents
    FROM public.settlements s
    WHERE s.group_id = p_group_id
      AND s.status = 'CONFIRMED'
      AND s.settled_at >= (v_period_start::TIMESTAMP AT TIME ZONE 'UTC')
      AND s.settled_at < ((v_period_end + 1)::TIMESTAMP AT TIME ZONE 'UTC');

    INSERT INTO public.group_cycle_summaries (
      group_id,
      billing_cycle_id,
      cycle_slug,
      currency,
      total_expenses_cents,
      total_settled_cents,
      transaction_count,
      category_totals,
      member_totals,
      updated_at
    )
    VALUES (
      p_group_id,
      v_billing_cycle_id,
      v_cycle_rec.cycle_slug,
      v_base_currency,
      v_total_expenses_cents,
      v_total_settled_cents,
      v_transaction_count,
      v_category_totals,
      v_member_totals,
      NOW()
    )
    ON CONFLICT (group_id, cycle_slug) DO UPDATE
    SET
      billing_cycle_id = EXCLUDED.billing_cycle_id,
      currency = EXCLUDED.currency,
      total_expenses_cents = EXCLUDED.total_expenses_cents,
      total_settled_cents = EXCLUDED.total_settled_cents,
      transaction_count = EXCLUDED.transaction_count,
      category_totals = EXCLUDED.category_totals,
      member_totals = EXCLUDED.member_totals,
      updated_at = EXCLUDED.updated_at;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.recompute_group_read_models(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recompute_group_read_models(UUID) TO service_role;

-- ============================================================================
-- 7. Execute deterministic historical backfill & verify Domain Invariant #10
-- ============================================================================

DO $$
DECLARE
  v_group_id UUID;
  v_bad_group_id UUID;
  v_bad_sum BIGINT;
  v_mismatch_count BIGINT;
BEGIN
  FOR v_group_id IN
    SELECT g.id
    FROM public.groups g
    ORDER BY g.created_at ASC, g.id ASC
  LOOP
    PERFORM public.recompute_group_read_models(v_group_id);
  END LOOP;

  -- Backfill lean public.expense_reports for all active (non-deleted) expenses
  INSERT INTO public.expense_reports (
    expense_id,
    group_id,
    cycle_slug,
    expense_date,
    description,
    category,
    paid_by,
    amount_cents,
    currency,
    split_method,
    is_locked,
    synced_at
  )
  SELECT
    e.id,
    e.group_id,
    public.compute_cycle_slug(e.expense_date, COALESCE(g.cycle_reset_day, 1)),
    e.expense_date,
    e.description,
    e.category,
    e.paid_by,
    e.amount_cents,
    g.base_currency,
    e.split_method,
    e.is_locked,
    NOW()
  FROM public.expenses e
  JOIN public.groups g ON g.id = e.group_id
  WHERE e.deleted_at IS NULL
  ON CONFLICT (expense_id) DO UPDATE
  SET
    group_id = EXCLUDED.group_id,
    cycle_slug = EXCLUDED.cycle_slug,
    expense_date = EXCLUDED.expense_date,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    paid_by = EXCLUDED.paid_by,
    amount_cents = EXCLUDED.amount_cents,
    currency = EXCLUDED.currency,
    split_method = EXCLUDED.split_method,
    is_locked = EXCLUDED.is_locked,
    synced_at = EXCLUDED.synced_at;

  -- Domain Invariant #10 check 1: SUM(group_balances.balance_cents) == 0 per group
  SELECT gb.group_id, SUM(gb.balance_cents)::BIGINT
  INTO v_bad_group_id, v_bad_sum
  FROM public.group_balances gb
  GROUP BY gb.group_id
  HAVING SUM(gb.balance_cents) <> 0
  LIMIT 1;

  IF v_bad_group_id IS NOT NULL THEN
    RAISE EXCEPTION 'Backfill conservation violation: group % has non-zero balance sum %',
      v_bad_group_id, v_bad_sum;
  END IF;

  -- Domain Invariant #10 check 2: net flow of group_debts equals group_balances per member
  WITH debt_flows AS (
    SELECT
      gd.group_id,
      gd.recipient_id AS user_id,
      gd.amount_cents::BIGINT AS flow_cents
    FROM public.group_debts gd

    UNION ALL

    SELECT
      gd.group_id,
      gd.payer_id AS user_id,
      -(gd.amount_cents::BIGINT) AS flow_cents
    FROM public.group_debts gd
  ),
  net_debt_flows AS (
    SELECT
      df.group_id,
      df.user_id,
      COALESCE(SUM(df.flow_cents), 0)::BIGINT AS net_flow_cents
    FROM debt_flows df
    GROUP BY df.group_id, df.user_id
  )
  SELECT COUNT(*)
  INTO v_mismatch_count
  FROM public.group_balances gb
  FULL OUTER JOIN net_debt_flows ndf
    ON ndf.group_id = gb.group_id
   AND ndf.user_id = gb.user_id
  WHERE COALESCE(gb.balance_cents, 0) <> COALESCE(ndf.net_flow_cents, 0);

  IF v_mismatch_count > 0 THEN
    RAISE EXCEPTION 'Backfill conservation violation: % member(s) have group_debts net flow != group_balances',
      v_mismatch_count;
  END IF;
END;
$$;

-- ============================================================================
-- 8. Idempotently add read-model tables to supabase_realtime publication
-- ============================================================================

DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'group_balances',
    'group_debts',
    'group_cycle_summaries'
  ];
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_publication
    WHERE pubname = 'supabase_realtime'
  ) THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END;
$$;
