-- Atomic RPCs eliminating the 5 remaining multi-mutation controller flows
-- flagged by verifications/tier1/arch/verify-ledger-atomicity.mjs.

-- 1. accept_group_invite_atomic (groupInvitesController.accept)
CREATE OR REPLACE FUNCTION public.accept_group_invite_atomic(
  p_group_id UUID,
  p_user_id UUID,
  p_invite_id UUID DEFAULT NULL
)
RETURNS public.group_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member public.group_members;
BEGIN
  SELECT *
  INTO v_member
  FROM public.group_members
  WHERE group_id = p_group_id
    AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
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
      p_user_id,
      'MEMBER',
      'ACTIVE',
      0,
      1
    )
    RETURNING * INTO v_member;
  END IF;

  IF p_invite_id IS NOT NULL THEN
    UPDATE public.group_invites
    SET status = 'ACCEPTED'
    WHERE id = p_invite_id
      AND group_id = p_group_id
      AND status = 'PENDING';
  END IF;

  RETURN v_member;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.accept_group_invite_atomic(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_group_invite_atomic(UUID, UUID, UUID) TO service_role;

-- 2. update_group_settings_atomic (groupSettingsController.update)
CREATE OR REPLACE FUNCTION public.update_group_settings_atomic(
  p_group_id UUID,
  p_user_id UUID,
  p_auto_settle_on_reset BOOLEAN DEFAULT NULL,
  p_allow_any_member_add_expense BOOLEAN DEFAULT NULL,
  p_require_receipt_over_100 BOOLEAN DEFAULT NULL,
  p_send_cycle_close_reminders BOOLEAN DEFAULT NULL,
  p_default_settlement_handle_id UUID DEFAULT NULL
)
RETURNS public.group_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_setting public.group_settings;
BEGIN
  IF p_default_settlement_handle_id IS NOT NULL THEN
    PERFORM public.set_default_settlement_handle(p_user_id, p_default_settlement_handle_id);
  END IF;

  INSERT INTO public.group_settings (
    group_id,
    auto_settle_on_reset,
    allow_any_member_add_expense,
    require_receipt_over_100,
    send_cycle_close_reminders,
    updated_at
  )
  VALUES (
    p_group_id,
    COALESCE(p_auto_settle_on_reset, FALSE),
    COALESCE(p_allow_any_member_add_expense, TRUE),
    COALESCE(p_require_receipt_over_100, FALSE),
    COALESCE(p_send_cycle_close_reminders, TRUE),
    pg_catalog.now()
  )
  ON CONFLICT (group_id) DO UPDATE
  SET
    auto_settle_on_reset = COALESCE(p_auto_settle_on_reset, public.group_settings.auto_settle_on_reset),
    allow_any_member_add_expense = COALESCE(p_allow_any_member_add_expense, public.group_settings.allow_any_member_add_expense),
    require_receipt_over_100 = COALESCE(p_require_receipt_over_100, public.group_settings.require_receipt_over_100),
    send_cycle_close_reminders = COALESCE(p_send_cycle_close_reminders, public.group_settings.send_cycle_close_reminders),
    updated_at = pg_catalog.now()
  RETURNING * INTO v_setting;

  RETURN v_setting;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_group_settings_atomic(UUID, UUID, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_group_settings_atomic(UUID, UUID, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, UUID) TO service_role;

-- 3. create_settlement_handle_atomic (settlementHandlesController.create)
CREATE OR REPLACE FUNCTION public.create_settlement_handle_atomic(
  p_user_id UUID,
  p_provider TEXT,
  p_handle TEXT,
  p_display_note TEXT DEFAULT NULL,
  p_is_default BOOLEAN DEFAULT FALSE
)
RETURNS public.settlement_handles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_created public.settlement_handles;
BEGIN
  IF COALESCE(p_is_default, FALSE) THEN
    UPDATE public.settlement_handles
    SET is_default = FALSE,
        updated_at = pg_catalog.now()
    WHERE user_id = p_user_id
      AND is_default = TRUE;
  END IF;

  INSERT INTO public.settlement_handles (
    user_id,
    provider,
    handle,
    display_note,
    is_default
  )
  VALUES (
    p_user_id,
    p_provider,
    pg_catalog.btrim(p_handle),
    NULLIF(pg_catalog.btrim(COALESCE(p_display_note, '')), ''),
    COALESCE(p_is_default, FALSE)
  )
  RETURNING * INTO v_created;

  RETURN v_created;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_settlement_handle_atomic(UUID, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_settlement_handle_atomic(UUID, TEXT, TEXT, TEXT, BOOLEAN) TO service_role;

-- 4. update_settlement_handle_atomic (settlementHandlesController.update)
CREATE OR REPLACE FUNCTION public.update_settlement_handle_atomic(
  p_handle_id UUID,
  p_user_id UUID,
  p_provider TEXT DEFAULT NULL,
  p_handle TEXT DEFAULT NULL,
  p_display_note TEXT DEFAULT NULL,
  p_clear_display_note BOOLEAN DEFAULT FALSE,
  p_is_default BOOLEAN DEFAULT NULL
)
RETURNS public.settlement_handles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated public.settlement_handles;
BEGIN
  IF p_is_default IS TRUE THEN
    UPDATE public.settlement_handles
    SET is_default = FALSE,
        updated_at = pg_catalog.now()
    WHERE user_id = p_user_id
      AND id <> p_handle_id
      AND is_default = TRUE;
  END IF;

  UPDATE public.settlement_handles
  SET
    provider = COALESCE(p_provider, provider),
    handle = COALESCE(NULLIF(pg_catalog.btrim(p_handle), ''), handle),
    display_note = CASE
      WHEN COALESCE(p_clear_display_note, FALSE) THEN NULL
      WHEN p_display_note IS NOT NULL THEN NULLIF(pg_catalog.btrim(p_display_note), '')
      ELSE display_note
    END,
    is_default = COALESCE(p_is_default, is_default),
    updated_at = pg_catalog.now()
  WHERE id = p_handle_id
    AND user_id = p_user_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement handle not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_settlement_handle_atomic(UUID, UUID, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_settlement_handle_atomic(UUID, UUID, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN) TO service_role;

-- 5. process_report_outbox_batch_atomic (reportOutboxController.runCron)
CREATE OR REPLACE FUNCTION public.process_report_outbox_batch_atomic(
  p_batch_size INTEGER DEFAULT 100,
  p_lease_timeout_seconds INTEGER DEFAULT 300
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_synced_at TIMESTAMPTZ := pg_catalog.now();
  v_event RECORD;
  v_payload JSONB;
  v_claimed_count INTEGER := 0;
  v_processed_count INTEGER := 0;
  v_failed_count INTEGER := 0;
  v_upserted_count INTEGER := 0;
  v_deleted_count INTEGER := 0;
  v_locked_count INTEGER := 0;
  v_amount_cents INTEGER;
  v_split_method TEXT;
  v_expense_id UUID;
  v_lock_ids UUID[];
  v_err TEXT;
BEGIN
  FOR v_event IN
    SELECT *
    FROM public.claim_report_outbox_batch(p_batch_size, p_lease_timeout_seconds)
  LOOP
    v_claimed_count := v_claimed_count + 1;
    BEGIN
      v_payload := v_event.payload::JSONB;
      IF v_payload IS NULL OR pg_catalog.jsonb_typeof(v_payload) <> 'object' THEN
        RAISE EXCEPTION 'INVALID_OUTBOX_PAYLOAD';
      END IF;

      IF v_event.event_type IN ('EXPENSE_CREATED', 'EXPENSE_UPDATED') THEN
        v_amount_cents := (v_payload->>'amount_cents')::INTEGER;
        v_split_method := v_payload->>'split_method';
        IF v_amount_cents IS NULL OR v_amount_cents <= 0 THEN
          RAISE EXCEPTION 'INVALID_OUTBOX_PAYLOAD: amount_cents';
        END IF;
        IF v_split_method NOT IN ('EQUAL', 'PERCENTAGE', 'EXACT', 'SHARES') THEN
          RAISE EXCEPTION 'INVALID_OUTBOX_PAYLOAD: split_method';
        END IF;

        INSERT INTO public.expense_reports (
          expense_id,
          group_id,
          cycle_slug,
          expense_date,
          description,
          category,
          paid_by,
          amount_cents,
          currency,
          split_method,
          is_locked,
          synced_at
        )
        VALUES (
          (v_payload->>'expense_id')::UUID,
          (v_payload->>'group_id')::UUID,
          v_payload->>'cycle_slug',
          (v_payload->>'expense_date')::TIMESTAMPTZ,
          v_payload->>'description',
          v_payload->>'category',
          (v_payload->>'paid_by')::UUID,
          v_amount_cents,
          v_payload->>'currency',
          v_split_method,
          COALESCE((v_payload->>'is_locked')::BOOLEAN, FALSE),
          v_synced_at
        )
        ON CONFLICT (expense_id) DO UPDATE
        SET
          group_id = EXCLUDED.group_id,
          cycle_slug = EXCLUDED.cycle_slug,
          expense_date = EXCLUDED.expense_date,
          description = EXCLUDED.description,
          category = EXCLUDED.category,
          paid_by = EXCLUDED.paid_by,
          amount_cents = EXCLUDED.amount_cents,
          currency = EXCLUDED.currency,
          split_method = EXCLUDED.split_method,
          is_locked = EXCLUDED.is_locked,
          synced_at = EXCLUDED.synced_at;

        v_upserted_count := v_upserted_count + 1;

      ELSIF v_event.event_type = 'EXPENSE_DELETED' THEN
        v_expense_id := (v_payload->>'expense_id')::UUID;
        DELETE FROM public.expense_reports
        WHERE expense_id = v_expense_id;
        v_deleted_count := v_deleted_count + 1;

      ELSIF v_event.event_type = 'EXPENSES_LOCKED' THEN
        IF pg_catalog.jsonb_typeof(v_payload->'expense_ids') <> 'array' THEN
          RAISE EXCEPTION 'INVALID_OUTBOX_PAYLOAD: expense_ids';
        END IF;
        SELECT ARRAY(
          SELECT elem::UUID
          FROM pg_catalog.jsonb_array_elements_text(v_payload->'expense_ids') AS elem
          WHERE pg_catalog.length(pg_catalog.btrim(elem)) > 0
        ) INTO v_lock_ids;

        IF COALESCE(pg_catalog.array_length(v_lock_ids, 1), 0) > 0 THEN
          UPDATE public.expense_reports
          SET is_locked = TRUE,
              synced_at = v_synced_at
          WHERE expense_id = ANY(v_lock_ids);
          v_locked_count := v_locked_count + pg_catalog.array_length(v_lock_ids, 1);
        END IF;

      ELSE
        RAISE EXCEPTION 'UNSUPPORTED_OUTBOX_EVENT_TYPE';
      END IF;

      UPDATE public.report_outbox
      SET status = 'PROCESSED',
          processed_at = v_synced_at,
          last_error = NULL
      WHERE id = v_event.id;
      v_processed_count := v_processed_count + 1;

    EXCEPTION WHEN OTHERS THEN
      v_err := pg_catalog.left(COALESCE(SQLERRM, 'OUTBOX_PROCESSING_FAILED'), 1000);
      UPDATE public.report_outbox
      SET status = 'FAILED',
          last_error = v_err
      WHERE id = v_event.id;
      v_failed_count := v_failed_count + 1;
    END;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'claimed_count', v_claimed_count,
    'processed_count', v_processed_count,
    'failed_count', v_failed_count,
    'upserted_count', v_upserted_count,
    'deleted_count', v_deleted_count,
    'locked_count', v_locked_count,
    'last_synced_at', CASE WHEN v_processed_count > 0 THEN v_synced_at ELSE NULL END
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.process_report_outbox_batch_atomic(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_report_outbox_batch_atomic(INTEGER, INTEGER) TO service_role;
