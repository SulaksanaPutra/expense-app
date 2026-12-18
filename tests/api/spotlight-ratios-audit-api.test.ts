import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { computePercentageSplit } from "@/lib/transform/expense-splits";

const getUserMock = vi.fn();

const GRP_APT4B = "11111111-1111-4111-8111-111111111101";
const U_ADMIN = "22222222-2222-4222-8222-222222222201";
const U_MEMBER = "22222222-2222-4222-8222-222222222202";
const U_NEW = "22222222-2222-4222-8222-222222222203";

interface InMemoryUserRow {
  id: string;
  email: string;
  full_name: string;
}

interface InMemoryGroupRow {
  id: string;
  name: string;
  slug: string;
  group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
  category: "HOME" | "TRIP" | "DINING" | "UTILITIES" | "OTHER";
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  base_currency: string;
  split_mode: "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM";
  operational_budget_cents: number | null;
  billing_cycle_anchor_day: number;
  cycle_reset_day: number;
  trip_auto_archive_enabled: boolean;
  trip_auto_archive_days: number;
  residential_lease_prompt_enabled: boolean;
  zero_balance_since: string | null;
  lease_prompt_snoozed_until: string | null;
  archived_at: string | null;
  archived_by: string | null;
  invite_token: string;
  invite_token_version: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface InMemoryMemberRow {
  group_id: string;
  user_id: string;
  role: "ADMIN" | "MEMBER";
  status: "ACTIVE" | "FORMER_MEMBER";
  share_percentage: number;
  share_units: number;
  joined_at: string;
}

interface InMemoryAuditLogRow {
  id: string;
  group_id: string;
  actor_id: string | null;
  event_type: string;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

interface InMemoryDb {
  users: InMemoryUserRow[];
  groups: InMemoryGroupRow[];
  group_members: InMemoryMemberRow[];
  group_audit_logs: InMemoryAuditLogRow[];
}

function createInMemorySupabase(db: InMemoryDb) {
  function filterRows<T extends object>(
    rows: T[],
    filters: Array<{ col: string; val: unknown; op: "eq" | "in" | "neq" }>,
  ): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const value = (row as Record<string, unknown>)[f.col];
        if (f.op === "neq") return value !== f.val;
        if (f.op === "in" && Array.isArray(f.val)) {
          return f.val.includes(value);
        }
        return value === f.val;
      }),
    );
  }

  return wrapSupabaseClient({
    auth: {
      getUser: getUserMock,
    },
    rpc: () => ({
      then: (cb: (v: { data: null; error: null }) => unknown) =>
        Promise.resolve({ data: null, error: null }).then(cb),
    }),
    from: (table: keyof InMemoryDb) => {
      if (table === "users") {
        return {
          select: () => {
            const filters: Array<{
              col: string;
              val: unknown;
              op: "eq" | "in";
            }> = [];
            const execute = async () => ({
              data: filterRows(db.users, filters).map((u) => ({ ...u })),
              error: null,
            });
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val, op: "eq" });
                return builder;
              },
              in: (col: string, val: unknown[]) => {
                filters.push({ col, val, op: "in" });
                return builder;
              },
              maybeSingle: async () => ({
                data: filterRows(db.users, filters)[0] ?? null,
                error: null,
              }),
              single: async () => ({
                data: filterRows(db.users, filters)[0] ?? null,
                error: null,
              }),
              then: (
                onFulfilled: (val: {
                  data: InMemoryUserRow[];
                  error: null;
                }) => unknown,
              ) => execute().then(onFulfilled),
            };
            return builder;
          },
        };
      }

      if (table === "groups") {
        return {
          select: () => {
            const filters: Array<{
              col: string;
              val: unknown;
              op: "eq" | "in" | "neq";
            }> = [];
            const run = async () => ({
              data: filterRows(db.groups, filters).map((g) => ({ ...g })),
              error: null,
            });
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val, op: "eq" });
                return builder;
              },
              neq: (col: string, val: unknown) => {
                filters.push({ col, val, op: "neq" });
                return builder;
              },
              in: (col: string, val: unknown[]) => {
                filters.push({ col, val, op: "in" });
                return builder;
              },
              order: () => builder,
              range: () => builder,
              maybeSingle: async () => {
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              },
              single: async () => {
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              },
              then: (
                cb: (v: { data: InMemoryGroupRow[]; error: null }) => unknown,
              ) => run().then(cb),
            };
            return builder;
          },
          update: (patch: Partial<InMemoryGroupRow>) => {
            const filters: Array<{
              col: string;
              val: unknown;
              op: "eq" | "in";
            }> = [];
            const apply = () => {
              const matched = filterRows(db.groups, filters);
              for (const row of matched) Object.assign(row, patch);
              return matched[0] ?? null;
            };
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val, op: "eq" });
                return builder;
              },
              select: () => ({
                maybeSingle: async () => ({ data: apply(), error: null }),
                single: async () => ({ data: apply(), error: null }),
              }),
              then: (cb: (v: { error: null }) => unknown) => {
                apply();
                return Promise.resolve({ error: null }).then(cb);
              },
            };
            return builder;
          },
        };
      }

      if (table === "group_members") {
        return {
          select: () => {
            const filters: Array<{
              col: string;
              val: unknown;
              op: "eq" | "in";
            }> = [];
            const execute = async () => ({
              data: filterRows(db.group_members, filters).map((r) => ({
                ...r,
              })),
              error: null,
            });
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val, op: "eq" });
                return builder;
              },
              in: (col: string, val: unknown[]) => {
                filters.push({ col, val, op: "in" });
                return builder;
              },
              order: () => builder,
              range: () => builder,
              maybeSingle: async () => {
                const matched =
                  filterRows(db.group_members, filters)[0] ?? null;
                return {
                  data: matched ? { ...matched } : null,
                  error: null,
                };
              },
              single: async () => {
                const matched =
                  filterRows(db.group_members, filters)[0] ?? null;
                return {
                  data: matched ? { ...matched } : null,
                  error: null,
                };
              },
              then: (
                onFulfilled: (val: {
                  data: InMemoryMemberRow[];
                  error: null;
                }) => unknown,
              ) => execute().then(onFulfilled),
            };
            return builder;
          },
          update: (patch: Partial<InMemoryMemberRow>) => {
            const filters: Array<{
              col: string;
              val: unknown;
              op: "eq" | "in";
            }> = [];
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val, op: "eq" });
                return builder;
              },
              then: (onFulfilled: (val: { error: null }) => unknown) => {
                for (const row of filterRows(db.group_members, filters)) {
                  Object.assign(row, patch);
                }
                return Promise.resolve({ error: null }).then(onFulfilled);
              },
            };
            return builder;
          },
        };
      }

      if (table === "group_audit_logs") {
        return {
          select: () => {
            const filters: Array<{
              col: string;
              val: unknown;
              op: "eq" | "in";
            }> = [];
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val, op: "eq" });
                return builder;
              },
              order: () => builder,
              range: () => builder,
              then: (
                cb: (v: {
                  data: InMemoryAuditLogRow[];
                  count: number;
                  error: null;
                }) => unknown,
              ) => {
                const data = filterRows(db.group_audit_logs, filters);
                return Promise.resolve({
                  data,
                  count: data.length,
                  error: null,
                }).then(cb);
              },
            };
            return builder;
          },
          insert: (row: Omit<InMemoryAuditLogRow, "id" | "created_at">) => {
            const created = {
              id: `aud-${db.group_audit_logs.length + 1}`,
              created_at: new Date().toISOString(),
              ...row,
            };
            db.group_audit_logs.push(created);
            return {
              select: () => ({
                single: async () => ({ data: created, error: null }),
              }),
            };
          },
        };
      }

      return {
        select: () => {
          const chain = {
            eq: () => chain,
            in: () => chain,
            is: () => chain,
            order: () => chain,
            range: () => chain,
            limit: () => chain,
            maybeSingle: async () => ({ data: null, error: null }),
            single: async () => ({ data: null, error: null }),
            then: (cb: (v: { data: unknown[]; error: null }) => unknown) =>
              Promise.resolve({ data: [], error: null }).then(cb),
          };
          return chain;
        },
      };
    },
  });
}

let activeDb: InMemoryDb;

vi.mock("@/lib/auth/guards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/guards")>();
  return {
    ...actual,
    hasSupabaseEnv: () => true,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createInMemorySupabase(activeDb),
  createWrappedClient: async () => createInMemorySupabase(activeDb),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Ratios Update, Invite Regeneration & Audit Log APIs", () => {
  beforeEach(() => {
    getUserMock.mockReset();

    activeDb = {
      users: [
        { id: U_ADMIN, email: "alex@example.com", full_name: "Alex Rivera" },
        {
          id: U_MEMBER,
          email: "elena@example.com",
          full_name: "Elena Rostova",
        },
        { id: U_NEW, email: "new@example.com", full_name: "New Member" },
      ],
      groups: [
        {
          id: GRP_APT4B,
          name: "Apt 4B",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          category: "HOME",
          status: "NEEDS_RATIO_UPDATE",
          base_currency: "USD",
          split_mode: "PERCENTAGE",
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
          cycle_reset_day: 1,
          trip_auto_archive_enabled: false,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: true,
          zero_balance_since: null,
          lease_prompt_snoozed_until: null,
          archived_at: null,
          archived_by: null,
          invite_token: "test-invite-token",
          invite_token_version: 1,
          created_by: U_ADMIN,
          created_at: "2026-10-01T00:00:00Z",
          updated_at: "2026-10-01T00:00:00Z",
        },
      ],
      group_members: [
        {
          group_id: GRP_APT4B,
          user_id: U_ADMIN,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 60,
          share_units: 1,
          joined_at: "2026-10-01T00:00:00Z",
        },
        {
          group_id: GRP_APT4B,
          user_id: U_MEMBER,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 40,
          share_units: 1,
          joined_at: "2026-10-02T00:00:00Z",
        },
        {
          group_id: GRP_APT4B,
          user_id: U_NEW,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 0,
          share_units: 1,
          joined_at: "2026-10-03T00:00:00Z",
        },
      ],
      group_audit_logs: [],
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("computes deterministic percentage splits via expensesService", () => {
    const futureSplit = computePercentageSplit({
      amountCents: 10001,
      paidBy: U_ADMIN,
      participants: [
        { userId: U_ADMIN, percentage: 50 },
        { userId: U_MEMBER, percentage: 30 },
        { userId: U_NEW, percentage: 20 },
      ],
    });
    expect(futureSplit).toEqual([
      { user_id: U_ADMIN, share_cents: 5001, percentage: 50 },
      { user_id: U_MEMBER, share_cents: 3000, percentage: 30 },
      { user_id: U_NEW, share_cents: 2000, percentage: 20 },
    ]);
  });

  it("reads audit logs via GET /api/audit-logs", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: U_ADMIN, email: "alex@example.com" } },
      error: null,
    });

    activeDb.group_audit_logs.push({
      id: "aud-seed-1",
      group_id: GRP_APT4B,
      actor_id: U_ADMIN,
      event_type: "NEEDS_RATIO_UPDATE_CLEARED",
      summary: "Updated custom ratios",
      metadata: {},
      created_at: "2026-11-26T12:00:00.000Z",
    });

    getUserMock.mockResolvedValue({
      data: { user: { id: U_MEMBER, email: "elena@example.com" } },
      error: null,
    });
    const memberAuditRes = await app.request(
      `http://localhost:3000/api/audit-logs?groupId=${GRP_APT4B}`,
    );
    expect(memberAuditRes.status).toBe(200);
    const auditPayload = (await memberAuditRes.json()) as {
      data: Array<{ eventType: string }>;
    };
    expect(auditPayload.data.map((e) => e.eventType)).toContain(
      "NEEDS_RATIO_UPDATE_CLEARED",
    );
  });
});
