-- Update remaining SECURITY DEFINER RPCs to reference `private.*` helpers
-- and drop the legacy `settlements_insert_member_self_involved` policy.

SET lock_timeout = '1s';
SET statement_timeout = '5s';

DROP POLICY IF EXISTS "settlements_insert_member_self_involved" ON public.settlements;

CREATE OR REPLACE FUNCTION public.get_member_net_balance_cents(
  p_group_id UUID,
  p_user_id UUID
)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT private.is_group_member(p_group_id) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT
      COALESCE((
        SELECT SUM(e.amount_cents)::BIGINT
        FROM public.expenses e
        WHERE e.group_id = p_group_id
          AND e.deleted_at IS NULL
          AND e.paid_by = p_user_id
      ), 0)
      - COALESCE((
        SELECT SUM((item->>'share_cents')::BIGINT)::BIGINT
        FROM public.expenses e
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(e.split_breakdown) = 'array' THEN e.split_breakdown
            ELSE '[]'::jsonb
          END
        ) AS item
        WHERE e.group_id = p_group_id
          AND e.deleted_at IS NULL
          AND item->>'user_id' = p_user_id::text
      ), 0)
      + COALESCE((
        SELECT SUM(ea.delta_cents)::BIGINT
        FROM public.expense_adjustments ea
        WHERE ea.group_id = p_group_id
          AND ea.paid_by = p_user_id
      ), 0)
      - COALESCE((
        SELECT SUM((item->>'share_cents')::BIGINT)::BIGINT
        FROM public.expense_adjustments ea
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(ea.split_breakdown) = 'array' THEN ea.split_breakdown
            ELSE '[]'::jsonb
          END
        ) AS item
        WHERE ea.group_id = p_group_id
          AND item->>'user_id' = p_user_id::text
      ), 0)
      + COALESCE((
        SELECT SUM(s.amount_cents)::BIGINT
        FROM public.settlements s
        WHERE s.group_id = p_group_id
          AND s.status = 'CONFIRMED'
          AND s.payer_id = p_user_id
      ), 0)
      - COALESCE((
        SELECT SUM(s.amount_cents)::BIGINT
        FROM public.settlements s
        WHERE s.group_id = p_group_id
          AND s.status = 'CONFIRMED'
          AND s.recipient_id = p_user_id
      ), 0)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_member_net_balance_cents(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_member_net_balance_cents(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.create_reminder_atomic(
  p_group_id UUID,
  p_creditor_id UUID,
  p_debtor_id UUID,
  p_channel TEXT,
  p_sent_after TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_cooldown_sent_at TIMESTAMPTZ;
  v_created public.reminder_logs;
BEGIN
  IF v_caller_id IS NULL OR v_caller_id <> p_creditor_id THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_active_group_member(p_group_id, p_creditor_id) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF p_creditor_id = p_debtor_id THEN
    RAISE EXCEPTION 'SELF_REMINDER_NOT_ALLOWED' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.group_debts AS gd
     WHERE gd.group_id = p_group_id
       AND gd.recipient_id = p_creditor_id
       AND gd.payer_id = p_debtor_id
       AND gd.amount_cents > 0
  ) THEN
    RAISE EXCEPTION 'NO_POSITIVE_DEBT' USING ERRCODE = 'P0001';
  END IF;

  SELECT rl.sent_at
    INTO v_cooldown_sent_at
    FROM public.reminder_logs AS rl
   WHERE rl.group_id = p_group_id
     AND rl.creditor_id = p_creditor_id
     AND rl.debtor_id = p_debtor_id
     AND rl.sent_at >= p_sent_after
   ORDER BY rl.sent_at DESC
   LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'rate_limited', TRUE,
      'cooldown_sent_at', v_cooldown_sent_at
    );
  END IF;

  INSERT INTO public.reminder_logs (
    group_id,
    creditor_id,
    debtor_id,
    channel,
    sent_at
  )
  VALUES (
    p_group_id,
    p_creditor_id,
    p_debtor_id,
    p_channel,
    pg_catalog.now()
  )
  RETURNING * INTO v_created;

  RETURN jsonb_build_object(
    'rate_limited', FALSE,
    'reminder', to_jsonb(v_created)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_reminder_atomic(UUID, UUID, UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reminder_atomic(UUID, UUID, UUID, TEXT, TIMESTAMPTZ) TO service_role;
