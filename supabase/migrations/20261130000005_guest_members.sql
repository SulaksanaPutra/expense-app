-- Wave 2 (#5): Guest / Placeholder Members
-- Allows creating placeholder members by name before they sign up, and claiming
-- their full group/expense/settlement history when a real user joins later.

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_id_fkey;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS guest_created_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.create_group_guest_member(
  p_group_id UUID,
  p_name TEXT
)
RETURNS TABLE(user_id UUID, full_name TEXT, is_guest BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_clean_name TEXT := btrim(COALESCE(p_name, ''));
  v_guest_id UUID := gen_random_uuid();
  v_guest_email TEXT;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF v_clean_name = '' OR char_length(v_clean_name) > 80 THEN
    RAISE EXCEPTION 'Guest name must be between 1 and 80 characters.';
  END IF;

  IF NOT public.is_group_not_archived(p_group_id) THEN
    RAISE EXCEPTION 'Cannot add guest members to an archived group.';
  END IF;

  IF NOT public.is_active_group_member(p_group_id) THEN
    RAISE EXCEPTION 'Only active group members can add guest members.';
  END IF;

  v_guest_email := 'guest+' || v_guest_id::text || '@guest.ledgersplit.local';

  INSERT INTO public.users (
    id,
    full_name,
    email,
    is_guest,
    guest_created_by
  )
  VALUES (
    v_guest_id,
    v_clean_name,
    v_guest_email,
    TRUE,
    v_caller
  );

  INSERT INTO public.group_members (
    group_id,
    user_id,
    role,
    status,
    share_percentage,
    share_units
  )
  VALUES (
    p_group_id,
    v_guest_id,
    'MEMBER',
    'ACTIVE',
    0.00,
    1
  );

  RETURN QUERY SELECT v_guest_id, v_clean_name, TRUE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_group_guest_member(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_group_guest_member(UUID, TEXT) TO authenticated;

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

  -- Reassign expenses paid_by & created_by
  UPDATE public.expenses
  SET paid_by = v_caller
  WHERE group_id = p_group_id AND paid_by = p_guest_user_id;

  UPDATE public.expenses
  SET created_by = v_caller
  WHERE group_id = p_group_id AND created_by = p_guest_user_id;

  -- Reassign split_breakdown JSONB items referencing p_guest_user_id
  FOR v_exp IN
    SELECT id, split_breakdown
    FROM public.expenses
    WHERE group_id = p_group_id
      AND split_breakdown::text LIKE '%' || p_guest_user_id::text || '%'
  LOOP
    SELECT COALESCE(
      jsonb_agg(
        CASE
          WHEN elem->>'user_id' = p_guest_user_id::text
          THEN jsonb_set(elem, '{user_id}', to_jsonb(v_caller::text))
          ELSE elem
        END
      ),
      '[]'::jsonb
    )
    INTO v_new_breakdown
    FROM jsonb_array_elements(v_exp.split_breakdown) AS elem;

    UPDATE public.expenses
    SET split_breakdown = v_new_breakdown
    WHERE id = v_exp.id;
  END LOOP;

  -- Reassign settlements
  UPDATE public.settlements
  SET payer_id = v_caller
  WHERE group_id = p_group_id AND payer_id = p_guest_user_id;

  UPDATE public.settlements
  SET recipient_id = v_caller
  WHERE group_id = p_group_id AND recipient_id = p_guest_user_id;

  -- Reassign recurring rules
  UPDATE public.recurring_rules
  SET paid_by = v_caller
  WHERE group_id = p_group_id AND paid_by = p_guest_user_id;

  UPDATE public.recurring_rules
  SET created_by = v_caller
  WHERE group_id = p_group_id AND created_by = p_guest_user_id;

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
