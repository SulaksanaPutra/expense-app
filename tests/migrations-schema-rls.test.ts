import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(__dirname, "../supabase/migrations");
const V2_MIGRATION_FILE = path.join(
  MIGRATIONS_DIR,
  "20261128000002_v2_schema_migration.sql",
);
const CUTOVER_202_MIGRATION_FILE = path.join(
  MIGRATIONS_DIR,
  "20261208000001_hard_cutover_settings_adjustments_revisions.sql",
);

function loadAllMigrations(): string {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  return files
    .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8"))
    .join("\n\n");
}

function loadV2Migration(): string {
  return fs.readFileSync(V2_MIGRATION_FILE, "utf8");
}

function loadCutover202Migration(): string {
  return fs.readFileSync(CUTOVER_202_MIGRATION_FILE, "utf8");
}

function extractTableBlock(sql: string, tableName: string): string {
  const regex = new RegExp(
    `CREATE TABLE (?:IF NOT EXISTS )?public\\.${tableName}\\s*\\(([\\s\\S]*?)\\n\\);`,
    "i",
  );
  const match = sql.match(regex);
  expect(match, `Table public.${tableName} must exist`).not.toBeNull();
  return match![1];
}

const ACTIVE_V2_TABLES = [
  "users",
  "user_settings",
  "settlement_handles",
  "groups",
  "group_settings",
  "group_members",
  "group_invites",
  "expenses",
  "expense_revisions",
  "expense_adjustments",
  "settlements",
  "billing_cycles",
  "reminder_logs",
  "group_audit_logs",
  "notifications",
] as const;

describe("Supabase Postgres Schema & RLS Migrations (v2)", () => {
  const fullSql = loadAllMigrations();
  const v2Sql = loadV2Migration();

  it("creates all 15 active domain tables", () => {
    for (const table of ACTIVE_V2_TABLES) {
      extractTableBlock(fullSql, table);
    }
  });

  it("forbids FLOAT, DOUBLE, and REAL column types across all migrations", () => {
    const sqlWithoutComments = fullSql
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/--.*$/gm, "");
    expect(sqlWithoutComments).not.toMatch(/\b(FLOAT|FLOAT4|FLOAT8|DOUBLE|REAL)\b/i);
  });

  it("uses BIGINT for every *_cents monetary column paired with VARCHAR(3) currency code", () => {
    const monetaryTables: Array<{
      table: string;
      centsCols: string[];
      currencyCols: string[];
    }> = [
      {
        table: "users",
        centsCols: ["personal_share_cap_cents"],
        currencyCols: ["base_currency"],
      },
      {
        table: "groups",
        centsCols: ["operational_budget_cents"],
        currencyCols: ["base_currency"],
      },
      {
        table: "expenses",
        centsCols: ["amount_cents"],
        currencyCols: ["currency"],
      },
      {
        table: "expense_adjustments",
        centsCols: ["delta_cents"],
        currencyCols: ["currency"],
      },
      {
        table: "settlements",
        centsCols: ["amount_cents"],
        currencyCols: ["currency"],
      },
    ];

    for (const { table, centsCols, currencyCols } of monetaryTables) {
      const block = extractTableBlock(fullSql, table);

      for (const col of centsCols) {
        const colRegex = new RegExp(`\\b${col}\\s+BIGINT\\b`, "i");
        expect(block, `${table}.${col} must be BIGINT`).toMatch(colRegex);
      }

      for (const curCol of currencyCols) {
        const curRegex = new RegExp(`\\b${curCol}\\s+VARCHAR\\(3\\)`, "i");
        expect(block, `${table}.${curCol} must be VARCHAR(3)`).toMatch(
          curRegex,
        );
      }
    }

    // v2 display_currency on users is VARCHAR(3) with ISO-4217 check
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS display_currency VARCHAR\(3\) NOT NULL DEFAULT 'USD'/i,
    );
  });

  it("enables Row-Level Security (ENABLE ROW LEVEL SECURITY) on all 15 active tables", () => {
    for (const table of ACTIVE_V2_TABLES) {
      const rlsRegex = new RegExp(
        `ALTER TABLE public\\.${table}\\s+ENABLE ROW LEVEL SECURITY;`,
        "i",
      );
      expect(fullSql, `${table} must enable RLS`).toMatch(rlsRegex);
    }
  });

  it("cleanly drops recurring_rules and all deprecated v1 columns and RPCs in v2 migration", () => {
    expect(v2Sql).toMatch(/DROP TABLE IF EXISTS public\.recurring_rules CASCADE;/i);
    expect(v2Sql).toMatch(
      /DROP FUNCTION IF EXISTS public\.materialize_due_recurring_rules\(DATE\);/i,
    );
    expect(v2Sql).toMatch(
      /DROP FUNCTION IF EXISTS public\.reserve_receipt_storage_bytes\(BIGINT,\s*BIGINT\);/i,
    );
    expect(v2Sql).toMatch(
      /DROP FUNCTION IF EXISTS public\.release_receipt_storage_bytes\(BIGINT\);/i,
    );

    // Dropped expenses columns
    for (const col of [
      "original_amount_cents",
      "original_currency",
      "exchange_rate",
      "exchange_rate_source",
      "is_recurring_generated",
      "recurring_rule_id",
      "recurring_occurrence_date",
    ]) {
      expect(v2Sql, `expenses.${col} must be dropped`).toMatch(
        new RegExp(`DROP COLUMN IF EXISTS ${col}`, "i"),
      );
    }

    // Dropped users columns
    for (const col of ["receipt_storage_used_bytes", "instant_settlement_tag"]) {
      expect(v2Sql, `users.${col} must be dropped`).toMatch(
        new RegExp(`DROP COLUMN IF EXISTS ${col}`, "i"),
      );
    }

    // Dropped groups columns
    for (const col of ["simplify_debts", "lease_end_date"]) {
      expect(v2Sql, `groups.${col} must be dropped`).toMatch(
        new RegExp(`DROP COLUMN IF EXISTS ${col}`, "i"),
      );
    }
  });

  it("creates v2 settlement_handles and group_invites tables with RLS policies and constraints", () => {
    const handlesBlock = extractTableBlock(v2Sql, "settlement_handles");
    expect(handlesBlock).toMatch(/user_id UUID NOT NULL REFERENCES public\.users\(id\)/i);
    expect(handlesBlock).toMatch(/provider IN \('VENMO', 'ZELLE', 'CASH_APP'\)/i);
    expect(handlesBlock).toMatch(/handle TEXT NOT NULL/i);
    expect(handlesBlock).toMatch(/display_note TEXT/i);
    expect(handlesBlock).toMatch(/is_default BOOLEAN NOT NULL DEFAULT FALSE/i);

    expect(v2Sql).toMatch(
      /CREATE UNIQUE INDEX idx_settlement_handles_user_default[\s\S]*?ON public\.settlement_handles\(user_id\)[\s\S]*?WHERE is_default = TRUE/i,
    );
    expect(v2Sql).toMatch(
      /CREATE POLICY "settlement_handles_select_self_or_shared_group"[\s\S]*?ON public\.settlement_handles[\s\S]*?FOR SELECT/i,
    );
    expect(v2Sql).toMatch(
      /CREATE POLICY "settlement_handles_insert_own"[\s\S]*?ON public\.settlement_handles[\s\S]*?FOR INSERT/i,
    );
    expect(v2Sql).toMatch(
      /CREATE POLICY "settlement_handles_update_own"[\s\S]*?ON public\.settlement_handles[\s\S]*?FOR UPDATE/i,
    );
    expect(v2Sql).toMatch(
      /CREATE POLICY "settlement_handles_delete_own"[\s\S]*?ON public\.settlement_handles[\s\S]*?FOR DELETE/i,
    );

    const invitesBlock = extractTableBlock(v2Sql, "group_invites");
    expect(invitesBlock).toMatch(/group_id UUID NOT NULL REFERENCES public\.groups\(id\)/i);
    expect(invitesBlock).toMatch(/invited_email TEXT NOT NULL/i);
    expect(invitesBlock).toMatch(/invited_by UUID NOT NULL REFERENCES public\.users\(id\)/i);
    expect(invitesBlock).toMatch(/token TEXT NOT NULL UNIQUE/i);
    expect(invitesBlock).toMatch(
      /status IN \('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED'\)/i,
    );

    expect(v2Sql).toMatch(
      /CREATE POLICY "group_invites_select_members"[\s\S]*?ON public\.group_invites[\s\S]*?public\.is_group_member\(group_id\)/i,
    );
    expect(v2Sql).toMatch(
      /CREATE POLICY "group_invites_insert_admin_only"[\s\S]*?ON public\.group_invites[\s\S]*?public\.is_group_admin\(group_id\)/i,
    );
    expect(v2Sql).toMatch(
      /CREATE POLICY "group_invites_update_admin_only"[\s\S]*?ON public\.group_invites[\s\S]*?public\.is_group_admin\(group_id\)/i,
    );
    expect(v2Sql).toMatch(
      /CREATE POLICY "group_invites_delete_admin_only"[\s\S]*?ON public\.group_invites[\s\S]*?public\.is_group_admin\(group_id\)/i,
    );
  });

  it("adds v2 columns on users, groups, group_members, expenses (SHARES), and settlements", () => {
    // User v2 columns
    expect(v2Sql).toMatch(/ADD COLUMN IF NOT EXISTS timezone TEXT/i);
    expect(v2Sql).toMatch(/ADD COLUMN IF NOT EXISTS display_currency VARCHAR\(3\)/i);
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS auto_include_in_expenses BOOLEAN NOT NULL DEFAULT TRUE/i,
    );

    // Group v2 columns
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'OTHER'[\s\S]*?category IN \('HOME', 'TRIP', 'DINING', 'UTILITIES', 'OTHER'\)/i,
    );
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS cycle_reset_day INTEGER NOT NULL DEFAULT 1/i,
    );
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS auto_settle_on_reset BOOLEAN NOT NULL DEFAULT TRUE/i,
    );
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS allow_any_member_add_expense BOOLEAN NOT NULL DEFAULT TRUE/i,
    );
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS require_receipt_over_100 BOOLEAN NOT NULL DEFAULT FALSE/i,
    );
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS send_cycle_close_reminders BOOLEAN NOT NULL DEFAULT TRUE/i,
    );

    // GroupMember share_units for SHARES split mode
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS share_units NUMERIC\(10, 4\) NOT NULL DEFAULT 1\.0000/i,
    );

    // Expense SHARES split method & group policy enforcement
    expect(v2Sql).toMatch(
      /split_method IN \('EQUAL', 'PERCENTAGE', 'EXACT', 'SHARES'\)/i,
    );
    expect(v2Sql).toMatch(
      /CREATE POLICY "expenses_insert_active_member"[\s\S]*?g\.allow_any_member_add_expense = TRUE/i,
    );
    expect(v2Sql).toMatch(/v_require_receipt[\s\S]*?ABS\(NEW\.amount_cents\) > 10000/i);

    // Settlement v2 handle FK & payment rails
    expect(v2Sql).toMatch(
      /ADD COLUMN IF NOT EXISTS settlement_handle_id UUID REFERENCES public\.settlement_handles\(id\)/i,
    );
    expect(v2Sql).toMatch(/'AUTO_SETTLED'/i);
    expect(v2Sql).toMatch(/'ZELLE'/i);
    expect(v2Sql).toMatch(/'CASH_APP'/i);
    expect(v2Sql).toMatch(/'BANK_SETTLEMENT'/i);
  });

  it("defines group-isolation membership helpers covering ACTIVE and FORMER_MEMBER", () => {
    expect(fullSql).toMatch(/CREATE OR REPLACE FUNCTION public\.is_group_member/i);
    expect(fullSql).toMatch(/status IN \('ACTIVE', 'FORMER_MEMBER'\)/i);
    expect(fullSql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.is_active_group_member/i,
    );
    expect(fullSql).toMatch(/CREATE OR REPLACE FUNCTION public\.is_group_admin/i);
    expect(fullSql).toMatch(/role = 'ADMIN'/i);
  });

  it("enforces member departure balance guards and ARCHIVED read-only triggers", () => {
    expect(fullSql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.get_member_net_balance_cents/i,
    );
    expect(fullSql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.user_has_unsettled_group_balance/i,
    );
    expect(fullSql).toMatch(
      /ON public\.users[\s\S]*?FOR DELETE[\s\S]*?NOT public\.user_has_unsettled_group_balance/i,
    );
    expect(fullSql).toMatch(
      /ON public\.group_members[\s\S]*?FOR DELETE[\s\S]*?public\.get_member_net_balance_cents\(group_id,\s*user_id\)\s*=\s*0/i,
    );
    expect(fullSql).toMatch(
      /CREATE TRIGGER trg_expenses_reject_archived[\s\S]*?BEFORE INSERT OR UPDATE OR DELETE ON public\.expenses/i,
    );
    expect(fullSql).toMatch(
      /CREATE TRIGGER trg_settlements_reject_archived[\s\S]*?BEFORE INSERT OR UPDATE OR DELETE ON public\.settlements/i,
    );
    expect(fullSql).toMatch(
      /CREATE TRIGGER trg_group_members_departure_guard[\s\S]*?BEFORE DELETE ON public\.group_members/i,
    );
  });

  it("provisions private receipts storage bucket and storage RLS policies", () => {
    expect(fullSql).toMatch(/INSERT INTO storage\.buckets[\s\S]*?'receipts'/i);
    expect(fullSql).toMatch(/CREATE POLICY "receipts_insert_own"[\s\S]*?ON storage\.objects/i);
    expect(fullSql).toMatch(
      /CREATE POLICY "receipts_select_owner_or_group_member"[\s\S]*?ON storage\.objects/i,
    );
    expect(fullSql).toMatch(/CREATE POLICY "receipts_delete_own"[\s\S]*?ON storage\.objects/i);
  });

  it("enables supabase_realtime publication on v2 ledger and notification tables", () => {
    expect(fullSql).toMatch(
      /ALTER TABLE public\.notifications REPLICA IDENTITY FULL/i,
    );
    expect(fullSql).toMatch(/pubname = 'supabase_realtime'/i);
    for (const table of [
      "notifications",
      "expenses",
      "expense_revisions",
      "expense_adjustments",
      "settlements",
      "billing_cycles",
      "groups",
      "group_settings",
      "group_members",
      "settlement_handles",
      "group_invites",
      "user_settings",
    ]) {
      expect(fullSql).toContain(`'${table}'`);
    }
  });
});

describe("Supabase Postgres Hard-Cutover Migration (#202 / ADR-0011)", () => {
  const cutoverSql = loadCutover202Migration();

  it("creates user_settings, backfills from users, drops legacy user columns, and enforces self-only RLS", () => {
    const userSettingsBlock = extractTableBlock(cutoverSql, "user_settings");
    expect(userSettingsBlock).toMatch(
      /user_id UUID PRIMARY KEY REFERENCES public\.users\(id\) ON DELETE CASCADE/i,
    );
    expect(userSettingsBlock).toMatch(
      /auto_include_in_expenses BOOLEAN NOT NULL DEFAULT TRUE/i,
    );
    expect(userSettingsBlock).toMatch(/notification_prefs JSONB NOT NULL DEFAULT/i);
    expect(userSettingsBlock).toMatch(/updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/i);

    expect(cutoverSql).toMatch(
      /ALTER TABLE public\.user_settings\s+ENABLE ROW LEVEL SECURITY;/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "user_settings_select_own"[\s\S]*?ON public\.user_settings[\s\S]*?FOR SELECT[\s\S]*?USING \(user_id = auth\.uid\(\)\)/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "user_settings_insert_own"[\s\S]*?ON public\.user_settings[\s\S]*?FOR INSERT[\s\S]*?WITH CHECK \(user_id = auth\.uid\(\)\)/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "user_settings_update_own"[\s\S]*?ON public\.user_settings[\s\S]*?FOR UPDATE/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "user_settings_delete_own"[\s\S]*?ON public\.user_settings[\s\S]*?FOR DELETE/i,
    );

    expect(cutoverSql).toMatch(
      /INSERT INTO public\.user_settings[\s\S]*?FROM public\.users u/i,
    );
    expect(cutoverSql).toMatch(
      /ALTER TABLE public\.users[\s\S]*?DROP COLUMN IF EXISTS auto_include_in_expenses[\s\S]*?DROP COLUMN IF EXISTS notification_prefs/i,
    );
  });

  it("creates group_settings, backfills from groups, renames default_split_mode to split_mode, and drops legacy policy booleans", () => {
    const groupSettingsBlock = extractTableBlock(cutoverSql, "group_settings");
    expect(groupSettingsBlock).toMatch(
      /group_id UUID PRIMARY KEY REFERENCES public\.groups\(id\) ON DELETE CASCADE/i,
    );
    expect(groupSettingsBlock).toMatch(
      /auto_settle_on_reset BOOLEAN NOT NULL DEFAULT TRUE/i,
    );
    expect(groupSettingsBlock).toMatch(
      /allow_any_member_add_expense BOOLEAN NOT NULL DEFAULT TRUE/i,
    );
    expect(groupSettingsBlock).toMatch(
      /require_receipt_over_100 BOOLEAN NOT NULL DEFAULT FALSE/i,
    );
    expect(groupSettingsBlock).toMatch(
      /send_cycle_close_reminders BOOLEAN NOT NULL DEFAULT TRUE/i,
    );
    expect(groupSettingsBlock).toMatch(/updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/i);

    expect(cutoverSql).toMatch(
      /ALTER TABLE public\.group_settings\s+ENABLE ROW LEVEL SECURITY;/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "group_settings_select_members"[\s\S]*?ON public\.group_settings[\s\S]*?public\.is_group_member\(group_id\)/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "group_settings_insert_admin_or_creator"[\s\S]*?ON public\.group_settings[\s\S]*?public\.is_group_admin\(group_id\)/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "group_settings_update_admin_only"[\s\S]*?ON public\.group_settings[\s\S]*?public\.is_group_admin\(group_id\)/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "group_settings_delete_admin_only"[\s\S]*?ON public\.group_settings[\s\S]*?public\.is_group_admin\(group_id\)/i,
    );

    expect(cutoverSql).toMatch(
      /INSERT INTO public\.group_settings[\s\S]*?FROM public\.groups g/i,
    );
    expect(cutoverSql).toMatch(
      /ALTER TABLE public\.groups\s+RENAME COLUMN default_split_mode TO split_mode;/i,
    );
    expect(cutoverSql).toMatch(
      /ADD CONSTRAINT groups_split_mode_chk CHECK \(\s*split_mode IN \('EQUAL', 'PERCENTAGE', 'SHARES', 'CUSTOM'\)\s*\)/i,
    );
    for (const col of [
      "auto_settle_on_reset",
      "allow_any_member_add_expense",
      "require_receipt_over_100",
      "send_cycle_close_reminders",
    ]) {
      expect(cutoverSql, `groups.${col} must be dropped`).toMatch(
        new RegExp(`DROP COLUMN IF EXISTS ${col}`, "i"),
      );
    }

    // Dependent expense RLS & trigger re-pointed to group_settings
    expect(cutoverSql).toMatch(
      /CREATE POLICY "expenses_insert_active_member"[\s\S]*?FROM public\.group_settings gs[\s\S]*?gs\.group_id = expenses\.group_id[\s\S]*?gs\.allow_any_member_add_expense = TRUE/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.enforce_expense_invariants\(\)[\s\S]*?LEFT JOIN public\.group_settings gs ON gs\.group_id = g\.id/i,
    );
  });

  it("creates append-only expense_adjustments, migrates legacy rows, drops adjustment_for_expense_id, and enforces expenses.amount_cents > 0", () => {
    const adjustmentsBlock = extractTableBlock(cutoverSql, "expense_adjustments");
    expect(adjustmentsBlock).toMatch(
      /group_id UUID NOT NULL REFERENCES public\.groups\(id\) ON DELETE CASCADE/i,
    );
    expect(adjustmentsBlock).toMatch(
      /expense_id UUID NOT NULL REFERENCES public\.expenses\(id\) ON DELETE RESTRICT/i,
    );
    expect(adjustmentsBlock).toMatch(
      /delta_cents BIGINT NOT NULL[\s\S]*?CHECK \(delta_cents <> 0\)/i,
    );
    expect(adjustmentsBlock).toMatch(/currency VARCHAR\(3\) NOT NULL/i);
    expect(adjustmentsBlock).toMatch(
      /split_method IN \('EQUAL', 'PERCENTAGE', 'EXACT', 'SHARES'\)/i,
    );
    expect(adjustmentsBlock).toMatch(/split_breakdown JSONB NOT NULL/i);
    expect(adjustmentsBlock).toMatch(/adjusted_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/i);

    expect(cutoverSql).toMatch(
      /ALTER TABLE public\.expense_adjustments\s+ENABLE ROW LEVEL SECURITY;/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "expense_adjustments_select_members"[\s\S]*?ON public\.expense_adjustments[\s\S]*?FOR SELECT/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE POLICY "expense_adjustments_insert_active_member"[\s\S]*?ON public\.expense_adjustments[\s\S]*?FOR INSERT/i,
    );
    expect(cutoverSql).not.toMatch(
      /CREATE POLICY[\s\S]*?ON public\.expense_adjustments[\s\S]*?FOR (UPDATE|DELETE)/i,
    );

    expect(cutoverSql).toMatch(
      /INSERT INTO public\.expense_adjustments[\s\S]*?WHERE e\.adjustment_for_expense_id IS NOT NULL/i,
    );
    expect(cutoverSql).toMatch(
      /DELETE FROM public\.expenses\s+WHERE adjustment_for_expense_id IS NOT NULL;/i,
    );
    expect(cutoverSql).toMatch(/DROP INDEX IF EXISTS public\.idx_expenses_adjustment_for;/i);
    expect(cutoverSql).toMatch(/DROP COLUMN IF EXISTS adjustment_for_expense_id/i);
    expect(cutoverSql).toMatch(
      /ADD CONSTRAINT expenses_amount_pos_chk CHECK \(amount_cents > 0\);/i,
    );
  });

  it("enforces trigger guards, search_path hardening, and balance RPC caller authorization", () => {
    expect(cutoverSql).toMatch(
      /CREATE TRIGGER trg_expense_adjustments_enforce_invariants[\s\S]*?BEFORE INSERT OR UPDATE OR DELETE ON public\.expense_adjustments[\s\S]*?EXECUTE FUNCTION public\.enforce_expense_adjustment_invariants\(\);/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE TRIGGER trg_expense_adjustments_reject_archived[\s\S]*?BEFORE INSERT OR UPDATE OR DELETE ON public\.expense_adjustments[\s\S]*?EXECUTE FUNCTION public\.reject_writes_to_archived_group\(\);/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE TRIGGER trg_group_settings_reject_archived[\s\S]*?BEFORE INSERT OR UPDATE OR DELETE ON public\.group_settings[\s\S]*?EXECUTE FUNCTION public\.reject_writes_to_archived_group\(\);/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE TRIGGER trg_groups_cleanup_expense_adjustments[\s\S]*?BEFORE DELETE ON public\.groups[\s\S]*?EXECUTE FUNCTION public\.cleanup_group_expense_adjustments\(\);/i,
    );
    expect(cutoverSql).toMatch(/IF pg_trigger_depth\(\) > 1 THEN/i);
    expect(cutoverSql).not.toMatch(/pg_trigger_depth\(\)\s*>\s*0/i);

    const fnHeaderMatches = [
      ...cutoverSql.matchAll(
        /CREATE OR REPLACE FUNCTION (public\.[a-z0-9_]+)\([\s\S]*?\)\s*RETURNS[\s\S]*?AS \$\$/gi,
      ),
    ];
    expect(fnHeaderMatches.length).toBeGreaterThanOrEqual(5);
    for (const match of fnHeaderMatches) {
      const [header, fnName] = match;
      expect(header, `${fnName} must set search_path = public`).toMatch(
        /SET search_path = public/i,
      );
    }

    expect(cutoverSql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.get_member_net_balance_cents[\s\S]*?IF auth\.uid\(\) IS NOT NULL AND NOT public\.is_group_member\(p_group_id\) THEN[\s\S]*?RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';/i,
    );
  });

  it("adds expense_revisions.is_latest, backfills latest per expense_id, and creates partial unique index", () => {
    expect(cutoverSql).toMatch(
      /ALTER TABLE public\.expense_revisions\s+ADD COLUMN IF NOT EXISTS is_latest BOOLEAN NOT NULL DEFAULT FALSE;/i,
    );
    expect(cutoverSql).toMatch(
      /ROW_NUMBER\(\) OVER \(\s*PARTITION BY expense_id\s+ORDER BY created_at DESC, id DESC\s*\)/i,
    );
    expect(cutoverSql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS idx_expense_revisions_latest\s+ON public\.expense_revisions\(expense_id\)\s+WHERE is_latest = TRUE;/i,
    );
  });

  it("updates handle_new_auth_user() to provision user_settings and keeps zero compatibility views", () => {
    expect(cutoverSql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.handle_new_auth_user\(\)[\s\S]*?INSERT INTO public\.user_settings \(user_id\)[\s\S]*?ON CONFLICT \(user_id\) DO NOTHING;/i,
    );
    expect(cutoverSql).not.toMatch(/\bCREATE\s+(?:OR\s+REPLACE\s+)?VIEW\b/i);
    expect(cutoverSql).not.toMatch(/\b(squawk-ignore|atlas:nolint)\b/i);
  });
});
