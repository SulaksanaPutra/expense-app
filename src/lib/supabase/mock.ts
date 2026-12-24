import { randomUUID } from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { handleMockRpc } from "./mock-rpc";
import {
  DEMO_USER_ID,
  emitMockRealtimeEvent,
  getMockDb,
  type MockDbState,
} from "./mock-state";
import {
  REALTIME_EVENT_TYPE,
  REALTIME_OPERATION,
  REALTIME_TABLE,
  type RealtimeOperation,
  type RealtimeTableName,
} from "@/types/realtime";
import { createInMemoryStorage } from "./mock-storage";

const MOCK_AUTH_COOKIE = "ledgersplit-mock-auth";

const GROUP_CASCADE_TABLES = [
  "group_members",
  "group_settings",
  "group_invites",
  "billing_cycles",
  "expenses",
  "settlements",
  "reminder_logs",
  "group_audit_logs",
  "group_balances",
  "group_debts",
  "group_cycle_summaries",
  "expense_reports",
] as const;

const REALTIME_WATCHED_TABLES = new Set<string>([
  REALTIME_TABLE.EXPENSES,
  REALTIME_TABLE.SETTLEMENTS,
  REALTIME_TABLE.BILLING_CYCLES,
  REALTIME_TABLE.EXPENSE_ADJUSTMENTS,
  REALTIME_TABLE.NOTIFICATIONS,
]);

function emitMockTableMutations(
  table: string,
  operation: RealtimeOperation,
  rows: Record<string, unknown>[],
): void {
  if (!REALTIME_WATCHED_TABLES.has(table) || rows.length === 0) return;
  const typedTable = table as RealtimeTableName;
  const event =
    typedTable === REALTIME_TABLE.NOTIFICATIONS
      ? REALTIME_EVENT_TYPE.NOTIFICATION
      : REALTIME_EVENT_TYPE.LEDGER_CHANGE;
  for (const row of rows) {
    emitMockRealtimeEvent({
      id: randomUUID(),
      event,
      table: typedTable,
      eventType: operation,
      groupId: typeof row.group_id === "string" ? row.group_id : null,
      userId: typeof row.user_id === "string" ? row.user_id : null,
      recordId: typeof row.id === "string" ? row.id : null,
      deletedAt: typeof row.deleted_at === "string" ? row.deleted_at : null,
      createdAt: new Date().toISOString(),
    });
  }
}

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

type FilterPredicate = (row: Record<string, unknown>) => boolean;

function matchLike(
  value: unknown,
  pattern: string,
  caseInsensitive: boolean,
): boolean {
  if (typeof value !== "string") return false;
  const escaped = pattern
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/%/g, ".*")
    .replace(/_/g, ".");
  const regex = new RegExp(`^${escaped}$`, caseInsensitive ? "i" : "");
  return regex.test(value);
}

class MockQueryBuilder implements PromiseLike<{
  data: unknown;
  error: null;
  count?: number | null;
}> {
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

  upsert(
    rows: Record<string, unknown> | Record<string, unknown>[],
    options?: { onConflict?: string },
  ): this {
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
    if (column === "groups.status" && this.table === "group_members") {
      this.filters.push((row) =>
        (this.db.tables.groups ?? []).some(
          (g) => g.id === row.group_id && g.status === value,
        ),
      );
      return this;
    }
    this.filters.push((row) => row[column] === value);
    return this;
  }

  neq(column: string, value: unknown): this {
    this.filters.push((row) => row[column] !== value);
    return this;
  }

  gt(column: string, value: unknown): this {
    this.filters.push(
      (row) => (row[column] as number | string) > (value as number | string),
    );
    return this;
  }

  gte(column: string, value: unknown): this {
    this.filters.push(
      (row) => (row[column] as number | string) >= (value as number | string),
    );
    return this;
  }

  lt(column: string, value: unknown): this {
    this.filters.push(
      (row) => (row[column] as number | string) < (value as number | string),
    );
    return this;
  }

  lte(column: string, value: unknown): this {
    this.filters.push(
      (row) => (row[column] as number | string) <= (value as number | string),
    );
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
    this.filters.push((row) =>
      value === null ? row[column] == null : row[column] === value,
    );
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
    const parts = filters
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    this.filters.push((row) =>
      parts.some((part) => {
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
        if (op === "is" && valRaw === "null")
          return val === null || val === undefined;
        return false;
      }),
    );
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

  private execute(): {
    data: unknown;
    error: { message: string; code?: string } | null;
    count?: number | null;
  } {
    if (!this.db.tables[this.table]) {
      this.db.tables[this.table] = [];
    }
    const table = this.db.tables[this.table];
    const nowIso = new Date().toISOString();

    if (this.op === "insert") {
      const incoming = (this.payload as Record<string, unknown>[]).map((r) => ({
        id: r.id ?? randomUUID(),
        created_at: r.created_at ?? nowIso,
        updated_at: r.updated_at ?? nowIso,
        ...r,
      }));
      table.push(...incoming);
      emitMockTableMutations(this.table, REALTIME_OPERATION.INSERT, incoming);
      return this.formatResult(incoming, incoming.length);
    }

    if (this.op === "upsert") {
      const conflictKeys = this.upsertConflictCol
        .split(",")
        .map((s) => s.trim());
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
      emitMockTableMutations(this.table, REALTIME_OPERATION.UPDATE, incoming);
      return this.formatResult(incoming, incoming.length);
    }

    const matches = (row: Record<string, unknown>): boolean =>
      this.filters.every((fn) => fn(row));

    if (this.op === "update") {
      const patch = this.payload as Record<string, unknown>;
      const updated: Record<string, unknown>[] = [];
      for (let i = 0; i < table.length; i++) {
        if (matches(table[i])) {
          table[i] = { ...table[i], ...patch, updated_at: nowIso };
          updated.push(table[i]);
        }
      }
      emitMockTableMutations(this.table, REALTIME_OPERATION.UPDATE, updated);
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
      emitMockTableMutations(this.table, REALTIME_OPERATION.DELETE, removed);
      if (this.table === "groups" && removed.length > 0) {
        const deletedGroupIds = new Set(
          removed.map((r) => String(r.id ?? "")).filter(Boolean),
        );
        const deletedExpenseIds = new Set<string>();
        for (const childTable of GROUP_CASCADE_TABLES) {
          const childRows = this.db.tables[childTable];
          if (!childRows) continue;
          if (childTable === "expenses") {
            for (const row of childRows) {
              if (deletedGroupIds.has(String(row.group_id ?? "")) && row.id) {
                deletedExpenseIds.add(String(row.id));
              }
            }
          }
          this.db.tables[childTable] = childRows.filter(
            (row) => !deletedGroupIds.has(String(row.group_id ?? "")),
          );
        }
        if (deletedExpenseIds.size > 0) {
          for (const expChildTable of [
            "expense_revisions",
            "expense_adjustments",
          ] as const) {
            const expChildRows = this.db.tables[expChildTable];
            if (!expChildRows) continue;
            this.db.tables[expChildTable] = expChildRows.filter(
              (row) => !deletedExpenseIds.has(String(row.expense_id ?? "")),
            );
          }
        }
      }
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
  ): {
    data: unknown;
    error: { message: string; code?: string } | null;
    count?: number | null;
  } {
    const count = this.countMode ? totalCount : undefined;
    if (this.headOnly) {
      return { data: null, error: null, count };
    }
    if (this.singleMode === "single") {
      if (rows.length === 0) {
        return {
          data: null,
          error: {
            message: "JSON object requested, multiple (or no) rows returned",
            code: "PGRST116",
          },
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

  then<
    TResult1 = { data: unknown; error: null; count?: number | null },
    TResult2 = never,
  >(
    onfulfilled?:
      | ((value: {
          data: unknown;
          error: null;
          count?: number | null;
        }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(
      onfulfilled as never,
      onrejected as never,
    );
  }
}

export function createInMemorySupabaseClient(
  cookieAdapter?: MockCookieAdapter,
  rpcHandler: (
    fnName: string,
    args?: Record<string, unknown>,
    db?: MockDbState,
  ) => Promise<{
    data: unknown;
    error: { message: string; code?: string } | null;
  }> = handleMockRpc,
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
    storage: createInMemoryStorage(),
    rpc(
      fnName: string,
      args?: Record<string, unknown>,
    ): Promise<{
      data: unknown;
      error: { message: string; code?: string } | null;
    }> {
      return rpcHandler(fnName, args, db);
    },
    auth: {
      async getUser(): Promise<{ data: { user: User | null }; error: null }> {
        const user = resolveCurrentUser();
        return { data: { user }, error: null };
      },
      async getSession(): Promise<{
        data: { session: MockSession | null };
        error: null;
      }> {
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
      async signInWithOtp(): Promise<{
        data: { user: null; session: null };
        error: null;
      }> {
        return { data: { user: null, session: null }, error: null };
      },
      async signInWithOAuth(): Promise<{
        data: { provider: string; url: string };
        error: null;
      }> {
        return {
          data: { provider: "google", url: "/api/dev/demo-login" },
          error: null,
        };
      },
      async exchangeCodeForSession(): Promise<{
        data: { user: User; session: null };
        error: null;
      }> {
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
          return {
            data: { users: Array.from(db.authUsers.values()) },
            error: null,
          };
        },
        async getUserById(
          id: string,
        ): Promise<{ data: { user: User | null }; error: null }> {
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
        async deleteUser(
          id: string,
        ): Promise<{ data: { user: null }; error: null }> {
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
