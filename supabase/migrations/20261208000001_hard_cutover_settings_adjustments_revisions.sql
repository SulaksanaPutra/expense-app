-- LedgerSplit Hard-Cutover Schema Migration (Issue #202 / ADR-0011 Rule #29)
-- Normalizes user/group settings, renames groups.default_split_mode -> split_mode,
-- extracts post-lock adjustments into append-only expense_adjustments,
-- enforces positive expenses.amount_cents > 0, and adds expense_revisions.is_latest.
-- Zero compatibility views, zero dual-write triggers, zero legacy column residue.

-- ============================================================================
-- 1. Create public.user_settings, backfill from public.users, drop legacy cols
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  auto_include_in_expenses BOOLEAN NOT NULL DEFAULT TRUE,
  notification_prefs JSONB NOT NULL DEFAULT '{
    "new_expense_added": true,
    "settlement_recorded": true,
    "cycle_close_reminder": true,
    "monthly_summary_digest": true
  }'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_user_settings_updated_at ON public.user_settings;
CREATE TRIGGER trg_user_settings_updated_at
  BEFORE UPDATE ON public.user_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_settings_select_own" ON public.user_settings;
CREATE POLICY "user_settings_select_own"
  ON public.user_settings
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "user_settings_insert_own" ON public.user_settings;
CREATE POLICY "user_settings_insert_own"
  ON public.user_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "user_settings_update_own" ON public.user_settings;
CREATE POLICY "user_settings_update_own"
  ON public.user_settings
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "user_settings_delete_own" ON public.user_settings;
CREATE POLICY "user_settings_delete_own"
  ON public.user_settings
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

INSERT INTO public.user_settings (
  user_id,
  auto_include_in_expenses,
  notification_prefs,
  updated_at
)
SELECT
  u.id,
  COALESCE(u.auto_include_in_expenses, TRUE),
  COALESCE(
    u.notification_prefs,
    '{
      "new_expense_added": true,
      "settlement_recorded": true,
      "cycle_close_reminder": true,
      "monthly_summary_digest": true
    }'::jsonb
  ),
  COALESCE(u.updated_at, NOW())
FROM public.users u
ON CONFLICT (user_id) DO UPDATE
SET
  auto_include_in_expenses = EXCLUDED.auto_include_in_expenses,
  notification_prefs = EXCLUDED.notification_prefs,
  updated_at = EXCLUDED.updated_at;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'auto_include_in_expenses') THEN
    ALTER TABLE public.users RENAME COLUMN auto_include_in_expenses TO drop_auto_include_in_expenses;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'notification_prefs') THEN
    ALTER TABLE public.users RENAME COLUMN notification_prefs TO drop_notification_prefs;
  END IF;
END;
$$;

ALTER TABLE public.users
  DROP COLUMN IF EXISTS drop_auto_include_in_expenses,
  DROP COLUMN IF EXISTS drop_notification_prefs;

-- ============================================================================
-- 2. Create public.group_settings, backfill from public.groups,
--    re-point dependent policies/triggers, rename split_mode, drop legacy cols
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.group_settings (
  group_id UUID PRIMARY KEY REFERENCES public.groups(id) ON DELETE CASCADE,
  auto_settle_on_reset BOOLEAN NOT NULL DEFAULT TRUE,
  allow_any_member_add_expense BOOLEAN NOT NULL DEFAULT TRUE,
  require_receipt_over_100 BOOLEAN NOT NULL DEFAULT FALSE,
  send_cycle_close_reminders BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_group_settings_updated_at ON public.group_settings;
CREATE TRIGGER trg_group_settings_updated_at
  BEFORE UPDATE ON public.group_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.group_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_settings_select_members" ON public.group_settings;
CREATE POLICY "group_settings_select_members"
  ON public.group_settings
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(group_id));

DROP POLICY IF EXISTS "group_settings_insert_admin_or_creator" ON public.group_settings;
CREATE POLICY "group_settings_insert_admin_or_creator"
  ON public.group_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_not_archived(group_id)
    AND (
      public.is_group_admin(group_id)
      OR (
        public.is_group_creator(group_id)
        AND NOT public.group_has_members(group_id)
      )
    )
  );

DROP POLICY IF EXISTS "group_settings_update_admin_only" ON public.group_settings;
CREATE POLICY "group_settings_update_admin_only"
  ON public.group_settings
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

DROP POLICY IF EXISTS "group_settings_delete_admin_only" ON public.group_settings;
CREATE POLICY "group_settings_delete_admin_only"
  ON public.group_settings
  FOR DELETE
  TO authenticated
  USING (
    public.is_group_admin(group_id)
    AND public.is_group_not_archived(group_id)
  );

INSERT INTO public.group_settings (
  group_id,
  auto_settle_on_reset,
  allow_any_member_add_expense,
  require_receipt_over_100,
  send_cycle_close_reminders,
  updated_at
)
SELECT
  g.id,
  COALESCE(g.auto_settle_on_reset, TRUE),
  COALESCE(g.allow_any_member_add_expense, TRUE),
  COALESCE(g.require_receipt_over_100, FALSE),
  COALESCE(g.send_cycle_close_reminders, TRUE),
  COALESCE(g.updated_at, NOW())
FROM public.groups g
ON CONFLICT (group_id) DO UPDATE
SET
  auto_settle_on_reset = EXCLUDED.auto_settle_on_reset,
  allow_any_member_add_expense = EXCLUDED.allow_any_member_add_expense,
  require_receipt_over_100 = EXCLUDED.require_receipt_over_100,
  send_cycle_close_reminders = EXCLUDED.send_cycle_close_reminders,
  updated_at = EXCLUDED.updated_at;

DROP TRIGGER IF EXISTS trg_group_settings_reject_archived ON public.group_settings;
CREATE TRIGGER trg_group_settings_reject_archived
  BEFORE INSERT OR UPDATE OR DELETE ON public.group_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_writes_to_archived_group();

-- Re-point expenses insert policy to public.group_settings before dropping groups.allow_any_member_add_expense
DROP POLICY IF EXISTS "expenses_insert_active_member" ON public.expenses;
CREATE POLICY "expenses_insert_active_member"
  ON public.expenses
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_group_member(group_id)
    AND public.is_group_not_archived(group_id)
    AND created_by = auth.uid()
    AND (
      public.is_group_admin(group_id)
      OR EXISTS (
        SELECT 1
        FROM public.group_settings gs
        WHERE gs.group_id = expenses.group_id
          AND gs.allow_any_member_add_expense = TRUE
      )
    )
  );

-- Re-point expense invariant trigger to public.group_settings and remove adjustment_for_expense_id reference
CREATE OR REPLACE FUNCTION public.enforce_expense_invariants()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_group_currency VARCHAR(3);
  v_require_receipt BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_locked THEN
      RAISE EXCEPTION 'Locked expenses are immutable and cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.is_locked THEN
    IF current_setting('app.claiming_guest', true) = 'on'
       AND NEW.amount_cents = OLD.amount_cents
       AND NEW.group_id = OLD.group_id
       AND NEW.currency = OLD.currency
       AND NEW.expense_date = OLD.expense_date
       AND NEW.split_method = OLD.split_method
       AND NEW.is_locked = OLD.is_locked
       AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Locked expenses are immutable and cannot be modified';
  END IF;

  SELECT g.base_currency, COALESCE(gs.require_receipt_over_100, FALSE)
  INTO v_group_currency, v_require_receipt
  FROM public.groups g
  LEFT JOIN public.group_settings gs ON gs.group_id = g.id
  WHERE g.id = NEW.group_id;

  IF v_group_currency IS NULL THEN
    RAISE EXCEPTION 'Referenced group % does not exist', NEW.group_id;
  END IF;

  IF NEW.currency <> v_group_currency THEN
    RAISE EXCEPTION 'Expense currency (%) must match group base_currency (%)', NEW.currency, v_group_currency;
  END IF;

  IF v_require_receipt
     AND NEW.deleted_at IS NULL
     AND NEW.amount_cents > 10000
     AND (NEW.receipt_url IS NULL OR btrim(NEW.receipt_url) = '')
  THEN
    RAISE EXCEPTION 'Receipt attachment is required for expenses over $100 in this group';
  END IF;

  RETURN NEW;
END;
$$;

-- Normalize legacy CUSTOM_RATIOS value, rename default_split_mode -> split_mode, drop legacy policy booleans
UPDATE public.groups
SET default_split_mode = 'CUSTOM'
WHERE default_split_mode = 'CUSTOM_RATIOS';

ALTER TABLE public.groups
  DROP CONSTRAINT IF EXISTS groups_default_split_mode_chk;

ALTER TABLE public.groups
  RENAME COLUMN default_split_mode TO split_mode;

ALTER TABLE public.groups
  ADD CONSTRAINT groups_split_mode_chk CHECK (
    split_mode IN ('EQUAL', 'PERCENTAGE', 'SHARES', 'CUSTOM')
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'groups' AND column_name = 'auto_settle_on_reset') THEN
    ALTER TABLE public.groups RENAME COLUMN auto_settle_on_reset TO drop_auto_settle_on_reset;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'groups' AND column_name = 'allow_any_member_add_expense') THEN
    ALTER TABLE public.groups RENAME COLUMN allow_any_member_add_expense TO drop_allow_any_member_add_expense;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'groups' AND column_name = 'require_receipt_over_100') THEN
    ALTER TABLE public.groups RENAME COLUMN require_receipt_over_100 TO drop_require_receipt_over_100;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'groups' AND column_name = 'send_cycle_close_reminders') THEN
    ALTER TABLE public.groups RENAME COLUMN send_cycle_close_reminders TO drop_send_cycle_close_reminders;
  END IF;
END;
$$;

ALTER TABLE public.groups
  DROP COLUMN IF EXISTS drop_auto_settle_on_reset,
  DROP COLUMN IF EXISTS drop_allow_any_member_add_expense,
  DROP COLUMN IF EXISTS drop_require_receipt_over_100,
  DROP COLUMN IF EXISTS drop_send_cycle_close_reminders;

-- ============================================================================
-- 3. Create append-only public.expense_adjustments, migrate legacy adjustment
--    rows from public.expenses, drop adjustment_for_expense_id, enforce amount_cents > 0
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.expense_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  expense_id UUID NOT NULL REFERENCES public.expenses(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  paid_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL
    CONSTRAINT expense_adjustments_reason_non_empty_chk CHECK (btrim(reason) <> ''),
  delta_cents BIGINT NOT NULL
    CONSTRAINT expense_adjustments_delta_non_zero_chk CHECK (delta_cents <> 0),
  currency VARCHAR(3) NOT NULL
    CONSTRAINT expense_adjustments_currency_iso_chk CHECK (currency ~ '^[A-Z]{3}$'),
  split_method TEXT NOT NULL
    CONSTRAINT expense_adjustments_split_method_chk CHECK (
      split_method IN ('EQUAL', 'PERCENTAGE', 'EXACT', 'SHARES')
    ),
  split_breakdown JSONB NOT NULL,
  adjusted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expense_adjustments_group_adjusted_at
  ON public.expense_adjustments(group_id, adjusted_at DESC);

CREATE INDEX IF NOT EXISTS idx_expense_adjustments_expense_id
  ON public.expense_adjustments(expense_id, adjusted_at DESC);

ALTER TABLE public.expense_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "expense_adjustments_select_members" ON public.expense_adjustments;
CREATE POLICY "expense_adjustments_select_members"
  ON public.expense_adjustments
  FOR SELECT
  TO authenticated
  USING (public.is_group_member(group_id));

DROP POLICY IF EXISTS "expense_adjustments_insert_active_member" ON public.expense_adjustments;
CREATE POLICY "expense_adjustments_insert_active_member"
  ON public.expense_adjustments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_group_member(group_id)
    AND public.is_group_not_archived(group_id)
    AND created_by = auth.uid()
    AND (
      public.is_group_admin(group_id)
      OR EXISTS (
        SELECT 1
        FROM public.group_settings gs
        WHERE gs.group_id = expense_adjustments.group_id
          AND gs.allow_any_member_add_expense = TRUE
      )
    )
  );

-- Migrate existing non-deleted adjustment rows out of public.expenses
INSERT INTO public.expense_adjustments (
  id,
  group_id,
  expense_id,
  created_by,
  paid_by,
  reason,
  delta_cents,
  currency,
  split_method,
  split_breakdown,
  adjusted_at
)
SELECT
  e.id,
  e.group_id,
  e.adjustment_for_expense_id,
  e.created_by,
  e.paid_by,
  COALESCE(NULLIF(btrim(e.description), ''), 'Post-lock adjustment'),
  e.amount_cents,
  e.currency,
  e.split_method,
  e.split_breakdown,
  e.expense_date
FROM public.expenses e
WHERE e.adjustment_for_expense_id IS NOT NULL
  AND e.deleted_at IS NULL
ON CONFLICT (id) DO NOTHING;

-- Delete migrated (and any soft-deleted) legacy adjustment rows from public.expenses
-- Temporarily suspend locked/archived delete guards during the one-time cutover cleanup
ALTER TABLE public.expenses DISABLE TRIGGER trg_expenses_enforce_invariants;
ALTER TABLE public.expenses DISABLE TRIGGER trg_expenses_reject_archived;

DELETE FROM public.expenses
WHERE adjustment_for_expense_id IS NOT NULL;

ALTER TABLE public.expenses ENABLE TRIGGER trg_expenses_enforce_invariants;
ALTER TABLE public.expenses ENABLE TRIGGER trg_expenses_reject_archived;

DROP INDEX IF EXISTS public.idx_expenses_adjustment_for;

ALTER TABLE public.expenses
  DROP CONSTRAINT IF EXISTS expenses_adjustment_for_expense_id_fkey,
  DROP CONSTRAINT IF EXISTS expenses_amount_non_zero_chk;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'expenses' AND column_name = 'adjustment_for_expense_id') THEN
    ALTER TABLE public.expenses RENAME COLUMN adjustment_for_expense_id TO drop_adjustment_for_expense_id;
  END IF;
END;
$$;

ALTER TABLE public.expenses
  DROP COLUMN IF EXISTS drop_adjustment_for_expense_id;

-- Pre-flight check before enforcing expenses_amount_pos_chk
DO $$
DECLARE
  v_non_positive_count BIGINT;
BEGIN
  SELECT COUNT(*)
  INTO v_non_positive_count
  FROM public.expenses
  WHERE amount_cents <= 0;

  IF v_non_positive_count > 0 THEN
    RAISE EXCEPTION 'Cannot enforce expenses_amount_pos_chk: % remaining row(s) in public.expenses have amount_cents <= 0', v_non_positive_count;
  END IF;
END;
$$;

ALTER TABLE public.expenses
  ADD CONSTRAINT expenses_amount_pos_chk CHECK (amount_cents > 0);

-- Clean up group expense adjustments prior to groups -> expenses FK cascade
CREATE OR REPLACE FUNCTION public.cleanup_group_expense_adjustments()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.expense_adjustments
  WHERE group_id = OLD.id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_groups_cleanup_expense_adjustments ON public.groups;
CREATE TRIGGER trg_groups_cleanup_expense_adjustments
  BEFORE DELETE ON public.groups
  FOR EACH ROW
  EXECUTE FUNCTION public.cleanup_group_expense_adjustments();

-- Enforce append-only immutability, group currency match, and archived-group guard on expense_adjustments
CREATE OR REPLACE FUNCTION public.enforce_expense_adjustment_invariants()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_group_currency VARCHAR(3);
  v_expense_group_id UUID;
  v_expense_is_locked BOOLEAN;
  v_expense_deleted_at TIMESTAMPTZ;
  v_expense_amount_cents BIGINT;
  v_existing_deltas BIGINT;
  v_split_sum BIGINT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Expense adjustments are append-only and cannot be modified';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Expense adjustments are append-only and cannot be deleted';
  END IF;

  SELECT g.base_currency INTO v_group_currency
  FROM public.groups g
  WHERE g.id = NEW.group_id;

  IF v_group_currency IS NULL THEN
    RAISE EXCEPTION 'Referenced group % does not exist', NEW.group_id;
  END IF;

  IF NEW.currency <> v_group_currency THEN
    RAISE EXCEPTION 'Expense adjustment currency (%) must match group base_currency (%)', NEW.currency, v_group_currency;
  END IF;

  SELECT e.group_id, e.is_locked, e.deleted_at, e.amount_cents
  INTO v_expense_group_id, v_expense_is_locked, v_expense_deleted_at, v_expense_amount_cents
  FROM public.expenses e
  WHERE e.id = NEW.expense_id;

  IF v_expense_group_id IS NULL OR v_expense_group_id <> NEW.group_id THEN
    RAISE EXCEPTION 'Expense adjustment target expense % must belong to group %', NEW.expense_id, NEW.group_id;
  END IF;

  IF v_expense_is_locked IS NOT TRUE OR v_expense_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Expense adjustment target expense % must be locked and not deleted', NEW.expense_id
      USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(SUM(ea.delta_cents), 0)::BIGINT
  INTO v_existing_deltas
  FROM public.expense_adjustments ea
  WHERE ea.expense_id = NEW.expense_id;

  IF v_expense_amount_cents + COALESCE(v_existing_deltas, 0) + NEW.delta_cents < 0 THEN
    RAISE EXCEPTION 'Expense adjustment violates non-negative effective expense total floor (% + % + % < 0)',
      v_expense_amount_cents, COALESCE(v_existing_deltas, 0), NEW.delta_cents
      USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(NEW.split_breakdown) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Expense adjustment split_breakdown must be a JSON array'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(SUM((elem->>'share_cents')::BIGINT), 0)::BIGINT
  INTO v_split_sum
  FROM jsonb_array_elements(NEW.split_breakdown) AS elem;

  IF v_split_sum <> NEW.delta_cents THEN
    RAISE EXCEPTION 'Expense adjustment split_breakdown sum (%) must equal delta_cents (%)',
      v_split_sum, NEW.delta_cents
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_expense_adjustments_enforce_invariants ON public.expense_adjustments;
CREATE TRIGGER trg_expense_adjustments_enforce_invariants
  BEFORE INSERT OR UPDATE OR DELETE ON public.expense_adjustments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_expense_adjustment_invariants();

DROP TRIGGER IF EXISTS trg_expense_adjustments_reject_archived ON public.expense_adjustments;
CREATE TRIGGER trg_expense_adjustments_reject_archived
  BEFORE INSERT OR UPDATE OR DELETE ON public.expense_adjustments
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_writes_to_archived_group();

-- Keep departure balance guard accurate with migrated expense_adjustments until #204/#205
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
  IF auth.uid() IS NOT NULL AND NOT public.is_group_member(p_group_id) THEN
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

-- ============================================================================
-- 4. Add expense_revisions.is_latest, backfill latest rows, partial unique index
-- ============================================================================

ALTER TABLE public.expense_revisions
  ADD COLUMN IF NOT EXISTS is_latest BOOLEAN NOT NULL DEFAULT FALSE;

WITH ranked_revisions AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY expense_id
      ORDER BY created_at DESC, id DESC
    ) AS rn
  FROM public.expense_revisions
)
UPDATE public.expense_revisions er
SET is_latest = (rr.rn = 1)
FROM ranked_revisions rr
WHERE er.id = rr.id
  AND er.is_latest IS DISTINCT FROM (rr.rn = 1);

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_expense_revisions_latest
  ON public.expense_revisions(expense_id)
  WHERE is_latest = TRUE;

-- ============================================================================
-- 5. Update handle_new_auth_user() to provision public.user_settings
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email IS NOT NULL THEN
    INSERT INTO public.users (id, full_name, email)
    VALUES (
      NEW.id,
      COALESCE(
        NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''),
        NULLIF(split_part(NEW.email, '@', 1), ''),
        'LedgerSplit Member'
      ),
      NEW.email
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_settings (user_id)
    VALUES (NEW.id)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 6. Sync supabase_realtime publication with newly created tables
-- ============================================================================

DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'user_settings',
    'group_settings',
    'expense_adjustments'
  ];
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_publication
    WHERE pubname = 'supabase_realtime'
  ) THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END;
$$;
