-- Issue #132: Harden SECURITY DEFINER RLS helpers against cross-tenant RPC IDOR
-- and restore public.is_group_not_archived(group_id) on archived-group RLS policies.

-- 1. Enforce caller identity inside SECURITY DEFINER helpers when called via PostgREST
CREATE OR REPLACE FUNCTION public.get_member_net_balance_cents(
  p_group_id UUID,
  p_user_id UUID
)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_jwt_role TEXT := NULLIF(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF v_jwt_role IN ('anon', 'authenticated') AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated caller required' USING ERRCODE = '42501';
  END IF;

  IF v_auth_uid IS NOT NULL
     AND p_user_id IS DISTINCT FROM v_auth_uid
     AND NOT public.is_group_admin(p_group_id, v_auth_uid) THEN
    RAISE EXCEPTION 'Cross-tenant balance lookup denied' USING ERRCODE = '42501';
  END IF;

  RETURN (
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
      SELECT SUM(s.amount_cents)::BIGINT
      FROM public.settlements s
      WHERE s.group_id = p_group_id
        AND s.payer_id = p_user_id
    ), 0)
    - COALESCE((
      SELECT SUM(s.amount_cents)::BIGINT
      FROM public.settlements s
      WHERE s.group_id = p_group_id
        AND s.recipient_id = p_user_id
    ), 0)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.user_has_unsettled_group_balance(
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_jwt_role TEXT := NULLIF(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF v_jwt_role IN ('anon', 'authenticated') AND v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authenticated caller required' USING ERRCODE = '42501';
  END IF;

  IF v_auth_uid IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
    RAISE EXCEPTION 'Cross-tenant unsettled balance lookup denied' USING ERRCODE = '42501';
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.user_id = p_user_id
      AND public.get_member_net_balance_cents(gm.group_id, p_user_id) <> 0
  );
END;
$$;

-- 2. Revoke direct PostgREST EXECUTE on all 6 internal SECURITY DEFINER helpers from PUBLIC and anon
REVOKE EXECUTE ON FUNCTION public.is_group_member(UUID, UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_active_group_member(UUID, UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_group_admin(UUID, UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_group_creator(UUID, UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_member_net_balance_cents(UUID, UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.user_has_unsettled_group_balance(UUID) FROM PUBLIC, anon;

-- 3. Restore public.is_group_not_archived(group_id) on group_members_insert_admin_or_creator
DROP POLICY IF EXISTS "group_members_insert_admin_or_creator" ON public.group_members;
CREATE POLICY "group_members_insert_admin_or_creator"
  ON public.group_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_not_archived(group_id)
    AND (
      public.is_group_admin(group_id)
      OR (
        user_id = auth.uid()
        AND role = 'ADMIN'
        AND status = 'ACTIVE'
        AND public.is_group_creator(group_id)
      )
    )
  );

-- 4. Enforce public.is_group_not_archived(group_id) on group_invites_delete_admin_only
DROP POLICY IF EXISTS "group_invites_delete_admin_only" ON public.group_invites;
CREATE POLICY "group_invites_delete_admin_only"
  ON public.group_invites
  FOR DELETE
  TO authenticated
  USING (
    public.is_group_admin(group_id)
    AND public.is_group_not_archived(group_id)
  );
