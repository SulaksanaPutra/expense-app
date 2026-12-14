-- Issue #135: Atomic self-leave RPC (public.leave_group_atomic) & base_currency ledger guard

CREATE OR REPLACE FUNCTION public.leave_group_atomic(
  p_group_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_group_status TEXT;
  v_split_mode TEXT;
  v_member_role TEXT;
  v_member_status TEXT;
  v_balance BIGINT;
  v_other_admin_count INTEGER;
  v_successor_id UUID;
  v_remaining_active INTEGER;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated user required' USING ERRCODE = '42501';
  END IF;

  SELECT g.status, g.split_mode
  INTO v_group_status, v_split_mode
  FROM public.groups g
  WHERE g.id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group % not found', p_group_id USING ERRCODE = 'P0002';
  END IF;

  IF v_group_status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'Archived groups are read-only' USING ERRCODE = 'P0001';
  END IF;

  SELECT gm.role, gm.status
  INTO v_member_role, v_member_status
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND OR v_member_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Active group membership required' USING ERRCODE = '42501';
  END IF;

  v_balance := public.get_member_net_balance_cents(p_group_id, v_user_id);
  IF v_balance <> 0 THEN
    RAISE EXCEPTION 'Cannot leave group with unsettled balance (% cents)', v_balance
      USING ERRCODE = 'P0001';
  END IF;

  IF v_member_role = 'ADMIN' THEN
    SELECT COUNT(*)
    INTO v_other_admin_count
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.user_id <> v_user_id
      AND gm.status = 'ACTIVE'
      AND gm.role = 'ADMIN';

    IF v_other_admin_count = 0 THEN
      SELECT gm.user_id
      INTO v_successor_id
      FROM public.group_members gm
      WHERE gm.group_id = p_group_id
        AND gm.user_id <> v_user_id
        AND gm.status = 'ACTIVE'
      ORDER BY gm.joined_at ASC, gm.user_id ASC
      LIMIT 1
      FOR UPDATE;

      IF v_successor_id IS NOT NULL THEN
        UPDATE public.group_members
        SET role = 'ADMIN'
        WHERE group_id = p_group_id
          AND user_id = v_successor_id;
      END IF;
    END IF;
  END IF;

  DELETE FROM public.group_members
  WHERE group_id = p_group_id
    AND user_id = v_user_id;

  SELECT COUNT(*)
  INTO v_remaining_active
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.status = 'ACTIVE';

  IF v_remaining_active > 0 THEN
    IF v_split_mode = 'EQUAL' THEN
      UPDATE public.group_members
      SET share_percentage = ROUND((100.0 / v_remaining_active)::NUMERIC, 2)
      WHERE group_id = p_group_id
        AND status = 'ACTIVE';
    ELSE
      UPDATE public.groups
      SET status = 'NEEDS_RATIO_UPDATE',
          updated_at = NOW()
      WHERE id = p_group_id;
    END IF;
  END IF;

  INSERT INTO public.group_audit_logs (
    group_id,
    actor_id,
    event_type,
    summary,
    metadata
  ) VALUES (
    p_group_id,
    v_user_id,
    'MEMBER_LEFT',
    'Member left the group',
    jsonb_build_object(
      'promoted_successor_id', v_successor_id,
      'remaining_active_members', v_remaining_active
    )
  );

  RETURN jsonb_build_object(
    'group_id', p_group_id,
    'user_id', v_user_id,
    'promoted_successor_id', v_successor_id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.leave_group_atomic(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_group_atomic(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_base_currency_change_with_ledger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.base_currency IS DISTINCT FROM OLD.base_currency THEN
    IF EXISTS (
      SELECT 1 FROM public.expenses e
      WHERE e.group_id = NEW.id AND e.deleted_at IS NULL
    ) OR EXISTS (
      SELECT 1 FROM public.settlements s
      WHERE s.group_id = NEW.id
    ) THEN
      RAISE EXCEPTION 'Cannot change group base_currency once expenses or settlements exist'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_groups_reject_base_currency_change_with_ledger ON public.groups;

CREATE TRIGGER trg_groups_reject_base_currency_change_with_ledger
  BEFORE UPDATE OF base_currency ON public.groups
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_base_currency_change_with_ledger();
