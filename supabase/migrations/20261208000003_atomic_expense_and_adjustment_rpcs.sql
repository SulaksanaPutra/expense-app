-- LedgerSplit Atomic Expense, Adjustment & Write-Time Read-Model RPCs (Issue #204 / ADR-0011 Rules #19 & #22)
-- Defines four SECURITY DEFINER atomic Postgres RPCs under group-level FOR UPDATE locking:
--   1. public.create_expense_atomic(...)
--   2. public.update_expense_atomic(...)
--   3. public.delete_expense_atomic(...)
--   4. public.create_expense_adjustment_atomic(...)
-- Every RPC enforces caller identity, group/member/policy authorization, deterministic SQLSTATE codes,
-- synchronous public.recompute_group_read_models(p_group_id), and lean public.report_outbox deltas.

-- ============================================================================
-- 1. public.create_expense_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_expense_atomic(
  p_group_id UUID,
  p_actor_id UUID,
  p_paid_by UUID,
  p_description TEXT,
  p_category TEXT,
  p_expense_date TIMESTAMPTZ,
  p_amount_cents BIGINT,
  p_currency VARCHAR(3),
  p_split_method TEXT,
  p_split_breakdown JSONB,
  p_receipt_url TEXT DEFAULT NULL
)
RETURNS public.expenses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_actor_id UUID;
  v_group_id UUID;
  v_group_status TEXT;
  v_base_currency VARCHAR(3);
  v_cycle_reset_day INTEGER;
  v_allow_any_member_add_expense BOOLEAN := TRUE;
  v_require_receipt_over_100 BOOLEAN := FALSE;
  v_actor_role TEXT;
  v_paid_by UUID;
  v_description TEXT;
  v_category TEXT;
  v_expense_date TIMESTAMPTZ;
  v_currency VARCHAR(3);
  v_receipt_url TEXT;
  v_elem JSONB;
  v_participant_id UUID;
  v_seen_user_ids UUID[] := ARRAY[]::UUID[];
  v_share_num NUMERIC;
  v_split_sum NUMERIC := 0;
  v_expense public.expenses%ROWTYPE;
BEGIN
  -- 1. Resolve caller identity and reject spoofing
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND p_actor_id IS NOT NULL AND p_actor_id <> v_auth_uid THEN
    RAISE EXCEPTION 'Caller identity mismatch: authenticated user does not match p_actor_id'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(current_setting('request.jwt.claim.role', true), '') = 'authenticated' AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  v_actor_id := COALESCE(v_auth_uid, p_actor_id);
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Lock group row first to serialize all ledger writes for this group
  SELECT
    g.id,
    g.status,
    g.base_currency,
    COALESCE(g.cycle_reset_day, 1)
  INTO
    v_group_id,
    v_group_status,
    v_base_currency,
    v_cycle_reset_day
  FROM public.groups g
  WHERE g.id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group % not found', p_group_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_group_status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'Archived groups are read-only'
      USING ERRCODE = 'P0001';
  END IF;

  -- 3. Load group policies
  SELECT
    gs.allow_any_member_add_expense,
    gs.require_receipt_over_100
  INTO
    v_allow_any_member_add_expense,
    v_require_receipt_over_100
  FROM public.group_settings gs
  WHERE gs.group_id = p_group_id;

  v_allow_any_member_add_expense := COALESCE(v_allow_any_member_add_expense, TRUE);
  v_require_receipt_over_100 := COALESCE(v_require_receipt_over_100, FALSE);

  -- 4. Verify actor is an ACTIVE group member and enforce policy gate
  SELECT gm.role
  INTO v_actor_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.user_id = v_actor_id
    AND gm.status = 'ACTIVE';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Actor % is not an active member of group %', v_actor_id, p_group_id
      USING ERRCODE = '42501';
  END IF;

  IF NOT v_allow_any_member_add_expense AND v_actor_role <> 'ADMIN' THEN
    RAISE EXCEPTION 'Only group admins can add expenses in this group'
      USING ERRCODE = '42501';
  END IF;

  -- 5. Validate domain invariants
  v_description := NULLIF(btrim(COALESCE(p_description, '')), '');
  IF v_description IS NULL THEN
    RAISE EXCEPTION 'Expense description is required'
      USING ERRCODE = 'P0001';
  END IF;

  v_category := NULLIF(btrim(COALESCE(p_category, '')), '');
  IF v_category IS NULL THEN
    RAISE EXCEPTION 'Expense category is required'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'Expense amount_cents must be strictly positive'
      USING ERRCODE = 'P0001';
  END IF;

  v_currency := COALESCE(NULLIF(btrim(COALESCE(p_currency, '')), ''), v_base_currency);
  IF v_currency <> v_base_currency THEN
    RAISE EXCEPTION 'Expense currency (%) must match group base_currency (%)', v_currency, v_base_currency
      USING ERRCODE = 'P0001';
  END IF;

  v_receipt_url := NULLIF(btrim(COALESCE(p_receipt_url, '')), '');
  IF v_require_receipt_over_100 AND p_amount_cents > 10000 AND v_receipt_url IS NULL THEN
    RAISE EXCEPTION 'Receipt attachment is required for expenses over $100 in this group'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_split_method IS NULL OR p_split_method NOT IN ('EQUAL', 'PERCENTAGE', 'EXACT', 'SHARES') THEN
    RAISE EXCEPTION 'Unsupported split_method: %', COALESCE(p_split_method, '<null>')
      USING ERRCODE = 'P0001';
  END IF;

  v_paid_by := COALESCE(p_paid_by, v_actor_id);
  IF NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id = v_paid_by
      AND gm.status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Payer % must be an active member of group %', v_paid_by, p_group_id
      USING ERRCODE = 'P0001';
  END IF;

  IF p_split_breakdown IS NULL
     OR jsonb_typeof(p_split_breakdown) <> 'array'
     OR jsonb_array_length(p_split_breakdown) = 0
  THEN
    RAISE EXCEPTION 'Expense split_breakdown must be a non-empty JSON array'
      USING ERRCODE = 'P0001';
  END IF;

  FOR v_elem IN
    SELECT value FROM jsonb_array_elements(p_split_breakdown)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object'
       OR jsonb_typeof(v_elem->'user_id') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_elem->'share_cents') IS DISTINCT FROM 'number'
       OR COALESCE(v_elem->>'user_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR COALESCE(v_elem->>'share_cents', '') !~ '^-?[0-9]+$'
    THEN
      RAISE EXCEPTION 'Invalid split_breakdown entry: UUID user_id and integer share_cents are required'
        USING ERRCODE = 'P0001';
    END IF;

    v_participant_id := (v_elem->>'user_id')::UUID;
    IF v_participant_id = ANY(v_seen_user_ids) THEN
      RAISE EXCEPTION 'Duplicate split_breakdown participant: %', v_participant_id
        USING ERRCODE = 'P0001';
    END IF;
    v_seen_user_ids := array_append(v_seen_user_ids, v_participant_id);

    v_share_num := (v_elem->>'share_cents')::NUMERIC;
    IF v_share_num < -9223372036854775808 OR v_share_num > 9223372036854775807 THEN
      RAISE EXCEPTION 'Expense split share_cents (%) is out of BIGINT range', v_share_num
        USING ERRCODE = 'P0001';
    END IF;

    IF v_share_num < 0 THEN
      RAISE EXCEPTION 'Expense split share_cents must be non-negative'
        USING ERRCODE = 'P0001';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.group_members gm
      WHERE gm.group_id = p_group_id
        AND gm.user_id = v_participant_id
        AND gm.status = 'ACTIVE'
    ) THEN
      RAISE EXCEPTION 'Split participant % must be an active member of group %',
        v_participant_id, p_group_id
        USING ERRCODE = 'P0001';
    END IF;

    v_split_sum := v_split_sum + v_share_num;
  END LOOP;

  IF v_split_sum <> p_amount_cents THEN
    RAISE EXCEPTION 'Expense split_breakdown sum (%) must equal amount_cents (%)',
      v_split_sum, p_amount_cents
      USING ERRCODE = 'P0001';
  END IF;

  v_expense_date := COALESCE(p_expense_date, NOW());
  IF EXISTS (
    SELECT 1
    FROM public.billing_cycles bc
    WHERE bc.group_id = p_group_id
      AND bc.status = 'CLOSED'
      AND (v_expense_date AT TIME ZONE 'UTC')::DATE BETWEEN bc.period_start AND bc.period_end
  ) THEN
    RAISE EXCEPTION 'Cannot create expense in a closed billing cycle'
      USING ERRCODE = 'P0001';
  END IF;

  -- 6. Insert expense
  INSERT INTO public.expenses (
    group_id,
    created_by,
    paid_by,
    description,
    category,
    expense_date,
    amount_cents,
    currency,
    split_method,
    split_breakdown,
    receipt_url,
    is_locked
  )
  VALUES (
    p_group_id,
    v_actor_id,
    v_paid_by,
    v_description,
    v_category,
    v_expense_date,
    p_amount_cents,
    v_currency,
    p_split_method,
    p_split_breakdown,
    v_receipt_url,
    FALSE
  )
  RETURNING *
  INTO v_expense;

  -- 7. Synchronously recompute group read models under FOR UPDATE lock
  PERFORM public.recompute_group_read_models(p_group_id);

  -- 8. Enqueue lean export delta into report_outbox
  INSERT INTO public.report_outbox (
    event_type,
    payload,
    status
  )
  VALUES (
    'EXPENSE_CREATED',
    jsonb_build_object(
      'expense_id', v_expense.id,
      'group_id', v_expense.group_id,
      'cycle_slug', public.compute_cycle_slug(v_expense.expense_date, v_cycle_reset_day),
      'expense_date', v_expense.expense_date,
      'description', v_expense.description,
      'category', v_expense.category,
      'paid_by', v_expense.paid_by,
      'amount_cents', v_expense.amount_cents,
      'currency', v_expense.currency,
      'split_method', v_expense.split_method,
      'is_locked', v_expense.is_locked
    ),
    'PENDING'
  );

  RETURN v_expense;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_expense_atomic(UUID, UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, BIGINT, VARCHAR(3), TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_expense_atomic(
  UUID, UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, BIGINT, VARCHAR, TEXT, JSONB, TEXT
) TO authenticated, service_role;

-- ============================================================================
-- 2. public.update_expense_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_expense_atomic(
  p_group_id UUID,
  p_expense_id UUID,
  p_actor_id UUID,
  p_paid_by UUID DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_expense_date TIMESTAMPTZ DEFAULT NULL,
  p_amount_cents BIGINT DEFAULT NULL,
  p_currency VARCHAR(3) DEFAULT NULL,
  p_split_method TEXT DEFAULT NULL,
  p_split_breakdown JSONB DEFAULT NULL,
  p_receipt_url TEXT DEFAULT NULL,
  p_clear_receipt_url BOOLEAN DEFAULT FALSE
)
RETURNS public.expenses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_actor_id UUID;
  v_group_id UUID;
  v_group_status TEXT;
  v_base_currency VARCHAR(3);
  v_cycle_reset_day INTEGER;
  v_require_receipt_over_100 BOOLEAN := FALSE;
  v_actor_role TEXT;
  v_existing public.expenses%ROWTYPE;
  v_updated public.expenses%ROWTYPE;
  v_paid_by UUID;
  v_description TEXT;
  v_category TEXT;
  v_expense_date TIMESTAMPTZ;
  v_amount_cents BIGINT;
  v_currency VARCHAR(3);
  v_split_method TEXT;
  v_split_breakdown JSONB;
  v_receipt_url TEXT;
  v_elem JSONB;
  v_participant_id UUID;
  v_seen_user_ids UUID[] := ARRAY[]::UUID[];
  v_share_num NUMERIC;
  v_split_sum NUMERIC := 0;
BEGIN
  -- 1. Resolve caller identity and reject spoofing
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND p_actor_id IS NOT NULL AND p_actor_id <> v_auth_uid THEN
    RAISE EXCEPTION 'Caller identity mismatch: authenticated user does not match p_actor_id'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(current_setting('request.jwt.claim.role', true), '') = 'authenticated' AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  v_actor_id := COALESCE(v_auth_uid, p_actor_id);
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Lock group row first to serialize all ledger writes for this group
  SELECT
    g.id,
    g.status,
    g.base_currency,
    COALESCE(g.cycle_reset_day, 1)
  INTO
    v_group_id,
    v_group_status,
    v_base_currency,
    v_cycle_reset_day
  FROM public.groups g
  WHERE g.id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group % not found', p_group_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_group_status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'Archived groups are read-only'
      USING ERRCODE = 'P0001';
  END IF;

  -- 3. Load group policies
  SELECT gs.require_receipt_over_100
  INTO v_require_receipt_over_100
  FROM public.group_settings gs
  WHERE gs.group_id = p_group_id;

  v_require_receipt_over_100 := COALESCE(v_require_receipt_over_100, FALSE);

  -- 4. Verify actor is an ACTIVE group member
  SELECT gm.role
  INTO v_actor_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.user_id = v_actor_id
    AND gm.status = 'ACTIVE';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Actor % is not an active member of group %', v_actor_id, p_group_id
      USING ERRCODE = '42501';
  END IF;

  -- 5. Lock target expense row and verify mutable state
  SELECT e.*
  INTO v_existing
  FROM public.expenses e
  WHERE e.id = p_expense_id
    AND e.group_id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense % not found in group %', p_expense_id, p_group_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_existing.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Expense % is already deleted and cannot be modified', p_expense_id
      USING ERRCODE = 'P0001';
  END IF;

  IF v_existing.is_locked THEN
    RAISE EXCEPTION 'Locked expenses are immutable and cannot be modified'
      USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.billing_cycles bc
    WHERE bc.group_id = p_group_id
      AND bc.status = 'CLOSED'
      AND (v_existing.expense_date AT TIME ZONE 'UTC')::DATE BETWEEN bc.period_start AND bc.period_end
  ) THEN
    RAISE EXCEPTION 'Expenses in a closed billing cycle cannot be modified'
      USING ERRCODE = 'P0001';
  END IF;

  -- 6. Enforce edit authorization (creator or ADMIN)
  IF v_existing.created_by <> v_actor_id AND v_actor_role <> 'ADMIN' THEN
    RAISE EXCEPTION 'Only the expense creator or a group admin can edit this expense'
      USING ERRCODE = '42501';
  END IF;

  -- 7. Merge fields and validate domain invariants
  v_paid_by := COALESCE(p_paid_by, v_existing.paid_by);
  IF p_paid_by IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id = v_paid_by
      AND gm.status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Payer % must be an active member of group %', v_paid_by, p_group_id
      USING ERRCODE = 'P0001';
  END IF;

  v_description := CASE
    WHEN p_description IS NOT NULL THEN NULLIF(btrim(p_description), '')
    ELSE v_existing.description
  END;
  IF v_description IS NULL THEN
    RAISE EXCEPTION 'Expense description is required'
      USING ERRCODE = 'P0001';
  END IF;

  v_category := CASE
    WHEN p_category IS NOT NULL THEN NULLIF(btrim(p_category), '')
    ELSE v_existing.category
  END;
  IF v_category IS NULL THEN
    RAISE EXCEPTION 'Expense category is required'
      USING ERRCODE = 'P0001';
  END IF;

  v_expense_date := COALESCE(p_expense_date, v_existing.expense_date);
  IF EXISTS (
    SELECT 1
    FROM public.billing_cycles bc
    WHERE bc.group_id = p_group_id
      AND bc.status = 'CLOSED'
      AND (v_expense_date AT TIME ZONE 'UTC')::DATE BETWEEN bc.period_start AND bc.period_end
  ) THEN
    RAISE EXCEPTION 'Cannot move expense into a closed billing cycle'
      USING ERRCODE = 'P0001';
  END IF;

  v_amount_cents := COALESCE(p_amount_cents, v_existing.amount_cents);
  IF v_amount_cents IS NULL OR v_amount_cents <= 0 THEN
    RAISE EXCEPTION 'Expense amount_cents must be strictly positive'
      USING ERRCODE = 'P0001';
  END IF;

  v_currency := COALESCE(NULLIF(btrim(COALESCE(p_currency, '')), ''), v_existing.currency);
  IF v_currency <> v_base_currency THEN
    RAISE EXCEPTION 'Expense currency (%) must match group base_currency (%)', v_currency, v_base_currency
      USING ERRCODE = 'P0001';
  END IF;

  v_split_method := COALESCE(p_split_method, v_existing.split_method);
  IF v_split_method IS NULL OR v_split_method NOT IN ('EQUAL', 'PERCENTAGE', 'EXACT', 'SHARES') THEN
    RAISE EXCEPTION 'Unsupported split_method: %', COALESCE(v_split_method, '<null>')
      USING ERRCODE = 'P0001';
  END IF;

  v_receipt_url := CASE
    WHEN p_clear_receipt_url THEN NULL
    WHEN p_receipt_url IS NOT NULL THEN NULLIF(btrim(p_receipt_url), '')
    ELSE v_existing.receipt_url
  END;

  IF v_require_receipt_over_100 AND v_amount_cents > 10000 AND v_receipt_url IS NULL THEN
    RAISE EXCEPTION 'Receipt attachment is required for expenses over $100 in this group'
      USING ERRCODE = 'P0001';
  END IF;

  v_split_breakdown := COALESCE(p_split_breakdown, v_existing.split_breakdown);
  IF v_split_breakdown IS NULL
     OR jsonb_typeof(v_split_breakdown) <> 'array'
     OR jsonb_array_length(v_split_breakdown) = 0
  THEN
    RAISE EXCEPTION 'Expense split_breakdown must be a non-empty JSON array'
      USING ERRCODE = 'P0001';
  END IF;

  FOR v_elem IN
    SELECT value FROM jsonb_array_elements(v_split_breakdown)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object'
       OR jsonb_typeof(v_elem->'user_id') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_elem->'share_cents') IS DISTINCT FROM 'number'
       OR COALESCE(v_elem->>'user_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR COALESCE(v_elem->>'share_cents', '') !~ '^-?[0-9]+$'
    THEN
      RAISE EXCEPTION 'Invalid split_breakdown entry: UUID user_id and integer share_cents are required'
        USING ERRCODE = 'P0001';
    END IF;

    v_participant_id := (v_elem->>'user_id')::UUID;
    IF v_participant_id = ANY(v_seen_user_ids) THEN
      RAISE EXCEPTION 'Duplicate split_breakdown participant: %', v_participant_id
        USING ERRCODE = 'P0001';
    END IF;
    v_seen_user_ids := array_append(v_seen_user_ids, v_participant_id);

    v_share_num := (v_elem->>'share_cents')::NUMERIC;
    IF v_share_num < -9223372036854775808 OR v_share_num > 9223372036854775807 THEN
      RAISE EXCEPTION 'Expense split share_cents (%) is out of BIGINT range', v_share_num
        USING ERRCODE = 'P0001';
    END IF;

    IF v_share_num < 0 THEN
      RAISE EXCEPTION 'Expense split share_cents must be non-negative'
        USING ERRCODE = 'P0001';
    END IF;

    IF p_split_breakdown IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.group_members gm
      WHERE gm.group_id = p_group_id
        AND gm.user_id = v_participant_id
        AND gm.status = 'ACTIVE'
    ) THEN
      RAISE EXCEPTION 'Split participant % must be an active member of group %',
        v_participant_id, p_group_id
        USING ERRCODE = 'P0001';
    END IF;

    v_split_sum := v_split_sum + v_share_num;
  END LOOP;

  IF v_split_sum <> v_amount_cents THEN
    RAISE EXCEPTION 'Expense split_breakdown sum (%) must equal amount_cents (%)',
      v_split_sum, v_amount_cents
      USING ERRCODE = 'P0001';
  END IF;

  -- 8. Update expense row
  UPDATE public.expenses
  SET
    paid_by = v_paid_by,
    description = v_description,
    category = v_category,
    expense_date = v_expense_date,
    amount_cents = v_amount_cents,
    currency = v_currency,
    split_method = v_split_method,
    split_breakdown = v_split_breakdown,
    receipt_url = v_receipt_url,
    updated_at = NOW()
  WHERE id = p_expense_id
    AND group_id = p_group_id
  RETURNING *
  INTO v_updated;

  -- 9. Atomically rotate expense_revisions.is_latest and insert new snapshot
  UPDATE public.expense_revisions
  SET is_latest = FALSE
  WHERE expense_id = p_expense_id
    AND is_latest = TRUE;

  INSERT INTO public.expense_revisions (
    expense_id,
    updated_by,
    old_snapshot,
    new_snapshot,
    is_latest
  )
  VALUES (
    p_expense_id,
    v_actor_id,
    jsonb_build_object(
      'id', v_existing.id,
      'group_id', v_existing.group_id,
      'created_by', v_existing.created_by,
      'paid_by', v_existing.paid_by,
      'description', v_existing.description,
      'category', v_existing.category,
      'expense_date', v_existing.expense_date,
      'amount_cents', v_existing.amount_cents,
      'currency', v_existing.currency,
      'split_method', v_existing.split_method,
      'split_breakdown', v_existing.split_breakdown,
      'receipt_url', v_existing.receipt_url,
      'is_locked', v_existing.is_locked
    ),
    jsonb_build_object(
      'id', v_updated.id,
      'group_id', v_updated.group_id,
      'created_by', v_updated.created_by,
      'paid_by', v_updated.paid_by,
      'description', v_updated.description,
      'category', v_updated.category,
      'expense_date', v_updated.expense_date,
      'amount_cents', v_updated.amount_cents,
      'currency', v_updated.currency,
      'split_method', v_updated.split_method,
      'split_breakdown', v_updated.split_breakdown,
      'receipt_url', v_updated.receipt_url,
      'is_locked', v_updated.is_locked
    ),
    TRUE
  );

  -- 10. Synchronously recompute group read models under FOR UPDATE lock
  PERFORM public.recompute_group_read_models(p_group_id);

  -- 11. Enqueue lean export delta into report_outbox
  INSERT INTO public.report_outbox (
    event_type,
    payload,
    status
  )
  VALUES (
    'EXPENSE_UPDATED',
    jsonb_build_object(
      'expense_id', v_updated.id,
      'group_id', v_updated.group_id,
      'cycle_slug', public.compute_cycle_slug(v_updated.expense_date, v_cycle_reset_day),
      'expense_date', v_updated.expense_date,
      'description', v_updated.description,
      'category', v_updated.category,
      'paid_by', v_updated.paid_by,
      'amount_cents', v_updated.amount_cents,
      'currency', v_updated.currency,
      'split_method', v_updated.split_method,
      'is_locked', v_updated.is_locked
    ),
    'PENDING'
  );

  RETURN v_updated;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_expense_atomic(UUID, UUID, UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, BIGINT, VARCHAR(3), TEXT, JSONB, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_expense_atomic(
  UUID, UUID, UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, BIGINT, VARCHAR, TEXT, JSONB, TEXT, BOOLEAN
) TO authenticated, service_role;

-- ============================================================================
-- 3. public.delete_expense_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.delete_expense_atomic(
  p_group_id UUID,
  p_expense_id UUID,
  p_actor_id UUID DEFAULT NULL
)
RETURNS public.expenses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_actor_id UUID;
  v_group_id UUID;
  v_group_status TEXT;
  v_base_currency VARCHAR(3);
  v_cycle_reset_day INTEGER;
  v_actor_role TEXT;
  v_existing public.expenses%ROWTYPE;
  v_deleted public.expenses%ROWTYPE;
BEGIN
  -- 1. Resolve caller identity and reject spoofing
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND p_actor_id IS NOT NULL AND p_actor_id <> v_auth_uid THEN
    RAISE EXCEPTION 'Caller identity mismatch: authenticated user does not match p_actor_id'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(current_setting('request.jwt.claim.role', true), '') = 'authenticated' AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  v_actor_id := COALESCE(v_auth_uid, p_actor_id);
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Lock group row first to serialize all ledger writes for this group
  SELECT
    g.id,
    g.status,
    g.base_currency,
    COALESCE(g.cycle_reset_day, 1)
  INTO
    v_group_id,
    v_group_status,
    v_base_currency,
    v_cycle_reset_day
  FROM public.groups g
  WHERE g.id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group % not found', p_group_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_group_status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'Archived groups are read-only'
      USING ERRCODE = 'P0001';
  END IF;

  -- 3. Verify actor is an ACTIVE group member
  SELECT gm.role
  INTO v_actor_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.user_id = v_actor_id
    AND gm.status = 'ACTIVE';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Actor % is not an active member of group %', v_actor_id, p_group_id
      USING ERRCODE = '42501';
  END IF;

  -- 4. Lock target expense row and verify deletable state
  SELECT e.*
  INTO v_existing
  FROM public.expenses e
  WHERE e.id = p_expense_id
    AND e.group_id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense % not found in group %', p_expense_id, p_group_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_existing.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Expense % is already deleted', p_expense_id
      USING ERRCODE = 'P0001';
  END IF;

  IF v_existing.is_locked THEN
    RAISE EXCEPTION 'Locked expenses are immutable and cannot be deleted'
      USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.billing_cycles bc
    WHERE bc.group_id = p_group_id
      AND bc.status = 'CLOSED'
      AND (v_existing.expense_date AT TIME ZONE 'UTC')::DATE BETWEEN bc.period_start AND bc.period_end
  ) THEN
    RAISE EXCEPTION 'Expenses in a closed billing cycle cannot be deleted'
      USING ERRCODE = 'P0001';
  END IF;

  -- 5. Enforce delete authorization (creator or ADMIN)
  IF v_existing.created_by <> v_actor_id AND v_actor_role <> 'ADMIN' THEN
    RAISE EXCEPTION 'Only the expense creator or a group admin can delete this expense'
      USING ERRCODE = '42501';
  END IF;

  -- 6. Soft-delete expense
  UPDATE public.expenses
  SET
    deleted_at = NOW(),
    updated_at = NOW()
  WHERE id = p_expense_id
    AND group_id = p_group_id
  RETURNING *
  INTO v_deleted;

  -- 7. Synchronously recompute group read models under FOR UPDATE lock
  PERFORM public.recompute_group_read_models(p_group_id);

  -- 8. Enqueue lean export delta into report_outbox
  INSERT INTO public.report_outbox (
    event_type,
    payload,
    status
  )
  VALUES (
    'EXPENSE_DELETED',
    jsonb_build_object(
      'expense_id', v_deleted.id,
      'group_id', v_deleted.group_id,
      'cycle_slug', public.compute_cycle_slug(v_deleted.expense_date, v_cycle_reset_day),
      'expense_date', v_deleted.expense_date,
      'description', v_deleted.description,
      'category', v_deleted.category,
      'paid_by', v_deleted.paid_by,
      'amount_cents', v_deleted.amount_cents,
      'currency', v_deleted.currency,
      'split_method', v_deleted.split_method,
      'is_locked', v_deleted.is_locked
    ),
    'PENDING'
  );

  RETURN v_deleted;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_expense_atomic(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_expense_atomic(UUID, UUID, UUID) TO authenticated, service_role;

-- ============================================================================
-- 4. public.create_expense_adjustment_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_expense_adjustment_atomic(
  p_group_id UUID,
  p_expense_id UUID,
  p_actor_id UUID,
  p_paid_by UUID,
  p_reason TEXT,
  p_delta_cents BIGINT,
  p_currency VARCHAR(3),
  p_split_method TEXT,
  p_split_breakdown JSONB,
  p_adjusted_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS public.expense_adjustments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_actor_id UUID;
  v_group_id UUID;
  v_group_status TEXT;
  v_base_currency VARCHAR(3);
  v_allow_any_member_add_expense BOOLEAN := TRUE;
  v_actor_role TEXT;
  v_target_is_locked BOOLEAN;
  v_target_deleted_at TIMESTAMPTZ;
  v_target_amount_cents BIGINT;
  v_existing_deltas NUMERIC := 0;
  v_paid_by UUID;
  v_reason TEXT;
  v_currency VARCHAR(3);
  v_adjusted_at TIMESTAMPTZ;
  v_elem JSONB;
  v_participant_id UUID;
  v_seen_user_ids UUID[] := ARRAY[]::UUID[];
  v_share_num NUMERIC;
  v_split_sum NUMERIC := 0;
  v_adjustment public.expense_adjustments%ROWTYPE;
BEGIN
  -- 1. Resolve caller identity and reject spoofing
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND p_actor_id IS NOT NULL AND p_actor_id <> v_auth_uid THEN
    RAISE EXCEPTION 'Caller identity mismatch: authenticated user does not match p_actor_id'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(current_setting('request.jwt.claim.role', true), '') = 'authenticated' AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  v_actor_id := COALESCE(v_auth_uid, p_actor_id);
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Lock group row first to serialize all ledger writes for this group
  SELECT
    g.id,
    g.status,
    g.base_currency
  INTO
    v_group_id,
    v_group_status,
    v_base_currency
  FROM public.groups g
  WHERE g.id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group % not found', p_group_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_group_status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'Archived groups are read-only'
      USING ERRCODE = 'P0001';
  END IF;

  -- 3. Load group policies
  SELECT gs.allow_any_member_add_expense
  INTO v_allow_any_member_add_expense
  FROM public.group_settings gs
  WHERE gs.group_id = p_group_id;

  v_allow_any_member_add_expense := COALESCE(v_allow_any_member_add_expense, TRUE);

  -- 4. Verify actor is an ACTIVE group member and enforce policy gate
  SELECT gm.role
  INTO v_actor_role
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.user_id = v_actor_id
    AND gm.status = 'ACTIVE';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Actor % is not an active member of group %', v_actor_id, p_group_id
      USING ERRCODE = '42501';
  END IF;

  IF NOT v_allow_any_member_add_expense AND v_actor_role <> 'ADMIN' THEN
    RAISE EXCEPTION 'Only group admins can add expense adjustments in this group'
      USING ERRCODE = '42501';
  END IF;

  -- 5. Verify target expense exists in p_group_id, is locked, and is not deleted
  SELECT
    e.is_locked,
    e.deleted_at,
    e.amount_cents
  INTO
    v_target_is_locked,
    v_target_deleted_at,
    v_target_amount_cents
  FROM public.expenses e
  WHERE e.id = p_expense_id
    AND e.group_id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target expense % not found in group %', p_expense_id, p_group_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_target_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Target expense % is deleted and cannot be adjusted', p_expense_id
      USING ERRCODE = 'P0001';
  END IF;

  IF v_target_is_locked IS NOT TRUE THEN
    RAISE EXCEPTION 'Target expense % must be locked before creating an adjustment', p_expense_id
      USING ERRCODE = 'P0001';
  END IF;

  -- 6. Validate adjustment fields & floor conservation
  v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'Adjustment reason is required'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_delta_cents IS NULL OR p_delta_cents = 0 THEN
    RAISE EXCEPTION 'Adjustment delta_cents must be non-zero'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(SUM(ea.delta_cents), 0)
  INTO v_existing_deltas
  FROM public.expense_adjustments ea
  WHERE ea.expense_id = p_expense_id;

  IF (v_target_amount_cents::NUMERIC + COALESCE(v_existing_deltas, 0)::NUMERIC + p_delta_cents::NUMERIC) < 0 THEN
    RAISE EXCEPTION 'Adjustment violates non-negative effective expense total floor (% + % + % < 0)',
      v_target_amount_cents, COALESCE(v_existing_deltas, 0), p_delta_cents
      USING ERRCODE = 'P0001';
  END IF;

  v_currency := COALESCE(NULLIF(btrim(COALESCE(p_currency, '')), ''), v_base_currency);
  IF v_currency <> v_base_currency THEN
    RAISE EXCEPTION 'Adjustment currency (%) must match group base_currency (%)', v_currency, v_base_currency
      USING ERRCODE = 'P0001';
  END IF;

  IF p_split_method IS NULL OR p_split_method NOT IN ('EQUAL', 'PERCENTAGE', 'EXACT', 'SHARES') THEN
    RAISE EXCEPTION 'Unsupported split_method: %', COALESCE(p_split_method, '<null>')
      USING ERRCODE = 'P0001';
  END IF;

  v_paid_by := COALESCE(p_paid_by, v_actor_id);
  IF NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id = v_paid_by
  ) THEN
    RAISE EXCEPTION 'Payer % must be a member of group %', v_paid_by, p_group_id
      USING ERRCODE = 'P0001';
  END IF;

  IF p_split_breakdown IS NULL
     OR jsonb_typeof(p_split_breakdown) <> 'array'
     OR jsonb_array_length(p_split_breakdown) = 0
  THEN
    RAISE EXCEPTION 'Adjustment split_breakdown must be a non-empty JSON array'
      USING ERRCODE = 'P0001';
  END IF;

  FOR v_elem IN
    SELECT value FROM jsonb_array_elements(p_split_breakdown)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object'
       OR jsonb_typeof(v_elem->'user_id') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_elem->'share_cents') IS DISTINCT FROM 'number'
       OR COALESCE(v_elem->>'user_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR COALESCE(v_elem->>'share_cents', '') !~ '^-?[0-9]+$'
    THEN
      RAISE EXCEPTION 'Invalid split_breakdown entry: UUID user_id and integer share_cents are required'
        USING ERRCODE = 'P0001';
    END IF;

    v_participant_id := (v_elem->>'user_id')::UUID;
    IF v_participant_id = ANY(v_seen_user_ids) THEN
      RAISE EXCEPTION 'Duplicate split_breakdown participant: %', v_participant_id
        USING ERRCODE = 'P0001';
    END IF;
    v_seen_user_ids := array_append(v_seen_user_ids, v_participant_id);

    v_share_num := (v_elem->>'share_cents')::NUMERIC;
    IF v_share_num < -9223372036854775808 OR v_share_num > 9223372036854775807 THEN
      RAISE EXCEPTION 'Adjustment split share_cents (%) is out of BIGINT range', v_share_num
        USING ERRCODE = 'P0001';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.group_members gm
      WHERE gm.group_id = p_group_id
        AND gm.user_id = v_participant_id
    ) THEN
      RAISE EXCEPTION 'Split participant % must be a member of group %',
        v_participant_id, p_group_id
        USING ERRCODE = 'P0001';
    END IF;

    v_split_sum := v_split_sum + v_share_num;
  END LOOP;

  IF v_split_sum <> p_delta_cents THEN
    RAISE EXCEPTION 'Adjustment split_breakdown sum (%) must equal delta_cents (%)',
      v_split_sum, p_delta_cents
      USING ERRCODE = 'P0001';
  END IF;

  v_adjusted_at := COALESCE(p_adjusted_at, NOW());
  IF EXISTS (
    SELECT 1
    FROM public.billing_cycles bc
    WHERE bc.group_id = p_group_id
      AND bc.status = 'CLOSED'
      AND (v_adjusted_at AT TIME ZONE 'UTC')::DATE BETWEEN bc.period_start AND bc.period_end
  ) THEN
    RAISE EXCEPTION 'Cannot record adjustment in a closed billing cycle'
      USING ERRCODE = 'P0001';
  END IF;

  -- 7. Append adjustment row
  INSERT INTO public.expense_adjustments (
    group_id,
    expense_id,
    created_by,
    paid_by,
    reason,
    delta_cents,
    currency,
    split_method,
    split_breakdown,
    adjusted_at
  )
  VALUES (
    p_group_id,
    p_expense_id,
    v_actor_id,
    v_paid_by,
    v_reason,
    p_delta_cents,
    v_currency,
    p_split_method,
    p_split_breakdown,
    v_adjusted_at
  )
  RETURNING *
  INTO v_adjustment;

  -- 8. Synchronously recompute group read models under FOR UPDATE lock
  PERFORM public.recompute_group_read_models(p_group_id);

  RETURN v_adjustment;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_expense_adjustment_atomic(UUID, UUID, UUID, UUID, TEXT, BIGINT, VARCHAR(3), TEXT, JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_expense_adjustment_atomic(
  UUID, UUID, UUID, UUID, TEXT, BIGINT, VARCHAR, TEXT, JSONB, TIMESTAMPTZ
) TO authenticated, service_role;
