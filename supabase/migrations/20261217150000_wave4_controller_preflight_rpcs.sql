-- Wave 4: Controller preflight & invite-context RPCs for single-domain controller isolation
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

REVOKE ALL ON FUNCTION public.verify_receipt_upload_access(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_receipt_upload_access(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_positive_debt_targets(
  p_group_ids UUID[],
  p_creditor_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_targets JSONB;
BEGIN
  IF v_caller_id IS NULL OR v_caller_id <> p_creditor_id THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'group_id', gd.group_id,
        'debtor_id', gd.payer_id
      )
    ),
    '[]'::jsonb
  )
    INTO v_targets
    FROM public.group_debts AS gd
   WHERE gd.group_id = ANY(COALESCE(p_group_ids, ARRAY[]::UUID[]))
     AND gd.recipient_id = p_creditor_id
     AND gd.amount_cents > 0
     AND public.is_active_group_member(gd.group_id, p_creditor_id);

  RETURN jsonb_build_object('targets', v_targets);
END;
$$;

REVOKE ALL ON FUNCTION public.list_positive_debt_targets(UUID[], UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_positive_debt_targets(UUID[], UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_group_invite_context_by_id(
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
  v_group RECORD;
BEGIN
  IF v_caller_id IS NULL OR v_caller_id <> p_user_id THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_group_admin(p_group_id, p_user_id) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT g.id, g.name, g.slug, g.group_type, g.status, g.base_currency, g.split_mode, g.invite_token_version
    INTO v_group
    FROM public.groups AS g
   WHERE g.id = p_group_id;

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

REVOKE ALL ON FUNCTION public.get_group_invite_context_by_id(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_invite_context_by_id(UUID, UUID) TO authenticated;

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
