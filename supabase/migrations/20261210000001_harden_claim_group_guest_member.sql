-- Harden public.claim_group_guest_member(UUID, UUID):
-- 1. Reassign/clean up all non-cascading FK tables referencing public.users
--    (expense_adjustments, expense_reports, expense_revisions, reminder_logs)
--    before deleting the guest placeholder user.
-- 2. Call public.recompute_group_read_models(p_group_id) after mutating ledger tables.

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
  v_adj RECORD;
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

  -- Reassign and aggregate split_breakdown JSONB items by user_id on expenses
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

  -- Reassign expense_adjustments paid_by, created_by, and split_breakdown
  UPDATE public.expense_adjustments
  SET paid_by = v_caller
  WHERE group_id = p_group_id AND paid_by = p_guest_user_id;

  UPDATE public.expense_adjustments
  SET created_by = v_caller
  WHERE group_id = p_group_id AND created_by = p_guest_user_id;

  FOR v_adj IN
    SELECT id, split_breakdown
    FROM public.expense_adjustments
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
      FROM jsonb_array_elements(v_adj.split_breakdown) AS elem
      GROUP BY 1
    ) AS agg;

    UPDATE public.expense_adjustments
    SET split_breakdown = v_new_breakdown
    WHERE id = v_adj.id;
  END LOOP;

  -- Reassign expense_reports (ON DELETE RESTRICT on paid_by)
  UPDATE public.expense_reports
  SET paid_by = v_caller
  WHERE group_id = p_group_id AND paid_by = p_guest_user_id;

  -- Reassign expense_revisions updated_by
  UPDATE public.expense_revisions er
  SET updated_by = v_caller
  FROM public.expenses e
  WHERE er.expense_id = e.id
    AND e.group_id = p_group_id
    AND er.updated_by = p_guest_user_id;

  -- Clean up pairwise reminder_logs and reassign remaining creditor/debtor references
  DELETE FROM public.reminder_logs
  WHERE group_id = p_group_id
    AND (
      (creditor_id = p_guest_user_id AND debtor_id = v_caller)
      OR (creditor_id = v_caller AND debtor_id = p_guest_user_id)
    );

  UPDATE public.reminder_logs
  SET creditor_id = v_caller
  WHERE group_id = p_group_id AND creditor_id = p_guest_user_id;

  UPDATE public.reminder_logs
  SET debtor_id = v_caller
  WHERE group_id = p_group_id AND debtor_id = p_guest_user_id;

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

  -- Remove guest membership
  DELETE FROM public.group_members
  WHERE group_id = p_group_id AND user_id = p_guest_user_id;

  -- Recompute write-time read models after mutating ledger tables
  PERFORM public.recompute_group_read_models(p_group_id);

  -- Reassign or remove group_invites referencing the guest user
  UPDATE public.group_invites
  SET invited_by = v_caller
  WHERE group_id = p_group_id
    AND invited_by = p_guest_user_id;

  DELETE FROM public.group_invites
  WHERE invited_by = p_guest_user_id;

  -- Remove placeholder user if no other memberships remain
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
