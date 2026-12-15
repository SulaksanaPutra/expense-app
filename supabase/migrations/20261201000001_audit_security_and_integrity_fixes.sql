-- Audit Security, Concurrency & Integrity Fixes
-- Resolves: FIX-001 (watermark trigger), FIX-002 (claim_group_guest_member & locked expenses),
--           FIX-003 (immutable settlements & creator RLS tightening), PERF-003 (notifications index).

-- ============================================================================
-- 1. FIX-001: Only lock expenses on CONFIRMED settlements (INSERT or transition)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.lock_expenses_on_settlement_watermark()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'CONFIRMED'
     OR (TG_OP = 'UPDATE' AND OLD.status = 'CONFIRMED') THEN
    RETURN NEW;
  END IF;

  UPDATE public.expenses
  SET is_locked = TRUE
  WHERE group_id = NEW.group_id
    AND deleted_at IS NULL
    AND is_locked = FALSE
    AND expense_date <= NEW.settled_at
    AND (
      paid_by = NEW.payer_id
      OR EXISTS (
        SELECT 1
        FROM jsonb_array_elements(split_breakdown) AS elem
        WHERE (elem->>'user_id')::uuid = NEW.payer_id
          AND COALESCE((elem->>'share_cents')::bigint, 0) <> 0
      )
    )
    AND (
      paid_by = NEW.recipient_id
      OR EXISTS (
        SELECT 1
        FROM jsonb_array_elements(split_breakdown) AS elem
        WHERE (elem->>'user_id')::uuid = NEW.recipient_id
          AND COALESCE((elem->>'share_cents')::bigint, 0) <> 0
      )
    );

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.lock_expenses_on_settlement_watermark() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_settlements_lock_watermark_expenses ON public.settlements;
CREATE TRIGGER trg_settlements_lock_watermark_expenses
  AFTER INSERT OR UPDATE OF status ON public.settlements
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_expenses_on_settlement_watermark();

-- ============================================================================
-- 2. SEC-004: Enforce immutable settlement columns on UPDATE
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_settlement_immutable_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.group_id IS DISTINCT FROM NEW.group_id
     OR OLD.amount_cents IS DISTINCT FROM NEW.amount_cents
     OR OLD.currency IS DISTINCT FROM NEW.currency
     OR OLD.payment_rail IS DISTINCT FROM NEW.payment_rail
     OR OLD.settled_at IS DISTINCT FROM NEW.settled_at THEN
    RAISE EXCEPTION 'Settlement core financial fields are immutable and cannot be modified';
  END IF;

  IF (OLD.payer_id IS DISTINCT FROM NEW.payer_id OR OLD.recipient_id IS DISTINCT FROM NEW.recipient_id)
     AND current_setting('app.claiming_guest', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Settlement parties are immutable and cannot be modified';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_settlements_immutable_fields ON public.settlements;
CREATE TRIGGER trg_settlements_immutable_fields
  BEFORE UPDATE ON public.settlements
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_settlement_immutable_fields();

-- ============================================================================
-- 3. SEC-003: Tighten creator RLS bootstrap fallback (only when group has 0 members)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.group_has_members(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
  );
$$;

REVOKE EXECUTE ON FUNCTION public.group_has_members(UUID) FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "groups_select_members" ON public.groups;
CREATE POLICY "groups_select_members"
  ON public.groups
  FOR SELECT
  TO authenticated
  USING (
    public.is_group_member(id)
    OR (
      created_by = auth.uid()
      AND NOT public.group_has_members(id)
    )
  );

DROP POLICY IF EXISTS "group_members_insert_admin_or_creator" ON public.group_members;
CREATE POLICY "group_members_insert_admin_or_creator"
  ON public.group_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_admin(group_id)
    OR (
      user_id = auth.uid()
      AND role = 'ADMIN'
      AND status = 'ACTIVE'
      AND public.is_group_creator(group_id)
      AND public.is_group_not_archived(group_id)
      AND NOT public.group_has_members(group_id)
    )
  );

-- ============================================================================
-- 4. ARCH-003, QA-004, SEC-006: Fix claim_group_guest_member & locked expense guard
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_expense_invariants()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_group_currency VARCHAR(3);
  v_require_receipt BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_locked THEN
      RAISE EXCEPTION 'Locked expenses are immutable and cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.is_locked THEN
    IF current_setting('app.claiming_guest', true) = 'on'
       AND NEW.amount_cents = OLD.amount_cents
       AND NEW.group_id = OLD.group_id
       AND NEW.currency = OLD.currency
       AND NEW.expense_date = OLD.expense_date
       AND NEW.split_method = OLD.split_method
       AND NEW.is_locked = OLD.is_locked
       AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Locked expenses are immutable and cannot be modified';
  END IF;

  SELECT base_currency, require_receipt_over_100
  INTO v_group_currency, v_require_receipt
  FROM public.groups
  WHERE id = NEW.group_id;

  IF v_group_currency IS NULL THEN
    RAISE EXCEPTION 'Referenced group % does not exist', NEW.group_id;
  END IF;

  IF NEW.currency <> v_group_currency THEN
    RAISE EXCEPTION 'Expense currency (%) must match group base_currency (%)', NEW.currency, v_group_currency;
  END IF;

  IF v_require_receipt
     AND NEW.deleted_at IS NULL
     AND NEW.adjustment_for_expense_id IS NULL
     AND ABS(NEW.amount_cents) > 10000
     AND (NEW.receipt_url IS NULL OR btrim(NEW.receipt_url) = '')
  THEN
    RAISE EXCEPTION 'Receipt attachment is required for expenses over $100 in this group';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_group_guest_member(
  p_group_id UUID,
  p_guest_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_caller_email TEXT;
  v_guest_exists BOOLEAN := FALSE;
  v_caller_in_group BOOLEAN := FALSE;
  v_exp RECORD;
  v_new_breakdown JSONB;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_guest_user_id = v_caller THEN
    RAISE EXCEPTION 'Cannot claim your own account.';
  END IF;

  IF NOT public.is_group_not_archived(p_group_id) THEN
    RAISE EXCEPTION 'Cannot claim guest members in an archived group.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    JOIN public.users u ON u.id = gm.user_id
    WHERE gm.group_id = p_group_id
      AND gm.user_id = p_guest_user_id
      AND u.is_guest = TRUE
  ) INTO v_guest_exists;

  IF NOT v_guest_exists THEN
    RAISE EXCEPTION 'Guest member not found in this group.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.group_members
    WHERE group_id = p_group_id
      AND user_id = v_caller
      AND status = 'ACTIVE'
  ) INTO v_caller_in_group;

  IF NOT v_caller_in_group THEN
    RAISE EXCEPTION 'You must be an active member of this group to claim a guest.';
  END IF;

  IF NOT public.is_group_admin(p_group_id) THEN
    SELECT lower(btrim(email)) INTO v_caller_email
    FROM public.users
    WHERE id = v_caller;

    IF v_caller_email IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.group_invites gi
      WHERE gi.group_id = p_group_id
        AND lower(btrim(gi.invited_email)) = v_caller_email
        AND gi.status IN ('PENDING', 'ACCEPTED')
    ) THEN
      RAISE EXCEPTION 'Only a group admin or an invited user can claim a guest profile.';
    END IF;
  END IF;

  -- Authorize remapping of locked expenses and settlement parties within this transaction
  PERFORM set_config('app.claiming_guest', 'on', true);

  -- Reassign expenses paid_by & created_by
  UPDATE public.expenses
  SET paid_by = v_caller
  WHERE group_id = p_group_id AND paid_by = p_guest_user_id;

  UPDATE public.expenses
  SET created_by = v_caller
  WHERE group_id = p_group_id AND created_by = p_guest_user_id;

  -- Reassign and aggregate split_breakdown JSONB items by user_id
  FOR v_exp IN
    SELECT id, split_breakdown
    FROM public.expenses
    WHERE group_id = p_group_id
      AND split_breakdown::text LIKE '%' || p_guest_user_id::text || '%'
  LOOP
    SELECT COALESCE(
      jsonb_agg(
        jsonb_strip_nulls(
          jsonb_build_object(
            'user_id', agg.uid,
            'share_cents', agg.total_share_cents,
            'percentage', agg.total_percentage,
            'shares', agg.total_shares
          )
        )
      ),
      '[]'::jsonb
    )
    INTO v_new_breakdown
    FROM (
      SELECT
        CASE
          WHEN elem->>'user_id' = p_guest_user_id::text THEN v_caller::text
          ELSE elem->>'user_id'
        END AS uid,
        SUM(COALESCE((elem->>'share_cents')::bigint, 0))::bigint AS total_share_cents,
        CASE
          WHEN bool_or(elem ? 'percentage')
          THEN SUM(COALESCE((elem->>'percentage')::numeric, 0))
          ELSE NULL
        END AS total_percentage,
        CASE
          WHEN bool_or(elem ? 'shares')
          THEN SUM(COALESCE((elem->>'shares')::numeric, 0))
          ELSE NULL
        END AS total_shares
      FROM jsonb_array_elements(v_exp.split_breakdown) AS elem
      GROUP BY 1
    ) AS agg;

    UPDATE public.expenses
    SET split_breakdown = v_new_breakdown
    WHERE id = v_exp.id;
  END LOOP;

  -- Delete pairwise settlements between guest and caller to prevent payer_id = recipient_id
  DELETE FROM public.settlements
  WHERE group_id = p_group_id
    AND (
      (payer_id = p_guest_user_id AND recipient_id = v_caller)
      OR (payer_id = v_caller AND recipient_id = p_guest_user_id)
    );

  -- Reassign remaining settlements
  UPDATE public.settlements
  SET payer_id = v_caller
  WHERE group_id = p_group_id AND payer_id = p_guest_user_id;

  UPDATE public.settlements
  SET recipient_id = v_caller
  WHERE group_id = p_group_id AND recipient_id = p_guest_user_id;

  -- Remove guest membership & placeholder user if no other memberships remain
  DELETE FROM public.group_members
  WHERE group_id = p_group_id AND user_id = p_guest_user_id;

  DELETE FROM public.users
  WHERE id = p_guest_user_id
    AND is_guest = TRUE
    AND NOT EXISTS (
      SELECT 1 FROM public.group_members WHERE user_id = p_guest_user_id
    );

  RETURN TRUE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_group_guest_member(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_group_guest_member(UUID, UUID) TO authenticated;

-- ============================================================================
-- 5. PERF-003: Index on notifications(group_id, type)
-- ============================================================================

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_group_type
  ON public.notifications(group_id, type)
  WHERE group_id IS NOT NULL;
