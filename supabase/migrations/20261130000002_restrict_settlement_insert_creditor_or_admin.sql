-- Security Decision: Restrict settlement recording to the creditor (recipient_id = auth.uid())
-- or an active group ADMIN (public.is_group_admin(group_id)).
-- Prevents unilateral debt settlement by non-admin debtors (payer_id = auth.uid() alone).

DROP POLICY IF EXISTS settlements_insert_member_self_involved ON public.settlements;
DROP POLICY IF EXISTS settlements_insert_creditor_or_admin ON public.settlements;

CREATE POLICY "settlements_insert_creditor_or_admin"
  ON public.settlements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_member(group_id)
    AND public.is_group_not_archived(group_id)
    AND (
      recipient_id = auth.uid()
      OR public.is_group_admin(group_id)
    )
  );
