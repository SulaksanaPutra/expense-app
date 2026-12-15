-- LedgerSplit Atomic Settlement, Cycle Close, Group Creation, Payout Default,
-- Outbox Claim & Account Deletion RPCs (Issue #205 / ADR-0011 Rules #19, #22 & #29)
-- Defines all 8 remaining SECURITY DEFINER atomic Postgres RPCs:
--   1. public.create_settlement_atomic(...)
--   2. public.confirm_settlement_atomic(...)
--   3. public.delete_settlement_atomic(...)
--   4. public.close_billing_cycle_atomic(...)
--   5. public.create_group_with_admin(...)
--   6. public.set_default_settlement_handle(...)
--   7. public.claim_report_outbox_batch(...)
--   8. public.delete_account_atomic(...)
-- Drops superseded legacy locking triggers/functions replaced by atomic RPCs
-- that synchronously update read models and enqueue report_outbox deltas.

-- ============================================================================
-- 0. Drop superseded legacy triggers, functions & overloads
-- ============================================================================

DROP TRIGGER IF EXISTS trg_billing_cycles_lock_expenses ON public.billing_cycles;
DROP FUNCTION IF EXISTS public.lock_expenses_on_billing_cycle_close();

DROP TRIGGER IF EXISTS trg_settlements_lock_watermark_expenses ON public.settlements;
DROP FUNCTION IF EXISTS public.lock_expenses_on_settlement_watermark();

DROP FUNCTION IF EXISTS public.create_group_with_admin(
  TEXT, TEXT, TEXT, TEXT, VARCHAR, TEXT, INTEGER, UUID
);

-- ============================================================================
-- 1. public.create_settlement_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_settlement_atomic(
  p_group_id UUID,
  p_actor_id UUID,
  p_payer_id UUID,
  p_recipient_id UUID,
  p_amount_cents BIGINT,
  p_currency VARCHAR(3),
  p_payment_rail TEXT DEFAULT 'OTHER',
  p_settlement_handle_id UUID DEFAULT NULL,
  p_status TEXT DEFAULT NULL,
  p_settled_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS public.settlements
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
  v_actor_status TEXT;
  v_is_active_admin BOOLEAN := FALSE;
  v_currency VARCHAR(3);
  v_payment_rail TEXT;
  v_status TEXT;
  v_settled_at TIMESTAMPTZ;
  v_confirmed_by UUID;
  v_confirmed_at TIMESTAMPTZ;
  v_locked_expense_ids UUID[] := ARRAY[]::UUID[];
  v_settlement public.settlements%ROWTYPE;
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

  -- 3. Verify actor membership (ACTIVE or FORMER_MEMBER settling balances)
  SELECT gm.role, gm.status
  INTO v_actor_role, v_actor_status
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.user_id = v_actor_id
    AND gm.status IN ('ACTIVE', 'FORMER_MEMBER');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Actor % is not a member of group %', v_actor_id, p_group_id
      USING ERRCODE = '42501';
  END IF;

  v_is_active_admin := (v_actor_status = 'ACTIVE' AND v_actor_role = 'ADMIN');

  -- 4. Validate domain invariants
  IF p_payer_id IS NULL OR p_recipient_id IS NULL THEN
    RAISE EXCEPTION 'Payer and recipient are required'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_payer_id = p_recipient_id THEN
    RAISE EXCEPTION 'Payer and recipient must be different members'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'Settlement amount_cents must be strictly positive'
      USING ERRCODE = 'P0001';
  END IF;

  v_currency := COALESCE(NULLIF(btrim(COALESCE(p_currency, '')), ''), v_base_currency);
  IF v_currency <> v_base_currency THEN
    RAISE EXCEPTION 'Settlement currency (%) must match group base_currency (%)', v_currency, v_base_currency
      USING ERRCODE = 'P0001';
  END IF;

  v_payment_rail := COALESCE(NULLIF(btrim(COALESCE(p_payment_rail, '')), ''), 'OTHER');
  IF v_payment_rail NOT IN (
    'VENMO', 'ZELLE', 'CASH_APP', 'CASH', 'BANK_SETTLEMENT', 'AUTO_SETTLED', 'APPLE_CARD', 'OTHER'
  ) THEN
    RAISE EXCEPTION 'Unsupported payment_rail: %', v_payment_rail
      USING ERRCODE = 'P0001';
  END IF;

  -- Verify actor is admin, payer, or recipient
  IF NOT (v_is_active_admin OR v_actor_id = p_payer_id OR v_actor_id = p_recipient_id) THEN
    RAISE EXCEPTION 'You can only record settlements you are a party to'
      USING ERRCODE = '42501';
  END IF;

  -- Verify both payer and recipient belong to the group
  IF NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id = p_payer_id
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id = p_recipient_id
  ) THEN
    RAISE EXCEPTION 'Both payer and recipient must be members of group %', p_group_id
      USING ERRCODE = 'P0001';
  END IF;

  IF p_settlement_handle_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.settlement_handles sh
    WHERE sh.id = p_settlement_handle_id
      AND sh.user_id = p_recipient_id
  ) THEN
    RAISE EXCEPTION 'Referenced settlement handle % not found for recipient', p_settlement_handle_id
      USING ERRCODE = 'P0002';
  END IF;

  -- Determine and validate status based on creditor/admin/debtor role rules
  IF p_status IS NOT NULL THEN
    IF p_status NOT IN ('PENDING_CONFIRMATION', 'CONFIRMED') THEN
      RAISE EXCEPTION 'Unsupported settlement status: %', p_status
        USING ERRCODE = 'P0001';
    END IF;
    v_status := p_status;
  ELSE
    IF v_is_active_admin OR v_actor_id = p_recipient_id THEN
      v_status := 'CONFIRMED';
    ELSE
      v_status := 'PENDING_CONFIRMATION';
    END IF;
  END IF;

  IF v_status = 'CONFIRMED' AND NOT (v_is_active_admin OR v_actor_id = p_recipient_id) THEN
    RAISE EXCEPTION 'Debtors can only log settlements with PENDING_CONFIRMATION status'
      USING ERRCODE = '42501';
  END IF;

  v_settled_at := COALESCE(p_settled_at, NOW());
  IF EXISTS (
    SELECT 1
    FROM public.billing_cycles bc
    WHERE bc.group_id = p_group_id
      AND bc.status = 'CLOSED'
      AND (v_settled_at AT TIME ZONE 'UTC')::DATE BETWEEN bc.period_start AND bc.period_end
  ) THEN
    RAISE EXCEPTION 'Settlements cannot be recorded in a closed billing cycle'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_status = 'CONFIRMED' THEN
    v_confirmed_by := v_actor_id;
    v_confirmed_at := NOW();
  ELSE
    v_confirmed_by := NULL;
    v_confirmed_at := NULL;
  END IF;

  -- 5. Insert settlement row
  INSERT INTO public.settlements (
    group_id,
    payer_id,
    recipient_id,
    amount_cents,
    currency,
    payment_rail,
    settlement_handle_id,
    status,
    confirmed_by,
    confirmed_at,
    settled_at
  )
  VALUES (
    p_group_id,
    p_payer_id,
    p_recipient_id,
    p_amount_cents,
    v_currency,
    v_payment_rail,
    p_settlement_handle_id,
    v_status,
    v_confirmed_by,
    v_confirmed_at,
    v_settled_at
  )
  RETURNING *
  INTO v_settlement;

  -- 6. Lock watermark expenses and enqueue EXPENSES_LOCKED if CONFIRMED
  IF v_settlement.status = 'CONFIRMED' THEN
    WITH locked AS (
      UPDATE public.expenses e
      SET
        is_locked = TRUE,
        updated_at = NOW()
      WHERE e.group_id = p_group_id
        AND e.deleted_at IS NULL
        AND e.is_locked = FALSE
        AND e.expense_date <= v_settlement.settled_at
        AND (
          e.paid_by = v_settlement.payer_id
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements(e.split_breakdown) AS elem
            WHERE (elem->>'user_id')::UUID = v_settlement.payer_id
              AND COALESCE((elem->>'share_cents')::BIGINT, 0) <> 0
          )
        )
        AND (
          e.paid_by = v_settlement.recipient_id
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements(e.split_breakdown) AS elem
            WHERE (elem->>'user_id')::UUID = v_settlement.recipient_id
              AND COALESCE((elem->>'share_cents')::BIGINT, 0) <> 0
          )
        )
      RETURNING e.id
    )
    SELECT COALESCE(array_agg(id ORDER BY id), ARRAY[]::UUID[])
    INTO v_locked_expense_ids
    FROM locked;

    IF COALESCE(cardinality(v_locked_expense_ids), 0) > 0 THEN
      INSERT INTO public.report_outbox (
        event_type,
        payload,
        status
      )
      VALUES (
        'EXPENSES_LOCKED',
        jsonb_build_object(
          'group_id', p_group_id,
          'cycle_slug', public.compute_cycle_slug(v_settlement.settled_at, v_cycle_reset_day),
          'expense_ids', to_jsonb(v_locked_expense_ids)
        ),
        'PENDING'
      );
    END IF;
  END IF;

  -- 7. Synchronously recompute group read models under FOR UPDATE lock
  PERFORM public.recompute_group_read_models(p_group_id);

  RETURN v_settlement;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_settlement_atomic(UUID, UUID, UUID, UUID, BIGINT, VARCHAR(3), TEXT, UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_settlement_atomic(
  UUID, UUID, UUID, UUID, BIGINT, VARCHAR, TEXT, UUID, TEXT, TIMESTAMPTZ
) TO authenticated, service_role;

-- ============================================================================
-- 2. public.confirm_settlement_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.confirm_settlement_atomic(
  p_group_id UUID,
  p_settlement_id UUID,
  p_actor_id UUID DEFAULT NULL
)
RETURNS public.settlements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_actor_id UUID;
  v_group_id UUID;
  v_group_status TEXT;
  v_cycle_reset_day INTEGER;
  v_actor_role TEXT;
  v_actor_status TEXT;
  v_is_active_admin BOOLEAN := FALSE;
  v_existing public.settlements%ROWTYPE;
  v_confirmed public.settlements%ROWTYPE;
  v_locked_expense_ids UUID[] := ARRAY[]::UUID[];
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
    COALESCE(g.cycle_reset_day, 1)
  INTO
    v_group_id,
    v_group_status,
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

  -- 3. Verify actor membership
  SELECT gm.role, gm.status
  INTO v_actor_role, v_actor_status
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.user_id = v_actor_id
    AND gm.status IN ('ACTIVE', 'FORMER_MEMBER');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Actor % is not a member of group %', v_actor_id, p_group_id
      USING ERRCODE = '42501';
  END IF;

  -- 4. Lock target settlement scoped to p_group_id (uniform P0002 on not found)
  SELECT s.*
  INTO v_existing
  FROM public.settlements s
  WHERE s.id = p_settlement_id
    AND s.group_id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement % not found in group %', p_settlement_id, p_group_id
      USING ERRCODE = 'P0002';
  END IF;

  -- 5. Verify recipient or active ADMIN authorization
  v_is_active_admin := (v_actor_status = 'ACTIVE' AND v_actor_role = 'ADMIN');
  IF NOT (v_is_active_admin OR (v_actor_id = v_existing.recipient_id AND v_existing.payer_id <> v_actor_id)) THEN
    RAISE EXCEPTION 'Only the payment recipient or an active group admin can confirm this settlement'
      USING ERRCODE = '42501';
  END IF;

  -- 6. Verify pending status and open billing cycle
  IF v_existing.status IS DISTINCT FROM 'PENDING_CONFIRMATION' THEN
    RAISE EXCEPTION 'Settlement % is not pending confirmation', p_settlement_id
      USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.billing_cycles bc
    WHERE bc.group_id = p_group_id
      AND bc.status = 'CLOSED'
      AND (v_existing.settled_at AT TIME ZONE 'UTC')::DATE BETWEEN bc.period_start AND bc.period_end
  ) THEN
    RAISE EXCEPTION 'Settlements in a closed billing cycle cannot be confirmed'
      USING ERRCODE = 'P0001';
  END IF;

  -- 7. Transition to CONFIRMED
  UPDATE public.settlements
  SET
    status = 'CONFIRMED',
    confirmed_by = v_actor_id,
    confirmed_at = NOW()
  WHERE id = p_settlement_id
    AND group_id = p_group_id
  RETURNING *
  INTO v_confirmed;

  -- 8. Lock watermark expenses and enqueue EXPENSES_LOCKED
  WITH locked AS (
    UPDATE public.expenses e
    SET
      is_locked = TRUE,
      updated_at = NOW()
    WHERE e.group_id = p_group_id
      AND e.deleted_at IS NULL
      AND e.is_locked = FALSE
      AND e.expense_date <= v_confirmed.settled_at
      AND (
        e.paid_by = v_confirmed.payer_id
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(e.split_breakdown) AS elem
          WHERE (elem->>'user_id')::UUID = v_confirmed.payer_id
            AND COALESCE((elem->>'share_cents')::BIGINT, 0) <> 0
        )
      )
      AND (
        e.paid_by = v_confirmed.recipient_id
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(e.split_breakdown) AS elem
          WHERE (elem->>'user_id')::UUID = v_confirmed.recipient_id
            AND COALESCE((elem->>'share_cents')::BIGINT, 0) <> 0
        )
      )
    RETURNING e.id
  )
  SELECT COALESCE(array_agg(id ORDER BY id), ARRAY[]::UUID[])
  INTO v_locked_expense_ids
  FROM locked;

  IF COALESCE(cardinality(v_locked_expense_ids), 0) > 0 THEN
    INSERT INTO public.report_outbox (
      event_type,
      payload,
      status
    )
    VALUES (
      'EXPENSES_LOCKED',
      jsonb_build_object(
        'group_id', p_group_id,
        'cycle_slug', public.compute_cycle_slug(v_confirmed.settled_at, v_cycle_reset_day),
        'expense_ids', to_jsonb(v_locked_expense_ids)
      ),
      'PENDING'
    );
  END IF;

  -- 9. Synchronously recompute group read models under FOR UPDATE lock
  PERFORM public.recompute_group_read_models(p_group_id);

  RETURN v_confirmed;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_settlement_atomic(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_settlement_atomic(UUID, UUID, UUID) TO authenticated, service_role;

-- ============================================================================
-- 3. public.delete_settlement_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.delete_settlement_atomic(
  p_group_id UUID,
  p_settlement_id UUID,
  p_actor_id UUID DEFAULT NULL
)
RETURNS public.settlements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_actor_id UUID;
  v_group_id UUID;
  v_group_status TEXT;
  v_actor_role TEXT;
  v_actor_status TEXT;
  v_is_active_admin BOOLEAN := FALSE;
  v_existing public.settlements%ROWTYPE;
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
    g.status
  INTO
    v_group_id,
    v_group_status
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

  -- 3. Verify actor membership
  SELECT gm.role, gm.status
  INTO v_actor_role, v_actor_status
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.user_id = v_actor_id
    AND gm.status IN ('ACTIVE', 'FORMER_MEMBER');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Actor % is not a member of group %', v_actor_id, p_group_id
      USING ERRCODE = '42501';
  END IF;

  -- 4. Lock target settlement scoped to p_group_id (uniform P0002 on not found)
  SELECT s.*
  INTO v_existing
  FROM public.settlements s
  WHERE s.id = p_settlement_id
    AND s.group_id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement % not found in group %', p_settlement_id, p_group_id
      USING ERRCODE = 'P0002';
  END IF;

  -- 5. Verify payer or active ADMIN authorization
  v_is_active_admin := (v_actor_status = 'ACTIVE' AND v_actor_role = 'ADMIN');
  IF NOT (v_is_active_admin OR v_actor_id = v_existing.payer_id) THEN
    RAISE EXCEPTION 'Only the settlement payer or an active group admin can delete this settlement'
      USING ERRCODE = '42501';
  END IF;

  -- 6. Reject locked/confirmed or closed-cycle settlements
  IF v_existing.status = 'CONFIRMED' THEN
    RAISE EXCEPTION 'Confirmed settlements are locked and cannot be deleted'
      USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.billing_cycles bc
    WHERE bc.group_id = p_group_id
      AND bc.status = 'CLOSED'
      AND (v_existing.settled_at AT TIME ZONE 'UTC')::DATE BETWEEN bc.period_start AND bc.period_end
  ) THEN
    RAISE EXCEPTION 'Settlements in a closed billing cycle cannot be deleted'
      USING ERRCODE = 'P0001';
  END IF;

  -- 7. Delete settlement
  DELETE FROM public.settlements
  WHERE id = p_settlement_id
    AND group_id = p_group_id;

  -- 8. Synchronously recompute group read models under FOR UPDATE lock
  PERFORM public.recompute_group_read_models(p_group_id);

  RETURN v_existing;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_settlement_atomic(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_settlement_atomic(UUID, UUID, UUID) TO authenticated, service_role;

-- ============================================================================
-- 4. public.close_billing_cycle_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.close_billing_cycle_atomic(
  p_group_id UUID,
  p_period_start DATE,
  p_period_end DATE,
  p_closed_by UUID DEFAULT NULL,
  p_auto_settlements JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_jwt_role TEXT;
  v_is_service_role BOOLEAN := FALSE;
  v_actor_id UUID;
  v_group_id UUID;
  v_group_status TEXT;
  v_base_currency VARCHAR(3);
  v_cycle_reset_day INTEGER;
  v_cycle_id UUID;
  v_cycle_status TEXT;
  v_cycle_slug TEXT;
  v_auto_elem JSONB;
  v_auto_payer_id UUID;
  v_auto_recipient_id UUID;
  v_auto_amount_num NUMERIC;
  v_auto_amount_cents BIGINT;
  v_auto_settlements_created INTEGER := 0;
  v_locked_expense_ids UUID[] := ARRAY[]::UUID[];
  v_locked_count INTEGER := 0;
BEGIN
  -- 1. Resolve caller identity (ADMIN or service_role cron) and reject spoofing
  v_auth_uid := auth.uid();
  v_jwt_role := NULLIF(current_setting('request.jwt.claim.role', true), '');
  v_is_service_role := (
    v_jwt_role = 'service_role'
    OR (
      v_jwt_role IS NULL
      AND v_auth_uid IS NULL
      AND SESSION_USER IN ('service_role', 'postgres', 'supabase_admin')
    )
  );

  IF v_auth_uid IS NOT NULL AND p_closed_by IS NOT NULL AND p_closed_by <> v_auth_uid THEN
    RAISE EXCEPTION 'Caller identity mismatch: authenticated user does not match p_closed_by'
      USING ERRCODE = '42501';
  END IF;

  IF v_jwt_role = 'authenticated' AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  v_actor_id := COALESCE(v_auth_uid, p_closed_by);
  IF NOT v_is_service_role AND v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated admin actor is required'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Validate cycle period bounds
  IF p_period_start IS NULL OR p_period_end IS NULL OR p_period_end < p_period_start THEN
    RAISE EXCEPTION 'Valid period_start and period_end (period_end >= period_start) are required'
      USING ERRCODE = 'P0001';
  END IF;

  -- 3. Lock group row first to serialize all ledger writes for this group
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

  -- 4. Verify ACTIVE ADMIN role (bypassed only for service_role cron)
  IF NOT v_is_service_role THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.group_members gm
      WHERE gm.group_id = p_group_id
        AND gm.user_id = v_actor_id
        AND gm.status = 'ACTIVE'
        AND gm.role = 'ADMIN'
    ) THEN
      RAISE EXCEPTION 'Only active group admins can close a billing cycle'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 5. Mark target billing_cycles row CLOSED (or insert as CLOSED)
  SELECT bc.id, bc.status
  INTO v_cycle_id, v_cycle_status
  FROM public.billing_cycles bc
  WHERE bc.group_id = p_group_id
    AND bc.period_start = p_period_start
    AND bc.period_end = p_period_end
  FOR UPDATE;

  IF FOUND THEN
    IF v_cycle_status = 'CLOSED' THEN
      RAISE EXCEPTION 'Billing cycle (% to %) is already closed', p_period_start, p_period_end
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.billing_cycles
    SET
      status = 'CLOSED',
      closed_by = v_actor_id,
      closed_at = NOW()
    WHERE id = v_cycle_id;
  ELSE
    INSERT INTO public.billing_cycles (
      group_id,
      period_start,
      period_end,
      status,
      closed_by,
      closed_at
    )
    VALUES (
      p_group_id,
      p_period_start,
      p_period_end,
      'CLOSED',
      v_actor_id,
      NOW()
    )
    RETURNING id
    INTO v_cycle_id;
  END IF;

  -- 6. Insert optional AUTO_SETTLED records when provided
  IF p_auto_settlements IS NOT NULL THEN
    IF jsonb_typeof(p_auto_settlements) <> 'array' THEN
      RAISE EXCEPTION 'p_auto_settlements must be a JSON array'
        USING ERRCODE = 'P0001';
    END IF;

    FOR v_auto_elem IN
      SELECT value FROM jsonb_array_elements(p_auto_settlements)
    LOOP
      IF jsonb_typeof(v_auto_elem) <> 'object'
         OR COALESCE(v_auto_elem->>'payer_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         OR COALESCE(v_auto_elem->>'recipient_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         OR jsonb_typeof(v_auto_elem->'amount_cents') IS DISTINCT FROM 'number'
         OR COALESCE(v_auto_elem->>'amount_cents', '') !~ '^[0-9]+$'
      THEN
        RAISE EXCEPTION 'Invalid auto_settlements entry: UUID payer_id, UUID recipient_id, and positive integer amount_cents are required'
          USING ERRCODE = 'P0001';
      END IF;

      v_auto_payer_id := (v_auto_elem->>'payer_id')::UUID;
      v_auto_recipient_id := (v_auto_elem->>'recipient_id')::UUID;
      v_auto_amount_num := (v_auto_elem->>'amount_cents')::NUMERIC;

      IF v_auto_amount_num < 1 OR v_auto_amount_num > 9223372036854775807 THEN
        RAISE EXCEPTION 'Auto settlement amount_cents must be between 1 and 9223372036854775807'
          USING ERRCODE = 'P0001';
      END IF;

      v_auto_amount_cents := v_auto_amount_num::BIGINT;

      IF v_auto_payer_id = v_auto_recipient_id OR v_auto_amount_cents <= 0 THEN
        RAISE EXCEPTION 'Auto settlement requires distinct participants and positive amount_cents'
          USING ERRCODE = 'P0001';
      END IF;

      IF NOT EXISTS (
        SELECT 1
        FROM public.group_members gm
        WHERE gm.group_id = p_group_id
          AND gm.user_id = v_auto_payer_id
      ) OR NOT EXISTS (
        SELECT 1
        FROM public.group_members gm
        WHERE gm.group_id = p_group_id
          AND gm.user_id = v_auto_recipient_id
      ) THEN
        RAISE EXCEPTION 'Auto settlement participants must be members of group %', p_group_id
          USING ERRCODE = 'P0001';
      END IF;

      INSERT INTO public.settlements (
        group_id,
        payer_id,
        recipient_id,
        amount_cents,
        currency,
        payment_rail,
        status,
        confirmed_by,
        confirmed_at,
        settled_at
      )
      VALUES (
        p_group_id,
        v_auto_payer_id,
        v_auto_recipient_id,
        v_auto_amount_cents,
        v_base_currency,
        'AUTO_SETTLED',
        'CONFIRMED',
        v_actor_id,
        NOW(),
        NOW()
      );

      v_auto_settlements_created := v_auto_settlements_created + 1;
    END LOOP;
  END IF;

  -- 7. Lock all active unlocked expenses in that cycle
  WITH locked AS (
    UPDATE public.expenses
    SET
      is_locked = TRUE,
      updated_at = NOW()
    WHERE group_id = p_group_id
      AND deleted_at IS NULL
      AND is_locked = FALSE
      AND (expense_date AT TIME ZONE 'UTC')::DATE >= p_period_start
      AND (expense_date AT TIME ZONE 'UTC')::DATE <= p_period_end
    RETURNING id
  )
  SELECT COALESCE(array_agg(id ORDER BY id), ARRAY[]::UUID[])
  INTO v_locked_expense_ids
  FROM locked;

  v_locked_count := COALESCE(cardinality(v_locked_expense_ids), 0);
  v_cycle_slug := public.compute_cycle_slug((p_period_start::TIMESTAMP AT TIME ZONE 'UTC'), v_cycle_reset_day);

  -- 8. Synchronously recompute group read models under FOR UPDATE lock
  PERFORM public.recompute_group_read_models(p_group_id);

  -- 9. Enqueue EXPENSES_LOCKED into public.report_outbox in the same transaction
  IF v_locked_count > 0 THEN
    INSERT INTO public.report_outbox (
      event_type,
      payload,
      status
    )
    VALUES (
      'EXPENSES_LOCKED',
      jsonb_build_object(
        'group_id', p_group_id,
        'cycle_slug', v_cycle_slug,
        'expense_ids', to_jsonb(v_locked_expense_ids)
      ),
      'PENDING'
    );
  END IF;

  RETURN jsonb_build_object(
    'billing_cycle_id', v_cycle_id,
    'cycle_slug', v_cycle_slug,
    'auto_settlements_created', v_auto_settlements_created,
    'locked_expense_count', v_locked_count
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.close_billing_cycle_atomic(UUID, DATE, DATE, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_billing_cycle_atomic(UUID, DATE, DATE, UUID, JSONB) TO authenticated, service_role;

-- ============================================================================
-- 5. public.create_group_with_admin
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_group_with_admin(
  p_name TEXT,
  p_slug TEXT,
  p_group_type TEXT,
  p_category TEXT,
  p_base_currency VARCHAR(3),
  p_split_mode TEXT,
  p_billing_cycle_anchor_day INTEGER,
  p_created_by UUID,
  p_operational_budget_cents BIGINT DEFAULT NULL,
  p_invite_token TEXT DEFAULT NULL,
  p_auto_settle_on_reset BOOLEAN DEFAULT TRUE,
  p_allow_any_member_add_expense BOOLEAN DEFAULT TRUE,
  p_require_receipt_over_100 BOOLEAN DEFAULT FALSE,
  p_send_cycle_close_reminders BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_actor_id UUID;
  v_name TEXT;
  v_slug TEXT;
  v_group_type TEXT;
  v_category TEXT;
  v_base_currency VARCHAR(3);
  v_split_mode TEXT;
  v_anchor_day INTEGER;
  v_invite_token TEXT;
  v_group_id UUID;
BEGIN
  -- 1. Resolve caller identity and reject spoofing
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND p_created_by IS NOT NULL AND p_created_by <> v_auth_uid THEN
    RAISE EXCEPTION 'Caller identity mismatch: authenticated user does not match p_created_by'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(current_setting('request.jwt.claim.role', true), '') = 'authenticated' AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  v_actor_id := COALESCE(v_auth_uid, p_created_by);
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Validate group fields
  v_name := NULLIF(btrim(COALESCE(p_name, '')), '');
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Group name is required'
      USING ERRCODE = 'P0001';
  END IF;

  v_slug := NULLIF(lower(btrim(COALESCE(p_slug, ''))), '');
  IF v_slug IS NULL THEN
    RAISE EXCEPTION 'Group slug is required'
      USING ERRCODE = 'P0001';
  END IF;

  v_group_type := COALESCE(NULLIF(btrim(COALESCE(p_group_type, '')), ''), 'RECURRING');
  IF v_group_type NOT IN ('RESIDENTIAL', 'TRIP', 'RECURRING') THEN
    RAISE EXCEPTION 'Unsupported group_type: %', v_group_type
      USING ERRCODE = 'P0001';
  END IF;

  v_category := COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), 'OTHER');
  IF v_category NOT IN ('HOME', 'TRIP', 'DINING', 'UTILITIES', 'OTHER') THEN
    RAISE EXCEPTION 'Unsupported category: %', v_category
      USING ERRCODE = 'P0001';
  END IF;

  v_base_currency := upper(COALESCE(NULLIF(btrim(COALESCE(p_base_currency, '')), ''), 'USD'));
  IF v_base_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Invalid base_currency: %', v_base_currency
      USING ERRCODE = 'P0001';
  END IF;

  v_split_mode := COALESCE(NULLIF(btrim(COALESCE(p_split_mode, '')), ''), 'EQUAL');
  IF v_split_mode NOT IN ('EQUAL', 'PERCENTAGE', 'SHARES', 'CUSTOM') THEN
    RAISE EXCEPTION 'Unsupported split_mode: %', v_split_mode
      USING ERRCODE = 'P0001';
  END IF;

  v_anchor_day := COALESCE(p_billing_cycle_anchor_day, 1);
  IF v_anchor_day < 1 OR v_anchor_day > 28 THEN
    RAISE EXCEPTION 'Billing cycle anchor day must be between 1 and 28'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_operational_budget_cents IS NOT NULL AND p_operational_budget_cents < 0 THEN
    RAISE EXCEPTION 'Operational budget must be non-negative'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_actor_id) THEN
    RAISE EXCEPTION 'Creator user % does not exist', v_actor_id
      USING ERRCODE = '23503';
  END IF;

  IF EXISTS (SELECT 1 FROM public.groups g WHERE g.slug = v_slug) THEN
    RAISE EXCEPTION 'Group slug % already exists', v_slug
      USING ERRCODE = '23505';
  END IF;

  v_invite_token := COALESCE(
    NULLIF(btrim(COALESCE(p_invite_token, '')), ''),
    replace(gen_random_uuid()::TEXT || gen_random_uuid()::TEXT, '-', '')
  );

  -- 3. Insert group using canonical split_mode column
  INSERT INTO public.groups (
    name,
    slug,
    group_type,
    category,
    status,
    base_currency,
    split_mode,
    operational_budget_cents,
    billing_cycle_anchor_day,
    cycle_reset_day,
    invite_token,
    invite_token_version,
    created_by
  )
  VALUES (
    v_name,
    v_slug,
    v_group_type,
    v_category,
    'ACTIVE',
    v_base_currency,
    v_split_mode,
    p_operational_budget_cents,
    v_anchor_day,
    v_anchor_day,
    v_invite_token,
    1,
    v_actor_id
  )
  RETURNING id
  INTO v_group_id;

  -- 4. Provision group_settings atomically
  INSERT INTO public.group_settings (
    group_id,
    auto_settle_on_reset,
    allow_any_member_add_expense,
    require_receipt_over_100,
    send_cycle_close_reminders
  )
  VALUES (
    v_group_id,
    COALESCE(p_auto_settle_on_reset, TRUE),
    COALESCE(p_allow_any_member_add_expense, TRUE),
    COALESCE(p_require_receipt_over_100, FALSE),
    COALESCE(p_send_cycle_close_reminders, TRUE)
  );

  -- 5. Provision creator ADMIN membership atomically
  INSERT INTO public.group_members (
    group_id,
    user_id,
    role,
    status,
    share_percentage,
    share_units
  )
  VALUES (
    v_group_id,
    v_actor_id,
    'ADMIN',
    'ACTIVE',
    100.00,
    1.0000
  );

  -- 6. Materialize initial zero-balance read model for creator
  PERFORM public.recompute_group_read_models(v_group_id);

  RETURN jsonb_build_object(
    'group_id', v_group_id,
    'slug', v_slug
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_group_with_admin(TEXT, TEXT, TEXT, TEXT, VARCHAR(3), TEXT, INTEGER, UUID, BIGINT, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_group_with_admin(
  TEXT, TEXT, TEXT, TEXT, VARCHAR, TEXT, INTEGER, UUID, BIGINT, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN
) TO authenticated, service_role;

-- ============================================================================
-- 6. public.set_default_settlement_handle
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_default_settlement_handle(
  p_user_id UUID,
  p_handle_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_actor_id UUID;
BEGIN
  -- 1. Resolve caller identity and reject spoofing
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id <> v_auth_uid THEN
    RAISE EXCEPTION 'Caller identity mismatch: authenticated user does not match p_user_id'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(current_setting('request.jwt.claim.role', true), '') = 'authenticated' AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  v_actor_id := COALESCE(v_auth_uid, p_user_id);
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Lock user's settlement handles in deterministic order to prevent default races
  PERFORM 1
  FROM public.settlement_handles sh
  WHERE sh.user_id = v_actor_id
  ORDER BY sh.id ASC
  FOR UPDATE;

  -- 3. Verify target handle exists and is owned by actor
  IF NOT EXISTS (
    SELECT 1
    FROM public.settlement_handles sh
    WHERE sh.id = p_handle_id
      AND sh.user_id = v_actor_id
  ) THEN
    RAISE EXCEPTION 'Settlement handle % not found for user %', p_handle_id, v_actor_id
      USING ERRCODE = 'P0002';
  END IF;

  -- 4. Atomically unset previous default and promote target handle
  UPDATE public.settlement_handles
  SET
    is_default = FALSE,
    updated_at = NOW()
  WHERE user_id = v_actor_id
    AND is_default = TRUE
    AND id <> p_handle_id;

  UPDATE public.settlement_handles
  SET
    is_default = TRUE,
    updated_at = NOW()
  WHERE id = p_handle_id
    AND user_id = v_actor_id;

  RETURN jsonb_build_object('handle_id', p_handle_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_default_settlement_handle(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_default_settlement_handle(UUID, UUID) TO authenticated, service_role;

-- ============================================================================
-- 7. public.claim_report_outbox_batch (service_role worker only)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.claim_report_outbox_batch(
  p_batch_size INTEGER DEFAULT 500,
  p_lease_timeout_seconds INTEGER DEFAULT 300
)
RETURNS SETOF public.report_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_jwt_role TEXT;
  v_batch_size INTEGER;
  v_lease_timeout_seconds INTEGER;
BEGIN
  v_jwt_role := NULLIF(current_setting('request.jwt.claim.role', true), '');
  IF v_jwt_role IS NOT NULL AND v_jwt_role <> 'service_role' THEN
    RAISE EXCEPTION 'claim_report_outbox_batch is restricted to service_role'
      USING ERRCODE = '42501';
  END IF;

  v_batch_size := LEAST(GREATEST(COALESCE(p_batch_size, 500), 1), 500);
  v_lease_timeout_seconds := GREATEST(COALESCE(p_lease_timeout_seconds, 300), 1);

  RETURN QUERY
  WITH candidate_events AS (
    SELECT ro.id
    FROM public.report_outbox ro
    WHERE ro.status = 'PENDING'
       OR (
         ro.status = 'PROCESSING'
         AND (
           ro.claimed_at IS NULL
           OR ro.claimed_at < NOW() - make_interval(secs => v_lease_timeout_seconds)
         )
       )
    ORDER BY ro.id ASC
    FOR UPDATE SKIP LOCKED
    LIMIT v_batch_size
  ),
  claimed AS (
    UPDATE public.report_outbox ro
    SET
      status = 'PROCESSING',
      claimed_at = NOW()
    FROM candidate_events ce
    WHERE ro.id = ce.id
    RETURNING ro.*
  )
  SELECT c.*
  FROM claimed c
  ORDER BY c.id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_report_outbox_batch(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_report_outbox_batch(INTEGER, INTEGER) TO service_role;

-- ============================================================================
-- 8. public.delete_account_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.delete_account_atomic(
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid UUID;
  v_jwt_role TEXT;
  v_target_user_id UUID;
  v_group_rec RECORD;
  v_successor_id UUID;
  v_has_historical_refs BOOLEAN := FALSE;
  v_anonymized BOOLEAN := FALSE;
BEGIN
  -- 1. Enforce caller identity (auth.uid() anti-spoofing when authenticated, or service_role)
  v_auth_uid := auth.uid();
  v_jwt_role := NULLIF(current_setting('request.jwt.claim.role', true), '');

  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id <> v_auth_uid THEN
    RAISE EXCEPTION 'Caller identity mismatch: authenticated user does not match p_user_id'
      USING ERRCODE = '42501';
  END IF;

  IF v_jwt_role = 'authenticated' AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor is required'
      USING ERRCODE = '42501';
  END IF;

  v_target_user_id := COALESCE(v_auth_uid, p_user_id);
  IF v_target_user_id IS NULL THEN
    RAISE EXCEPTION 'Target user_id is required'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Lock all related groups in deterministic ORDER BY g.id ASC FOR UPDATE before users to prevent deadlocks
  PERFORM g.id
  FROM public.groups g
  WHERE g.id IN (
    SELECT gm.group_id
    FROM public.group_members gm
    WHERE gm.user_id = v_target_user_id
    UNION
    SELECT gb.group_id
    FROM public.group_balances gb
    WHERE gb.user_id = v_target_user_id
  )
  ORDER BY g.id ASC
  FOR UPDATE;

  -- 3. Lock user row and verify existence
  PERFORM 1
  FROM public.users u
  WHERE u.id = v_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User % not found', v_target_user_id
      USING ERRCODE = 'P0002';
  END IF;

  -- 4. Verify zero group_balances.balance_cents across all groups
  IF EXISTS (
    SELECT 1
    FROM public.group_balances gb
    WHERE gb.user_id = v_target_user_id
      AND gb.balance_cents <> 0
  ) THEN
    RAISE EXCEPTION 'Account deletion is blocked while user % has non-zero group balances', v_target_user_id
      USING ERRCODE = 'P0001';
  END IF;

  -- 5. Promote oldest ACTIVE member if user is sole ADMIN, then remove memberships in non-archived groups
  FOR v_group_rec IN
    SELECT gm.group_id, gm.role, gm.status, g.status AS group_status
    FROM public.group_members gm
    JOIN public.groups g ON g.id = gm.group_id
    WHERE gm.user_id = v_target_user_id
    ORDER BY gm.group_id ASC
  LOOP
    IF v_group_rec.group_status <> 'ARCHIVED' THEN
      IF v_group_rec.role = 'ADMIN' AND v_group_rec.status = 'ACTIVE' THEN
        IF NOT EXISTS (
          SELECT 1
          FROM public.group_members other_admin
          WHERE other_admin.group_id = v_group_rec.group_id
            AND other_admin.user_id <> v_target_user_id
            AND other_admin.status = 'ACTIVE'
            AND other_admin.role = 'ADMIN'
        ) THEN
          v_successor_id := NULL;
          SELECT other_member.user_id
          INTO v_successor_id
          FROM public.group_members other_member
          WHERE other_member.group_id = v_group_rec.group_id
            AND other_member.user_id <> v_target_user_id
            AND other_member.status = 'ACTIVE'
          ORDER BY other_member.joined_at ASC, other_member.user_id ASC
          LIMIT 1;

          IF v_successor_id IS NOT NULL THEN
            UPDATE public.group_members
            SET role = 'ADMIN'
            WHERE group_id = v_group_rec.group_id
              AND user_id = v_successor_id;
          END IF;
        END IF;
      END IF;

      DELETE FROM public.group_members
      WHERE group_id = v_group_rec.group_id
        AND user_id = v_target_user_id;
    END IF;
  END LOOP;

  -- 6. Delete user-owned settings, payout handles, and notifications
  DELETE FROM public.user_settings WHERE user_id = v_target_user_id;
  DELETE FROM public.settlement_handles WHERE user_id = v_target_user_id;
  DELETE FROM public.notifications WHERE user_id = v_target_user_id;

  -- 7. Check for historical ON DELETE RESTRICT ledger references; anonymize or hard-delete
  v_has_historical_refs := (
    EXISTS (
      SELECT 1 FROM public.expenses
      WHERE created_by = v_target_user_id OR paid_by = v_target_user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.expense_adjustments
      WHERE created_by = v_target_user_id OR paid_by = v_target_user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.expense_revisions
      WHERE updated_by = v_target_user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.expense_reports
      WHERE paid_by = v_target_user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.settlements
      WHERE payer_id = v_target_user_id OR recipient_id = v_target_user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.reminder_logs
      WHERE creditor_id = v_target_user_id OR debtor_id = v_target_user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.group_invites
      WHERE invited_by = v_target_user_id
    )
    OR EXISTS (
      SELECT 1
      FROM public.group_members gm
      JOIN public.groups g ON g.id = gm.group_id
      WHERE gm.user_id = v_target_user_id
        AND g.status = 'ARCHIVED'
    )
  );

  IF v_has_historical_refs THEN
    UPDATE public.users
    SET
      full_name = 'Deleted User',
      email = 'deleted+' || v_target_user_id::TEXT || '@deleted.ledgersplit.local',
      phone_number = NULL,
      phone_verified = FALSE,
      personal_share_cap_cents = NULL,
      updated_at = NOW()
    WHERE id = v_target_user_id;

    v_anonymized := TRUE;
  ELSE
    BEGIN
      DELETE FROM public.expense_adjustments WHERE created_by = v_target_user_id OR paid_by = v_target_user_id;
      DELETE FROM public.expense_reports WHERE paid_by = v_target_user_id;
      DELETE FROM public.expense_revisions WHERE updated_by = v_target_user_id;
      DELETE FROM public.expenses WHERE created_by = v_target_user_id OR paid_by = v_target_user_id;
      DELETE FROM public.group_invites WHERE invited_by = v_target_user_id;
      DELETE FROM public.reminder_logs WHERE creditor_id = v_target_user_id OR debtor_id = v_target_user_id;
      DELETE FROM public.settlements WHERE payer_id = v_target_user_id OR recipient_id = v_target_user_id;

      FOR v_group_rec IN
        SELECT group_id FROM public.group_members WHERE user_id = v_target_user_id
      LOOP
        PERFORM public.recompute_group_read_models(v_group_rec.group_id);
      END LOOP;

      DELETE FROM public.users
      WHERE id = v_target_user_id;
      v_anonymized := FALSE;
    EXCEPTION WHEN foreign_key_violation THEN
      UPDATE public.users
      SET
        full_name = 'Deleted User',
        email = 'deleted+' || v_target_user_id::TEXT || '@deleted.ledgersplit.local',
        phone_number = NULL,
        phone_verified = FALSE,
        personal_share_cap_cents = NULL,
        updated_at = NOW()
      WHERE id = v_target_user_id;

      v_anonymized := TRUE;
    END;
  END IF;

  RETURN jsonb_build_object(
    'deleted_user_id', v_target_user_id,
    'anonymized', v_anonymized
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_account_atomic(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_atomic(UUID) TO authenticated, service_role;
