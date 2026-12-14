-- LedgerSplit CI-Only Deterministic Synthetic Scale Seed (50k-100k rows)
-- Strictly outside supabase/seed.sql so local dev and E2E fixtures remain lightweight.
-- Populates 80,500 deterministic rows across:
--   - public.groups        :    500 rows
--   - public.group_members :  5,000 rows
--   - public.settlements   : 15,000 rows (inserted before expenses to keep watermark triggers O(1))
--   - public.expenses      : 60,000 rows
-- Followed by HypoPG + pg_stat_statements enablement and mandatory VACUUM ANALYZE;
-- so PostgreSQL visibility maps and pg_statistic reflect realistic scale.
--
-- Usage (ephemeral CI Supabase DB only, never hosted/production):
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f verifications/tier2/seed-scale-synthetic.sql

-- 1. Seed primary impersonated user + 20 deterministic synthetic users in auth.users & public.users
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
SELECT
  '11111111-1111-4111-8111-111111111101'::uuid,
  '00000000-0000-0000-0000-000000000000'::uuid,
  'authenticated',
  'authenticated',
  'seed-alex@ledgersplit.test',
  '$2a$10$abcdefghijklmnopqrstuv',
  TIMESTAMPTZ '2026-01-01 00:00:00+00',
  '',
  '',
  '',
  '',
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"full_name":"Alex Rivera"}'::jsonb,
  TIMESTAMPTZ '2026-01-01 00:00:00+00',
  TIMESTAMPTZ '2026-01-01 00:00:00+00'
UNION ALL
SELECT
  format('a0000000-0000-4000-8000-%s', lpad(u::text, 12, '0'))::uuid,
  '00000000-0000-0000-0000-000000000000'::uuid,
  'authenticated',
  'authenticated',
  format('scale-user-%s@ledgersplit.test', lpad(u::text, 2, '0')),
  '$2a$10$abcdefghijklmnopqrstuv',
  TIMESTAMPTZ '2026-01-01 00:00:00+00',
  '',
  '',
  '',
  '',
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', format('Scale User %s', u)),
  TIMESTAMPTZ '2026-01-01 00:00:00+00',
  TIMESTAMPTZ '2026-01-01 00:00:00+00'
FROM generate_series(1, 20) AS u
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.users (id, full_name, email, base_currency, display_currency)
SELECT
  '11111111-1111-4111-8111-111111111101'::uuid,
  'Alex Rivera',
  'seed-alex@ledgersplit.test',
  'USD',
  'USD'
UNION ALL
SELECT
  format('a0000000-0000-4000-8000-%s', lpad(u::text, 12, '0'))::uuid,
  format('Scale User %s', u),
  format('scale-user-%s@ledgersplit.test', lpad(u::text, 2, '0')),
  'USD',
  'USD'
FROM generate_series(1, 20) AS u
ON CONFLICT (id) DO NOTHING;

-- 2. Seed 500 deterministic groups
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
SELECT
  format('b0000000-0000-4000-8000-%s', lpad(g::text, 12, '0'))::uuid,
  format('Scale Benchmark Group %s', g),
  format('scale-benchmark-group-%s', g),
  CASE (g % 3)
    WHEN 0 THEN 'RESIDENTIAL'
    WHEN 1 THEN 'TRIP'
    ELSE 'RECURRING'
  END,
  CASE (g % 5)
    WHEN 0 THEN 'HOME'
    WHEN 1 THEN 'TRIP'
    WHEN 2 THEN 'DINING'
    WHEN 3 THEN 'UTILITIES'
    ELSE 'OTHER'
  END,
  'ACTIVE',
  'USD',
  CASE (g % 4)
    WHEN 0 THEN 'EQUAL'
    WHEN 1 THEN 'PERCENTAGE'
    WHEN 2 THEN 'SHARES'
    ELSE 'CUSTOM'
  END,
  200000 + ((g % 10) * 25000),
  1 + (g % 28),
  1 + (g % 28),
  '11111111-1111-4111-8111-111111111101'::uuid
FROM generate_series(1, 500) AS g
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.group_settings (
  group_id,
  auto_settle_on_reset,
  allow_any_member_add_expense,
  require_receipt_over_100,
  send_cycle_close_reminders
)
SELECT
  format('b0000000-0000-4000-8000-%s', lpad(g::text, 12, '0'))::uuid,
  TRUE,
  TRUE,
  FALSE,
  TRUE
FROM generate_series(1, 500) AS g
ON CONFLICT (group_id) DO NOTHING;

-- 3. Seed 5,000 deterministic group_members (500 groups x 10 members; impersonated user in groups 1..50)
INSERT INTO public.group_members (
  group_id,
  user_id,
  role,
  status,
  share_percentage,
  share_units
)
SELECT
  format('b0000000-0000-4000-8000-%s', lpad(g::text, 12, '0'))::uuid,
  CASE
    WHEN m = 1 AND g <= 50 THEN '11111111-1111-4111-8111-111111111101'::uuid
    ELSE format('a0000000-0000-4000-8000-%s', lpad((1 + ((g + m - 1) % 20))::text, 12, '0'))::uuid
  END,
  CASE WHEN m = 1 THEN 'ADMIN' ELSE 'MEMBER' END,
  CASE WHEN m = 10 AND (g % 4) = 0 THEN 'FORMER_MEMBER' ELSE 'ACTIVE' END,
  10.00,
  1.0000
FROM generate_series(1, 500) AS g
CROSS JOIN generate_series(1, 10) AS m
ON CONFLICT (group_id, user_id) DO NOTHING;

-- 4. Seed 15,000 deterministic settlements (inserted before expenses to avoid per-row watermark scans)
INSERT INTO public.settlements (
  id,
  group_id,
  payer_id,
  recipient_id,
  amount_cents,
  currency,
  payment_rail,
  status,
  confirmed_by,
  confirmed_at,
  settled_at
)
SELECT
  format('d0000000-0000-4000-8000-%s', lpad(s::text, 12, '0'))::uuid,
  format('b0000000-0000-4000-8000-%s', lpad(g::text, 12, '0'))::uuid,
  payer_uuid,
  recipient_uuid,
  1000 + ((s % 50) * 500),
  'USD',
  CASE (s % 4)
    WHEN 0 THEN 'VENMO'
    WHEN 1 THEN 'ZELLE'
    WHEN 2 THEN 'CASH_APP'
    ELSE 'BANK_SETTLEMENT'
  END,
  CASE WHEN (s % 6) = 0 THEN 'PENDING_CONFIRMATION' ELSE 'CONFIRMED' END,
  CASE WHEN (s % 6) = 0 THEN NULL ELSE recipient_uuid END,
  CASE WHEN (s % 6) = 0 THEN NULL ELSE settled_ts END,
  settled_ts
FROM (
  SELECT
    s,
    1 + ((s - 1) % 500) AS g,
    format(
      'a0000000-0000-4000-8000-%s',
      lpad((1 + (((1 + ((s - 1) % 500)) + 1) % 20))::text, 12, '0')
    )::uuid AS payer_uuid,
    CASE
      WHEN (1 + ((s - 1) % 500)) <= 50 THEN '11111111-1111-4111-8111-111111111101'::uuid
      ELSE format(
        'a0000000-0000-4000-8000-%s',
        lpad((1 + ((1 + ((s - 1) % 500)) % 20))::text, 12, '0')
      )::uuid
    END AS recipient_uuid,
    TIMESTAMPTZ '2026-01-01 00:00:00+00'
      + ((s % 365) * INTERVAL '1 day')
      + ((s % 86400) * INTERVAL '1 second') AS settled_ts
  FROM generate_series(1, 15000) AS s
) AS rows
ON CONFLICT (id) DO NOTHING;

-- 5. Seed 60,000 deterministic expenses across the 500 groups (120 per group; 95% active, 5% soft-deleted)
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
  is_locked,
  deleted_at
)
SELECT
  format('c0000000-0000-4000-8000-%s', lpad(e::text, 12, '0'))::uuid,
  format('b0000000-0000-4000-8000-%s', lpad(g::text, 12, '0'))::uuid,
  payer_uuid,
  payer_uuid,
  format('Synthetic Scale Expense #%s', e),
  CASE (e % 6)
    WHEN 0 THEN 'Groceries'
    WHEN 1 THEN 'Utilities'
    WHEN 2 THEN 'Dining'
    WHEN 3 THEN 'Transit'
    WHEN 4 THEN 'Rent & Housing'
    ELSE 'Other'
  END,
  TIMESTAMPTZ '2026-01-01 00:00:00+00'
    + ((e % 365) * INTERVAL '1 day')
    + ((e % 86400) * INTERVAL '1 second'),
  amount_cents,
  'USD',
  'EQUAL',
  jsonb_build_array(
    jsonb_build_object('user_id', payer_uuid::text, 'share_cents', amount_cents / 2),
    jsonb_build_object('user_id', peer_uuid::text, 'share_cents', amount_cents / 2)
  ),
  (e % 5) = 0,
  CASE WHEN (e % 20) = 0 THEN TIMESTAMPTZ '2026-06-01 00:00:00+00' ELSE NULL END
FROM (
  SELECT
    e,
    1 + ((e - 1) % 500) AS g,
    (2000 + ((e % 100) * 250))::bigint AS amount_cents,
    CASE
      WHEN (1 + ((e - 1) % 500)) <= 50 AND (e % 3) = 0 THEN '11111111-1111-4111-8111-111111111101'::uuid
      ELSE format(
        'a0000000-0000-4000-8000-%s',
        lpad((1 + (((1 + ((e - 1) % 500)) + (e % 9)) % 20))::text, 12, '0')
      )::uuid
    END AS payer_uuid,
    format(
      'a0000000-0000-4000-8000-%s',
      lpad((1 + (((1 + ((e - 1) % 500)) + 9) % 20))::text, 12, '0')
    )::uuid AS peer_uuid
  FROM generate_series(1, 60000) AS e
) AS rows
ON CONFLICT (id) DO NOTHING;

-- 6. Enable HypoPG and pg_stat_statements extensions required by db-explain-hypopg.py
CREATE EXTENSION IF NOT EXISTS hypopg;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

-- 7. Populate PostgreSQL Visibility Map and planner statistics (must run outside a transaction block)
VACUUM ANALYZE;
