-- squawk-disable-assume-in-transaction
-- Add covering indexes for all unindexed foreign keys flagged by Supabase splinter (0001_unindexed_foreign_keys).

SET lock_timeout = '1s';
SET statement_timeout = '5s';

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_billing_cycles_closed_by
  ON public.billing_cycles (closed_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expense_adjustments_created_by
  ON public.expense_adjustments (created_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expense_adjustments_paid_by
  ON public.expense_adjustments (paid_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expense_reports_paid_by
  ON public.expense_reports (paid_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expense_revisions_updated_by
  ON public.expense_revisions (updated_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_created_by
  ON public.expenses (created_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_paid_by
  ON public.expenses (paid_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_group_audit_logs_actor_id
  ON public.group_audit_logs (actor_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_group_invites_invited_by
  ON public.group_invites (invited_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_groups_archived_by
  ON public.groups (archived_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_groups_created_by
  ON public.groups (created_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_actor_id
  ON public.notifications (actor_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_expense_id
  ON public.notifications (expense_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_revision_id
  ON public.notifications (revision_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_reminder_logs_debtor_id
  ON public.reminder_logs (debtor_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_reminder_logs_group_id
  ON public.reminder_logs (group_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_settlements_confirmed_by
  ON public.settlements (confirmed_by);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_settlements_payer_id
  ON public.settlements (payer_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_settlements_recipient_id
  ON public.settlements (recipient_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_settlements_settlement_handle_id
  ON public.settlements (settlement_handle_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_guest_created_by
  ON public.users (guest_created_by);
