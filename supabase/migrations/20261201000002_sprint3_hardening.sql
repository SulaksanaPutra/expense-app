-- Sprint 3 Hardening Migration (PERF-005, SEC-005)

-- PERF-005: Enable pg_trgm and add GIN trigram indexes for active expense search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_description_trgm
  ON public.expenses USING gin (description gin_trgm_ops)
  WHERE deleted_at IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_category_trgm
  ON public.expenses USING gin (category gin_trgm_ops)
  WHERE deleted_at IS NULL;

-- SEC-005: Prevent group_members mutations on archived groups via direct PostgREST calls
DROP POLICY IF EXISTS "group_members_update_admin_only" ON public.group_members;
CREATE POLICY "group_members_update_admin_only"
  ON public.group_members
  FOR UPDATE
  TO authenticated
  USING (
    public.is_group_admin(group_id)
    AND public.is_group_not_archived(group_id)
  )
  WITH CHECK (
    public.is_group_admin(group_id)
    AND public.is_group_not_archived(group_id)
  );

DROP POLICY IF EXISTS "group_members_delete_admin_or_self_leave" ON public.group_members;
CREATE POLICY "group_members_delete_admin_or_self_leave"
  ON public.group_members
  FOR DELETE
  TO authenticated
  USING (
    (
      public.is_group_admin(group_id)
      OR (user_id = auth.uid() AND status = 'ACTIVE')
    )
    AND public.is_group_not_archived(group_id)
  );
