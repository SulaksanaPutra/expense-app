-- squawk-disable-assume-in-transaction
-- Add dedicated covering index for public.expenses (paid_by) FK (0001_unindexed_foreign_keys).
-- The existing idx_expenses_paid_by index is on (group_id, paid_by), so IF NOT EXISTS skipped it.

SET lock_timeout = '1s';
SET statement_timeout = '5s';

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_paid_by_fk
  ON public.expenses (paid_by);
