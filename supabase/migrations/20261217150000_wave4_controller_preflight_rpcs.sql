-- Wave 4: Controller preflight & atomic RPCs for single-domain controller isolation
-- Additive, idempotent migration (CREATE OR REPLACE FUNCTION only; zero table locks).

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

  IF NOT public.is_active_group_member(p_group_id, p_user_id) THEN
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
GRANT EXECUTE ON FUNCTION public.verify_receipt_upload_access(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_group_invite_context_by_slug(
  p_slug TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_group RECORD;
BEGIN
  SELECT g.id, g.name, g.slug, g.group_type, g.status, g.base_currency, g.split_mode, g.invite_token_version
    INTO v_group
    FROM public.groups AS g
   WHERE g.slug = p_slug;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GROUP_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', v_group.id,
    'name', v_group.name,
    'slug', v_group.slug,
    'group_type', v_group.group_type,
    'status', v_group.status,
    'base_currency', v_group.base_currency,
    'split_mode', v_group.split_mode,
    'invite_token_version', v_group.invite_token_version
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_group_invite_context_by_slug(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_invite_context_by_slug(TEXT) TO authenticated;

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

  IF NOT public.is_group_admin(p_group_id, p_user_id) THEN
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
GRANT EXECUTE ON FUNCTION public.create_group_invite_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.accept_group_invite_atomic(
  p_slug TEXT,
  p_user_id UUID,
  p_token TEXT,
  p_token_version INTEGER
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
  v_has_invite BOOLEAN := FALSE;
  v_member public.group_members;
BEGIN
  IF v_caller_id IS NULL OR v_caller_id <> p_user_id THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT g.id, g.slug, g.status, g.invite_token_version
    INTO v_group
    FROM public.groups AS g
   WHERE g.slug = p_slug
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GROUP_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_group.status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'GROUP_ARCHIVED' USING ERRCODE = 'P0001';
  END IF;

  IF p_token_version IS NOT NULL AND v_group.invite_token_version <> p_token_version THEN
    RETURN jsonb_build_object('rejected_code', 'REVOKED');
  END IF;

  SELECT *
    INTO v_invite
    FROM public.group_invites AS gi
   WHERE gi.token = p_token
   FOR UPDATE;

  IF FOUND THEN
    v_has_invite := TRUE;
    IF v_invite.status <> 'PENDING' THEN
      RAISE EXCEPTION 'INVITE_NOT_PENDING' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT *
    INTO v_member
    FROM public.group_members AS gm
   WHERE gm.group_id = v_group.id
     AND gm.user_id = p_user_id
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
      v_group.id,
      p_user_id,
      'MEMBER',
      'ACTIVE',
      0,
      1
    )
    RETURNING * INTO v_member;
  END IF;

  IF v_has_invite THEN
    UPDATE public.group_invites
       SET status = 'ACCEPTED'
     WHERE id = v_invite.id
       AND group_id = v_group.id
       AND status = 'PENDING';
  END IF;

  RETURN jsonb_build_object(
    'group_id', v_group.id,
    'slug', v_group.slug,
    'status', v_group.status,
    'joined_share_percentage', v_member.share_percentage
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.accept_group_invite_atomic(TEXT, UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_group_invite_atomic(TEXT, UUID, TEXT, INTEGER) TO authenticated;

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

  IF NOT public.is_active_group_member(p_group_id, p_creditor_id) THEN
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
GRANT EXECUTE ON FUNCTION public.create_reminder_atomic(UUID, UUID, UUID, TEXT, TIMESTAMPTZ) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_reminders_batch_atomic(
  p_creditor_id UUID,
  p_targets JSONB,
  p_sent_after TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_item JSONB;
  v_group_id UUID;
  v_debtor_id UUID;
  v_channel TEXT;
  v_member_status TEXT;
  v_created public.reminder_logs;
  v_sent JSONB := '[]'::jsonb;
  v_rate_limited JSONB := '[]'::jsonb;
  v_failed JSONB := '[]'::jsonb;
BEGIN
  IF v_caller_id IS NULL OR v_caller_id <> p_creditor_id THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  FOR v_item IN
    SELECT elem FROM jsonb_array_elements(COALESCE(p_targets, '[]'::jsonb)) AS elem
  LOOP
    v_group_id := (v_item->>'group_id')::UUID;
    v_debtor_id := (v_item->>'debtor_id')::UUID;
    v_channel := COALESCE(NULLIF(v_item->>'channel', ''), 'PUSH');

    SELECT gm.status
      INTO v_member_status
      FROM public.group_members AS gm
     WHERE gm.group_id = v_group_id
       AND gm.user_id = p_creditor_id;

    IF NOT FOUND THEN
      v_failed := v_failed || jsonb_build_array(
        jsonb_build_object(
          'group_id', v_group_id,
          'debtor_id', v_debtor_id,
          'reason', 'RECORD_NOT_FOUND'
        )
      );
    ELSIF v_member_status <> 'ACTIVE' THEN
      v_failed := v_failed || jsonb_build_array(
        jsonb_build_object(
          'group_id', v_group_id,
          'debtor_id', v_debtor_id,
          'reason', 'GROUP_MEMBER_REQUIRED'
        )
      );
    ELSIF p_creditor_id = v_debtor_id THEN
      v_failed := v_failed || jsonb_build_array(
        jsonb_build_object(
          'group_id', v_group_id,
          'debtor_id', v_debtor_id,
          'reason', 'SELF_REMINDER_NOT_ALLOWED'
        )
      );
    ELSIF NOT EXISTS (
      SELECT 1
        FROM public.group_debts AS gd
       WHERE gd.group_id = v_group_id
         AND gd.recipient_id = p_creditor_id
         AND gd.payer_id = v_debtor_id
         AND gd.amount_cents > 0
    ) THEN
      v_failed := v_failed || jsonb_build_array(
        jsonb_build_object(
          'group_id', v_group_id,
          'debtor_id', v_debtor_id,
          'reason', 'DOMAIN_CONFLICT'
        )
      );
    ELSIF EXISTS (
      SELECT 1
        FROM public.reminder_logs AS rl
       WHERE rl.group_id = v_group_id
         AND rl.creditor_id = p_creditor_id
         AND rl.debtor_id = v_debtor_id
         AND rl.sent_at >= p_sent_after
    ) THEN
      v_rate_limited := v_rate_limited || jsonb_build_array(
        jsonb_build_object(
          'group_id', v_group_id,
          'debtor_id', v_debtor_id
        )
      );
    ELSE
      INSERT INTO public.reminder_logs (
        group_id,
        creditor_id,
        debtor_id,
        channel,
        sent_at
      )
      VALUES (
        v_group_id,
        p_creditor_id,
        v_debtor_id,
        v_channel,
        pg_catalog.now()
      )
      RETURNING * INTO v_created;

      v_sent := v_sent || jsonb_build_array(to_jsonb(v_created));
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'sent', v_sent,
    'rate_limited', v_rate_limited,
    'failed', v_failed
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_reminders_batch_atomic(UUID, JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reminders_batch_atomic(UUID, JSONB, TIMESTAMPTZ) TO authenticated;
