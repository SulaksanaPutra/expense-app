-- Issue #133: Fix pg_trigger_depth() > 0 bypass in departure/archive triggers
-- and fix enforce_expense_invariants() cascading delete & lock-only update behavior.

-- 1. Fix reject_writes_to_archived_group: depth 1 is direct DELETE; depth > 1 is cascading DELETE
CREATE OR REPLACE FUNCTION public.reject_writes_to_archived_group()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_group_id UUID;
  v_status TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD;
    END IF;
    v_group_id := OLD.group_id;
  ELSE
    v_group_id := NEW.group_id;
  END IF;

  SELECT status INTO v_status
  FROM public.groups
  WHERE id = v_group_id;

  IF v_status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'Group % is ARCHIVED and read-only; % on % is rejected',
      v_group_id, TG_OP, TG_TABLE_NAME;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Fix enforce_member_departure_balance_guard: enforce on direct DELETE (depth 1), skip on cascade (depth > 1)
CREATE OR REPLACE FUNCTION public.enforce_member_departure_balance_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_balance BIGINT;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;

  v_balance := public.get_member_net_balance_cents(OLD.group_id, OLD.user_id);
  IF v_balance <> 0 THEN
    RAISE EXCEPTION 'Cannot delete membership for user % in group % with non-zero balance (% cents); transition to FORMER_MEMBER instead',
      OLD.user_id, OLD.group_id, v_balance;
  END IF;

  RETURN OLD;
END;
$$;

-- 3. Fix enforce_expense_invariants:
--    (a) Allow cascading DELETE of locked expenses when parent group is deleted (pg_trigger_depth() > 1)
--    (b) Skip require_receipt_over_100 check on lock-only / soft-delete-only UPDATEs where amount_cents & receipt_url are unchanged
CREATE OR REPLACE FUNCTION public.enforce_expense_invariants()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_group_currency VARCHAR(3);
  v_require_receipt BOOLEAN;
  v_should_check_receipt BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_locked AND pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION 'Locked expenses are immutable and cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.is_locked THEN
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

  v_should_check_receipt := (
    TG_OP = 'INSERT'
    OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents
    OR NEW.receipt_url IS DISTINCT FROM OLD.receipt_url
  );

  IF v_require_receipt
    AND v_should_check_receipt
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
