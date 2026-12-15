-- Wave 2 (#6): Debtor "Mark as Paid (Pending Confirmation)" workflow
-- Allows debtors to log a payment as PENDING_CONFIRMATION, while requiring
-- creditor or group admin confirmation before it reduces ledger balances.

ALTER TABLE public.settlements
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'CONFIRMED'
    CONSTRAINT settlements_status_chk CHECK (status IN ('PENDING_CONFIRMATION', 'CONFIRMED')),
  ADD COLUMN IF NOT EXISTS confirmed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_settlements_group_status
  ON public.settlements(group_id, status);

-- Allow creditor/admin to insert CONFIRMED or PENDING_CONFIRMATION,
-- and allow debtor (payer_id = auth.uid()) to insert ONLY PENDING_CONFIRMATION.
DROP POLICY IF EXISTS "settlements_insert_creditor_or_admin" ON public.settlements;

CREATE POLICY "settlements_insert_actor"
  ON public.settlements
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
        (recipient_id = auth.uid() OR public.is_group_admin(group_id))
        AND status IN ('CONFIRMED', 'PENDING_CONFIRMATION')
      )
      OR (
        payer_id = auth.uid()
        AND status = 'PENDING_CONFIRMATION'
      )
    )
  );

-- Allow creditor or admin to confirm a pending settlement
DROP POLICY IF EXISTS "settlements_update_confirm_creditor_or_admin" ON public.settlements;

CREATE POLICY "settlements_update_confirm_creditor_or_admin"
  ON public.settlements
  FOR UPDATE
  TO authenticated
  USING (
    public.is_group_not_archived(group_id)
    AND status = 'PENDING_CONFIRMATION'
    AND (recipient_id = auth.uid() OR public.is_group_admin(group_id))
  )
  WITH CHECK (
    public.is_group_not_archived(group_id)
    AND status = 'CONFIRMED'
    AND (recipient_id = auth.uid() OR public.is_group_admin(group_id))
  );

-- Allow debtor, creditor, or admin to cancel/dismiss a pending confirmation settlement
DROP POLICY IF EXISTS "settlements_delete_pending_actor" ON public.settlements;

CREATE POLICY "settlements_delete_pending_actor"
  ON public.settlements
  FOR DELETE
  TO authenticated
  USING (
    public.is_group_not_archived(group_id)
    AND status = 'PENDING_CONFIRMATION'
    AND (
      payer_id = auth.uid()
      OR recipient_id = auth.uid()
      OR public.is_group_admin(group_id)
    )
  );
