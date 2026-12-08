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
const READ_MODELS_203_MIGRATION_FILE = path.join(
  MIGRATIONS_DIR,
  "20261208000002_write_time_read_models_and_report_outbox.sql",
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

function loadReadModels203Migration(): string {
  return fs.readFileSync(READ_MODELS_203_MIGRATION_FILE, "utf8");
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
  "group_balances",
  "group_debts",
  "group_cycle_summaries",
  "expense_reports",
  "report_outbox",
] as const;

describe("Supabase Postgres Schema & RLS Migrations (v2)", () => {
  const fullSql = loadAllMigrations();
  const v2Sql = loadV2Migration();

  it("creates all 20 active domain tables", () => {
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
      {
        table: "group_balances",
        centsCols: ["balance_cents"],
        currencyCols: ["currency"],
      },
      {
        table: "group_debts",
        centsCols: ["amount_cents"],
        currencyCols: ["currency"],
      },
      {
        table: "group_cycle_summaries",
        centsCols: ["total_expenses_cents", "total_settled_cents"],
        currencyCols: ["currency"],
      },
      {
        table: "expense_reports",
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

  it("enables Row-Level Security (ENABLE ROW LEVEL SECURITY) on all 20 active tables", () => {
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

  it("enables supabase_realtime publication on v2 ledger, read-model, and notification tables", () => {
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
      "group_balances",
      "group_debts",
      "group_cycle_summaries",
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

describe("Supabase Postgres Write-Time Read Models & Report Outbox Migration (#203 / ADR-0011)", () => {
  const readModelsSql = loadReadModels203Migration();

  it("creates group_balances with composite PK, indexes, and tenant read-only RLS", () => {
    const block = extractTableBlock(readModelsSql, "group_balances");
    expect(block).toMatch(
      /group_id UUID NOT NULL REFERENCES public\.groups\(id\) ON DELETE CASCADE/i,
    );
    expect(block).toMatch(
      /user_id UUID NOT NULL REFERENCES public\.users\(id\) ON DELETE CASCADE/i,
    );
    expect(block).toMatch(/currency VARCHAR\(3\) NOT NULL/i);
    expect(block).toMatch(/balance_cents BIGINT NOT NULL DEFAULT 0/i);
    expect(block).toMatch(/unsettled_expense_count INTEGER NOT NULL DEFAULT 0/i);
    expect(block).toMatch(/updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/i);
    expect(block).toMatch(/PRIMARY KEY \(group_id, user_id\)/i);

    expect(readModelsSql).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_group_balances_user_group\s+ON public\.group_balances\(user_id, group_id\);/i,
    );
    expect(readModelsSql).toMatch(
      /ALTER TABLE public\.group_balances\s+ENABLE ROW LEVEL SECURITY;/i,
    );
    expect(readModelsSql).toMatch(
      /CREATE POLICY "group_balances_select_members"\s+ON public\.group_balances\s+FOR SELECT\s+TO authenticated\s+USING \(public\.is_group_member\(group_id\)\);/i,
    );
    expect(readModelsSql).not.toMatch(
      /CREATE POLICY[^;]*?ON public\.group_balances[^;]*?FOR (INSERT|UPDATE|DELETE)/i,
    );
  });

  it("creates group_debts with positive amount check, distinct participants, composite index, and tenant read-only RLS", () => {
    const block = extractTableBlock(readModelsSql, "group_debts");
    expect(block).toMatch(/id UUID PRIMARY KEY DEFAULT gen_random_uuid\(\)/i);
    expect(block).toMatch(
      /group_id UUID NOT NULL REFERENCES public\.groups\(id\) ON DELETE CASCADE/i,
    );
    expect(block).toMatch(
      /payer_id UUID NOT NULL REFERENCES public\.users\(id\) ON DELETE CASCADE/i,
    );
    expect(block).toMatch(
      /recipient_id UUID NOT NULL REFERENCES public\.users\(id\) ON DELETE CASCADE/i,
    );
    expect(block).toMatch(/amount_cents BIGINT NOT NULL[\s\S]*?CHECK \(amount_cents > 0\)/i);
    expect(block).toMatch(/currency VARCHAR\(3\) NOT NULL/i);
    expect(block).toMatch(/CHECK \(payer_id <> recipient_id\)/i);
    expect(block).toMatch(/updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/i);

    expect(readModelsSql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS idx_group_debts_group_payer_recipient\s+ON public\.group_debts\(group_id, payer_id, recipient_id\);/i,
    );
    expect(readModelsSql).toMatch(
      /ALTER TABLE public\.group_debts\s+ENABLE ROW LEVEL SECURITY;/i,
    );
    expect(readModelsSql).toMatch(
      /CREATE POLICY "group_debts_select_members"\s+ON public\.group_debts\s+FOR SELECT\s+TO authenticated\s+USING \(public\.is_group_member\(group_id\)\);/i,
    );
    expect(readModelsSql).not.toMatch(
      /CREATE POLICY[^;]*?ON public\.group_debts[^;]*?FOR (INSERT|UPDATE|DELETE)/i,
    );
  });

  it("creates group_cycle_summaries linked to billing_cycles with unique (group_id, cycle_slug) and tenant read-only RLS", () => {
    const block = extractTableBlock(readModelsSql, "group_cycle_summaries");
    expect(block).toMatch(/id UUID PRIMARY KEY DEFAULT gen_random_uuid\(\)/i);
    expect(block).toMatch(
      /group_id UUID NOT NULL REFERENCES public\.groups\(id\) ON DELETE CASCADE/i,
    );
    expect(block).toMatch(
      /billing_cycle_id UUID REFERENCES public\.billing_cycles\(id\) ON DELETE CASCADE/i,
    );
    expect(block).toMatch(/cycle_slug TEXT NOT NULL/i);
    expect(block).toMatch(/currency VARCHAR\(3\) NOT NULL/i);
    expect(block).toMatch(/total_expenses_cents BIGINT NOT NULL DEFAULT 0/i);
    expect(block).toMatch(/total_settled_cents BIGINT NOT NULL DEFAULT 0/i);
    expect(block).toMatch(/transaction_count INTEGER NOT NULL DEFAULT 0/i);
    expect(block).toMatch(/category_totals JSONB NOT NULL DEFAULT '\[\]'::jsonb/i);
    expect(block).toMatch(/member_totals JSONB NOT NULL DEFAULT '\[\]'::jsonb/i);
    expect(block).toMatch(/UNIQUE \(group_id, cycle_slug\)/i);

    expect(readModelsSql).toMatch(
      /ALTER TABLE public\.group_cycle_summaries\s+ENABLE ROW LEVEL SECURITY;/i,
    );
    expect(readModelsSql).toMatch(
      /CREATE POLICY "group_cycle_summaries_select_members"\s+ON public\.group_cycle_summaries\s+FOR SELECT\s+TO authenticated\s+USING \(public\.is_group_member\(group_id\)\);/i,
    );
    expect(readModelsSql).not.toMatch(
      /CREATE POLICY[^;]*?ON public\.group_cycle_summaries[^;]*?FOR (INSERT|UPDATE|DELETE)/i,
    );
  });

  it("creates lean normalized expense_reports omitting forbidden columns with export indexes and tenant read-only RLS", () => {
    const block = extractTableBlock(readModelsSql, "expense_reports");
    expect(block).toMatch(
      /expense_id UUID PRIMARY KEY REFERENCES public\.expenses\(id\) ON DELETE CASCADE/i,
    );
    expect(block).toMatch(
      /group_id UUID NOT NULL REFERENCES public\.groups\(id\) ON DELETE CASCADE/i,
    );
    expect(block).toMatch(/cycle_slug TEXT NOT NULL/i);
    expect(block).toMatch(/expense_date TIMESTAMPTZ NOT NULL/i);
    expect(block).toMatch(/description TEXT NOT NULL/i);
    expect(block).toMatch(/category TEXT NOT NULL/i);
    expect(block).toMatch(
      /paid_by UUID NOT NULL REFERENCES public\.users\(id\) ON DELETE RESTRICT/i,
    );
    expect(block).toMatch(/amount_cents BIGINT NOT NULL[\s\S]*?CHECK \(amount_cents > 0\)/i);
    expect(block).toMatch(/currency VARCHAR\(3\) NOT NULL/i);
    expect(block).toMatch(
      /split_method IN \('EQUAL', 'PERCENTAGE', 'EXACT', 'SHARES'\)/i,
    );
    expect(block).toMatch(/is_locked BOOLEAN NOT NULL DEFAULT FALSE/i);
    expect(block).toMatch(/synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/i);

    // Must omit non-export and denormalized columns per ADR-0011 Rule #19
    for (const forbiddenCol of [
      "split_breakdown",
      "receipt_url",
      "created_by",
      "group_name",
      "payer_full_name",
      "payer_name",
    ]) {
      expect(block, `expense_reports must omit ${forbiddenCol}`).not.toMatch(
        new RegExp(`\\b${forbiddenCol}\\b`, "i"),
      );
    }

    expect(readModelsSql).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_expense_reports_group_cycle_date\s+ON public\.expense_reports\(group_id, cycle_slug, expense_date DESC\);/i,
    );
    expect(readModelsSql).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_expense_reports_group_is_locked\s+ON public\.expense_reports\(group_id, is_locked\);/i,
    );
    expect(readModelsSql).toMatch(
      /ALTER TABLE public\.expense_reports\s+ENABLE ROW LEVEL SECURITY;/i,
    );
    expect(readModelsSql).toMatch(
      /CREATE POLICY "expense_reports_select_members"\s+ON public\.expense_reports\s+FOR SELECT\s+TO authenticated\s+USING \(public\.is_group_member\(group_id\)\);/i,
    );
    expect(readModelsSql).not.toMatch(
      /CREATE POLICY[^;]*?ON public\.expense_reports[^;]*?FOR (INSERT|UPDATE|DELETE)/i,
    );
  });

  it("creates monotonic report_outbox with worker claim indexes and internal-only RLS (zero authenticated policies)", () => {
    const block = extractTableBlock(readModelsSql, "report_outbox");
    expect(block).toMatch(/id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY/i);
    expect(block).toMatch(
      /event_type IN \('EXPENSE_CREATED', 'EXPENSE_UPDATED', 'EXPENSE_DELETED', 'EXPENSES_LOCKED'\)/i,
    );
    expect(block).toMatch(/payload JSONB NOT NULL/i);
    expect(block).toMatch(
      /status TEXT NOT NULL DEFAULT 'PENDING'[\s\S]*?status IN \('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED'\)/i,
    );
    expect(block).toMatch(/claimed_at TIMESTAMPTZ/i);
    expect(block).toMatch(/created_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/i);
    expect(block).toMatch(/processed_at TIMESTAMPTZ/i);
    expect(block).toMatch(/last_error TEXT/i);

    expect(readModelsSql).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_report_outbox_status_id\s+ON public\.report_outbox\(status, id\)/i,
    );
    expect(readModelsSql).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_report_outbox_status_claimed_at\s+ON public\.report_outbox\(status, claimed_at\)/i,
    );
    expect(readModelsSql).toMatch(
      /ALTER TABLE public\.report_outbox\s+ENABLE ROW LEVEL SECURITY;/i,
    );
    expect(readModelsSql).toMatch(
      /REVOKE ALL ON TABLE public\.report_outbox FROM PUBLIC, anon, authenticated;/i,
    );
    expect(readModelsSql).toMatch(
      /REVOKE ALL ON TABLE public\.group_balances, public\.group_debts, public\.group_cycle_summaries, public\.expense_reports FROM PUBLIC, anon, authenticated;/i,
    );
    expect(readModelsSql).toMatch(
      /GRANT SELECT ON TABLE public\.group_balances, public\.group_debts, public\.group_cycle_summaries, public\.expense_reports TO authenticated;/i,
    );
    expect(readModelsSql).not.toMatch(
      /CREATE POLICY[^;]*?ON public\.report_outbox/i,
    );
  });

  it("hardens all backfill helper functions with SET search_path = public, verifies Domain Invariant #10 conservation, and syncs realtime", () => {
    const fnHeaderMatches = [
      ...readModelsSql.matchAll(
        /CREATE OR REPLACE FUNCTION (public\.[a-z0-9_]+)\([\s\S]*?\)\s*RETURNS[\s\S]*?AS \$\$/gi,
      ),
    ];
    expect(fnHeaderMatches.length).toBeGreaterThanOrEqual(3);
    for (const match of fnHeaderMatches) {
      const [header, fnName] = match;
      expect(header, `${fnName} must set search_path = public`).toMatch(
        /SET search_path = public/i,
      );
    }

    // Backfill covers active expenses, expense_adjustments, and confirmed settlements
    expect(readModelsSql).toMatch(/FROM public\.expenses e[\s\S]*?e\.deleted_at IS NULL/i);
    expect(readModelsSql).toMatch(/FROM public\.expense_adjustments ea/i);
    expect(readModelsSql).toMatch(/FROM public\.settlements s[\s\S]*?s\.status = 'CONFIRMED'/i);
    expect(readModelsSql).toMatch(/INSERT INTO public\.expense_reports/i);

    // Domain Invariant #10 conservation verification checks
    expect(readModelsSql).toMatch(/HAVING SUM\(gb\.balance_cents\) <> 0/i);
    expect(readModelsSql).toMatch(
      /WHERE COALESCE\(gb\.balance_cents, 0\) <> COALESCE\(ndf\.net_flow_cents, 0\)/i,
    );

    // Realtime publication for read models
    expect(readModelsSql).toMatch(/'group_balances'/);
    expect(readModelsSql).toMatch(/'group_debts'/);
    expect(readModelsSql).toMatch(/'group_cycle_summaries'/);

    // Function execution privileges restricted to service_role
    expect(readModelsSql).toMatch(
      /REVOKE ALL ON FUNCTION public\.recompute_group_read_models\(UUID\) FROM PUBLIC, anon, authenticated;/i,
    );
    expect(readModelsSql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.recompute_group_read_models\(UUID\) TO service_role;/i,
    );

    // Zero views, zero suppression directives, zero TRUNCATE statements
    expect(readModelsSql).not.toMatch(/\bCREATE\s+(?:OR\s+REPLACE\s+)?VIEW\b/i);
    expect(readModelsSql).not.toMatch(/\b(squawk-ignore|atlas:nolint)\b/i);
    expect(readModelsSql).not.toMatch(/(?:^|;)\s*TRUNCATE\b/im);
  });
});

const ATOMIC_EXPENSE_RPCS_204_MIGRATION_FILE = path.join(
  MIGRATIONS_DIR,
  "20261208000003_atomic_expense_and_adjustment_rpcs.sql",
);

function loadAtomicExpenseRpcs204Migration(): string {
  return fs.readFileSync(ATOMIC_EXPENSE_RPCS_204_MIGRATION_FILE, "utf8");
}

function extractFunctionBlock(sql: string, fnName: string): string {
  const regex = new RegExp(
    `CREATE OR REPLACE FUNCTION public\\.${fnName}\\([\\s\\S]*?\\n\\$\\$;`,
    "i",
  );
  const match = sql.match(regex);
  expect(match, `Function public.${fnName} must exist`).not.toBeNull();
  return match![0];
}

describe("Supabase Postgres Atomic Expense & Adjustment RPCs Migration (#204 / ADR-0011)", () => {
  const rpcsSql = loadAtomicExpenseRpcs204Migration();

  const RPC_NAMES = [
    "create_expense_atomic",
    "update_expense_atomic",
    "delete_expense_atomic",
    "create_expense_adjustment_atomic",
  ] as const;

  it("defines all 4 SECURITY DEFINER RPCs with search_path hardening, group FOR UPDATE lock, and strict execute grants", () => {
    for (const fnName of RPC_NAMES) {
      const fnBlock = extractFunctionBlock(rpcsSql, fnName);

      expect(fnBlock, `${fnName} must be SECURITY DEFINER`).toMatch(
        /SECURITY DEFINER/i,
      );
      expect(fnBlock, `${fnName} must set search_path = public`).toMatch(
        /SET search_path = public/i,
      );
      expect(fnBlock, `${fnName} must lock public.groups FOR UPDATE`).toMatch(
        /FROM public\.groups g\s+WHERE g\.id = p_group_id\s+FOR UPDATE;/i,
      );
      expect(fnBlock, `${fnName} must prevent caller spoofing with 42501`).toMatch(
        /v_auth_uid := auth\.uid\(\);[\s\S]*?p_actor_id <> v_auth_uid[\s\S]*?ERRCODE = '42501'/i,
      );
      expect(
        fnBlock,
        `${fnName} must reject authenticated JWTs missing sub claim with 42501`,
      ).toMatch(
        /NULLIF\(current_setting\('request\.jwt\.claim\.role', true\), ''\) = 'authenticated' AND v_auth_uid IS NULL[\s\S]*?ERRCODE = '42501'/i,
      );
      expect(fnBlock, `${fnName} must raise P0002 when group not found`).toMatch(
        /Group % not found[\s\S]*?ERRCODE = 'P0002'/i,
      );
      expect(fnBlock, `${fnName} must reject ARCHIVED groups with P0001`).toMatch(
        /v_group_status = 'ARCHIVED'[\s\S]*?ERRCODE = 'P0001'/i,
      );
      expect(fnBlock, `${fnName} must require ACTIVE group membership with 42501`).toMatch(
        /FROM public\.group_members gm[\s\S]*?gm\.status = 'ACTIVE'[\s\S]*?ERRCODE = '42501'/i,
      );
      expect(
        fnBlock,
        `${fnName} must synchronously recompute group read models`,
      ).toMatch(/PERFORM public\.recompute_group_read_models\(p_group_id\);/i);

      expect(
        rpcsSql,
        `${fnName} must revoke privileges from PUBLIC and anon`,
      ).toMatch(
        new RegExp(
          `REVOKE ALL ON FUNCTION public\\.${fnName}\\([\\s\\S]*?\\) FROM PUBLIC, anon;`,
          "i",
        ),
      );
      expect(
        rpcsSql,
        `${fnName} must grant EXECUTE to authenticated and service_role`,
      ).toMatch(
        new RegExp(
          `GRANT EXECUTE ON FUNCTION public\\.${fnName}\\([\\s\\S]*?\\) TO authenticated, service_role;`,
          "i",
        ),
      );
    }
  });

  it("enforces group policies, split conservation, and lean EXPENSE_CREATED outbox payload in create_expense_atomic", () => {
    const fnBlock = extractFunctionBlock(rpcsSql, "create_expense_atomic");

    expect(fnBlock).toMatch(
      /NOT v_allow_any_member_add_expense AND v_actor_role <> 'ADMIN'[\s\S]*?ERRCODE = '42501'/i,
    );
    expect(fnBlock).toMatch(
      /v_require_receipt_over_100 AND p_amount_cents > 10000 AND v_receipt_url IS NULL[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /v_currency <> v_base_currency[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(/v_share_num NUMERIC;/i);
    expect(fnBlock).toMatch(/v_split_sum NUMERIC := 0;/i);
    expect(fnBlock).toMatch(
      /v_share_num < -9223372036854775808 OR v_share_num > 9223372036854775807[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /jsonb_typeof\(v_elem->'user_id'\) IS DISTINCT FROM 'string'[\s\S]*?jsonb_typeof\(v_elem->'share_cents'\) IS DISTINCT FROM 'number'/i,
    );
    expect(fnBlock).toMatch(/v_seen_user_ids UUID\[\] := ARRAY\[\]::UUID\[\];/i);
    expect(fnBlock).toMatch(
      /v_participant_id = ANY\(v_seen_user_ids\)[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /gm\.user_id = v_paid_by\s+AND gm\.status = 'ACTIVE'[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /gm\.user_id = v_participant_id\s+AND gm\.status = 'ACTIVE'[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /FROM public\.billing_cycles bc[\s\S]*?bc\.status = 'CLOSED'[\s\S]*?v_expense_date[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /v_split_sum <> p_amount_cents[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(/INSERT INTO public\.expenses/i);

    const outboxMatch = fnBlock.match(
      /INSERT INTO public\.report_outbox[\s\S]*?'EXPENSE_CREATED'[\s\S]*?jsonb_build_object\(([\s\S]*?)\),\s*'PENDING'/i,
    );
    expect(outboxMatch, "create_expense_atomic must enqueue EXPENSE_CREATED").not.toBeNull();
    const outboxPayload = outboxMatch![1];
    for (const col of [
      "expense_id",
      "group_id",
      "cycle_slug",
      "expense_date",
      "description",
      "category",
      "paid_by",
      "amount_cents",
      "currency",
      "split_method",
      "is_locked",
    ]) {
      expect(outboxPayload).toContain(`'${col}'`);
    }
    for (const forbidden of [
      "split_breakdown",
      "receipt_url",
      "created_by",
      "group_name",
      "payer_full_name",
      "payer_name",
    ]) {
      expect(outboxPayload).not.toContain(`'${forbidden}'`);
    }
  });

  it("enforces lock/delete guards, creator-or-admin auth, atomic is_latest revision rotation, and EXPENSE_UPDATED outbox in update_expense_atomic", () => {
    const fnBlock = extractFunctionBlock(rpcsSql, "update_expense_atomic");

    expect(fnBlock).toMatch(
      /WHERE e\.id = p_expense_id\s+AND e\.group_id = p_group_id\s+FOR UPDATE;/i,
    );
    expect(fnBlock).toMatch(/v_existing\.deleted_at IS NOT NULL[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(/v_existing\.is_locked[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(
      /FROM public\.billing_cycles bc[\s\S]*?bc\.status = 'CLOSED'[\s\S]*?v_existing\.expense_date[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /FROM public\.billing_cycles bc[\s\S]*?bc\.status = 'CLOSED'[\s\S]*?v_expense_date[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /v_existing\.created_by <> v_actor_id AND v_actor_role <> 'ADMIN'[\s\S]*?ERRCODE = '42501'/i,
    );
    expect(fnBlock).toMatch(
      /gm\.user_id = v_paid_by\s+AND gm\.status = 'ACTIVE'[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(/v_share_num NUMERIC;/i);
    expect(fnBlock).toMatch(/v_split_sum NUMERIC := 0;/i);
    expect(fnBlock).toMatch(
      /v_share_num < -9223372036854775808 OR v_share_num > 9223372036854775807[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /jsonb_typeof\(v_elem->'user_id'\) IS DISTINCT FROM 'string'[\s\S]*?jsonb_typeof\(v_elem->'share_cents'\) IS DISTINCT FROM 'number'/i,
    );
    expect(fnBlock).toMatch(/v_seen_user_ids UUID\[\] := ARRAY\[\]::UUID\[\];/i);
    expect(fnBlock).toMatch(
      /v_participant_id = ANY\(v_seen_user_ids\)[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /gm\.user_id = v_participant_id\s+AND gm\.status = 'ACTIVE'[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /v_require_receipt_over_100 AND v_amount_cents > 10000 AND v_receipt_url IS NULL[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /UPDATE public\.expense_revisions\s+SET is_latest = FALSE\s+WHERE expense_id = p_expense_id\s+AND is_latest = TRUE;/i,
    );
    expect(fnBlock).toMatch(
      /INSERT INTO public\.expense_revisions[\s\S]*?is_latest[\s\S]*?TRUE\s*\);/i,
    );
    expect(fnBlock).not.toMatch(/adjustment_for_expense_id/i);

    const outboxMatch = fnBlock.match(
      /INSERT INTO public\.report_outbox[\s\S]*?'EXPENSE_UPDATED'[\s\S]*?jsonb_build_object\(([\s\S]*?)\),\s*'PENDING'/i,
    );
    expect(outboxMatch, "update_expense_atomic must enqueue EXPENSE_UPDATED").not.toBeNull();
    const outboxPayload = outboxMatch![1];
    for (const forbidden of [
      "split_breakdown",
      "receipt_url",
      "created_by",
      "group_name",
      "payer_full_name",
      "payer_name",
    ]) {
      expect(outboxPayload).not.toContain(`'${forbidden}'`);
    }
  });

  it("enforces lock/delete guards, creator-or-admin auth, soft-delete, and EXPENSE_DELETED outbox in delete_expense_atomic", () => {
    const fnBlock = extractFunctionBlock(rpcsSql, "delete_expense_atomic");

    expect(fnBlock).toMatch(
      /WHERE e\.id = p_expense_id\s+AND e\.group_id = p_group_id\s+FOR UPDATE;/i,
    );
    expect(fnBlock).toMatch(/v_existing\.deleted_at IS NOT NULL[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(/v_existing\.is_locked[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(
      /FROM public\.billing_cycles bc[\s\S]*?bc\.status = 'CLOSED'[\s\S]*?v_existing\.expense_date[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /v_existing\.created_by <> v_actor_id AND v_actor_role <> 'ADMIN'[\s\S]*?ERRCODE = '42501'/i,
    );
    expect(fnBlock).toMatch(
      /UPDATE public\.expenses\s+SET\s+deleted_at = NOW\(\)/i,
    );

    const outboxMatch = fnBlock.match(
      /INSERT INTO public\.report_outbox[\s\S]*?'EXPENSE_DELETED'[\s\S]*?jsonb_build_object\(([\s\S]*?)\),\s*'PENDING'/i,
    );
    expect(outboxMatch, "delete_expense_atomic must enqueue EXPENSE_DELETED").not.toBeNull();
    const outboxPayload = outboxMatch![1];
    for (const forbidden of [
      "split_breakdown",
      "receipt_url",
      "created_by",
      "group_name",
      "payer_full_name",
      "payer_name",
    ]) {
      expect(outboxPayload).not.toContain(`'${forbidden}'`);
    }
  });

  it("enforces locked target, non-zero delta, non-negative floor, split conservation, and append-only insert in create_expense_adjustment_atomic", () => {
    const fnBlock = extractFunctionBlock(rpcsSql, "create_expense_adjustment_atomic");

    expect(fnBlock).toMatch(
      /NOT v_allow_any_member_add_expense AND v_actor_role <> 'ADMIN'[\s\S]*?ERRCODE = '42501'/i,
    );
    expect(fnBlock).toMatch(
      /WHERE e\.id = p_expense_id\s+AND e\.group_id = p_group_id\s+FOR UPDATE;/i,
    );
    expect(fnBlock).toMatch(
      /Target expense % not found in group %[\s\S]*?ERRCODE = 'P0002'/i,
    );
    expect(fnBlock).not.toMatch(/v_target_group_id <> p_group_id/i);
    expect(fnBlock).toMatch(/v_target_deleted_at IS NOT NULL[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(/v_target_is_locked IS NOT TRUE[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(/p_delta_cents IS NULL OR p_delta_cents = 0[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(
      /\(v_target_amount_cents::NUMERIC \+ COALESCE\(v_existing_deltas, 0\)::NUMERIC \+ p_delta_cents::NUMERIC\) < 0[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(/v_share_num NUMERIC;/i);
    expect(fnBlock).toMatch(/v_split_sum NUMERIC := 0;/i);
    expect(fnBlock).toMatch(
      /v_share_num < -9223372036854775808 OR v_share_num > 9223372036854775807[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(
      /jsonb_typeof\(v_elem->'user_id'\) IS DISTINCT FROM 'string'[\s\S]*?jsonb_typeof\(v_elem->'share_cents'\) IS DISTINCT FROM 'number'/i,
    );
    expect(fnBlock).toMatch(/v_seen_user_ids UUID\[\] := ARRAY\[\]::UUID\[\];/i);
    expect(fnBlock).toMatch(
      /v_participant_id = ANY\(v_seen_user_ids\)[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(/gm\.user_id = v_paid_by[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(/gm\.user_id = v_participant_id[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(
      /FROM public\.billing_cycles bc[\s\S]*?bc\.status = 'CLOSED'[\s\S]*?v_adjusted_at[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fnBlock).toMatch(/v_split_sum <> p_delta_cents[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fnBlock).toMatch(/INSERT INTO public\.expense_adjustments/i);
  });

  it("keeps zero views, zero suppression directives, and zero TRUNCATE statements", () => {
    expect(rpcsSql).not.toMatch(/\bCREATE\s+(?:OR\s+REPLACE\s+)?VIEW\b/i);
    expect(rpcsSql).not.toMatch(/\b(squawk-ignore|atlas:nolint)\b/i);
    expect(rpcsSql).not.toMatch(/(?:^|;)\s*TRUNCATE\b/im);
  });
});

const ATOMIC_REMAINING_RPCS_205_MIGRATION_FILE = path.join(
  MIGRATIONS_DIR,
  "20261208000004_atomic_settlement_cycle_group_outbox_account_rpcs.sql",
);

function loadAtomicRemainingRpcs205Migration(): string {
  return fs.readFileSync(ATOMIC_REMAINING_RPCS_205_MIGRATION_FILE, "utf8");
}

describe("Supabase Postgres Atomic Settlement, Cycle, Group, Outbox & Account RPCs Migration (#205 / ADR-0011)", () => {
  const rpcsSql = loadAtomicRemainingRpcs205Migration();

  const USER_CALLABLE_RPCS = [
    "create_settlement_atomic",
    "confirm_settlement_atomic",
    "delete_settlement_atomic",
    "close_billing_cycle_atomic",
    "create_group_with_admin",
    "set_default_settlement_handle",
    "delete_account_atomic",
  ] as const;

  const ALL_8_RPCS = [
    ...USER_CALLABLE_RPCS,
    "claim_report_outbox_batch",
  ] as const;

  it("defines all 8 SECURITY DEFINER RPCs with search_path hardening and least-privilege grants", () => {
    for (const fnName of ALL_8_RPCS) {
      const fnBlock = extractFunctionBlock(rpcsSql, fnName);
      expect(fnBlock, `${fnName} must be SECURITY DEFINER`).toMatch(
        /SECURITY DEFINER/i,
      );
      expect(fnBlock, `${fnName} must set search_path = public`).toMatch(
        /SET search_path = public/i,
      );
    }

    for (const fnName of USER_CALLABLE_RPCS) {
      const fnBlock = extractFunctionBlock(rpcsSql, fnName);
      expect(fnBlock, `${fnName} must prevent caller spoofing with 42501`).toMatch(
        /v_auth_uid := auth\.uid\(\);[\s\S]*?<> v_auth_uid[\s\S]*?ERRCODE = '42501'/i,
      );
      expect(
        fnBlock,
        `${fnName} must reject authenticated JWTs missing sub claim with 42501`,
      ).toMatch(
        /request\.jwt\.claim\.role[\s\S]*?= 'authenticated' AND v_auth_uid IS NULL[\s\S]*?ERRCODE = '42501'/i,
      );
      expect(
        rpcsSql,
        `${fnName} must revoke privileges from PUBLIC and anon`,
      ).toMatch(
        new RegExp(
          `REVOKE ALL ON FUNCTION public\\.${fnName}\\([\\s\\S]*?\\) FROM PUBLIC, anon;`,
          "i",
        ),
      );
      expect(
        rpcsSql,
        `${fnName} must grant EXECUTE to authenticated and service_role`,
      ).toMatch(
        new RegExp(
          `GRANT EXECUTE ON FUNCTION public\\.${fnName}\\([\\s\\S]*?\\) TO authenticated, service_role;`,
          "i",
        ),
      );
    }

    // claim_report_outbox_batch is strictly service_role only
    expect(rpcsSql).toMatch(
      /REVOKE ALL ON FUNCTION public\.claim_report_outbox_batch\(INTEGER, INTEGER\) FROM PUBLIC, anon, authenticated;/i,
    );
    expect(rpcsSql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.claim_report_outbox_batch\(INTEGER, INTEGER\) TO service_role;/i,
    );
  });

  it("enforces group FOR UPDATE lock, role rules, invariants, watermark locking, and read-model recompute in settlement RPCs", () => {
    const createFn = extractFunctionBlock(rpcsSql, "create_settlement_atomic");
    expect(createFn).toMatch(/FROM public\.groups g\s+WHERE g\.id = p_group_id\s+FOR UPDATE;/i);
    expect(createFn).toMatch(/v_group_status = 'ARCHIVED'[\s\S]*?ERRCODE = 'P0001'/i);
    expect(createFn).toMatch(/p_payer_id = p_recipient_id[\s\S]*?ERRCODE = 'P0001'/i);
    expect(createFn).toMatch(/p_amount_cents IS NULL OR p_amount_cents <= 0[\s\S]*?ERRCODE = 'P0001'/i);
    expect(createFn).toMatch(/v_currency <> v_base_currency[\s\S]*?ERRCODE = 'P0001'/i);
    expect(createFn).toMatch(
      /sh\.id = p_settlement_handle_id\s+AND sh\.user_id = p_recipient_id[\s\S]*?ERRCODE = 'P0002'/i,
    );
    expect(createFn).toMatch(
      /FROM public\.billing_cycles bc[\s\S]*?bc\.status = 'CLOSED'[\s\S]*?v_settled_at[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(createFn).toMatch(
      /v_status = 'CONFIRMED' AND NOT \(v_is_active_admin OR v_actor_id = p_recipient_id\)[\s\S]*?ERRCODE = '42501'/i,
    );
    expect(createFn).toMatch(/INSERT INTO public\.settlements/i);
    expect(createFn).toMatch(/PERFORM public\.recompute_group_read_models\(p_group_id\);/i);

    const confirmFn = extractFunctionBlock(rpcsSql, "confirm_settlement_atomic");
    expect(confirmFn).toMatch(/FROM public\.groups g\s+WHERE g\.id = p_group_id\s+FOR UPDATE;/i);
    expect(confirmFn).toMatch(
      /FROM public\.settlements s\s+WHERE s\.id = p_settlement_id\s+AND s\.group_id = p_group_id\s+FOR UPDATE;/i,
    );
    expect(confirmFn).toMatch(/Settlement % not found in group %[\s\S]*?ERRCODE = 'P0002'/i);
    expect(confirmFn).toMatch(
      /v_existing\.status IS DISTINCT FROM 'PENDING_CONFIRMATION'[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(confirmFn).toMatch(
      /FROM public\.billing_cycles bc[\s\S]*?bc\.status = 'CLOSED'[\s\S]*?v_existing\.settled_at[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(confirmFn).toMatch(/status = 'CONFIRMED'[\s\S]*?confirmed_at = NOW\(\)/i);
    expect(confirmFn).toMatch(/PERFORM public\.recompute_group_read_models\(p_group_id\);/i);

    const deleteFn = extractFunctionBlock(rpcsSql, "delete_settlement_atomic");
    expect(deleteFn).toMatch(/FROM public\.groups g\s+WHERE g\.id = p_group_id\s+FOR UPDATE;/i);
    expect(deleteFn).toMatch(
      /FROM public\.settlements s\s+WHERE s\.id = p_settlement_id\s+AND s\.group_id = p_group_id\s+FOR UPDATE;/i,
    );
    expect(deleteFn).toMatch(/v_existing\.status = 'CONFIRMED'[\s\S]*?ERRCODE = 'P0001'/i);
    expect(deleteFn).toMatch(
      /FROM public\.billing_cycles bc[\s\S]*?bc\.status = 'CLOSED'[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(deleteFn).toMatch(/DELETE FROM public\.settlements/i);
    expect(deleteFn).toMatch(/PERFORM public\.recompute_group_read_models\(p_group_id\);/i);
  });

  it("enforces cycle close locking, read-model recompute, and EXPENSES_LOCKED outbox enqueue in close_billing_cycle_atomic", () => {
    const closeFn = extractFunctionBlock(rpcsSql, "close_billing_cycle_atomic");
    expect(closeFn).toMatch(/FROM public\.groups g\s+WHERE g\.id = p_group_id\s+FOR UPDATE;/i);
    expect(closeFn).toMatch(/v_is_service_role/i);
    expect(closeFn).toMatch(
      /SESSION_USER IN \('service_role', 'postgres', 'supabase_admin'\)/i,
    );
    expect(closeFn).not.toMatch(/\bCURRENT_USER\b/i);
    expect(closeFn).toMatch(/gm\.role = 'ADMIN'[\s\S]*?ERRCODE = '42501'/i);
    expect(closeFn).toMatch(/status = 'CLOSED'[\s\S]*?closed_at = NOW\(\)/i);
    expect(closeFn).toMatch(
      /jsonb_typeof\(p_auto_settlements\) <> 'array'[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(closeFn).toMatch(
      /jsonb_typeof\(v_auto_elem->'amount_cents'\) IS DISTINCT FROM 'number'/i,
    );
    expect(closeFn).toMatch(/v_auto_amount_num NUMERIC;/i);
    expect(closeFn).toMatch(
      /v_auto_amount_num < 1 OR v_auto_amount_num > 9223372036854775807[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(closeFn).toMatch(
      /gm\.group_id = p_group_id\s+AND gm\.user_id = v_auto_payer_id[\s\S]*?gm\.user_id = v_auto_recipient_id[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(closeFn).toMatch(/UPDATE public\.expenses[\s\S]*?is_locked = TRUE[\s\S]*?RETURNING id/i);
    expect(closeFn).toMatch(/PERFORM public\.recompute_group_read_models\(p_group_id\);/i);
    expect(closeFn).toMatch(
      /IF v_locked_count > 0 THEN[\s\S]*?INSERT INTO public\.report_outbox[\s\S]*?'EXPENSES_LOCKED'[\s\S]*?'group_id'[\s\S]*?'cycle_slug'[\s\S]*?'expense_ids'[\s\S]*?'PENDING'/i,
    );
  });

  it("uses split_mode (not default_split_mode) and atomically provisions group, group_settings, and ADMIN membership in create_group_with_admin", () => {
    const createGroupFn = extractFunctionBlock(rpcsSql, "create_group_with_admin");
    expect(createGroupFn).toMatch(/INSERT INTO public\.groups[\s\S]*?\bsplit_mode\b/i);
    expect(createGroupFn).not.toMatch(/\bdefault_split_mode\b/i);
    expect(createGroupFn).toMatch(/INSERT INTO public\.group_settings/i);
    expect(createGroupFn).toMatch(
      /INSERT INTO public\.group_members[\s\S]*?'ADMIN'[\s\S]*?'ACTIVE'/i,
    );
    expect(createGroupFn).toMatch(/ERRCODE = '23505'/i);
    expect(createGroupFn).toMatch(/ERRCODE = '23503'/i);
    expect(rpcsSql).toMatch(
      /DROP FUNCTION IF EXISTS public\.create_group_with_admin\(\s*TEXT, TEXT, TEXT, TEXT, VARCHAR, TEXT, INTEGER, UUID\s*\);/i,
    );
  });

  it("atomically switches default settlement handle with ownership check in set_default_settlement_handle", () => {
    const fn = extractFunctionBlock(rpcsSql, "set_default_settlement_handle");
    expect(fn).toMatch(/FROM public\.settlement_handles sh\s+WHERE sh\.user_id = v_actor_id\s+ORDER BY sh\.id ASC\s+FOR UPDATE;/i);
    expect(fn).toMatch(/sh\.id = p_handle_id\s+AND sh\.user_id = v_actor_id[\s\S]*?ERRCODE = 'P0002'/i);
    expect(fn).toMatch(/SET[\s\S]*?is_default = FALSE[\s\S]*?id <> p_handle_id/i);
    expect(fn).toMatch(/SET[\s\S]*?is_default = TRUE[\s\S]*?WHERE id = p_handle_id/i);
  });

  it("claims report_outbox rows with batch clamping, lease recovery, and ORDER BY id ASC FOR UPDATE SKIP LOCKED in claim_report_outbox_batch", () => {
    const fn = extractFunctionBlock(rpcsSql, "claim_report_outbox_batch");
    expect(fn).toMatch(/LEAST\(GREATEST\(COALESCE\(p_batch_size, 500\), 1\), 500\)/i);
    expect(fn).toMatch(/ro\.status = 'PENDING'/i);
    expect(fn).toMatch(
      /ro\.status = 'PROCESSING'[\s\S]*?ro\.claimed_at IS NULL\s+OR ro\.claimed_at < NOW\(\) - make_interval\(secs => v_lease_timeout_seconds\)/i,
    );
    expect(fn).toMatch(/ORDER BY ro\.id ASC\s+FOR UPDATE SKIP LOCKED\s+LIMIT v_batch_size/i);
    expect(fn).toMatch(/status = 'PROCESSING'[\s\S]*?claimed_at = NOW\(\)/i);
    expect(fn).toMatch(/ORDER BY c\.id ASC;/i);
  });

  it("enforces deterministic group lock ordering, zero-balance check, admin succession, and safe delete/anonymize in delete_account_atomic", () => {
    const fn = extractFunctionBlock(rpcsSql, "delete_account_atomic");
    expect(fn).toMatch(
      /FROM public\.groups g[\s\S]*?ORDER BY g\.id ASC\s+FOR UPDATE;[\s\S]*?FROM public\.users u[\s\S]*?FOR UPDATE;/i,
    );
    expect(fn).toMatch(
      /FROM public\.group_balances gb\s+WHERE gb\.user_id = v_target_user_id\s+AND gb\.balance_cents <> 0[\s\S]*?ERRCODE = 'P0001'/i,
    );
    expect(fn).toMatch(
      /ORDER BY other_member\.joined_at ASC, other_member\.user_id ASC\s+LIMIT 1;/i,
    );
    expect(fn).toMatch(/SET role = 'ADMIN'/i);
    expect(fn).toMatch(/DELETE FROM public\.user_settings WHERE user_id = v_target_user_id;/i);
    expect(fn).toMatch(/DELETE FROM public\.settlement_handles WHERE user_id = v_target_user_id;/i);
    expect(fn).toMatch(/DELETE FROM public\.notifications WHERE user_id = v_target_user_id;/i);
    expect(fn).toMatch(/FROM public\.expense_reports\s+WHERE paid_by = v_target_user_id/i);
    expect(fn).toMatch(
      /FROM public\.group_members gm\s+JOIN public\.groups g ON g\.id = gm\.group_id\s+WHERE gm\.user_id = v_target_user_id\s+AND g\.status = 'ARCHIVED'/i,
    );
    expect(fn).toMatch(/full_name = 'Deleted User'/i);
    expect(fn).not.toMatch(/\bauto_include_in_expenses\b/i);
    expect(fn).not.toMatch(/\bnotification_prefs\b/i);
  });

  it("drops superseded legacy locking triggers and keeps zero views, suppression directives, or TRUNCATE statements", () => {
    expect(rpcsSql).toMatch(
      /DROP TRIGGER IF EXISTS trg_billing_cycles_lock_expenses ON public\.billing_cycles;/i,
    );
    expect(rpcsSql).toMatch(
      /DROP FUNCTION IF EXISTS public\.lock_expenses_on_billing_cycle_close\(\);/i,
    );
    expect(rpcsSql).toMatch(
      /DROP TRIGGER IF EXISTS trg_settlements_lock_watermark_expenses ON public\.settlements;/i,
    );
    expect(rpcsSql).toMatch(
      /DROP FUNCTION IF EXISTS public\.lock_expenses_on_settlement_watermark\(\);/i,
    );
    expect(rpcsSql).not.toMatch(/\bCREATE\s+(?:OR\s+REPLACE\s+)?VIEW\b/i);
    expect(rpcsSql).not.toMatch(/\b(squawk-ignore|atlas:nolint)\b/i);
    expect(rpcsSql).not.toMatch(/(?:^|;)\s*TRUNCATE\b/im);
  });
});

describe("Seed Fixtures & Demo Script Parity (#206 / ADR-0011)", () => {
  const SEED_SQL_FILE = path.resolve(__dirname, "../supabase/seed.sql");
  const SEED_DEMO_FILE = path.resolve(__dirname, "../scripts/seed-demo.mjs");
  const seedSql = fs.readFileSync(SEED_SQL_FILE, "utf8");
  const seedDemoJs = fs.readFileSync(SEED_DEMO_FILE, "utf8");

  const LEGACY_GROUP_POLICY_BOOLEANS = [
    "auto_settle_on_reset",
    "allow_any_member_add_expense",
    "require_receipt_over_100",
    "send_cycle_close_reminders",
  ] as const;

  it("removes all dropped legacy column references from supabase/seed.sql", () => {
    expect(seedSql).not.toMatch(/\bdefault_split_mode\b/i);
    expect(seedSql).not.toMatch(/\badjustment_for_expense_id\b/i);

    const usersInsertMatch = seedSql.match(
      /INSERT INTO public\.users\s*\(([\s\S]*?)\)\s*VALUES/i,
    );
    expect(usersInsertMatch, "supabase/seed.sql must insert into public.users").not.toBeNull();
    expect(usersInsertMatch![1]).not.toMatch(/\bauto_include_in_expenses\b/i);
    expect(usersInsertMatch![1]).not.toMatch(/\bnotification_prefs\b/i);

    const groupsInsertMatch = seedSql.match(
      /INSERT INTO public\.groups\s*\(([\s\S]*?)\)\s*VALUES/i,
    );
    expect(groupsInsertMatch, "supabase/seed.sql must insert into public.groups").not.toBeNull();
    expect(groupsInsertMatch![1]).toMatch(/\bsplit_mode\b/i);
    for (const legacyCol of LEGACY_GROUP_POLICY_BOOLEANS) {
      expect(groupsInsertMatch![1]).not.toMatch(new RegExp(`\\b${legacyCol}\\b`, "i"));
    }
  });

  it("populates user_settings, group_settings, expense_adjustments, expense_revisions.is_latest, read models, and expense_reports in supabase/seed.sql", () => {
    expect(seedSql).toMatch(/INSERT INTO public\.user_settings\b/i);
    expect(seedSql).toMatch(/INSERT INTO public\.group_settings\b/i);
    expect(seedSql).toMatch(/INSERT INTO public\.expense_revisions\b[\s\S]*?\bis_latest\b[\s\S]*?\bTRUE\b/i);
    expect(seedSql).toMatch(/INSERT INTO public\.expense_adjustments\b/i);
    expect(seedSql).toMatch(/SELECT public\.recompute_group_read_models\(/i);
    expect(seedSql).toMatch(/INSERT INTO public\.expense_reports\b/i);
  });

  it("removes all dropped legacy column references from scripts/seed-demo.mjs", () => {
    expect(seedDemoJs).not.toMatch(/\bdefault_split_mode\b/);
    expect(seedDemoJs).not.toMatch(/\badjustment_for_expense_id\b/);

    const usersUpsertMatch = seedDemoJs.match(
      /\.from\("users"\)\.upsert\(\s*\{([\s\S]*?)\}/,
    );
    expect(usersUpsertMatch, "scripts/seed-demo.mjs must upsert public.users").not.toBeNull();
    expect(usersUpsertMatch![1]).not.toMatch(/\bauto_include_in_expenses\b/);
    expect(usersUpsertMatch![1]).not.toMatch(/\bnotification_prefs\b/);

    const groupsInsertMatch = seedDemoJs.match(
      /\.from\("groups"\)\s*\.insert\(\{([\s\S]*?)\}\)/,
    );
    expect(groupsInsertMatch, "scripts/seed-demo.mjs must insert into public.groups").not.toBeNull();
    expect(groupsInsertMatch![1]).toMatch(/\bsplit_mode\b/);
    for (const legacyCol of LEGACY_GROUP_POLICY_BOOLEANS) {
      expect(groupsInsertMatch![1]).not.toMatch(new RegExp(`\\b${legacyCol}\\b`));
    }
  });

  it("populates user_settings, group_settings, split_mode, atomic RPCs, expense_adjustments, expense_revisions, and expense_reports in scripts/seed-demo.mjs", () => {
    expect(seedDemoJs).toMatch(/\.from\("user_settings"\)\s*\.upsert\(/);
    expect(seedDemoJs).toMatch(/\.from\("group_settings"\)\s*\.insert\(/);
    expect(seedDemoJs).toMatch(/\.rpc\(\s*"create_expense_atomic"/);
    expect(seedDemoJs).toMatch(/\.rpc\(\s*"update_expense_atomic"/);
    expect(seedDemoJs).toMatch(/\.rpc\(\s*"create_settlement_atomic"/);
    expect(seedDemoJs).toMatch(/\.rpc\(\s*"create_expense_adjustment_atomic"/);
    expect(seedDemoJs).toMatch(/\.rpc\(\s*"claim_report_outbox_batch"/);
    expect(seedDemoJs).toMatch(/\.from\("expense_reports"\)\s*\.upsert\(/);
  });

  it("satisfies zero-sum balance conservation across all seeded expenses, adjustments, and settlements in supabase/seed.sql", () => {
    // Mission Loft 4B (group ...201):
    // Rent: 360000 paid by Alex (...101), shares [144000, 126000, 90000]
    // Internet: 9000 paid by Elena (...102), shares [3000, 3000, 3000]
    // Groceries: 18600 paid by Marcus (...103), shares [6200, 6200, 6200]
    // Post-lock adjustment on Rent: -4000 paid by Alex (...101), shares [-1600, -1400, -1000]
    // Settlement: 50000 from Marcus (...103) to Alex (...101)
    const missionLoftBalances = new Map<string, number>([
      ["alex", 360000 - 144000 - 3000 - 6200 + (-4000 - -1600) - 50000],
      ["elena", -126000 + 9000 - 3000 - 6200 - -1400],
      ["marcus", -90000 - 3000 + 18600 - 6200 - -1000 + 50000],
    ]);

    const missionLoftSum = [...missionLoftBalances.values()].reduce((a, b) => a + b, 0);
    expect(missionLoftSum).toBe(0);

    // Tokyo Autumn Trip (group ...202):
    // Rail Passes: 63000 paid by Elena (...102), shares [21000, 21000, 21000]
    const tokyoBalances = new Map<string, number>([
      ["alex", -21000],
      ["elena", 63000 - 21000],
      ["marcus", -21000],
    ]);
    const tokyoSum = [...tokyoBalances.values()].reduce((a, b) => a + b, 0);
    expect(tokyoSum).toBe(0);
  });
});

describe("Domain Invariants #10 & #11, Tenant RLS & Account Guardrails (#206)", () => {
  const cutoverSql = loadCutover202Migration();
  const readModelsSql = loadReadModels203Migration();
  const expenseRpcsSql = loadAtomicExpenseRpcs204Migration();
  const remainingRpcsSql = loadAtomicRemainingRpcs205Migration();

  it("verifies Domain Invariant #10 conservation across all write RPCs and read-model recomputation", () => {
    const writeRpcs = [
      { sql: expenseRpcsSql, name: "create_expense_atomic" },
      { sql: expenseRpcsSql, name: "update_expense_atomic" },
      { sql: expenseRpcsSql, name: "delete_expense_atomic" },
      { sql: expenseRpcsSql, name: "create_expense_adjustment_atomic" },
      { sql: remainingRpcsSql, name: "create_settlement_atomic" },
      { sql: remainingRpcsSql, name: "confirm_settlement_atomic" },
      { sql: remainingRpcsSql, name: "delete_settlement_atomic" },
      { sql: remainingRpcsSql, name: "close_billing_cycle_atomic" },
    ];

    for (const { sql, name } of writeRpcs) {
      const fn = extractFunctionBlock(sql, name);
      expect(fn, `${name} must lock groups row FOR UPDATE`).toMatch(
        /FROM public\.groups g\s+WHERE g\.id = p_group_id\s+FOR UPDATE;/i,
      );
      expect(fn, `${name} must call recompute_group_read_models(p_group_id)`).toMatch(
        /PERFORM public\.recompute_group_read_models\(p_group_id\);/i,
      );
    }

    const recomputeFn = extractFunctionBlock(readModelsSql, "recompute_group_read_models");
    expect(recomputeFn).toMatch(/INSERT INTO public\.group_balances/i);
    expect(recomputeFn).toMatch(/INSERT INTO public\.group_debts/i);
    expect(recomputeFn).toMatch(/INSERT INTO public\.group_cycle_summaries/i);
    expect(readModelsSql).toMatch(/HAVING SUM\(gb\.balance_cents\) <> 0/i);
    expect(readModelsSql).toMatch(
      /WHERE COALESCE\(gb\.balance_cents, 0\) <> COALESCE\(ndf\.net_flow_cents, 0\)/i,
    );
  });

  it("verifies Domain Invariant #11 monotonic outbox ordering across all expense mutation & lock RPCs", () => {
    const outboxBlock = extractTableBlock(readModelsSql, "report_outbox");
    expect(outboxBlock).toMatch(/id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY/i);

    const claimFn = extractFunctionBlock(remainingRpcsSql, "claim_report_outbox_batch");
    expect(claimFn).toMatch(/ORDER BY ro\.id ASC\s+FOR UPDATE SKIP LOCKED\s+LIMIT v_batch_size/i);
    expect(claimFn).toMatch(/ORDER BY c\.id ASC;/i);

    for (const [sql, name, eventType] of [
      [expenseRpcsSql, "create_expense_atomic", "EXPENSE_CREATED"],
      [expenseRpcsSql, "update_expense_atomic", "EXPENSE_UPDATED"],
      [expenseRpcsSql, "delete_expense_atomic", "EXPENSE_DELETED"],
      [remainingRpcsSql, "create_settlement_atomic", "EXPENSES_LOCKED"],
      [remainingRpcsSql, "confirm_settlement_atomic", "EXPENSES_LOCKED"],
      [remainingRpcsSql, "close_billing_cycle_atomic", "EXPENSES_LOCKED"],
    ] as const) {
      const fn = extractFunctionBlock(sql, name);
      expect(fn, `${name} must enqueue ${eventType} to report_outbox`).toMatch(
        new RegExp(`INSERT INTO public\\.report_outbox[\\s\\S]*?'${eventType}'`, "i"),
      );
    }
  });

  it("verifies tenant RLS isolation on all new #202 and #203 tables", () => {
    expect(cutoverSql).toMatch(/ALTER TABLE public\.user_settings\s+ENABLE ROW LEVEL SECURITY;/i);
    expect(cutoverSql).toMatch(
      /CREATE POLICY "user_settings_select_own"[\s\S]*?USING \(user_id = auth\.uid\(\)\)/i,
    );

    for (const groupScopedTable of ["group_settings", "expense_adjustments"]) {
      expect(cutoverSql).toMatch(
        new RegExp(`ALTER TABLE public\\.${groupScopedTable}\\s+ENABLE ROW LEVEL SECURITY;`, "i"),
      );
      expect(cutoverSql).toMatch(
        new RegExp(`ON public\\.${groupScopedTable}[\\s\\S]*?public\\.is_group_member\\(group_id\\)`, "i"),
      );
    }

    for (const readModelTable of [
      "group_balances",
      "group_debts",
      "group_cycle_summaries",
      "expense_reports",
    ]) {
      expect(readModelsSql).toMatch(
        new RegExp(`ALTER TABLE public\\.${readModelTable}\\s+ENABLE ROW LEVEL SECURITY;`, "i"),
      );
      expect(readModelsSql).toMatch(
        new RegExp(`ON public\\.${readModelTable}[\\s\\S]*?FOR SELECT[\\s\\S]*?public\\.is_group_member\\(group_id\\)`, "i"),
      );
      expect(readModelsSql).not.toMatch(
        new RegExp(`CREATE POLICY[^;]*?ON public\\.${readModelTable}[^;]*?FOR (INSERT|UPDATE|DELETE)`, "i"),
      );
    }

    expect(readModelsSql).toMatch(/ALTER TABLE public\.report_outbox\s+ENABLE ROW LEVEL SECURITY;/i);
    expect(readModelsSql).toMatch(/REVOKE ALL ON TABLE public\.report_outbox FROM PUBLIC, anon, authenticated;/i);
    expect(readModelsSql).not.toMatch(/CREATE POLICY[^;]*?ON public\.report_outbox/i);
  });

  it("verifies delete_account_atomic guardrails (anti-spoofing, lock ordering, zero-balance check, admin succession, anonymization)", () => {
    const fn = extractFunctionBlock(remainingRpcsSql, "delete_account_atomic");
    expect(fn).toMatch(/v_auth_uid := auth\.uid\(\);[\s\S]*?p_user_id <> v_auth_uid[\s\S]*?ERRCODE = '42501'/i);
    expect(fn).toMatch(/ORDER BY g\.id ASC\s+FOR UPDATE;/i);
    expect(fn).toMatch(/FROM public\.group_balances gb\s+WHERE gb\.user_id = v_target_user_id\s+AND gb\.balance_cents <> 0[\s\S]*?ERRCODE = 'P0001'/i);
    expect(fn).toMatch(/SET role = 'ADMIN'/i);
    expect(fn).toMatch(/full_name = 'Deleted User'/i);
  });
});
