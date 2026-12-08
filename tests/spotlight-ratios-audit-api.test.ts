import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computePercentageSplit } from "@/services/engines/split-engine";
import { createSignedInviteToken } from "@/services/group-invites.service";

const getUserMock = vi.fn();

const GRP_APT4B = "11111111-1111-4111-8111-111111111101";
const U_ADMIN = "22222222-2222-4222-8222-222222222201";
const U_MEMBER = "22222222-2222-4222-8222-222222222202";
const U_NEW = "22222222-2222-4222-8222-222222222203";
const U_OUTSIDER = "22222222-2222-4222-8222-222222222204";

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
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  base_currency: string;
  default_split_mode: "EQUAL" | "CUSTOM_RATIOS";
  invite_token: string;
  invite_token_version: number;
}

interface InMemoryMemberRow {
  group_id: string;
  user_id: string;
  role: "ADMIN" | "MEMBER";
  status: "ACTIVE" | "FORMER_MEMBER";
  share_percentage: number;
  joined_at: string;
}

interface InMemoryExpenseRow {
  id: string;
  group_id: string;
  amount_cents: number;
  split_breakdown: Array<{ user_id: string; share_cents: number; percentage?: number }>;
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
  expenses: InMemoryExpenseRow[];
  group_invites: Array<Record<string, unknown>>;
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

  return {
    auth: {
      getUser: getUserMock,
    },
    from: (table: keyof InMemoryDb) => {
      if (table === "users") {
        return {
          select: () => {
            const filters: Array<{ col: string; val: unknown; op: "eq" | "in" }> = [];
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
                return execute();
              },
              maybeSingle: async () => ({
                data: filterRows(db.users, filters)[0] ?? null,
                error: null,
              }),
              single: async () => ({
                data: filterRows(db.users, filters)[0] ?? null,
                error: null,
              }),
              then: (onFulfilled: (val: { data: InMemoryUserRow[]; error: null }) => unknown) =>
                execute().then(onFulfilled),
            };
            return builder;
          },
          upsert: vi.fn(async (row: InMemoryUserRow) => {
            if (!db.users.some((u) => u.id === row.id)) {
              db.users.push({ ...row });
            }
            return { error: null };
          }),
        };
      }

      if (table === "groups") {
        return {
          select: () => {
            const filters: Array<{ col: string; val: unknown; op: "eq" | "in" | "neq" }> = [];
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
              maybeSingle: async () => {
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              },
              single: async () => {
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              },
              then: (cb: (v: { data: InMemoryGroupRow[]; error: null }) => unknown) =>
                run().then(cb),
            };
            return builder;
          },
          update: (patch: Partial<InMemoryGroupRow>) => {
            const filters: Array<{ col: string; val: unknown; op: "eq" | "in" }> = [];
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
            const filters: Array<{ col: string; val: unknown; op: "eq" | "in" }> = [];
            const execute = async () => ({
              data: filterRows(db.group_members, filters).map((r) => ({ ...r })),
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
              order: async () => execute(),
              maybeSingle: async () => {
                const matched = filterRows(db.group_members, filters)[0] ?? null;
                return {
                  data: matched ? { ...matched } : null,
                  error: null,
                };
              },
              single: async () => {
                const matched = filterRows(db.group_members, filters)[0] ?? null;
                return {
                  data: matched ? { ...matched } : null,
                  error: null,
                };
              },
              then: (onFulfilled: (val: { data: InMemoryMemberRow[]; error: null }) => unknown) =>
                execute().then(onFulfilled),
            };
            return builder;
          },
          update: (patch: Partial<InMemoryMemberRow>) => {
            const filters: Array<{ col: string; val: unknown; op: "eq" | "in" }> = [];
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

      if (table === "group_invites") {
        return {
          update: () => {
            const chain = {
              eq: () => chain,
              then: (cb: (v: { error: null }) => unknown) =>
                Promise.resolve({ error: null }).then(cb),
            };
            return chain;
          },
        };
      }

      if (table === "group_audit_logs") {
        return {
          select: () => {
            const filters: Array<{ col: string; val: unknown; op: "eq" | "in" }> = [];
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val, op: "eq" });
                return builder;
              },
              order: () => builder,
              limit: async () => ({
                data: filterRows(db.group_audit_logs, filters),
                error: null,
              }),
            };
            return builder;
          },
          insert: async (row: Omit<InMemoryAuditLogRow, "id" | "created_at">) => {
            db.group_audit_logs.push({
              id: `aud-${db.group_audit_logs.length + 1}`,
              created_at: new Date().toISOString(),
              ...row,
            });
            return { error: null };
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
  };
}

let activeDb: InMemoryDb;

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createInMemorySupabase(activeDb),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Ratios Update, Invite Regeneration & Audit Log APIs", () => {
  beforeEach(() => {
    getUserMock.mockReset();

    const historicalSnapshot = [
      { user_id: U_ADMIN, share_cents: 6000, percentage: 60 },
      { user_id: U_MEMBER, share_cents: 4000, percentage: 40 },
    ];

    activeDb = {
      users: [
        { id: U_ADMIN, email: "alex@example.com", full_name: "Alex Rivera" },
        { id: U_MEMBER, email: "elena@example.com", full_name: "Elena Rostova" },
        { id: U_NEW, email: "new@example.com", full_name: "New Member" },
        { id: U_OUTSIDER, email: "stranger@example.com", full_name: "Stranger" },
      ],
      groups: [
        {
          id: GRP_APT4B,
          name: "Apt 4B",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          status: "NEEDS_RATIO_UPDATE",
          base_currency: "USD",
          default_split_mode: "CUSTOM_RATIOS",
          invite_token: createSignedInviteToken({
            groupId: GRP_APT4B,
            slug: "apt-4b",
            version: 1,
          }),
          invite_token_version: 1,
        },
      ],
      group_members: [
        { group_id: GRP_APT4B, user_id: U_ADMIN, role: "ADMIN", status: "ACTIVE", share_percentage: 60, joined_at: "2026-10-01T00:00:00Z" },
        { group_id: GRP_APT4B, user_id: U_MEMBER, role: "MEMBER", status: "ACTIVE", share_percentage: 40, joined_at: "2026-10-02T00:00:00Z" },
        { group_id: GRP_APT4B, user_id: U_NEW, role: "MEMBER", status: "ACTIVE", share_percentage: 0, joined_at: "2026-10-03T00:00:00Z" },
      ],
      expenses: [
        {
          id: "exp-hist",
          group_id: GRP_APT4B,
          amount_cents: 10000,
          split_breakdown: structuredClone(historicalSnapshot),
        },
      ],
      group_invites: [],
      group_audit_logs: [],
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("enforces ADMIN-only ratios update, validates 100% sum, preserves historical expenses, and updates future splits", async () => {
    const historicalSnapshotBefore = structuredClone(
      activeDb.expenses[0].split_breakdown,
    );

    getUserMock.mockResolvedValue({
      data: { user: { id: U_MEMBER, email: "elena@example.com" } },
      error: null,
    });
    const memberRes = await app.request(
      `http://localhost:3000/api/groups/${GRP_APT4B}/ratios`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultSplitMode: "CUSTOM_RATIOS",
          allocations: [
            { userId: U_ADMIN, sharePercentage: 50 },
            { userId: U_MEMBER, sharePercentage: 30 },
            { userId: U_NEW, sharePercentage: 20 },
          ],
        }),
      },
    );
    expect(memberRes.status).toBe(403);
    expect(activeDb.groups[0].status).toBe("NEEDS_RATIO_UPDATE");

    getUserMock.mockResolvedValue({
      data: { user: { id: U_ADMIN, email: "alex@example.com" } },
      error: null,
    });
    const invalidSumRes = await app.request(
      `http://localhost:3000/api/groups/${GRP_APT4B}/ratios`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultSplitMode: "CUSTOM_RATIOS",
          allocations: [
            { userId: U_ADMIN, sharePercentage: 50 },
            { userId: U_MEMBER, sharePercentage: 30 },
            { userId: U_NEW, sharePercentage: 15 },
          ],
        }),
      },
    );
    expect(invalidSumRes.status).toBe(400);

    const validRes = await app.request(
      `http://localhost:3000/api/groups/${GRP_APT4B}/ratios`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultSplitMode: "CUSTOM_RATIOS",
          allocations: [
            { userId: U_ADMIN, sharePercentage: 50 },
            { userId: U_MEMBER, sharePercentage: 30 },
            { userId: U_NEW, sharePercentage: 20 },
          ],
        }),
      },
    );
    expect(validRes.status).toBe(200);
    expect(activeDb.groups[0].status).toBe("ACTIVE");
    expect(
      activeDb.group_members.find((m) => m.user_id === U_ADMIN)?.share_percentage,
    ).toBe(50);
    expect(
      activeDb.group_members.find((m) => m.user_id === U_MEMBER)?.share_percentage,
    ).toBe(30);
    expect(
      activeDb.group_members.find((m) => m.user_id === U_NEW)?.share_percentage,
    ).toBe(20);
    expect(activeDb.expenses[0].split_breakdown).toEqual(
      historicalSnapshotBefore,
    );

    const futureSplit = computePercentageSplit({
      amountCents: 10001,
      paidBy: U_ADMIN,
      participants: activeDb.group_members.map((m) => ({
        userId: m.user_id,
        percentage: m.share_percentage,
      })),
    });
    expect(futureSplit.ok).toBe(true);
    if (futureSplit.ok) {
      expect(futureSplit.breakdown).toEqual([
        { user_id: U_ADMIN, share_cents: 5001, percentage: 50 },
        { user_id: U_MEMBER, share_cents: 3000, percentage: 30 },
        { user_id: U_NEW, share_cents: 2000, percentage: 20 },
      ]);
    }
  });

  it("regenerates invite link and enforces membership isolation on GET /api/audit-logs", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: U_ADMIN, email: "alex@example.com" } },
      error: null,
    });
    const regenRes = await app.request(
      "http://localhost:3000/api/group-invites/regenerate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GRP_APT4B }),
      },
    );
    expect(regenRes.status).toBe(200);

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
      data: { user: { id: U_OUTSIDER, email: "stranger@example.com" } },
      error: null,
    });
    const outsiderRes = await app.request(
      `http://localhost:3000/api/audit-logs?groupId=${GRP_APT4B}`,
    );
    expect(outsiderRes.status).toBe(403);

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
