-- Move the 7 SECURITY DEFINER RLS helper functions out of public into a
-- non-exposed private schema so uthenticated can evaluate RLS policies
-- without exposing SECURITY DEFINER functions on /rest/v1/rpc/* (Splinter 0029),
-- and restrict public.create_group_guest_member to service_role only.

SET lock_timeout = '1s';
SET statement_timeout = '5s';

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_group_member(
  p_group_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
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
      AND gm.user_id = p_user_id
      AND gm.status IN ('ACTIVE', 'FORMER_MEMBER')
  );
$$;

REVOKE EXECUTE ON FUNCTION private.is_group_member(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_group_member(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_active_group_member(
  p_group_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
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
      AND gm.user_id = p_user_id
      AND gm.status = 'ACTIVE'
  );
$$;

REVOKE EXECUTE ON FUNCTION private.is_active_group_member(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_active_group_member(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_group_admin(
  p_group_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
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
      AND gm.user_id = p_user_id
      AND gm.role = 'ADMIN'
      AND gm.status = 'ACTIVE'
  );
$$;

REVOKE EXECUTE ON FUNCTION private.is_group_admin(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_group_admin(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_group_not_archived(
  p_group_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.groups g
    WHERE g.id = p_group_id
      AND g.status <> 'ARCHIVED'
  );
$$;

REVOKE EXECUTE ON FUNCTION private.is_group_not_archived(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_group_not_archived(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.user_has_unsettled_group_balance(
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.user_id = p_user_id
      AND public.get_member_net_balance_cents(gm.group_id, p_user_id) <> 0
  );
$$;

REVOKE EXECUTE ON FUNCTION private.user_has_unsettled_group_balance(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.user_has_unsettled_group_balance(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_group_creator(
  p_group_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.groups g
    WHERE g.id = p_group_id
      AND g.created_by = p_user_id
  );
$$;

REVOKE EXECUTE ON FUNCTION private.is_group_creator(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_group_creator(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.group_has_members(p_group_id UUID)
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

REVOKE EXECUTE ON FUNCTION private.group_has_members(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.group_has_members(UUID) TO authenticated, service_role;

-- Update active RLS policies to reference private.* helpers
DROP POLICY IF EXISTS "billing_cycles_delete_admin_only" ON public.billing_cycles;
CREATE POLICY "billing_cycles_delete_admin_only"
  ON public.billing_cycles
  FOR DELETE
  TO authenticated
  USING (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  );

DROP POLICY IF EXISTS "billing_cycles_insert_admin_only" ON public.billing_cycles;
CREATE POLICY "billing_cycles_insert_admin_only"
  ON public.billing_cycles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  );

DROP POLICY IF EXISTS "billing_cycles_select_members" ON public.billing_cycles;
CREATE POLICY "billing_cycles_select_members"
  ON public.billing_cycles
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "billing_cycles_update_admin_only" ON public.billing_cycles;
CREATE POLICY "billing_cycles_update_admin_only"
  ON public.billing_cycles
  FOR UPDATE
  TO authenticated
  USING (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  )
  WITH CHECK (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  );

DROP POLICY IF EXISTS "expense_adjustments_insert_active_member" ON public.expense_adjustments;
CREATE POLICY "expense_adjustments_insert_active_member" ON public.expense_adjustments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_active_group_member(group_id)
    AND private.is_group_not_archived(group_id)
    AND created_by = (select auth.uid())
    AND (
      private.is_group_admin(group_id)
      OR EXISTS (
        SELECT 1
        FROM public.group_settings gs
        WHERE gs.group_id = expense_adjustments.group_id
          AND gs.allow_any_member_add_expense = TRUE
      )
    )
  );

DROP POLICY IF EXISTS "expense_adjustments_select_members" ON public.expense_adjustments;
CREATE POLICY "expense_adjustments_select_members"
  ON public.expense_adjustments
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "expense_reports_select_members" ON public.expense_reports;
CREATE POLICY "expense_reports_select_members"
  ON public.expense_reports
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "expense_revisions_insert_editor" ON public.expense_revisions;
CREATE POLICY "expense_revisions_insert_editor" ON public.expense_revisions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    updated_by = (select auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.expenses e
      WHERE e.id = expense_id
        AND private.is_group_not_archived(e.group_id)
        AND (
          private.is_group_admin(e.group_id)
          OR (private.is_active_group_member(e.group_id) AND e.created_by = (select auth.uid()))
        )
    )
  );

DROP POLICY IF EXISTS "expense_revisions_select_members" ON public.expense_revisions;
CREATE POLICY "expense_revisions_select_members"
  ON public.expense_revisions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.expenses e
      WHERE e.id = expense_id
        AND private.is_group_member(e.group_id)
    )
  );

DROP POLICY IF EXISTS "expenses_delete_admin_only_unlocked" ON public.expenses;
CREATE POLICY "expenses_delete_admin_only_unlocked"
  ON public.expenses
  FOR DELETE
  TO authenticated
  USING (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
    AND is_locked = FALSE
  );

DROP POLICY IF EXISTS "expenses_insert_active_member" ON public.expenses;
CREATE POLICY "expenses_insert_active_member" ON public.expenses
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_active_group_member(group_id)
    AND private.is_group_not_archived(group_id)
    AND created_by = (select auth.uid())
    AND (
      private.is_group_admin(group_id)
      OR EXISTS (
        SELECT 1
        FROM public.group_settings gs
        WHERE gs.group_id = expenses.group_id
          AND gs.allow_any_member_add_expense = TRUE
      )
    )
  );

DROP POLICY IF EXISTS "expenses_select_members" ON public.expenses;
CREATE POLICY "expenses_select_members"
  ON public.expenses
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "expenses_update_creator_or_admin_unlocked" ON public.expenses;
CREATE POLICY "expenses_update_creator_or_admin_unlocked" ON public.expenses
  FOR UPDATE
  TO authenticated
  USING (
    private.is_group_not_archived(group_id)
    AND is_locked = FALSE
    AND (
      private.is_group_admin(group_id)
      OR (private.is_active_group_member(group_id) AND created_by = (select auth.uid()))
    )
  )
  WITH CHECK (
    private.is_group_not_archived(group_id)
    AND (
      private.is_group_admin(group_id)
      OR (private.is_active_group_member(group_id) AND created_by = (select auth.uid()))
    )
  );

DROP POLICY IF EXISTS "group_audit_logs_insert_members" ON public.group_audit_logs;
CREATE POLICY "group_audit_logs_insert_members" ON public.group_audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_group_member(group_id)
    AND (
      private.is_group_not_archived(group_id)
      OR (
        private.is_group_admin(group_id)
        AND event_type IN ('GROUP_ARCHIVED', 'GROUP_UNARCHIVED')
      )
    )
    AND (actor_id IS NULL OR actor_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS "group_audit_logs_select_members" ON public.group_audit_logs;
CREATE POLICY "group_audit_logs_select_members"
  ON public.group_audit_logs
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "group_balances_select_members" ON public.group_balances;
CREATE POLICY "group_balances_select_members"
  ON public.group_balances
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "group_cycle_summaries_select_members" ON public.group_cycle_summaries;
CREATE POLICY "group_cycle_summaries_select_members"
  ON public.group_cycle_summaries
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "group_debts_select_members" ON public.group_debts;
CREATE POLICY "group_debts_select_members"
  ON public.group_debts
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "group_invites_delete_admin_only" ON public.group_invites;
CREATE POLICY "group_invites_delete_admin_only"
  ON public.group_invites
  FOR DELETE
  TO authenticated
  USING (private.is_group_admin(group_id));

DROP POLICY IF EXISTS "group_invites_insert_admin_only" ON public.group_invites;
CREATE POLICY "group_invites_insert_admin_only" ON public.group_invites
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
    AND invited_by = (select auth.uid())
  );

DROP POLICY IF EXISTS "group_invites_select_members" ON public.group_invites;
CREATE POLICY "group_invites_select_members"
  ON public.group_invites
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "group_invites_update_admin_only" ON public.group_invites;
CREATE POLICY "group_invites_update_admin_only"
  ON public.group_invites
  FOR UPDATE
  TO authenticated
  USING (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  )
  WITH CHECK (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  );

DROP POLICY IF EXISTS "group_members_delete_admin_or_self_leave" ON public.group_members;
CREATE POLICY "group_members_delete_admin_or_self_leave" ON public.group_members
  FOR DELETE
  TO authenticated
  USING (
    (
      private.is_group_admin(group_id)
      OR (user_id = (select auth.uid()) AND status = 'ACTIVE')
    )
    AND private.is_group_not_archived(group_id)
  );

DROP POLICY IF EXISTS "group_members_insert_admin_or_creator" ON public.group_members;
CREATE POLICY "group_members_insert_admin_or_creator" ON public.group_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_group_admin(group_id)
    OR (
      user_id = (select auth.uid())
      AND role = 'ADMIN'
      AND status = 'ACTIVE'
      AND private.is_group_creator(group_id)
      AND private.is_group_not_archived(group_id)
      AND NOT private.group_has_members(group_id)
    )
  );

DROP POLICY IF EXISTS "group_members_select_members" ON public.group_members;
CREATE POLICY "group_members_select_members"
  ON public.group_members
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "group_members_update_admin_only" ON public.group_members;
CREATE POLICY "group_members_update_admin_only"
  ON public.group_members
  FOR UPDATE
  TO authenticated
  USING (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  )
  WITH CHECK (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  );

DROP POLICY IF EXISTS "group_settings_delete_admin_only" ON public.group_settings;
CREATE POLICY "group_settings_delete_admin_only"
  ON public.group_settings
  FOR DELETE
  TO authenticated
  USING (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  );

DROP POLICY IF EXISTS "group_settings_insert_admin_or_creator" ON public.group_settings;
CREATE POLICY "group_settings_insert_admin_or_creator"
  ON public.group_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_group_not_archived(group_id)
    AND (
      private.is_group_admin(group_id)
      OR (
        private.is_group_creator(group_id)
        AND NOT private.group_has_members(group_id)
      )
    )
  );

DROP POLICY IF EXISTS "group_settings_select_members" ON public.group_settings;
CREATE POLICY "group_settings_select_members"
  ON public.group_settings
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "group_settings_update_admin_only" ON public.group_settings;
CREATE POLICY "group_settings_update_admin_only"
  ON public.group_settings
  FOR UPDATE
  TO authenticated
  USING (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  )
  WITH CHECK (
    private.is_group_admin(group_id)
    AND private.is_group_not_archived(group_id)
  );

DROP POLICY IF EXISTS "groups_delete_admin_only" ON public.groups;
CREATE POLICY "groups_delete_admin_only"
  ON public.groups
  FOR DELETE
  TO authenticated
  USING (private.is_group_admin(id));

DROP POLICY IF EXISTS "groups_select_members" ON public.groups;
CREATE POLICY "groups_select_members" ON public.groups
  FOR SELECT
  TO authenticated
  USING (
    private.is_group_member(id)
    OR (
      created_by = (select auth.uid())
      AND NOT private.group_has_members(id)
    )
  );

DROP POLICY IF EXISTS "groups_update_admin_only" ON public.groups;
CREATE POLICY "groups_update_admin_only"
  ON public.groups
  FOR UPDATE
  TO authenticated
  USING (private.is_group_admin(id))
  WITH CHECK (private.is_group_admin(id));

DROP POLICY IF EXISTS "notifications_insert_group_member" ON public.notifications;
CREATE POLICY "notifications_insert_group_member" ON public.notifications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    group_id IS NOT NULL
    AND private.is_group_not_archived(group_id)
    AND (private.is_active_group_member(group_id) OR private.is_group_admin(group_id))
    AND private.is_group_member(group_id, user_id)
    AND (actor_id IS NULL OR actor_id = (select auth.uid()))
  );

DROP POLICY IF EXISTS "reminder_logs_insert_active_creditor" ON public.reminder_logs;
CREATE POLICY "reminder_logs_insert_active_creditor" ON public.reminder_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_active_group_member(group_id)
    AND private.is_group_not_archived(group_id)
    AND creditor_id = (select auth.uid())
  );

DROP POLICY IF EXISTS "reminder_logs_select_members" ON public.reminder_logs;
CREATE POLICY "reminder_logs_select_members" ON public.reminder_logs
  FOR SELECT
  TO authenticated
  USING (
    private.is_group_member(group_id)
    AND (
      creditor_id = (select auth.uid())
      OR debtor_id = (select auth.uid())
      OR private.is_group_admin(group_id)
    )
  );

DROP POLICY IF EXISTS "settlements_delete_pending_actor" ON public.settlements;
CREATE POLICY "settlements_delete_pending_actor" ON public.settlements
  FOR DELETE
  TO authenticated
  USING (
    private.is_group_not_archived(group_id)
    AND status = 'PENDING_CONFIRMATION'
    AND (
      payer_id = (select auth.uid())
      OR recipient_id = (select auth.uid())
      OR private.is_group_admin(group_id)
    )
  );

DROP POLICY IF EXISTS "settlements_insert_actor" ON public.settlements;
CREATE POLICY "settlements_insert_actor" ON public.settlements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_group_not_archived(group_id)
    AND payer_id <> recipient_id
    AND EXISTS (
      SELECT 1 FROM public.group_members gm
      WHERE gm.group_id = settlements.group_id
        AND gm.user_id = settlements.payer_id
    )
    AND EXISTS (
      SELECT 1 FROM public.group_members gm
      WHERE gm.group_id = settlements.group_id
        AND gm.user_id = settlements.recipient_id
    )
    AND (
      (
        (recipient_id = (select auth.uid()) OR private.is_group_admin(group_id))
        AND status IN ('CONFIRMED', 'PENDING_CONFIRMATION')
      )
      OR (
        payer_id = (select auth.uid())
        AND status = 'PENDING_CONFIRMATION'
      )
    )
  );

DROP POLICY IF EXISTS "settlements_insert_member_self_involved" ON public.settlements;
CREATE POLICY "settlements_insert_member_self_involved"
  ON public.settlements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_group_member(group_id)
    AND private.is_group_not_archived(group_id)
    AND (
      payer_id = auth.uid()
      OR recipient_id = auth.uid()
      OR private.is_group_admin(group_id)
    )
  );

DROP POLICY IF EXISTS "settlements_select_members" ON public.settlements;
CREATE POLICY "settlements_select_members"
  ON public.settlements
  FOR SELECT
  TO authenticated
  USING (private.is_group_member(group_id));

DROP POLICY IF EXISTS "settlements_update_confirm_creditor_or_admin" ON public.settlements;
CREATE POLICY "settlements_update_confirm_creditor_or_admin" ON public.settlements
  FOR UPDATE
  TO authenticated
  USING (
    private.is_group_not_archived(group_id)
    AND status = 'PENDING_CONFIRMATION'
    AND (recipient_id = (select auth.uid()) OR private.is_group_admin(group_id))
  )
  WITH CHECK (
    private.is_group_not_archived(group_id)
    AND status = 'CONFIRMED'
    AND (recipient_id = (select auth.uid()) OR private.is_group_admin(group_id))
  );

DROP POLICY IF EXISTS "users_delete_self" ON public.users;
CREATE POLICY "users_delete_self" ON public.users
  FOR DELETE
  TO authenticated
  USING (
    id = (select auth.uid())
    AND NOT private.user_has_unsettled_group_balance((select auth.uid()))
  );

DROP POLICY IF EXISTS "receipts_select_owner_or_group_member" ON storage.objects;
CREATE POLICY "receipts_select_owner_or_group_member"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR (
        (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND private.is_group_member(((storage.foldername(name))[2])::uuid)
      )
    )
  );

-- Update SECURITY DEFINER RPCs (with SET search_path = '') to reference `private.*`
-- and ensure `create_group_guest_member` is restricted to `service_role`.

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

  IF NOT private.is_group_not_archived(p_group_id) THEN
    RAISE EXCEPTION 'Cannot add guest members to an archived group.';
  END IF;

  IF NOT private.is_active_group_member(p_group_id) THEN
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
GRANT EXECUTE ON FUNCTION public.create_group_guest_member(UUID, TEXT) TO service_role;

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

  IF NOT private.is_group_not_archived(p_group_id) THEN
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

  IF NOT private.is_group_admin(p_group_id) THEN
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

  PERFORM set_config('app.claiming_guest', 'on', true);

  UPDATE public.expenses
  SET paid_by = v_caller
  WHERE group_id = p_group_id AND paid_by = p_guest_user_id;

  UPDATE public.expenses
  SET created_by = v_caller
  WHERE group_id = p_group_id AND created_by = p_guest_user_id;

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

  UPDATE public.expense_reports
  SET paid_by = v_caller
  WHERE group_id = p_group_id AND paid_by = p_guest_user_id;

  UPDATE public.expense_revisions er
  SET updated_by = v_caller
  FROM public.expenses e
  WHERE er.expense_id = e.id
    AND e.group_id = p_group_id
    AND er.updated_by = p_guest_user_id;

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

  DELETE FROM public.settlements
  WHERE group_id = p_group_id
    AND (
      (payer_id = p_guest_user_id AND recipient_id = v_caller)
      OR (payer_id = v_caller AND recipient_id = p_guest_user_id)
    );

  UPDATE public.settlements
  SET payer_id = v_caller
  WHERE group_id = p_group_id AND payer_id = p_guest_user_id;

  UPDATE public.settlements
  SET recipient_id = v_caller
  WHERE group_id = p_group_id AND recipient_id = p_guest_user_id;

  DELETE FROM public.group_members
  WHERE group_id = p_group_id AND user_id = p_guest_user_id;

  PERFORM public.recompute_group_read_models(p_group_id);

  UPDATE public.group_invites
  SET invited_by = v_caller
  WHERE group_id = p_group_id
    AND invited_by = p_guest_user_id;

  DELETE FROM public.group_invites
  WHERE invited_by = p_guest_user_id;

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
GRANT EXECUTE ON FUNCTION public.claim_group_guest_member(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.verify_receipt_upload_access(
  p_group_id UUID,
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_group_status TEXT;
  v_allow_any_member_add_expense BOOLEAN := TRUE;
BEGIN
  IF v_caller_id IS NULL OR v_caller_id <> p_user_id THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_active_group_member(p_group_id, p_user_id) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT g.status
    INTO v_group_status
    FROM public.groups AS g
   WHERE g.id = p_group_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GROUP_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT gs.allow_any_member_add_expense
    INTO v_allow_any_member_add_expense
    FROM public.group_settings AS gs
   WHERE gs.group_id = p_group_id;

  IF NOT FOUND THEN
    v_allow_any_member_add_expense := TRUE;
  END IF;

  RETURN jsonb_build_object(
    'group_status', v_group_status,
    'allow_any_member_add_expense', v_allow_any_member_add_expense
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.verify_receipt_upload_access(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_receipt_upload_access(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.create_group_invite_atomic(
  p_group_id UUID,
  p_user_id UUID,
  p_invited_email TEXT,
  p_expires_at TIMESTAMPTZ,
  p_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_group RECORD;
  v_invite public.group_invites;
  v_token TEXT;
BEGIN
  IF v_caller_id IS NULL OR v_caller_id <> p_user_id THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_group_admin(p_group_id, p_user_id) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT g.id, g.slug, g.status, g.invite_token_version
    INTO v_group
    FROM public.groups AS g
   WHERE g.id = p_group_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GROUP_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_group.status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'GROUP_ARCHIVED' USING ERRCODE = 'P0001';
  END IF;

  v_token := COALESCE(
    NULLIF(p_token, ''),
    replace(gen_random_uuid()::TEXT, '-', '')
  );

  INSERT INTO public.group_invites (
    group_id,
    invited_email,
    invited_by,
    token,
    status,
    expires_at
  )
  VALUES (
    v_group.id,
    lower(trim(p_invited_email)),
    p_user_id,
    v_token,
    'PENDING',
    p_expires_at
  )
  RETURNING * INTO v_invite;

  RETURN jsonb_build_object(
    'invite', to_jsonb(v_invite),
    'group_slug', v_group.slug
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_group_invite_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_group_invite_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, TEXT) TO service_role;


-- Revoke authenticated/anon/public EXECUTE on legacy public.* RLS helper functions
-- now that all RLS policies and RPCs reference private.*.
REVOKE EXECUTE ON FUNCTION public.is_group_member(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_group_member(UUID, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.is_active_group_member(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_group_member(UUID, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.is_group_admin(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_group_admin(UUID, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.is_group_not_archived(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_group_not_archived(UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.user_has_unsettled_group_balance(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_has_unsettled_group_balance(UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.is_group_creator(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_group_creator(UUID, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.group_has_members(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.group_has_members(UUID) TO service_role;
