-- Fix remaining Supabase splinter findings: auth_rls_init_plan (35), rls_enabled_no_policy (2),
-- function_search_path_mutable (6), authenticated_security_definer_function_executable (18),
-- and extension_in_public (pg_trgm).

-- 1. Wrap auth.<fn>() in (select auth.<fn>()) across 35 RLS policies (0003_auth_rls_initplan)
-- From 20261126000005_departure_guards_and_archive_rules.sql
DROP POLICY IF EXISTS "users_delete_self" ON public.users;
CREATE POLICY "users_delete_self" ON public.users
  FOR DELETE
  TO authenticated
  USING (
    id = (select auth.uid())
    AND NOT public.user_has_unsettled_group_balance((select auth.uid()))
  );

-- From 20261126000002_rls_policies.sql
DROP POLICY IF EXISTS "users_insert_self" ON public.users;
CREATE POLICY "users_insert_self" ON public.users
  FOR INSERT
  TO authenticated
  WITH CHECK (id = (select auth.uid()));

-- From 20261126000002_rls_policies.sql
DROP POLICY IF EXISTS "users_select_self_or_shared_group" ON public.users;
CREATE POLICY "users_select_self_or_shared_group" ON public.users
  FOR SELECT
  TO authenticated
  USING (
    id = (select auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.group_members gm_self
      JOIN public.group_members gm_peer
        ON gm_self.group_id = gm_peer.group_id
      WHERE gm_self.user_id = (select auth.uid())
        AND gm_peer.user_id = users.id
    )
  );

-- From 20261126000002_rls_policies.sql
DROP POLICY IF EXISTS "users_update_self" ON public.users;
CREATE POLICY "users_update_self" ON public.users
  FOR UPDATE
  TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (id = (select auth.uid()));

-- From 20261126000002_rls_policies.sql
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
        AND public.is_group_not_archived(e.group_id)
        AND (
          public.is_group_admin(e.group_id)
          OR (public.is_active_group_member(e.group_id) AND e.created_by = (select auth.uid()))
        )
    )
  );

-- From 20261126000002_rls_policies.sql
DROP POLICY IF EXISTS "reminder_logs_insert_active_creditor" ON public.reminder_logs;
CREATE POLICY "reminder_logs_insert_active_creditor" ON public.reminder_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_group_member(group_id)
    AND public.is_group_not_archived(group_id)
    AND creditor_id = (select auth.uid())
  );

-- From 20261126000002_rls_policies.sql
DROP POLICY IF EXISTS "reminder_logs_select_members" ON public.reminder_logs;
CREATE POLICY "reminder_logs_select_members" ON public.reminder_logs
  FOR SELECT
  TO authenticated
  USING (
    public.is_group_member(group_id)
    AND (
      creditor_id = (select auth.uid())
      OR debtor_id = (select auth.uid())
      OR public.is_group_admin(group_id)
    )
  );

-- From 20261127000003_notifications.sql
DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;
CREATE POLICY "notifications_delete_own" ON public.notifications
  FOR DELETE
  TO authenticated
  USING (user_id = (select auth.uid()));

-- From 20261127000003_notifications.sql
DROP POLICY IF EXISTS "notifications_insert_group_member" ON public.notifications;
CREATE POLICY "notifications_insert_group_member" ON public.notifications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    group_id IS NOT NULL
    AND public.is_group_not_archived(group_id)
    AND (public.is_active_group_member(group_id) OR public.is_group_admin(group_id))
    AND public.is_group_member(group_id, user_id)
    AND (actor_id IS NULL OR actor_id = (select auth.uid()))
  );

-- From 20261127000003_notifications.sql
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT
  TO authenticated
  USING (user_id = (select auth.uid()));

-- From 20261127000003_notifications.sql
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- From 20261128000002_v2_schema_migration.sql
DROP POLICY IF EXISTS "settlement_handles_delete_own" ON public.settlement_handles;
CREATE POLICY "settlement_handles_delete_own" ON public.settlement_handles
  FOR DELETE
  TO authenticated
  USING (user_id = (select auth.uid()));

-- From 20261128000002_v2_schema_migration.sql
DROP POLICY IF EXISTS "settlement_handles_insert_own" ON public.settlement_handles;
CREATE POLICY "settlement_handles_insert_own" ON public.settlement_handles
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

-- From 20261128000002_v2_schema_migration.sql
DROP POLICY IF EXISTS "settlement_handles_select_self_or_shared_group" ON public.settlement_handles;
CREATE POLICY "settlement_handles_select_self_or_shared_group" ON public.settlement_handles
  FOR SELECT
  TO authenticated
  USING (
    user_id = (select auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.group_members gm_self
      JOIN public.group_members gm_peer
        ON gm_self.group_id = gm_peer.group_id
      WHERE gm_self.user_id = (select auth.uid())
        AND gm_peer.user_id = settlement_handles.user_id
    )
  );

-- From 20261128000002_v2_schema_migration.sql
DROP POLICY IF EXISTS "settlement_handles_update_own" ON public.settlement_handles;
CREATE POLICY "settlement_handles_update_own" ON public.settlement_handles
  FOR UPDATE
  TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- From 20261126000005_departure_guards_and_archive_rules.sql
DROP POLICY IF EXISTS "group_audit_logs_insert_members" ON public.group_audit_logs;
CREATE POLICY "group_audit_logs_insert_members" ON public.group_audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_member(group_id)
    AND (
      public.is_group_not_archived(group_id)
      OR (
        public.is_group_admin(group_id)
        AND event_type IN ('GROUP_ARCHIVED', 'GROUP_UNARCHIVED')
      )
    )
    AND (actor_id IS NULL OR actor_id = (select auth.uid()))
  );

-- From 20261208000001_hard_cutover_settings_adjustments_revisions.sql
DROP POLICY IF EXISTS "expense_adjustments_insert_active_member" ON public.expense_adjustments;
CREATE POLICY "expense_adjustments_insert_active_member" ON public.expense_adjustments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_group_member(group_id)
    AND public.is_group_not_archived(group_id)
    AND created_by = (select auth.uid())
    AND (
      public.is_group_admin(group_id)
      OR EXISTS (
        SELECT 1
        FROM public.group_settings gs
        WHERE gs.group_id = expense_adjustments.group_id
          AND gs.allow_any_member_add_expense = TRUE
      )
    )
  );

-- From 20261208000001_hard_cutover_settings_adjustments_revisions.sql
DROP POLICY IF EXISTS "expenses_insert_active_member" ON public.expenses;
CREATE POLICY "expenses_insert_active_member" ON public.expenses
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_group_member(group_id)
    AND public.is_group_not_archived(group_id)
    AND created_by = (select auth.uid())
    AND (
      public.is_group_admin(group_id)
      OR EXISTS (
        SELECT 1
        FROM public.group_settings gs
        WHERE gs.group_id = expenses.group_id
          AND gs.allow_any_member_add_expense = TRUE
      )
    )
  );

-- From 20261126000002_rls_policies.sql
DROP POLICY IF EXISTS "expenses_update_creator_or_admin_unlocked" ON public.expenses;
CREATE POLICY "expenses_update_creator_or_admin_unlocked" ON public.expenses
  FOR UPDATE
  TO authenticated
  USING (
    public.is_group_not_archived(group_id)
    AND is_locked = FALSE
    AND (
      public.is_group_admin(group_id)
      OR (public.is_active_group_member(group_id) AND created_by = (select auth.uid()))
    )
  )
  WITH CHECK (
    public.is_group_not_archived(group_id)
    AND (
      public.is_group_admin(group_id)
      OR (public.is_active_group_member(group_id) AND created_by = (select auth.uid()))
    )
  );

-- From 20261130000006_settlement_pending_confirmation.sql
DROP POLICY IF EXISTS "settlements_delete_pending_actor" ON public.settlements;
CREATE POLICY "settlements_delete_pending_actor" ON public.settlements
  FOR DELETE
  TO authenticated
  USING (
    public.is_group_not_archived(group_id)
    AND status = 'PENDING_CONFIRMATION'
    AND (
      payer_id = (select auth.uid())
      OR recipient_id = (select auth.uid())
      OR public.is_group_admin(group_id)
    )
  );

-- From 20261130000006_settlement_pending_confirmation.sql
DROP POLICY IF EXISTS "settlements_insert_actor" ON public.settlements;
CREATE POLICY "settlements_insert_actor" ON public.settlements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_not_archived(group_id)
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
        (recipient_id = (select auth.uid()) OR public.is_group_admin(group_id))
        AND status IN ('CONFIRMED', 'PENDING_CONFIRMATION')
      )
      OR (
        payer_id = (select auth.uid())
        AND status = 'PENDING_CONFIRMATION'
      )
    )
  );

-- From 20261130000006_settlement_pending_confirmation.sql
DROP POLICY IF EXISTS "settlements_update_confirm_creditor_or_admin" ON public.settlements;
CREATE POLICY "settlements_update_confirm_creditor_or_admin" ON public.settlements
  FOR UPDATE
  TO authenticated
  USING (
    public.is_group_not_archived(group_id)
    AND status = 'PENDING_CONFIRMATION'
    AND (recipient_id = (select auth.uid()) OR public.is_group_admin(group_id))
  )
  WITH CHECK (
    public.is_group_not_archived(group_id)
    AND status = 'CONFIRMED'
    AND (recipient_id = (select auth.uid()) OR public.is_group_admin(group_id))
  );

-- From 20261201000002_sprint3_hardening.sql
DROP POLICY IF EXISTS "group_members_delete_admin_or_self_leave" ON public.group_members;
CREATE POLICY "group_members_delete_admin_or_self_leave" ON public.group_members
  FOR DELETE
  TO authenticated
  USING (
    (
      public.is_group_admin(group_id)
      OR (user_id = (select auth.uid()) AND status = 'ACTIVE')
    )
    AND public.is_group_not_archived(group_id)
  );

-- From 20261201000001_audit_security_and_integrity_fixes.sql
DROP POLICY IF EXISTS "group_members_insert_admin_or_creator" ON public.group_members;
CREATE POLICY "group_members_insert_admin_or_creator" ON public.group_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_admin(group_id)
    OR (
      user_id = (select auth.uid())
      AND role = 'ADMIN'
      AND status = 'ACTIVE'
      AND public.is_group_creator(group_id)
      AND public.is_group_not_archived(group_id)
      AND NOT public.group_has_members(group_id)
    )
  );

-- From 20261128000002_v2_schema_migration.sql
DROP POLICY IF EXISTS "group_invites_insert_admin_only" ON public.group_invites;
CREATE POLICY "group_invites_insert_admin_only" ON public.group_invites
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_admin(group_id)
    AND public.is_group_not_archived(group_id)
    AND invited_by = (select auth.uid())
  );

-- From 20261126000002_rls_policies.sql
DROP POLICY IF EXISTS "groups_insert_authenticated" ON public.groups;
CREATE POLICY "groups_insert_authenticated" ON public.groups
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) IS NOT NULL
    AND (created_by IS NULL OR created_by = (select auth.uid()))
  );

-- From 20261201000001_audit_security_and_integrity_fixes.sql
DROP POLICY IF EXISTS "groups_select_members" ON public.groups;
CREATE POLICY "groups_select_members" ON public.groups
  FOR SELECT
  TO authenticated
  USING (
    public.is_group_member(id)
    OR (
      created_by = (select auth.uid())
      AND NOT public.group_has_members(id)
    )
  );

-- From 20261208000001_hard_cutover_settings_adjustments_revisions.sql
DROP POLICY IF EXISTS "user_settings_delete_own" ON public.user_settings;
CREATE POLICY "user_settings_delete_own" ON public.user_settings
  FOR DELETE
  TO authenticated
  USING (user_id = (select auth.uid()));

-- From 20261208000001_hard_cutover_settings_adjustments_revisions.sql
DROP POLICY IF EXISTS "user_settings_insert_own" ON public.user_settings;
CREATE POLICY "user_settings_insert_own" ON public.user_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

-- From 20261208000001_hard_cutover_settings_adjustments_revisions.sql
DROP POLICY IF EXISTS "user_settings_select_own" ON public.user_settings;
CREATE POLICY "user_settings_select_own" ON public.user_settings
  FOR SELECT
  TO authenticated
  USING (user_id = (select auth.uid()));

-- From 20261208000001_hard_cutover_settings_adjustments_revisions.sql
DROP POLICY IF EXISTS "user_settings_update_own" ON public.user_settings;
CREATE POLICY "user_settings_update_own" ON public.user_settings
  FOR UPDATE
  TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- From 20261211000001_report_templates.sql
DROP POLICY IF EXISTS "report_templates_delete_own" ON public.report_templates;
CREATE POLICY "report_templates_delete_own" ON public.report_templates
  FOR DELETE
  TO authenticated
  USING (user_id = (select auth.uid()));

-- From 20261211000001_report_templates.sql
DROP POLICY IF EXISTS "report_templates_insert_own" ON public.report_templates;
CREATE POLICY "report_templates_insert_own" ON public.report_templates
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

-- From 20261211000001_report_templates.sql
DROP POLICY IF EXISTS "report_templates_select_own" ON public.report_templates;
CREATE POLICY "report_templates_select_own" ON public.report_templates
  FOR SELECT
  TO authenticated
  USING (user_id = (select auth.uid()));

-- From 20261211000001_report_templates.sql
DROP POLICY IF EXISTS "report_templates_update_own" ON public.report_templates;
CREATE POLICY "report_templates_update_own" ON public.report_templates
  FOR UPDATE
  TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- 2. Explicit deny policies for internal-only RLS tables (0008_rls_enabled_no_policy)
DROP POLICY IF EXISTS "api_rate_limits_deny_authenticated" ON public.api_rate_limits;
CREATE POLICY "api_rate_limits_deny_authenticated"
  ON public.api_rate_limits
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) IS NULL AND false)
  WITH CHECK ((select auth.uid()) IS NULL AND false);

DROP POLICY IF EXISTS "report_outbox_deny_authenticated" ON public.report_outbox;
CREATE POLICY "report_outbox_deny_authenticated"
  ON public.report_outbox
  FOR ALL
  TO authenticated
  USING ((select auth.uid()) IS NULL AND false)
  WITH CHECK ((select auth.uid()) IS NULL AND false);

-- 3. Pin search_path on trigger functions (0011_function_search_path_mutable)
ALTER FUNCTION public.enforce_settlement_currency() SET search_path = '';
ALTER FUNCTION public.set_updated_at() SET search_path = '';
ALTER FUNCTION public.reject_writes_to_archived_group() SET search_path = '';
ALTER FUNCTION public.enforce_member_departure_balance_guard() SET search_path = '';
ALTER FUNCTION public.ensure_single_default_settlement_handle() SET search_path = '';
ALTER FUNCTION public.enforce_settlement_immutable_fields() SET search_path = '';

-- 4. Restrict SECURITY DEFINER RPCs to service_role only (0029_authenticated_security_definer_function_executable)
REVOKE EXECUTE ON FUNCTION public.accept_group_invite_atomic(p_slug text, p_user_id uuid, p_token text, p_token_version integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_group_invite_atomic(p_slug text, p_user_id uuid, p_token text, p_token_version integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.claim_group_guest_member(p_group_id uuid, p_guest_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_group_guest_member(p_group_id uuid, p_guest_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.close_billing_cycle_atomic(p_group_id uuid, p_period_start date, p_period_end date, p_closed_by uuid, p_auto_settlements jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_billing_cycle_atomic(p_group_id uuid, p_period_start date, p_period_end date, p_closed_by uuid, p_auto_settlements jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public.confirm_settlement_atomic(p_group_id uuid, p_settlement_id uuid, p_actor_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_settlement_atomic(p_group_id uuid, p_settlement_id uuid, p_actor_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.create_expense_adjustment_atomic(p_group_id uuid, p_expense_id uuid, p_actor_id uuid, p_paid_by uuid, p_reason text, p_delta_cents bigint, p_currency character varying, p_split_method text, p_split_breakdown jsonb, p_adjusted_at timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_expense_adjustment_atomic(p_group_id uuid, p_expense_id uuid, p_actor_id uuid, p_paid_by uuid, p_reason text, p_delta_cents bigint, p_currency character varying, p_split_method text, p_split_breakdown jsonb, p_adjusted_at timestamp with time zone) TO service_role;
REVOKE EXECUTE ON FUNCTION public.create_expense_atomic(p_group_id uuid, p_actor_id uuid, p_paid_by uuid, p_description text, p_category text, p_expense_date timestamp with time zone, p_amount_cents bigint, p_currency character varying, p_split_method text, p_split_breakdown jsonb, p_receipt_url text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_expense_atomic(p_group_id uuid, p_actor_id uuid, p_paid_by uuid, p_description text, p_category text, p_expense_date timestamp with time zone, p_amount_cents bigint, p_currency character varying, p_split_method text, p_split_breakdown jsonb, p_receipt_url text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.create_group_guest_member(p_group_id uuid, p_name text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_group_guest_member(p_group_id uuid, p_name text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.create_group_invite_atomic(p_group_id uuid, p_user_id uuid, p_invited_email text, p_expires_at timestamp with time zone, p_token text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_group_invite_atomic(p_group_id uuid, p_user_id uuid, p_invited_email text, p_expires_at timestamp with time zone, p_token text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.create_group_with_admin(p_name text, p_slug text, p_group_type text, p_category text, p_base_currency character varying, p_split_mode text, p_billing_cycle_anchor_day integer, p_created_by uuid, p_operational_budget_cents bigint, p_invite_token text, p_auto_settle_on_reset boolean, p_allow_any_member_add_expense boolean, p_require_receipt_over_100 boolean, p_send_cycle_close_reminders boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_group_with_admin(p_name text, p_slug text, p_group_type text, p_category text, p_base_currency character varying, p_split_mode text, p_billing_cycle_anchor_day integer, p_created_by uuid, p_operational_budget_cents bigint, p_invite_token text, p_auto_settle_on_reset boolean, p_allow_any_member_add_expense boolean, p_require_receipt_over_100 boolean, p_send_cycle_close_reminders boolean) TO service_role;
REVOKE EXECUTE ON FUNCTION public.create_reminder_atomic(p_group_id uuid, p_creditor_id uuid, p_debtor_id uuid, p_channel text, p_sent_after timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reminder_atomic(p_group_id uuid, p_creditor_id uuid, p_debtor_id uuid, p_channel text, p_sent_after timestamp with time zone) TO service_role;
REVOKE EXECUTE ON FUNCTION public.create_reminders_batch_atomic(p_creditor_id uuid, p_targets jsonb, p_sent_after timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reminders_batch_atomic(p_creditor_id uuid, p_targets jsonb, p_sent_after timestamp with time zone) TO service_role;
REVOKE EXECUTE ON FUNCTION public.create_settlement_atomic(p_group_id uuid, p_actor_id uuid, p_payer_id uuid, p_recipient_id uuid, p_amount_cents bigint, p_currency character varying, p_payment_rail text, p_settlement_handle_id uuid, p_status text, p_settled_at timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_settlement_atomic(p_group_id uuid, p_actor_id uuid, p_payer_id uuid, p_recipient_id uuid, p_amount_cents bigint, p_currency character varying, p_payment_rail text, p_settlement_handle_id uuid, p_status text, p_settled_at timestamp with time zone) TO service_role;
REVOKE EXECUTE ON FUNCTION public.delete_account_atomic(p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_atomic(p_user_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.delete_expense_atomic(p_group_id uuid, p_expense_id uuid, p_actor_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_expense_atomic(p_group_id uuid, p_expense_id uuid, p_actor_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.delete_settlement_atomic(p_group_id uuid, p_settlement_id uuid, p_actor_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_settlement_atomic(p_group_id uuid, p_settlement_id uuid, p_actor_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.set_default_settlement_handle(p_user_id uuid, p_handle_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_default_settlement_handle(p_user_id uuid, p_handle_id uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.update_expense_atomic(p_group_id uuid, p_expense_id uuid, p_actor_id uuid, p_paid_by uuid, p_description text, p_category text, p_expense_date timestamp with time zone, p_amount_cents bigint, p_currency character varying, p_split_method text, p_split_breakdown jsonb, p_receipt_url text, p_clear_receipt_url boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_expense_atomic(p_group_id uuid, p_expense_id uuid, p_actor_id uuid, p_paid_by uuid, p_description text, p_category text, p_expense_date timestamp with time zone, p_amount_cents bigint, p_currency character varying, p_split_method text, p_split_breakdown jsonb, p_receipt_url text, p_clear_receipt_url boolean) TO service_role;
REVOKE EXECUTE ON FUNCTION public.verify_receipt_upload_access(p_group_id uuid, p_user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_receipt_upload_access(p_group_id uuid, p_user_id uuid) TO service_role;

-- 5. Move pg_trgm out of public schema (0014_extension_in_public)
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO postgres, authenticated, service_role;
ALTER EXTENSION pg_trgm SET SCHEMA extensions;
