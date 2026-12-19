-- Restore EXECUTE for `authenticated` (keeping PUBLIC and anon revoked) on
-- create_group_guest_member (which checks auth.uid() internally) and the 7 RLS
-- helper functions referenced directly inside pg_policies.

SET lock_timeout = '1s';
SET statement_timeout = '5s';

REVOKE EXECUTE ON FUNCTION public.is_group_member(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_group_member(UUID, UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_active_group_member(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_group_member(UUID, UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_group_admin(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_group_admin(UUID, UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_group_not_archived(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_group_not_archived(UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.user_has_unsettled_group_balance(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_has_unsettled_group_balance(UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_group_creator(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_group_creator(UUID, UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.group_has_members(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.group_has_members(UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.create_group_guest_member(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_group_guest_member(UUID, TEXT) TO authenticated;
