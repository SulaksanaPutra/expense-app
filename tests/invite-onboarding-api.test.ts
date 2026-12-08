import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSignedInviteToken,
  INVITE_TOKEN_TTL_MS,
  verifySignedInviteToken,
} from "@/services/group-invites.service";

const getUserMock = vi.fn();

const GRP_REV = "11111111-1111-4111-8111-111111111101";
const GRP_CUSTOM = "11111111-1111-4111-8111-111111111102";

const U1 = "22222222-2222-4222-8222-222222222201";
const U2 = "22222222-2222-4222-8222-222222222202";
const U3 = "22222222-2222-4222-8222-222222222203";
const U4 = "22222222-2222-4222-8222-222222222204";
const U5 = "22222222-2222-4222-8222-222222222205";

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
  split_breakdown: Array<{ user_id: string; share_cents: number }>;
}

interface InMemoryDb {
  users: Array<{ id: string; email: string; full_name: string }>;
  groups: InMemoryGroupRow[];
  group_members: InMemoryMemberRow[];
  expenses: InMemoryExpenseRow[];
  group_invites: Array<Record<string, unknown>>;
  group_audit_logs: Array<Record<string, unknown>>;
}

function createInMemorySupabase(db: InMemoryDb) {
  function filterRows<T extends object>(
    rows: T[],
    filters: Array<{ col: string; val: unknown; op?: "eq" | "in" | "neq" }>,
  ): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const value = (row as Record<string, unknown>)[f.col];
        if (f.op === "neq") return value !== f.val;
        if (f.op === "in" && Array.isArray(f.val)) return f.val.includes(value);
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
            const filters: Array<{ col: string; val: unknown }> = [];
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val });
                return builder;
              },
              in: async (_col: string, ids: string[]) => ({
                data: db.users.filter((u) => ids.includes(u.id)),
                error: null,
              }),
              maybeSingle: async () => ({
                data: filterRows(db.users, filters)[0] ?? null,
                error: null,
              }),
              single: async () => ({
                data: filterRows(db.users, filters)[0] ?? null,
                error: null,
              }),
            };
            return builder;
          },
          upsert: vi.fn(
            async (row: { id: string; email: string; full_name: string }) => {
              if (!db.users.some((u) => u.id === row.id)) {
                db.users.push({ ...row });
              }
              return { error: null };
            },
          ),
        };
      }

      if (table === "groups") {
        return {
          select: () => {
            const filters: Array<{ col: string; val: unknown; op?: "eq" | "in" | "neq" }> = [];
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
            const filters: Array<{ col: string; val: unknown }> = [];
            const apply = () => {
              const matched = filterRows(db.groups, filters);
              for (const g of matched) Object.assign(g, patch);
              return matched[0] ?? null;
            };
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val });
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
            const filters: Array<{ col: string; val: unknown; op?: "eq" | "in" }> = [];
            const run = async () => ({
              data: filterRows(db.group_members, filters).map((m) => ({ ...m })),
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
              order: async () => run(),
              maybeSingle: async () => {
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              },
              single: async () => {
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              },
              then: (cb: (v: { data: InMemoryMemberRow[]; error: null }) => unknown) =>
                run().then(cb),
            };
            return builder;
          },
          insert: vi.fn(async (row: InMemoryMemberRow) => {
            db.group_members.push({ ...row });
            return { error: null };
          }),
          update: (patch: Partial<InMemoryMemberRow>) => {
            const filters: Array<{ col: string; val: unknown }> = [];
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val });
                return builder;
              },
              then: (cb: (v: { error: null }) => unknown) => {
                for (const m of filterRows(db.group_members, filters)) {
                  Object.assign(m, patch);
                }
                return Promise.resolve({ error: null }).then(cb);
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
          insert: (row: Record<string, unknown>) => {
            db.group_invites.push(row);
            return {
              select: () => ({
                maybeSingle: async () => ({ data: row, error: null }),
                single: async () => ({ data: row, error: null }),
              }),
              then: (cb: (v: { error: null }) => unknown) =>
                Promise.resolve({ error: null }).then(cb),
            };
          },
        };
      }

      if (table === "group_audit_logs") {
        return {
          insert: async (row: Record<string, unknown>) => {
            db.group_audit_logs.push(row);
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

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: () => null,
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Signed Invite Links, Join Onboarding & Custom Ratios", () => {
  beforeEach(() => {
    getUserMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("signs and verifies invite tokens with HMAC-SHA256 and detects tampering", () => {
    const token = createSignedInviteToken({
      groupId: GRP_REV,
      slug: "tahoe-rev",
      version: 1,
      expiresInMs: INVITE_TOKEN_TTL_MS,
      secret: "unit-secret",
    });

    const ok = verifySignedInviteToken({
      token,
      expectedSlug: "tahoe-rev",
      currentVersion: 1,
      maxAgeMs: INVITE_TOKEN_TTL_MS,
      secret: "unit-secret",
    });
    expect(ok.ok).toBe(true);

    const tampered = verifySignedInviteToken({
      token: `${token}x`,
      expectedSlug: "tahoe-rev",
      currentVersion: 1,
      maxAgeMs: INVITE_TOKEN_TTL_MS,
      secret: "unit-secret",
    });
    expect(tampered.ok).toBe(false);
  });

  it("enforces ADMIN-only ratios updates and preserves historical expenses", async () => {
    const historicalBreakdown = [
      { user_id: U1, share_cents: 4000 },
      { user_id: U2, share_cents: 3000 },
      { user_id: U3, share_cents: 2000 },
      { user_id: U4, share_cents: 1000 },
    ];

    activeDb = {
      users: [
        { id: U1, email: "u1@example.com", full_name: "U1" },
        { id: U2, email: "u2@example.com", full_name: "U2" },
        { id: U3, email: "u3@example.com", full_name: "U3" },
        { id: U4, email: "u4@example.com", full_name: "U4" },
        { id: U5, email: "samira@example.com", full_name: "Samira Patel" },
      ],
      groups: [
        {
          id: GRP_CUSTOM,
          name: "Apt 4B Custom",
          slug: "apt-4b-custom",
          group_type: "RESIDENTIAL",
          status: "NEEDS_RATIO_UPDATE",
          base_currency: "USD",
          default_split_mode: "CUSTOM_RATIOS",
          invite_token: "tok",
          invite_token_version: 1,
        },
      ],
      group_members: [
        { group_id: GRP_CUSTOM, user_id: U1, role: "ADMIN", status: "ACTIVE", share_percentage: 40, joined_at: "2026-10-01T00:00:00.000Z" },
        { group_id: GRP_CUSTOM, user_id: U2, role: "MEMBER", status: "ACTIVE", share_percentage: 30, joined_at: "2026-10-02T00:00:00.000Z" },
        { group_id: GRP_CUSTOM, user_id: U3, role: "MEMBER", status: "ACTIVE", share_percentage: 20, joined_at: "2026-10-03T00:00:00.000Z" },
        { group_id: GRP_CUSTOM, user_id: U4, role: "MEMBER", status: "ACTIVE", share_percentage: 10, joined_at: "2026-10-04T00:00:00.000Z" },
        { group_id: GRP_CUSTOM, user_id: U5, role: "MEMBER", status: "ACTIVE", share_percentage: 0, joined_at: "2026-10-05T00:00:00.000Z" },
      ],
      expenses: [
        {
          id: "exp-hist-custom",
          group_id: GRP_CUSTOM,
          amount_cents: 10000,
          split_breakdown: structuredClone(historicalBreakdown),
        },
      ],
      group_invites: [],
      group_audit_logs: [],
    };

    getUserMock.mockResolvedValue({
      data: { user: { id: U2, email: "u2@example.com" } },
      error: null,
    });
    const nonAdminRes = await app.request(
      `http://localhost:3000/api/groups/${GRP_CUSTOM}/ratios`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultSplitMode: "CUSTOM_RATIOS",
          allocations: [
            { userId: U1, sharePercentage: 35 },
            { userId: U2, sharePercentage: 25 },
            { userId: U3, sharePercentage: 15 },
            { userId: U4, sharePercentage: 10 },
            { userId: U5, sharePercentage: 15 },
          ],
        }),
      },
    );
    expect(nonAdminRes.status).toBe(403);
    expect(activeDb.groups[0].status).toBe("NEEDS_RATIO_UPDATE");

    getUserMock.mockResolvedValue({
      data: { user: { id: U1, email: "u1@example.com" } },
      error: null,
    });
    const invalidSumRes = await app.request(
      `http://localhost:3000/api/groups/${GRP_CUSTOM}/ratios`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultSplitMode: "CUSTOM_RATIOS",
          allocations: [
            { userId: U1, sharePercentage: 35 },
            { userId: U2, sharePercentage: 25 },
            { userId: U3, sharePercentage: 15 },
            { userId: U4, sharePercentage: 10 },
            { userId: U5, sharePercentage: 10 },
          ],
        }),
      },
    );
    expect(invalidSumRes.status).toBe(400);

    const validSaveRes = await app.request(
      `http://localhost:3000/api/groups/${GRP_CUSTOM}/ratios`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultSplitMode: "CUSTOM_RATIOS",
          allocations: [
            { userId: U1, sharePercentage: 35 },
            { userId: U2, sharePercentage: 25 },
            { userId: U3, sharePercentage: 15 },
            { userId: U4, sharePercentage: 10 },
            { userId: U5, sharePercentage: 15 },
          ],
        }),
      },
    );
    expect(validSaveRes.status).toBe(200);
    expect(activeDb.groups[0].status).toBe("ACTIVE");
    expect(
      activeDb.group_members.find((m) => m.user_id === U5)?.share_percentage,
    ).toBe(15);
    expect(activeDb.expenses[0].split_breakdown).toEqual(historicalBreakdown);
  });

  it("rejects non-admin invite regeneration with 403 and invalidates prior tokens when ADMIN regenerates", async () => {
    const initialToken = createSignedInviteToken({
      groupId: GRP_REV,
      slug: "tahoe-rev",
      version: 1,
    });

    activeDb = {
      users: [
        { id: U1, email: "u1@example.com", full_name: "Alex" },
        { id: U2, email: "u2@example.com", full_name: "Elena" },
      ],
      groups: [
        {
          id: GRP_REV,
          name: "Tahoe Cabin",
          slug: "tahoe-rev",
          group_type: "TRIP",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          invite_token: initialToken,
          invite_token_version: 1,
        },
      ],
      group_members: [
        { group_id: GRP_REV, user_id: U1, role: "ADMIN", status: "ACTIVE", share_percentage: 50, joined_at: "2026-10-01T00:00:00.000Z" },
        { group_id: GRP_REV, user_id: U2, role: "MEMBER", status: "ACTIVE", share_percentage: 50, joined_at: "2026-10-02T00:00:00.000Z" },
      ],
      expenses: [],
      group_invites: [],
      group_audit_logs: [],
    };

    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    const unauthRes = await app.request(
      "http://localhost:3000/api/group-invites/regenerate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GRP_REV }),
      },
    );
    expect(unauthRes.status).toBe(401);

    getUserMock.mockResolvedValue({
      data: { user: { id: U2, email: "u2@example.com" } },
      error: null,
    });
    const memberRes = await app.request(
      "http://localhost:3000/api/group-invites/regenerate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GRP_REV }),
      },
    );
    expect(memberRes.status).toBe(403);

    getUserMock.mockResolvedValue({
      data: { user: { id: U1, email: "u1@example.com" } },
      error: null,
    });
    const adminRes = await app.request(
      "http://localhost:3000/api/group-invites/regenerate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GRP_REV }),
      },
    );
    expect(adminRes.status).toBe(200);
    const regenPayload = (await adminRes.json()) as {
      data: { inviteToken: string; inviteTokenVersion: number };
    };
    expect(regenPayload.data.inviteTokenVersion).toBe(2);
    expect(regenPayload.data.inviteToken).not.toBe(initialToken);
  });
});
