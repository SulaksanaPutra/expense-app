import { randomUUID } from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

const MOCK_AUTH_COOKIE = "ledgersplit-mock-auth";

const DEMO_USER_ID = "11111111-1111-4111-8111-111111111111";
const MARCUS_USER_ID = "22222222-2222-4222-8222-222222222222";
const SARAH_USER_ID = "33333333-3333-4333-8333-333333333333";
const ALEX_USER_ID = "44444444-4444-4444-8444-444444444444";

const DEMO_GROUP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DEMO_CYCLE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export function isE2EMockSupabaseEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.E2E_MOCK_SUPABASE === "true"
  );
}

export interface MockCookieAdapter {
  get(name: string): string | undefined;
  set(name: string, value: string, options?: Record<string, unknown>): void;
}


interface MockSession {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
  user: User;
}

interface MockDbState {
  tables: Record<string, Record<string, unknown>[]>;
  authUsers: Map<string, User>;
}

const GLOBAL_KEY = "__ledgersplitE2EMockDb";

function currentCycleSlug(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function createSeedState(): MockDbState {
  const nowIso = new Date().toISOString();
  const cycleSlug = currentCycleSlug();
  const [yearStr, monthStr] = cycleSlug.split("-");
  const periodStart = `${yearStr}-${monthStr}-01`;
  const lastDay = new Date(
    Date.UTC(Number(yearStr), Number(monthStr), 0),
  ).getUTCDate();
  const periodEnd = `${yearStr}-${monthStr}-${String(lastDay).padStart(2, "0")}`;

  const makeAuthUser = (id: string, email: string, fullName: string): User => ({
    id,
    aud: "authenticated",
    role: "authenticated",
    email,
    email_confirmed_at: nowIso,
    phone: "",
    confirmed_at: nowIso,
    last_sign_in_at: nowIso,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: fullName, name: fullName },
    identities: [],
    created_at: nowIso,
    updated_at: nowIso,
    is_anonymous: false,
  });

  const authUsers = new Map<string, User>([
    [DEMO_USER_ID, makeAuthUser(DEMO_USER_ID, "demo@ledgersplit.test", "Jordan Doe")],
    [MARCUS_USER_ID, makeAuthUser(MARCUS_USER_ID, "demo-marcus@ledgersplit.test", "Marcus Kim")],
    [SARAH_USER_ID, makeAuthUser(SARAH_USER_ID, "demo-sarah@ledgersplit.test", "Sarah Chen")],
    [ALEX_USER_ID, makeAuthUser(ALEX_USER_ID, "demo-alex@ledgersplit.test", "Alex Lee")],
  ]);

  const tables: Record<string, Record<string, unknown>[]> = {
    users: [
      {
        id: DEMO_USER_ID,
        email: "demo@ledgersplit.test",
        full_name: "Jordan Doe",
        phone_number: null,
        phone_verified: false,
        timezone: "America/Los_Angeles",
        base_currency: "USD",
        display_currency: "USD",
        personal_share_cap_cents: null,
        is_guest: false,
        guest_created_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: MARCUS_USER_ID,
        email: "demo-marcus@ledgersplit.test",
        full_name: "Marcus Kim",
        phone_number: null,
        phone_verified: false,
        timezone: "America/Los_Angeles",
        base_currency: "USD",
        display_currency: "USD",
        personal_share_cap_cents: null,
        is_guest: false,
        guest_created_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: SARAH_USER_ID,
        email: "demo-sarah@ledgersplit.test",
        full_name: "Sarah Chen",
        phone_number: null,
        phone_verified: false,
        timezone: "America/New_York",
        base_currency: "USD",
        display_currency: "USD",
        personal_share_cap_cents: null,
        is_guest: false,
        guest_created_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: ALEX_USER_ID,
        email: "demo-alex@ledgersplit.test",
        full_name: "Alex Lee",
        phone_number: null,
        phone_verified: false,
        timezone: "America/Chicago",
        base_currency: "USD",
        display_currency: "USD",
        personal_share_cap_cents: null,
        is_guest: false,
        guest_created_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ],
    user_settings: [
      {
        user_id: DEMO_USER_ID,
        auto_include_in_expenses: true,
        notification_prefs: {
          new_expense_added: true,
          settlement_recorded: true,
          cycle_close_reminder: true,
          monthly_summary_digest: false,
          sms_nudges_opt_in: false,
          auto_settlement_reminders: true,
          default_split_method: "EQUAL",
        },
        updated_at: nowIso,
      },
    ],
    settlement_handles: [
      {
        id: "sh-1111-1111",
        user_id: DEMO_USER_ID,
        provider: "VENMO",
        handle: "@jordan-doe",
        display_note: "Primary Venmo",
        is_default: true,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ],
    groups: [
      {
        id: DEMO_GROUP_ID,
        name: "Apartment 4B Shared",
        slug: "demo-apt-4b",
        group_type: "RESIDENTIAL",
        category: "HOME",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "EQUAL",
        operational_budget_cents: 300000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        trip_auto_archive_enabled: false,
        trip_auto_archive_days: 14,
        residential_lease_prompt_enabled: true,
        zero_balance_since: null,
        lease_prompt_snoozed_until: null,
        archived_at: null,
        archived_by: null,
        invite_token: "demo-apt-4b-invite",
        invite_token_version: 1,
        created_by: DEMO_USER_ID,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ],
    group_settings: [
      {
        group_id: DEMO_GROUP_ID,
        auto_settle_on_reset: false,
        allow_any_member_add_expense: true,
        require_receipt_over_100: false,
        send_cycle_close_reminders: true,
        updated_at: nowIso,
      },
    ],
    group_members: [
      {
        group_id: DEMO_GROUP_ID,
        user_id: DEMO_USER_ID,
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 50,
        share_units: 1,
        joined_at: nowIso,
      },
      {
        group_id: DEMO_GROUP_ID,
        user_id: MARCUS_USER_ID,
        role: "MEMBER",
        status: "ACTIVE",
        share_percentage: 50,
        share_units: 1,
        joined_at: nowIso,
      },
    ],
    group_invites: [],
    billing_cycles: [
      {
        id: DEMO_CYCLE_ID,
        group_id: DEMO_GROUP_ID,
        cycle_slug: cycleSlug,
        period_start: periodStart,
        period_end: periodEnd,
        status: "OPEN",
        closed_at: null,
        closed_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ],
    expenses: [
      {
        id: "exp-1111",
        group_id: DEMO_GROUP_ID,
        paid_by: DEMO_USER_ID,
        created_by: DEMO_USER_ID,
        description: "Trader Joe's Groceries",
        category: "Groceries",
        amount_cents: 8450,
        currency: "USD",
        expense_date: periodStart,
        split_method: "EQUAL",
        split_breakdown: [
          { user_id: DEMO_USER_ID, share_cents: 4225 },
          { user_id: MARCUS_USER_ID, share_cents: 4225 },
        ],
        receipt_url: null,
        is_locked: false,
        deleted_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ],
    expense_revisions: [],
    expense_adjustments: [],
    settlements: [],
    reminder_logs: [],
    group_audit_logs: [],
    notifications: [],
    api_rate_limits: [],
    group_balances: [
      {
        group_id: DEMO_GROUP_ID,
        user_id: DEMO_USER_ID,
        currency: "USD",
        balance_cents: 4225,
        unsettled_expense_count: 1,
        updated_at: nowIso,
      },
      {
        group_id: DEMO_GROUP_ID,
        user_id: MARCUS_USER_ID,
        currency: "USD",
        balance_cents: -4225,
        unsettled_expense_count: 1,
        updated_at: nowIso,
      },
    ],
    group_debts: [
      {
        id: "gd-1111",
        group_id: DEMO_GROUP_ID,
        payer_id: MARCUS_USER_ID,
        recipient_id: DEMO_USER_ID,
        amount_cents: 4225,
        currency: "USD",
        updated_at: nowIso,
      },
    ],
    group_cycle_summaries: [
      {
        id: "gcs-1111",
        group_id: DEMO_GROUP_ID,
        billing_cycle_id: DEMO_CYCLE_ID,
        cycle_slug: cycleSlug,
        currency: "USD",
        total_expenses_cents: 8450,
        total_settled_cents: 0,
        transaction_count: 1,
        category_totals: [
          { category: "Groceries", amount_cents: 8450, transaction_count: 1 },
        ],
        member_totals: [
          { user_id: DEMO_USER_ID, paid_cents: 8450, share_cents: 4225 },
          { user_id: MARCUS_USER_ID, paid_cents: 0, share_cents: 4225 },
        ],
        updated_at: nowIso,
      },
    ],
    expense_reports: [],
    report_outbox: [],
    report_templates: [],
  };

  return { tables, authUsers };
}

function getMockDb(): MockDbState {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = createSeedState();
  }
  return g[GLOBAL_KEY] as MockDbState;
}

type FilterPredicate = (row: Record<string, unknown>) => boolean;

function matchLike(value: unknown, pattern: string, caseInsensitive: boolean): boolean {
  if (typeof value !== "string") return false;
  const escaped = pattern
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/%/g, ".*")
    .replace(/_/g, ".");
  const regex = new RegExp(`^${escaped}$`, caseInsensitive ? "i" : "");
  return regex.test(value);
}

function evalOrCondition(row: Record<string, unknown>, rawOr: string): boolean {
  const parts = rawOr.split(",").map((p) => p.trim()).filter(Boolean);
  return parts.some((part) => {
    const firstDot = part.indexOf(".");
    if (firstDot === -1) return false;
    const col = part.slice(0, firstDot);
    const rest = part.slice(firstDot + 1);
    const secondDot = rest.indexOf(".");
    if (secondDot === -1) return false;
    const op = rest.slice(0, secondDot);
    const valRaw = rest.slice(secondDot + 1);
    const val = row[col];
    if (op === "eq") return String(val) === valRaw;
    if (op === "neq") return String(val) !== valRaw;
    if (op === "ilike") return matchLike(val, valRaw, true);
    if (op === "like") return matchLike(val, valRaw, false);
    if (op === "is" && valRaw === "null") return val === null || val === undefined;
    return false;
  });
}

class MockQueryBuilder implements PromiseLike<{ data: unknown; error: null; count?: number | null }> {
  private readonly db: MockDbState;
  private readonly table: string;
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private payload: unknown = null;
  private upsertConflictCol = "id";
  private filters: FilterPredicate[] = [];
  private orders: Array<{ column: string; ascending: boolean }> = [];
  private limitCount: number | null = null;
  private rangeBounds: { from: number; to: number } | null = null;
  private countMode: "exact" | "planned" | "estimated" | null = null;
  private headOnly = false;
  private singleMode: "single" | "maybeSingle" | null = null;

  constructor(db: MockDbState, table: string) {
    this.db = db;
    this.table = table;
  }

  private getTable(): Record<string, unknown>[] {
    if (!this.db.tables[this.table]) {
      this.db.tables[this.table] = [];
    }
    return this.db.tables[this.table];
  }

  select(
    _columns?: string,
    options?: { count?: "exact" | "planned" | "estimated"; head?: boolean },
  ): this {
    if (options?.count) this.countMode = options.count;
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(rows: Record<string, unknown> | Record<string, unknown>[]): this {
    this.op = "insert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }

  update(patch: Record<string, unknown>): this {
    this.op = "update";
    this.payload = patch;
    return this;
  }

  upsert(rows: Record<string, unknown> | Record<string, unknown>[], options?: { onConflict?: string }): this {
    this.op = "upsert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    if (options?.onConflict) this.upsertConflictCol = options.onConflict;
    return this;
  }

  delete(): this {
    this.op = "delete";
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push((row) => row[column] === value);
    return this;
  }

  neq(column: string, value: unknown): this {
    this.filters.push((row) => row[column] !== value);
    return this;
  }

  gt(column: string, value: unknown): this {
    this.filters.push((row) => (row[column] as number | string) > (value as number | string));
    return this;
  }

  gte(column: string, value: unknown): this {
    this.filters.push((row) => (row[column] as number | string) >= (value as number | string));
    return this;
  }

  lt(column: string, value: unknown): this {
    this.filters.push((row) => (row[column] as number | string) < (value as number | string));
    return this;
  }

  lte(column: string, value: unknown): this {
    this.filters.push((row) => (row[column] as number | string) <= (value as number | string));
    return this;
  }

  like(column: string, pattern: string): this {
    this.filters.push((row) => matchLike(row[column], pattern, false));
    return this;
  }

  ilike(column: string, pattern: string): this {
    this.filters.push((row) => matchLike(row[column], pattern, true));
    return this;
  }

  is(column: string, value: unknown): this {
    this.filters.push((row) => (value === null ? row[column] == null : row[column] === value));
    return this;
  }

  in(column: string, values: readonly unknown[]): this {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }

  contains(column: string, value: unknown): this {
    this.filters.push((row) => {
      const colVal = row[column];
      if (Array.isArray(colVal) && Array.isArray(value)) {
        return value.every((v) => colVal.includes(v));
      }
      return false;
    });
    return this;
  }

  or(filters: string): this {
    this.filters.push((row) => evalOrCondition(row, filters));
    return this;
  }

  not(column: string, operator: string, value: unknown): this {
    this.filters.push((row) => {
      if (operator === "is" && value === null) return row[column] != null;
      if (operator === "eq") return row[column] !== value;
      return true;
    });
    return this;
  }

  match(query: Record<string, unknown>): this {
    for (const [k, v] of Object.entries(query)) {
      this.eq(k, v);
    }
    return this;
  }

  filter(column: string, operator: string, value: unknown): this {
    if (operator === "eq") return this.eq(column, value);
    if (operator === "neq") return this.neq(column, value);
    if (operator === "is") return this.is(column, value);
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.orders.push({ column, ascending: options?.ascending ?? true });
    return this;
  }

  limit(count: number): this {
    this.limitCount = count;
    return this;
  }

  range(from: number, to: number): this {
    this.rangeBounds = { from, to };
    return this;
  }

  single(): this {
    this.singleMode = "single";
    return this;
  }

  maybeSingle(): this {
    this.singleMode = "maybeSingle";
    return this;
  }

  returns(): this {
    return this;
  }

  private execute(): { data: unknown; error: { message: string; code?: string } | null; count?: number | null } {
    const table = this.getTable();
    const nowIso = new Date().toISOString();

    if (this.op === "insert") {
      const incoming = (this.payload as Record<string, unknown>[]).map((r) => ({
        id: r.id ?? randomUUID(),
        created_at: r.created_at ?? nowIso,
        updated_at: r.updated_at ?? nowIso,
        ...r,
      }));
      table.push(...incoming);
      return this.formatResult(incoming, incoming.length);
    }

    if (this.op === "upsert") {
      const conflictKeys = this.upsertConflictCol.split(",").map((s) => s.trim());
      const incoming = (this.payload as Record<string, unknown>[]).map((r) => {
        const idx = table.findIndex((existing) =>
          conflictKeys.every((k) => existing[k] === r[k]),
        );
        if (idx >= 0) {
          table[idx] = { ...table[idx], ...r, updated_at: nowIso };
          return table[idx];
        }
        const created = {
          id: r.id ?? randomUUID(),
          created_at: r.created_at ?? nowIso,
          updated_at: r.updated_at ?? nowIso,
          ...r,
        };
        table.push(created);
        return created;
      });
      return this.formatResult(incoming, incoming.length);
    }

    const matches = (row: Record<string, unknown>): boolean => this.filters.every((fn) => fn(row));

    if (this.op === "update") {
      const patch = this.payload as Record<string, unknown>;
      const updated: Record<string, unknown>[] = [];
      for (let i = 0; i < table.length; i++) {
        if (matches(table[i])) {
          table[i] = { ...table[i], ...patch, updated_at: nowIso };
          updated.push(table[i]);
        }
      }
      return this.formatResult(updated, updated.length);
    }

    if (this.op === "delete") {
      const removed: Record<string, unknown>[] = [];
      const kept: Record<string, unknown>[] = [];
      for (const row of table) {
        if (matches(row)) removed.push(row);
        else kept.push(row);
      }
      this.db.tables[this.table] = kept;
      return this.formatResult(removed, removed.length);
    }

    let rows = table.filter(matches).map((r) => ({ ...r }));

    if (this.orders.length > 0) {
      rows.sort((a, b) => {
        for (const { column, ascending } of this.orders) {
          const av = a[column];
          const bv = b[column];
          if (av === bv) continue;
          if (av == null) return ascending ? -1 : 1;
          if (bv == null) return ascending ? 1 : -1;
          const cmp = av < bv ? -1 : 1;
          return ascending ? cmp : -cmp;
        }
        return 0;
      });
    }

    const totalCount = rows.length;
    if (this.rangeBounds) {
      rows = rows.slice(this.rangeBounds.from, this.rangeBounds.to + 1);
    }
    if (this.limitCount !== null) {
      rows = rows.slice(0, this.limitCount);
    }

    return this.formatResult(rows, totalCount);
  }

  private formatResult(
    rows: Record<string, unknown>[],
    totalCount: number,
  ): { data: unknown; error: { message: string; code?: string } | null; count?: number | null } {
    const count = this.countMode ? totalCount : undefined;
    if (this.headOnly) {
      return { data: null, error: null, count };
    }
    if (this.singleMode === "single") {
      if (rows.length === 0) {
        return {
          data: null,
          error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" },
          count,
        };
      }
      return { data: rows[0], error: null, count };
    }
    if (this.singleMode === "maybeSingle") {
      return { data: rows[0] ?? null, error: null, count };
    }
    return { data: rows, error: null, count };
  }

  then<TResult1 = { data: unknown; error: null; count?: number | null }, TResult2 = never>(
    onfulfilled?:
      | ((value: { data: unknown; error: null; count?: number | null }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled as never, onrejected as never);
  }
}

interface MockExpenseReportSummaryItem {
  kpi_key: string;
  currency: string | null;
  amount_cents: number | null;
  count: number | null;
  locked_count: number | null;
  total_count: number | null;
  percentage: number | null;
  entity_id: string | null;
  other_currency_count: number | null;
}

interface MockExpenseReportQueryResult {
  rows: Array<Record<string, string | number | boolean | null>>;
  total_count: number;
  truncated: boolean;
  last_synced_at: string;
  summary: MockExpenseReportSummaryItem[];
}

function runMockExpenseReportQuery(
  db: MockDbState,
  args: Record<string, unknown>,
  nowIso: string,
): MockExpenseReportQueryResult {
  const groupIds = Array.isArray(args.p_group_ids) ? (args.p_group_ids as string[]) : null;
  const cycleSlugs = Array.isArray(args.p_cycle_slugs) ? (args.p_cycle_slugs as string[]) : null;
  const categories = Array.isArray(args.p_categories) ? (args.p_categories as string[]) : null;
  const paidByIds = Array.isArray(args.p_paid_by_ids) ? (args.p_paid_by_ids as string[]) : null;
  const splitMethods = Array.isArray(args.p_split_methods) ? (args.p_split_methods as string[]) : null;
  const isLocked = typeof args.p_is_locked === "boolean" ? args.p_is_locked : null;
  const description =
    typeof args.p_description === "string" && args.p_description.trim().length > 0
      ? args.p_description.trim().toLowerCase()
      : null;
  const groupBy = Array.isArray(args.p_group_by) ? (args.p_group_by as string[]) : [];
  const sortField =
    typeof args.p_sort_field === "string"
      ? args.p_sort_field
      : groupBy.length > 0
        ? "SUM_AMOUNT"
        : "EXPENSE_DATE";
  const sortDirection = args.p_sort_direction === "ASC" ? "ASC" : "DESC";
  const kpis = Array.isArray(args.p_kpis)
    ? (args.p_kpis as string[])
    : ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE"];
  const page =
    typeof args.p_page === "number" && Number.isFinite(args.p_page)
      ? Math.max(1, Math.trunc(args.p_page))
      : 1;
  const pageSize =
    typeof args.p_page_size === "number" && Number.isFinite(args.p_page_size)
      ? Math.max(1, Math.trunc(args.p_page_size))
      : 25;
  const exportAll = Boolean(args.p_export);

  const filtered = (db.tables.expenses ?? []).filter((e) => {
    if (e.deleted_at != null) return false;
    if (groupIds && groupIds.length > 0 && !groupIds.includes(String(e.group_id ?? ""))) {
      return false;
    }
    const expCycle = String(e.expense_date ?? "").slice(0, 7);
    if (cycleSlugs && cycleSlugs.length > 0 && !cycleSlugs.includes(expCycle)) {
      return false;
    }
    if (categories && categories.length > 0 && !categories.includes(String(e.category ?? ""))) {
      return false;
    }
    if (paidByIds && paidByIds.length > 0 && !paidByIds.includes(String(e.paid_by ?? ""))) {
      return false;
    }
    if (
      splitMethods &&
      splitMethods.length > 0 &&
      !splitMethods.includes(String(e.split_method ?? ""))
    ) {
      return false;
    }
    if (isLocked !== null && Boolean(e.is_locked) !== isLocked) {
      return false;
    }
    if (
      description &&
      !String(e.description ?? "").toLowerCase().includes(description)
    ) {
      return false;
    }
    return true;
  });

  const spendByCurrency = new Map<string, { amountCents: number; count: number }>();
  for (const e of filtered) {
    const currency = String(e.currency ?? "USD");
    const prev = spendByCurrency.get(currency) ?? { amountCents: 0, count: 0 };
    prev.amountCents += Number(e.amount_cents ?? 0);
    prev.count += 1;
    spendByCurrency.set(currency, prev);
  }
  const orderedCurrencies = Array.from(spendByCurrency.entries()).sort(
    (a, b) => b[1].amountCents - a[1].amountCents || a[0].localeCompare(b[0]),
  );

  const summary: MockExpenseReportSummaryItem[] = [];

  for (const kpi of kpis) {
    if (kpi === "TOTAL_SPEND") {
      for (const [currency, totals] of orderedCurrencies) {
        summary.push({
          kpi_key: "TOTAL_SPEND",
          currency,
          amount_cents: totals.amountCents,
          count: totals.count,
          locked_count: null,
          total_count: null,
          percentage: null,
          entity_id: null,
          other_currency_count: null,
        });
      }
    } else if (kpi === "TOP_SPENDER") {
      const otherCurrencyCount = Math.max(0, orderedCurrencies.length - 1);
      for (const [currency] of orderedCurrencies) {
        const byPayer = new Map<string, { amountCents: number; count: number }>();
        for (const e of filtered) {
          if (String(e.currency ?? "USD") !== currency) continue;
          const payerId = String(e.paid_by ?? "");
          const prev = byPayer.get(payerId) ?? { amountCents: 0, count: 0 };
          prev.amountCents += Number(e.amount_cents ?? 0);
          prev.count += 1;
          byPayer.set(payerId, prev);
        }
        const top = Array.from(byPayer.entries()).sort(
          (a, b) => b[1].amountCents - a[1].amountCents || a[0].localeCompare(b[0]),
        )[0];
        if (top) {
          summary.push({
            kpi_key: "TOP_SPENDER",
            currency,
            amount_cents: top[1].amountCents,
            count: top[1].count,
            locked_count: null,
            total_count: null,
            percentage: null,
            entity_id: top[0],
            other_currency_count: otherCurrencyCount,
          });
        }
      }
    } else if (kpi === "LOCK_COVERAGE" && filtered.length > 0) {
      const lockedCount = filtered.filter((e) => Boolean(e.is_locked)).length;
      summary.push({
        kpi_key: "LOCK_COVERAGE",
        currency: null,
        amount_cents: null,
        count: lockedCount,
        locked_count: lockedCount,
        total_count: filtered.length,
        percentage: Math.round((lockedCount / filtered.length) * 100),
        entity_id: null,
        other_currency_count: null,
      });
    }
  }

  let allRows: Array<Record<string, string | number | boolean | null>>;
  if (groupBy.length > 0) {
    const buckets = new Map<
      string,
      {
        row: Record<string, string | number | boolean | null>;
        sumAmountCents: number;
        count: number;
        lockedCount: number;
        maxExpenseDate: string;
      }
    >();
    for (const e of filtered) {
      const currency = String(e.currency ?? "USD");
      const expDate = String(e.expense_date ?? "");
      const keyParts: string[] = [];
      const dimFields: Record<string, string | number | boolean | null> = {};
      for (const dim of groupBy) {
        if (dim === "group_id") {
          const val = String(e.group_id ?? "");
          dimFields.group_id = val;
          keyParts.push(val);
        } else if (dim === "paid_by") {
          const val = String(e.paid_by ?? "");
          dimFields.paid_by_id = val;
          keyParts.push(val);
        } else if (dim === "category") {
          const val = String(e.category ?? "");
          dimFields.category = val;
          keyParts.push(val);
        } else if (dim === "cycle_slug") {
          const val = expDate.slice(0, 7);
          dimFields.cycle_slug = val;
          keyParts.push(val);
        } else if (dim === "split_method") {
          const val = String(e.split_method ?? "EQUAL");
          dimFields.split_method = val;
          keyParts.push(val);
        } else if (dim === "is_locked") {
          const val = Boolean(e.is_locked);
          dimFields.is_locked = val;
          keyParts.push(String(val));
        }
      }
      keyParts.push(currency);
      const bucketKey = keyParts.join("|");
      const existing = buckets.get(bucketKey);
      const amount = Number(e.amount_cents ?? 0);
      const locked = Boolean(e.is_locked) ? 1 : 0;
      if (existing) {
        existing.sumAmountCents += amount;
        existing.count += 1;
        existing.lockedCount += locked;
        if (expDate > existing.maxExpenseDate) existing.maxExpenseDate = expDate;
      } else {
        buckets.set(bucketKey, {
          row: { ...dimFields, currency },
          sumAmountCents: amount,
          count: 1,
          lockedCount: locked,
          maxExpenseDate: expDate,
        });
      }
    }
    allRows = Array.from(buckets.values()).map((b) => ({
      ...b.row,
      sum_amount_cents: b.sumAmountCents,
      count: b.count,
      avg_amount_cents: b.count > 0 ? Math.round(b.sumAmountCents / b.count) : 0,
      max_expense_date: b.maxExpenseDate,
      lock_state:
        b.lockedCount === 0
          ? "ALL_UNLOCKED"
          : b.lockedCount === b.count
            ? "ALL_LOCKED"
            : "MIXED",
    }));
  } else {
    allRows = filtered.map((e) => {
      const expDate = String(e.expense_date ?? "");
      return {
        expense_id: String(e.id ?? ""),
        group_id: String(e.group_id ?? ""),
        paid_by_id: String(e.paid_by ?? ""),
        category: String(e.category ?? ""),
        cycle_slug: expDate.slice(0, 7),
        expense_date: expDate,
        description: String(e.description ?? ""),
        split_method: String(e.split_method ?? "EQUAL"),
        is_locked: Boolean(e.is_locked),
        currency: String(e.currency ?? "USD"),
        amount_cents: Number(e.amount_cents ?? 0),
      };
    });
  }

  const sortColumnMap: Record<string, string> = {
    SUM_AMOUNT: "sum_amount_cents",
    COUNT: "count",
    AVG_AMOUNT: "avg_amount_cents",
    MAX_EXPENSE_DATE: "max_expense_date",
    EXPENSE_DATE: "expense_date",
    AMOUNT_CENTS: "amount_cents",
    CATEGORY: "category",
    DESCRIPTION: "description",
    CYCLE_SLUG: "cycle_slug",
    SPLIT_METHOD: "split_method",
    IS_LOCKED: "is_locked",
    CURRENCY: "currency",
  };
  const sortCol = sortColumnMap[sortField] ?? "sum_amount_cents";
  const asc = sortDirection === "ASC";
  allRows.sort((a, b) => {
    const av = a[sortCol];
    const bv = b[sortCol];
    if (av === bv) return 0;
    if (av == null) return asc ? -1 : 1;
    if (bv == null) return asc ? 1 : -1;
    const cmp = av < bv ? -1 : 1;
    return asc ? cmp : -cmp;
  });

  const pagedRows = exportAll
    ? allRows
    : allRows.slice((page - 1) * pageSize, page * pageSize);

  return {
    rows: pagedRows,
    total_count: allRows.length,
    truncated: false,
    last_synced_at: nowIso,
    summary,
  };
}

function handleMockRpc(
  db: MockDbState,
  fnName: string,
  args: Record<string, unknown> = {},
): Promise<{ data: unknown; error: { message: string; code?: string } | null }> {
  const nowIso = new Date().toISOString();

  switch (fnName) {
    case "consume_rate_limit":
      return Promise.resolve({ data: { allowed: true, remaining: 99 }, error: null });

    case "create_group_with_admin": {
      const groupId = randomUUID();
      const slug = String(args.p_slug || `group-${groupId.slice(0, 8)}`);
      const createdBy = String(args.p_created_by || DEMO_USER_ID);

      db.tables.groups.push({
        id: groupId,
        name: args.p_name || "Untitled Group",
        slug,
        group_type: args.p_group_type || "RESIDENTIAL",
        category: args.p_category || "HOME",
        status: "ACTIVE",
        base_currency: args.p_base_currency || "USD",
        split_mode: args.p_split_mode || "EQUAL",
        operational_budget_cents: args.p_operational_budget_cents ?? null,
        billing_cycle_anchor_day: args.p_billing_cycle_anchor_day ?? 1,
        cycle_reset_day: args.p_billing_cycle_anchor_day ?? 1,
        trip_auto_archive_enabled: false,
        trip_auto_archive_days: 14,
        residential_lease_prompt_enabled: true,
        zero_balance_since: null,
        lease_prompt_snoozed_until: null,
        archived_at: null,
        archived_by: null,
        invite_token: `invite-${groupId.slice(0, 8)}`,
        invite_token_version: 1,
        created_by: createdBy,
        created_at: nowIso,
        updated_at: nowIso,
      });

      db.tables.group_settings.push({
        group_id: groupId,
        auto_settle_on_reset: Boolean(args.p_auto_settle_on_reset ?? false),
        allow_any_member_add_expense: Boolean(
          args.p_allow_any_member_add_expense ?? true,
        ),
        require_receipt_over_100: Boolean(
          args.p_require_receipt_over_100 ?? false,
        ),
        send_cycle_close_reminders: Boolean(
          args.p_send_cycle_close_reminders ?? true,
        ),
        updated_at: nowIso,
      });

      db.tables.group_members.push({
        group_id: groupId,
        user_id: createdBy,
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 100,
        share_units: 1,
        joined_at: nowIso,
      });

      return Promise.resolve({ data: { group_id: groupId, slug }, error: null });
    }

    case "create_expense_atomic": {
      const expenseId = randomUUID();
      const expense: Record<string, unknown> = {
        id: expenseId,
        group_id: args.p_group_id,
        paid_by: args.p_paid_by ?? DEMO_USER_ID,
        created_by: args.p_actor_id ?? args.p_created_by ?? DEMO_USER_ID,
        description: args.p_description ?? "Expense",
        category: args.p_category ?? "General",
        amount_cents: Number(args.p_amount_cents ?? 0),
        currency: args.p_currency ?? "USD",
        expense_date: args.p_expense_date ?? nowIso.slice(0, 10),
        split_method: args.p_split_method ?? "EQUAL",
        split_breakdown: args.p_split_breakdown ?? [],
        receipt_url: args.p_receipt_url ?? null,
        is_locked: false,
        deleted_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      db.tables.expenses.push(expense);
      return Promise.resolve({ data: expense, error: null });
    }

    case "update_expense_atomic": {
      const id = String(args.p_expense_id || "");
      const idx = db.tables.expenses.findIndex((e) => e.id === id);
      if (idx === -1) {
        return Promise.resolve({ data: null, error: { message: "Expense not found", code: "P0002" } });
      }
      db.tables.expenses[idx] = {
        ...db.tables.expenses[idx],
        description: args.p_description ?? db.tables.expenses[idx].description,
        category: args.p_category ?? db.tables.expenses[idx].category,
        amount_cents: args.p_amount_cents ?? db.tables.expenses[idx].amount_cents,
        updated_at: nowIso,
      };
      return Promise.resolve({ data: db.tables.expenses[idx], error: null });
    }

    case "delete_expense_atomic": {
      const id = String(args.p_expense_id || "");
      const idx = db.tables.expenses.findIndex((e) => e.id === id);
      if (idx === -1) {
        return Promise.resolve({ data: null, error: { message: "Expense not found", code: "P0002" } });
      }
      db.tables.expenses[idx] = {
        ...db.tables.expenses[idx],
        status: "DELETED",
        deleted_at: nowIso,
        updated_at: nowIso,
      };
      return Promise.resolve({ data: db.tables.expenses[idx], error: null });
    }

    case "create_settlement_atomic": {
      const settlement: Record<string, unknown> = {
        id: randomUUID(),
        group_id: args.p_group_id,
        payer_id: args.p_payer_id ?? args.p_from_user_id,
        recipient_id: args.p_recipient_id ?? args.p_to_user_id,
        amount_cents: Number(args.p_amount_cents ?? 0),
        currency: args.p_currency ?? "USD",
        payment_rail: args.p_payment_rail ?? "OTHER",
        settlement_handle_id: args.p_settlement_handle_id ?? null,
        status: args.p_status ?? "PENDING_CONFIRMATION",
        confirmed_by: null,
        confirmed_at: null,
        settled_at: args.p_settled_at ?? nowIso,
      };
      db.tables.settlements.push(settlement);
      return Promise.resolve({ data: settlement, error: null });
    }

    case "confirm_settlement_atomic": {
      const id = String(args.p_settlement_id || "");
      const idx = db.tables.settlements.findIndex((s) => s.id === id);
      const current = idx >= 0 ? db.tables.settlements[idx] : undefined;
      if (current) {
        db.tables.settlements[idx] = {
          ...current,
          status: "CONFIRMED",
          confirmed_by: args.p_actor_id ?? DEMO_USER_ID,
          confirmed_at: nowIso,
        };
        return Promise.resolve({ data: db.tables.settlements[idx], error: null });
      }
      return Promise.resolve({ data: null, error: null });
    }

    case "delete_settlement_atomic": {
      const id = String(args.p_settlement_id || "");
      const idx = db.tables.settlements.findIndex((s) => s.id === id);
      const removed = idx >= 0 ? db.tables.settlements.splice(idx, 1)[0] : null;
      return Promise.resolve({ data: removed, error: null });
    }

    case "update_group_settings_atomic": {
      const groupId = String(args.p_group_id || "");
      const idx = db.tables.group_settings.findIndex((g) => g.group_id === groupId);
      const current = idx >= 0 ? db.tables.group_settings[idx] : undefined;
      if (current) {
        db.tables.group_settings[idx] = {
          ...current,
          ...(args.p_auto_settle_on_reset != null
            ? { auto_settle_on_reset: Boolean(args.p_auto_settle_on_reset) }
            : {}),
          ...(args.p_allow_any_member_add_expense != null
            ? {
                allow_any_member_add_expense: Boolean(
                  args.p_allow_any_member_add_expense,
                ),
              }
            : {}),
          ...(args.p_require_receipt_over_100 != null
            ? {
                require_receipt_over_100: Boolean(
                  args.p_require_receipt_over_100,
                ),
              }
            : {}),
          ...(args.p_send_cycle_close_reminders != null
            ? {
                send_cycle_close_reminders: Boolean(
                  args.p_send_cycle_close_reminders,
                ),
              }
            : {}),
          updated_at: nowIso,
        };
        return Promise.resolve({ data: db.tables.group_settings[idx], error: null });
      }
      return Promise.resolve({ data: null, error: null });
    }

    case "create_settlement_handle_atomic": {
      const row: Record<string, unknown> = {
        id: randomUUID(),
        user_id: args.p_user_id ?? DEMO_USER_ID,
        provider: args.p_provider ?? "VENMO",
        handle: args.p_handle ?? "@demo",
        display_note: args.p_display_note ?? null,
        is_default: Boolean(args.p_is_default),
        created_at: nowIso,
        updated_at: nowIso,
      };
      db.tables.settlement_handles.push(row);
      return Promise.resolve({ data: row, error: null });
    }

    case "update_settlement_handle_atomic": {
      const id = String(args.p_handle_id || "");
      const idx = db.tables.settlement_handles.findIndex((h) => h.id === id);
      const current = idx >= 0 ? db.tables.settlement_handles[idx] : undefined;
      if (current) {
        db.tables.settlement_handles[idx] = {
          ...current,
          ...(args.p_provider != null ? { provider: args.p_provider } : {}),
          ...(args.p_handle != null ? { handle: args.p_handle } : {}),
          ...(args.p_clear_display_note
            ? { display_note: null }
            : args.p_display_note != null
              ? { display_note: args.p_display_note }
              : {}),
          ...(args.p_is_default != null
            ? { is_default: Boolean(args.p_is_default) }
            : {}),
          updated_at: nowIso,
        };
        return Promise.resolve({ data: db.tables.settlement_handles[idx], error: null });
      }
      return Promise.resolve({ data: null, error: null });
    }

    case "set_default_settlement_handle": {
      const id = String(args.p_handle_id || "");
      const userId = String(args.p_user_id || DEMO_USER_ID);
      for (const h of db.tables.settlement_handles) {
        if (h.user_id === userId) h.is_default = h.id === id;
      }
      return Promise.resolve({ data: { handle_id: id }, error: null });
    }

    case "close_billing_cycle_atomic": {
      const cycleId = randomUUID();
      return Promise.resolve({
        data: { billing_cycle_id: cycleId, auto_settlements_created: 0, locked_expense_count: 0 },
        error: null,
      });
    }

    case "run_expense_report_query":
      return Promise.resolve({
        data: runMockExpenseReportQuery(db, args, nowIso),
        error: null,
      });

    case "claim_report_outbox_batch":
      return Promise.resolve({ data: [], error: null });

    default:
      return Promise.resolve({ data: null, error: null });
  }
}

export function createInMemorySupabaseClient(
  cookieAdapter?: MockCookieAdapter,
): SupabaseClient<Database> {
  const db = getMockDb();

  const resolveCurrentUser = (): User | null => {
    const userId = cookieAdapter?.get(MOCK_AUTH_COOKIE);
    if (!userId) return null;
    return db.authUsers.get(userId) ?? db.authUsers.get(DEMO_USER_ID) ?? null;
  };

  const client = {
    from(table: string): MockQueryBuilder {
      return new MockQueryBuilder(db, table);
    },
    rpc(
      fnName: string,
      args?: Record<string, unknown>,
    ): Promise<{ data: unknown; error: { message: string; code?: string } | null }> {
      return handleMockRpc(db, fnName, args);
    },
    auth: {
      async getUser(): Promise<{ data: { user: User | null }; error: null }> {
        const user = resolveCurrentUser();
        return { data: { user }, error: null };
      },
      async getSession(): Promise<{ data: { session: MockSession | null }; error: null }> {
        const user = resolveCurrentUser();
        return {
          data: {
            session: user
              ? {
                  access_token: `mock-token-${user.id}`,
                  refresh_token: "mock-refresh-token",
                  expires_in: 3600,
                  token_type: "bearer",
                  user,
                }
              : null,
          },
          error: null,
        };
      },
      async signInWithPassword(credentials: {
        email: string;
        password: string;
      }): Promise<{ data: { user: User; session: MockSession }; error: null }> {
        const email = credentials.email.trim().toLowerCase();
        const found = Array.from(db.authUsers.values()).find(
          (u) => u.email?.toLowerCase() === email,
        );
        const user = found ?? db.authUsers.get(DEMO_USER_ID)!;
        cookieAdapter?.set(MOCK_AUTH_COOKIE, user.id, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
        });
        return {
          data: {
            user,
            session: {
              access_token: `mock-token-${user.id}`,
              refresh_token: "mock-refresh-token",
              expires_in: 3600,
              token_type: "bearer",
              user,
            },
          },
          error: null,
        };
      },
      async signOut(): Promise<{ error: null }> {
        cookieAdapter?.set(MOCK_AUTH_COOKIE, "", {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          maxAge: 0,
        });
        return { error: null };
      },
      async signInWithOtp(): Promise<{ data: { user: null; session: null }; error: null }> {
        return { data: { user: null, session: null }, error: null };
      },
      async signInWithOAuth(): Promise<{ data: { provider: string; url: string }; error: null }> {
        return { data: { provider: "google", url: "/api/dev/demo-login" }, error: null };
      },
      async exchangeCodeForSession(): Promise<{ data: { user: User; session: null }; error: null }> {
        const user = db.authUsers.get(DEMO_USER_ID)!;
        cookieAdapter?.set(MOCK_AUTH_COOKIE, user.id, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
        });
        return { data: { user, session: null }, error: null };
      },
      admin: {
        async listUsers(): Promise<{ data: { users: User[] }; error: null }> {
          return { data: { users: Array.from(db.authUsers.values()) }, error: null };
        },
        async getUserById(id: string): Promise<{ data: { user: User | null }; error: null }> {
          return { data: { user: db.authUsers.get(id) ?? null }, error: null };
        },
        async createUser(attrs: {
          email: string;
          user_metadata?: Record<string, unknown>;
        }): Promise<{ data: { user: User }; error: null }> {
          const id = randomUUID();
          const nowIso = new Date().toISOString();
          const user: User = {
            id,
            aud: "authenticated",
            role: "authenticated",
            email: attrs.email,
            email_confirmed_at: nowIso,
            app_metadata: {},
            user_metadata: attrs.user_metadata ?? {},
            identities: [],
            created_at: nowIso,
            updated_at: nowIso,
            is_anonymous: false,
          };
          db.authUsers.set(id, user);
          return { data: { user }, error: null };
        },
        async deleteUser(id: string): Promise<{ data: { user: null }; error: null }> {
          db.authUsers.delete(id);
          return { data: { user: null }, error: null };
        },
        async signOut(): Promise<{ error: null }> {
          return { error: null };
        },
      },
    },
  };

  return client as unknown as SupabaseClient<Database>;
}
