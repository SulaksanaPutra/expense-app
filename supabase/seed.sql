-- LedgerSplit Idempotent Seed Data (v2 Schema + Hard Cutover #202/#203)
-- Safe to re-run: uses deterministic UUIDs and ON CONFLICT DO NOTHING.

-- 1. Seed Auth Users (required by public.users FK -> auth.users)
INSERT INTO auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  confirmation_token,
  recovery_token,
  email_change_token_new,
  email_change,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'seed-alex@ledgersplit.test',
    '$2a$10$abcdefghijklmnopqrstuv',
    NOW(),
    '',
    '',
    '',
    '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Alex Rivera"}'::jsonb,
    NOW(),
    NOW()
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'seed-elena@ledgersplit.test',
    '$2a$10$abcdefghijklmnopqrstuv',
    NOW(),
    '',
    '',
    '',
    '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Elena Rostova"}'::jsonb,
    NOW(),
    NOW()
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'seed-marcus@ledgersplit.test',
    '$2a$10$abcdefghijklmnopqrstuv',
    NOW(),
    '',
    '',
    '',
    '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Marcus Chen"}'::jsonb,
    NOW(),
    NOW()
  )
ON CONFLICT (id) DO NOTHING;

-- 2. Seed Public Users
INSERT INTO public.users (id, full_name, email, base_currency, display_currency)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'Alex Rivera', 'seed-alex@ledgersplit.test', 'USD', 'USD'),
  ('11111111-1111-4111-8111-111111111102', 'Elena Rostova', 'seed-elena@ledgersplit.test', 'USD', 'USD'),
  ('11111111-1111-4111-8111-111111111103', 'Marcus Chen', 'seed-marcus@ledgersplit.test', 'USD', 'USD')
ON CONFLICT (id) DO NOTHING;

-- 2a. Seed User Settings
INSERT INTO public.user_settings (user_id, auto_include_in_expenses, notification_prefs)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    TRUE,
    '{"new_expense_added":true,"settlement_recorded":true,"cycle_close_reminder":true,"monthly_summary_digest":true}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    TRUE,
    '{"new_expense_added":true,"settlement_recorded":true,"cycle_close_reminder":true,"monthly_summary_digest":true}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    TRUE,
    '{"new_expense_added":true,"settlement_recorded":true,"cycle_close_reminder":true,"monthly_summary_digest":true}'::jsonb
  )
ON CONFLICT (user_id) DO NOTHING;

-- 2b. Seed Settlement Handles
INSERT INTO public.settlement_handles (id, user_id, provider, handle, display_note, is_default)
VALUES
  ('66666666-6666-4666-8666-666666666601', '11111111-1111-4111-8111-111111111101', 'VENMO', '@alex-rivera', 'Personal Venmo', TRUE),
  ('66666666-6666-4666-8666-666666666602', '11111111-1111-4111-8111-111111111102', 'VENMO', '@elena-r', 'Personal Venmo', TRUE),
  ('66666666-6666-4666-8666-666666666603', '11111111-1111-4111-8111-111111111103', 'VENMO', '@mchen', 'Personal Venmo', TRUE)
ON CONFLICT (id) DO NOTHING;

-- 3. Seed Groups
INSERT INTO public.groups (
  id,
  name,
  slug,
  group_type,
  category,
  status,
  base_currency,
  split_mode,
  operational_budget_cents,
  billing_cycle_anchor_day,
  cycle_reset_day,
  created_by
)
VALUES
  (
    '22222222-2222-4222-8222-222222222201',
    'Mission Loft 4B',
    'mission-loft-4b',
    'RESIDENTIAL',
    'HOME',
    'ACTIVE',
    'USD',
    'PERCENTAGE',
    450000,
    1,
    1,
    '11111111-1111-4111-8111-111111111101'
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    'Tokyo Autumn Trip',
    'tokyo-autumn-trip',
    'TRIP',
    'TRIP',
    'ACTIVE',
    'USD',
    'EQUAL',
    300000,
    1,
    1,
    '11111111-1111-4111-8111-111111111102'
  )
ON CONFLICT (id) DO NOTHING;

-- 3a. Seed Group Settings
INSERT INTO public.group_settings (
  group_id,
  auto_settle_on_reset,
  allow_any_member_add_expense,
  require_receipt_over_100,
  send_cycle_close_reminders
)
VALUES
  ('22222222-2222-4222-8222-222222222201', TRUE, TRUE, FALSE, TRUE),
  ('22222222-2222-4222-8222-222222222202', TRUE, TRUE, FALSE, TRUE)
ON CONFLICT (group_id) DO NOTHING;

-- 4. Seed Group Members (also include primary local user if present)
INSERT INTO public.group_members (group_id, user_id, role, status, share_percentage, share_units)
VALUES
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'ADMIN', 'ACTIVE', 40.00, 1.0000),
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111102', 'MEMBER', 'ACTIVE', 35.00, 1.0000),
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111103', 'MEMBER', 'ACTIVE', 25.00, 1.0000),
  ('22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111101', 'MEMBER', 'ACTIVE', 33.33, 1.0000),
  ('22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111102', 'ADMIN', 'ACTIVE', 33.34, 1.0000),
  ('22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111103', 'MEMBER', 'ACTIVE', 33.33, 1.0000)
ON CONFLICT (group_id, user_id) DO NOTHING;

INSERT INTO public.group_members (group_id, user_id, role, status, share_percentage, share_units)
SELECT '22222222-2222-4222-8222-222222222202', id, 'MEMBER', 'ACTIVE', 0.00, 1.0000
FROM public.users
WHERE email = 'kevefor401@bcough.com'
ON CONFLICT (group_id, user_id) DO NOTHING;

-- 5. Seed Open Billing Cycle for Mission Loft 4B
INSERT INTO public.billing_cycles (id, group_id, period_start, period_end, status)
VALUES (
  '33333333-3333-4333-8333-333333333301',
  '22222222-2222-4222-8222-222222222201',
  DATE_TRUNC('month', CURRENT_DATE)::date,
  (DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month - 1 day')::date,
  'OPEN'
)
ON CONFLICT (id) DO NOTHING;

-- 6. Seed Expenses
INSERT INTO public.expenses (
  id,
  group_id,
  created_by,
  paid_by,
  description,
  category,
  expense_date,
  amount_cents,
  currency,
  split_method,
  split_breakdown,
  is_locked
)
VALUES
  (
    '44444444-4444-4444-8444-444444444401',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111101',
    'November Apartment Rent',
    'Rent & Housing',
    NOW() - INTERVAL '10 days',
    360000,
    'USD',
    'PERCENTAGE',
    '[{"user_id":"11111111-1111-4111-8111-111111111101","share_cents":144000,"percentage":40},{"user_id":"11111111-1111-4111-8111-111111111102","share_cents":126000,"percentage":35},{"user_id":"11111111-1111-4111-8111-111111111103","share_cents":90000,"percentage":25}]'::jsonb,
    TRUE
  ),
  (
    '44444444-4444-4444-8444-444444444402',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111102',
    '11111111-1111-4111-8111-111111111102',
    'Sonic Fiber Gigabit Internet',
    'Utilities',
    NOW() - INTERVAL '6 days',
    9000,
    'USD',
    'EQUAL',
    '[{"user_id":"11111111-1111-4111-8111-111111111101","share_cents":3000},{"user_id":"11111111-1111-4111-8111-111111111102","share_cents":3000},{"user_id":"11111111-1111-4111-8111-111111111103","share_cents":3000}]'::jsonb,
    FALSE
  ),
  (
    '44444444-4444-4444-8444-444444444403',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111103',
    '11111111-1111-4111-8111-111111111103',
    'Trader Joe''s Weekly Groceries',
    'Groceries',
    NOW() - INTERVAL '2 days',
    18600,
    'USD',
    'EQUAL',
    '[{"user_id":"11111111-1111-4111-8111-111111111101","share_cents":6200},{"user_id":"11111111-1111-4111-8111-111111111102","share_cents":6200},{"user_id":"11111111-1111-4111-8111-111111111103","share_cents":6200}]'::jsonb,
    FALSE
  ),
  (
    '44444444-4444-4444-8444-444444444404',
    '22222222-2222-4222-8222-222222222202',
    '11111111-1111-4111-8111-111111111102',
    '11111111-1111-4111-8111-111111111102',
    'Shinkansen Rail Passes (Tokyo-Kyoto)',
    'Transit',
    NOW() - INTERVAL '4 days',
    63000,
    'USD',
    'EQUAL',
    '[{"user_id":"11111111-1111-4111-8111-111111111101","share_cents":21000},{"user_id":"11111111-1111-4111-8111-111111111102","share_cents":21000},{"user_id":"11111111-1111-4111-8111-111111111103","share_cents":21000}]'::jsonb,
    FALSE
  )
ON CONFLICT (id) DO NOTHING;

-- 6a. Seed Expense Revision (pre-lock edit history with is_latest = TRUE)
INSERT INTO public.expense_revisions (
  id,
  expense_id,
  updated_by,
  old_snapshot,
  new_snapshot,
  is_latest,
  created_at
)
VALUES (
  '77777777-7777-4777-8777-777777777701',
  '44444444-4444-4444-8444-444444444403',
  '11111111-1111-4111-8111-111111111103',
  '{"description":"Trader Joe''s Groceries","amount_cents":18000}'::jsonb,
  '{"description":"Trader Joe''s Weekly Groceries","amount_cents":18600}'::jsonb,
  TRUE,
  NOW() - INTERVAL '2 days' + INTERVAL '1 hour'
)
ON CONFLICT (id) DO NOTHING;

-- 6b. Seed Post-Lock Expense Adjustment (append-only correction on locked Rent expense)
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
VALUES (
  '88888888-8888-4888-8888-888888888801',
  '22222222-2222-4222-8222-222222222201',
  '44444444-4444-4444-8444-444444444401',
  '11111111-1111-4111-8111-111111111101',
  '11111111-1111-4111-8111-111111111101',
  'Water & trash pass-through credit',
  -4000,
  'USD',
  'PERCENTAGE',
  '[{"user_id":"11111111-1111-4111-8111-111111111101","share_cents":-1600,"percentage":40},{"user_id":"11111111-1111-4111-8111-111111111102","share_cents":-1400,"percentage":35},{"user_id":"11111111-1111-4111-8111-111111111103","share_cents":-1000,"percentage":25}]'::jsonb,
  NOW()
)
ON CONFLICT (id) DO NOTHING;

-- 7. Seed Settlement
INSERT INTO public.settlements (
  id,
  group_id,
  payer_id,
  recipient_id,
  amount_cents,
  currency,
  payment_rail,
  settlement_handle_id,
  settled_at
)
VALUES (
  '55555555-5555-4555-8555-555555555501',
  '22222222-2222-4222-8222-222222222201',
  '11111111-1111-4111-8111-111111111103',
  '11111111-1111-4111-8111-111111111101',
  50000,
  'USD',
  'VENMO',
  '66666666-6666-4666-8666-666666666601',
  NOW() - INTERVAL '1 day'
)
ON CONFLICT (id) DO NOTHING;

-- 8. Materialize Write-Time Read Models (group_balances, group_debts, group_cycle_summaries)
SELECT public.recompute_group_read_models('22222222-2222-4222-8222-222222222201');
SELECT public.recompute_group_read_models('22222222-2222-4222-8222-222222222202');

-- 9. Populate Lean Export Projection (expense_reports) for seeded active expenses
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
SELECT
  e.id,
  e.group_id,
  public.compute_cycle_slug(e.expense_date, COALESCE(g.cycle_reset_day, 1)),
  e.expense_date,
  e.description,
  e.category,
  e.paid_by,
  e.amount_cents,
  g.base_currency,
  e.split_method,
  e.is_locked,
  NOW()
FROM public.expenses e
JOIN public.groups g ON g.id = e.group_id
WHERE e.group_id IN (
  '22222222-2222-4222-8222-222222222201',
  '22222222-2222-4222-8222-222222222202'
)
  AND e.deleted_at IS NULL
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
