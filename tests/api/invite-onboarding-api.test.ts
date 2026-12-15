import { createSignedInviteToken } from "@/lib/security/invite-token";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
            const run = async () => {
              const rows = filterRows(db.group_members, filters).map((m) => ({ ...m }));
              return {
                data: rows,
                error: null,
                count: rows.length,
              };
            };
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
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              },
              single: async () => {
                const { data } = await run();
                if (!data[0]) {
                  return { data: null, error: { code: "PGRST116", message: "No rows" } };
                }
                return { data: data[0], error: null };
              },
              then: (
                cb: (v: { data: InMemoryMemberRow[]; error: null; count: number }) => unknown,
              ) => run().then(cb),
            };
            return builder;
          },
          insert: (row: InMemoryMemberRow) => {
            db.group_members.push({ ...row });
            return {
              select: () => ({
                single: async () => ({ data: row, error: null }),
              }),
              then: (cb: (v: { data: InMemoryMemberRow; error: null }) => unknown) =>
                Promise.resolve({ data: row, error: null }).then(cb),
            };
          },
          update: (patch: Partial<InMemoryMemberRow>) => {
            const filters: Array<{ col: string; val: unknown }> = [];
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val });
                return builder;
              },
              select: () => ({
                single: async () => {
                  const matched = filterRows(db.group_members, filters);
                  for (const m of matched) Object.assign(m, patch);
                  return { data: matched[0] ?? null, error: null };
                },
              }),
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
          select: () => {
            const filters: Array<{ col: string; val: unknown; op?: "eq" | "in" }> = [];
            const run = async () => ({
              data: filterRows(db.group_invites, filters),
              error: null,
            });
            const builder = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val, op: "eq" });
                return builder;
              },
              maybeSingle: async () => {
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              },
              single: async () => {
                const { data } = await run();
                if (!data[0]) {
                  return { data: null, error: { code: "PGRST116", message: "No rows" } };
                }
                return { data: data[0], error: null };
              },
              then: (cb: (v: { data: Array<Record<string, unknown>>; error: null }) => unknown) =>
                run().then(cb),
            };
            return builder;
          },
          update: (patch: Record<string, unknown>) => {
            const filters: Array<{ col: string; val: unknown }> = [];
            const apply = () => {
              const matched = filterRows(db.group_invites, filters);
              for (const inv of matched) Object.assign(inv, patch);
              return matched[0] ?? null;
            };
            const chain = {
              eq: (col: string, val: unknown) => {
                filters.push({ col, val });
                return chain;
              },
              select: () => ({
                single: async () => ({ data: apply(), error: null }),
              }),
              then: (cb: (v: { error: null }) => unknown) => {
                apply();
                return Promise.resolve({ error: null }).then(cb);
              },
            };
            return chain;
          },
          insert: (row: Record<string, unknown>) => {
            const created = {
              id: `inv-${db.group_invites.length + 1}`,
              created_at: new Date().toISOString(),
              ...row,
            };
            db.group_invites.push(created);
            return {
              select: () => ({
                maybeSingle: async () => ({ data: created, error: null }),
                single: async () => ({ data: created, error: null }),
              }),
              then: (cb: (v: { error: null }) => unknown) =>
                Promise.resolve({ error: null }).then(cb),
            };
          },
        };
      }

      if (table === "group_audit_logs") {
        return {
          insert: (row: Record<string, unknown>) => {
            db.group_audit_logs.push(row);
            return {
              select: () => ({
                single: async () => ({ data: row, error: null }),
              }),
              then: (cb: (v: { error: null }) => unknown) =>
                Promise.resolve({ error: null }).then(cb),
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
    rpc: async (
      fnName: string,
      args?: { p_group_id?: string; p_user_id?: string; p_invite_id?: string | null },
    ) => {
      if (fnName === "accept_group_invite_atomic" && args?.p_group_id && args?.p_user_id) {
        let member = db.group_members.find(
          (m) => m.group_id === args.p_group_id && m.user_id === args.p_user_id,
        );
        if (!member) {
          const createdMember: InMemoryMemberRow = {
            group_id: args.p_group_id,
            user_id: args.p_user_id,
            role: "MEMBER",
            status: "ACTIVE",
            share_percentage: 0,
            share_units: 1,
            joined_at: "2026-01-01T00:00:00.000Z",
          };
          db.group_members.push(createdMember);
          member = createdMember;
        }
        if (args.p_invite_id) {
          const inv = db.group_invites.find((i) => i.id === args.p_invite_id);
          if (inv) {
            inv.status = "ACCEPTED";
            inv.accepted_by = args.p_user_id;
          }
        }
        return { data: { ...member }, error: null };
      }
      return { data: null, error: { code: "PGRST202", message: `Unknown rpc ${fnName}` } };
    },
  };
}

let activeDb: InMemoryDb;

vi.mock("@/lib/auth/guards", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/auth/guards")>(
      "@/lib/auth/guards",
    );
  return {
    ...actual,
    hasSupabaseEnv: () => true,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createInMemorySupabase(activeDb),
  createWrappedClient: async () => wrapSupabaseClient(createInMemorySupabase(activeDb) as never),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: () => null,
  createWrappedAdminClient: () => null,
}));

import { app } from "@/app/api/[[...route]]/route";
import { groupInvitesController } from "@/controllers/group-invites.controller";

describe("Signed Invite Links, Join Onboarding & Custom Ratios (API Routes)", () => {
  const TS = "2026-10-01T00:00:00.000Z";

  function makeGroup(overrides: Partial<InMemoryGroupRow> = {}): InMemoryGroupRow {
    return {
      id: GRP_REV,
      name: "Tahoe Cabin",
      slug: "tahoe-rev",
      group_type: "TRIP",
      category: "TRIP",
      status: "ACTIVE",
      base_currency: "USD",
      split_mode: "EQUAL",
      operational_budget_cents: null,
      billing_cycle_anchor_day: 1,
      cycle_reset_day: 1,
      trip_auto_archive_enabled: false,
      trip_auto_archive_days: 14,
      residential_lease_prompt_enabled: false,
      zero_balance_since: null,
      lease_prompt_snoozed_until: null,
      archived_at: null,
      archived_by: null,
      invite_token: "initial-tok",
      invite_token_version: 1,
      created_by: U1,
      created_at: TS,
      updated_at: TS,
      ...overrides,
    };
  }

  beforeEach(() => {
    getUserMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("enforces ADMIN-only group updates via PATCH /api/groups/:groupId and preserves historical expenses", async () => {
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
        makeGroup({
          id: GRP_CUSTOM,
          name: "Apt 4B Custom",
          slug: "apt-4b-custom",
          group_type: "RESIDENTIAL",
          category: "HOME",
          status: "NEEDS_RATIO_UPDATE",
          split_mode: "PERCENTAGE",
          residential_lease_prompt_enabled: true,
          invite_token: "tok",
        }),
      ],
      group_members: [
        { group_id: GRP_CUSTOM, user_id: U1, role: "ADMIN", status: "ACTIVE", share_percentage: 40, share_units: 1, joined_at: TS },
        { group_id: GRP_CUSTOM, user_id: U2, role: "MEMBER", status: "ACTIVE", share_percentage: 30, share_units: 1, joined_at: TS },
        { group_id: GRP_CUSTOM, user_id: U3, role: "MEMBER", status: "ACTIVE", share_percentage: 20, share_units: 1, joined_at: TS },
        { group_id: GRP_CUSTOM, user_id: U4, role: "MEMBER", status: "ACTIVE", share_percentage: 10, share_units: 1, joined_at: TS },
        { group_id: GRP_CUSTOM, user_id: U5, role: "MEMBER", status: "ACTIVE", share_percentage: 0, share_units: 1, joined_at: TS },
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
      `http://localhost:3000/api/groups/${GRP_CUSTOM}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Unauthorized Rename",
        }),
      },
    );
    expect(nonAdminRes.status).toBe(403);
    expect(activeDb.groups[0].status).toBe("NEEDS_RATIO_UPDATE");

    getUserMock.mockResolvedValue({
      data: { user: { id: U1, email: "u1@example.com" } },
      error: null,
    });
    const adminRes = await app.request(
      `http://localhost:3000/api/groups/${GRP_CUSTOM}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Apt 4B Updated",
          splitMode: "PERCENTAGE",
        }),
      },
    );
    expect(adminRes.status).toBe(200);
    expect(activeDb.expenses[0].split_breakdown).toEqual(historicalBreakdown);
  });

  it("creates signed invite via POST /api/group-invites and accepts via POST /api/group-invites/accept", async () => {
    activeDb = {
      users: [
        { id: U1, email: "u1@example.com", full_name: "Alex" },
        { id: U2, email: "u2@example.com", full_name: "Elena" },
      ],
      groups: [makeGroup()],
      group_members: [
        { group_id: GRP_REV, user_id: U1, role: "ADMIN", status: "ACTIVE", share_percentage: 100, share_units: 1, joined_at: TS },
      ],
      expenses: [],
      group_invites: [],
      group_audit_logs: [],
    };

    getUserMock.mockResolvedValue({
      data: { user: { id: U1, email: "u1@example.com" } },
      error: null,
    });
    const createRes = await app.request(
      "http://localhost:3000/api/group-invites",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GRP_REV, email: "u2@example.com" }),
      },
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      data: { id: string; invitePath: string };
    };
    const token = new URL(createdJson.data.invitePath, "http://localhost").searchParams.get("token")!;

    getUserMock.mockResolvedValue({
      data: { user: { id: U2, email: "u2@example.com" } },
      error: null,
    });
    const acceptRes = await app.request(
      "http://localhost:3000/api/group-invites/accept",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "tahoe-rev", token }),
      },
    );
    expect(acceptRes.status).toBe(200);
    const acceptJson = (await acceptRes.json()) as {
      data: { groupId: string; slug: string };
    };
    expect(acceptJson.data.groupId).toBe(GRP_REV);
    expect(acceptJson.data.slug).toBe("tahoe-rev");
  });

  describe("groupInvitesController.preview boundary cases", () => {
    it("returns invalid preview statuses for missing group, archived group, invalid/expired/revoked tokens, and non-pending invites", async () => {
      activeDb = {
        users: [{ id: U2, email: "u2@example.com", full_name: "Elena" }],
        groups: [
          makeGroup({ id: GRP_REV, slug: "tahoe-rev", invite_token_version: 2 }),
          makeGroup({ id: GRP_CUSTOM, slug: "archived-trip", status: "ARCHIVED" }),
        ],
        group_members: [
          { group_id: GRP_REV, user_id: U1, role: "ADMIN", status: "ACTIVE", share_percentage: 100, share_units: 1, joined_at: TS },
        ],
        expenses: [],
        group_invites: [],
        group_audit_logs: [],
      };

      getUserMock.mockResolvedValue({ data: { user: null }, error: null });

      const notFound = await groupInvitesController.preview({
        slug: "unknown-slug",
        token: "anything",
      });
      expect(notFound.data).toMatchObject({
        status: "invalid",
        code: "GROUP_NOT_FOUND",
        slug: "unknown-slug",
        isAuthenticated: false,
        userEmail: null,
      });

      const archived = await groupInvitesController.preview({
        slug: "archived-trip",
        token: "anything",
      });
      expect(archived.data).toMatchObject({
        status: "invalid",
        code: "GROUP_ARCHIVED",
        slug: "archived-trip",
      });

      const missingToken = await groupInvitesController.preview({
        slug: "tahoe-rev",
      });
      expect(missingToken.data).toMatchObject({
        status: "invalid",
        code: "MISSING_TOKEN",
      });

      const tampered = await groupInvitesController.preview({
        slug: "tahoe-rev",
        token: "not-a-valid.signature",
      });
      expect(tampered.data).toMatchObject({
        status: "invalid",
        code: "INVALID_SIGNATURE",
      });

      const expiredToken = createSignedInviteToken({
        groupId: GRP_REV,
        slug: "tahoe-rev",
        version: 2,
        issuedAtMs: Date.now() - 20 * 24 * 60 * 60 * 1000,
        expiresInMs: 1000,
      });
      const expired = await groupInvitesController.preview({
        slug: "tahoe-rev",
        token: expiredToken,
      });
      expect(expired.data).toMatchObject({
        status: "invalid",
        code: "EXPIRED",
      });

      const staleVersionToken = createSignedInviteToken({
        groupId: GRP_REV,
        slug: "tahoe-rev",
        version: 1,
      });
      const revokedVersion = await groupInvitesController.preview({
        slug: "tahoe-rev",
        token: staleVersionToken,
      });
      expect(revokedVersion.data).toMatchObject({
        status: "invalid",
        code: "REVOKED",
      });

      const validToken = createSignedInviteToken({
        groupId: GRP_REV,
        slug: "tahoe-rev",
        version: 2,
      });
      activeDb.group_invites.push({
        id: "inv-revoked",
        group_id: GRP_REV,
        invited_email: "u2@example.com",
        invited_by: U1,
        token: validToken,
        status: "REVOKED",
        expires_at: TS,
        created_at: TS,
      });

      getUserMock.mockResolvedValue({
        data: { user: { id: U2, email: "u2@example.com" } },
        error: null,
      });
      const nonPending = await groupInvitesController.preview({
        slug: "tahoe-rev",
        token: validToken,
      });
      expect(nonPending.data).toMatchObject({
        status: "invalid",
        code: "INVITE_NOT_PENDING",
        isAuthenticated: true,
        userEmail: "u2@example.com",
      });
    });

    it("computes projectedSharePercentage across EQUAL, SHARES, PERCENTAGE, FORMER_MEMBER, and alreadyMember cases", async () => {
      activeDb = {
        users: [
          { id: U1, email: "u1@example.com", full_name: "Alex" },
          { id: U2, email: "u2@example.com", full_name: "Elena" },
        ],
        groups: [
          makeGroup({ id: GRP_REV, slug: "equal-group", split_mode: "EQUAL" }),
          makeGroup({ id: GRP_CUSTOM, slug: "shares-group", split_mode: "SHARES" }),
        ],
        group_members: [
          { group_id: GRP_REV, user_id: U1, role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1, joined_at: TS },
          { group_id: GRP_REV, user_id: U3, role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1, joined_at: TS },
          { group_id: GRP_REV, user_id: U2, role: "MEMBER", status: "FORMER_MEMBER", share_percentage: 0, share_units: 1, joined_at: TS },
          { group_id: GRP_CUSTOM, user_id: U1, role: "ADMIN", status: "ACTIVE", share_percentage: 75, share_units: 3, joined_at: TS },
        ],
        expenses: [],
        group_invites: [],
        group_audit_logs: [],
      };

      const equalToken = createSignedInviteToken({
        groupId: GRP_REV,
        slug: "equal-group",
        version: 1,
      });
      const sharesToken = createSignedInviteToken({
        groupId: GRP_CUSTOM,
        slug: "shares-group",
        version: 1,
      });

      getUserMock.mockResolvedValue({
        data: { user: { id: U2, email: "u2@example.com" } },
        error: null,
      });

      const formerMemberEqualPreview = await groupInvitesController.preview({
        slug: "equal-group",
        token: equalToken,
      });
      expect(formerMemberEqualPreview.data).toMatchObject({
        status: "valid",
        isAuthenticated: true,
        userEmail: "u2@example.com",
        invite: {
          groupId: GRP_REV,
          activeMemberCount: 2,
          alreadyMember: false,
          projectedSharePercentage: 33.33,
        },
      });

      const sharesPreview = await groupInvitesController.preview({
        slug: "shares-group",
        token: sharesToken,
      });
      expect(sharesPreview.data).toMatchObject({
        status: "valid",
        invite: {
          groupId: GRP_CUSTOM,
          activeMemberCount: 1,
          alreadyMember: false,
          projectedSharePercentage: 25,
        },
      });

      getUserMock.mockResolvedValue({
        data: { user: { id: U1, email: "u1@example.com" } },
        error: null,
      });
      const alreadyMemberPreview = await groupInvitesController.preview({
        slug: "shares-group",
        token: sharesToken,
      });
      expect(alreadyMemberPreview.data).toMatchObject({
        status: "valid",
        invite: {
          groupId: GRP_CUSTOM,
          alreadyMember: true,
          projectedSharePercentage: 75,
        },
      });
    });
  });

  describe("POST /api/group-invites/accept boundary cases", () => {
    it("rejects unauthenticated, archived, tampered, revoked-version, and non-pending accept requests", async () => {
      activeDb = {
        users: [
          { id: U1, email: "u1@example.com", full_name: "Alex" },
          { id: U2, email: "u2@example.com", full_name: "Elena" },
        ],
        groups: [
          makeGroup({ id: GRP_REV, slug: "tahoe-rev", invite_token_version: 2 }),
          makeGroup({ id: GRP_CUSTOM, slug: "archived-trip", status: "ARCHIVED" }),
        ],
        group_members: [
          { group_id: GRP_REV, user_id: U1, role: "ADMIN", status: "ACTIVE", share_percentage: 100, share_units: 1, joined_at: TS },
        ],
        expenses: [],
        group_invites: [],
        group_audit_logs: [],
      };

      const validToken = createSignedInviteToken({
        groupId: GRP_REV,
        slug: "tahoe-rev",
        version: 2,
      });
      const archivedToken = createSignedInviteToken({
        groupId: GRP_CUSTOM,
        slug: "archived-trip",
        version: 1,
      });
      const staleVersionToken = createSignedInviteToken({
        groupId: GRP_REV,
        slug: "tahoe-rev",
        version: 1,
      });

      getUserMock.mockResolvedValue({ data: { user: null }, error: null });
      const unauthRes = await app.request("http://localhost:3000/api/group-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "tahoe-rev", token: validToken }),
      });
      expect(unauthRes.status).toBe(401);

      getUserMock.mockResolvedValue({
        data: { user: { id: U2, email: "u2@example.com" } },
        error: null,
      });

      const emptyTokenRes = await app.request("http://localhost:3000/api/group-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "tahoe-rev", token: "   " }),
      });
      expect(emptyTokenRes.status).toBe(400);

      const archivedRes = await app.request("http://localhost:3000/api/group-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "archived-trip", token: archivedToken }),
      });
      expect(archivedRes.status).toBe(409);

      const staleRes = await app.request("http://localhost:3000/api/group-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "tahoe-rev", token: staleVersionToken }),
      });
      expect(staleRes.status).toBe(400);

      activeDb.group_invites.push({
        id: "inv-accepted",
        group_id: GRP_REV,
        invited_email: "u2@example.com",
        invited_by: U1,
        token: validToken,
        status: "ACCEPTED",
        expires_at: TS,
        created_at: TS,
      });
      const nonPendingRes = await app.request("http://localhost:3000/api/group-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "tahoe-rev", token: validToken }),
      });
      expect(nonPendingRes.status).toBe(409);
      expect(activeDb.group_members).toHaveLength(1);
    });

    it("handles shareable tokens without an invite record and idempotent re-accept for existing members", async () => {
      activeDb = {
        users: [
          { id: U1, email: "u1@example.com", full_name: "Alex" },
          { id: U2, email: "u2@example.com", full_name: "Elena" },
        ],
        groups: [makeGroup({ id: GRP_REV, slug: "tahoe-rev", invite_token_version: 1 })],
        group_members: [
          { group_id: GRP_REV, user_id: U1, role: "ADMIN", status: "ACTIVE", share_percentage: 60, share_units: 1, joined_at: TS },
        ],
        expenses: [],
        group_invites: [],
        group_audit_logs: [],
      };

      const shareableToken = createSignedInviteToken({
        groupId: GRP_REV,
        slug: "tahoe-rev",
        version: 1,
      });

      getUserMock.mockResolvedValue({
        data: { user: { id: U2, email: "u2@example.com" } },
        error: null,
      });
      const firstJoinRes = await app.request("http://localhost:3000/api/group-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "tahoe-rev", token: shareableToken }),
      });
      expect(firstJoinRes.status).toBe(200);
      expect(activeDb.group_members).toHaveLength(2);

      getUserMock.mockResolvedValue({
        data: { user: { id: U1, email: "u1@example.com" } },
        error: null,
      });
      const existingMemberRes = await app.request("http://localhost:3000/api/group-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "tahoe-rev", token: shareableToken }),
      });
      expect(existingMemberRes.status).toBe(200);
      const existingJson = (await existingMemberRes.json()) as {
        data: { groupId: string; joinedSharePercentage: number };
      };
      expect(existingJson.data.groupId).toBe(GRP_REV);
      expect(existingJson.data.joinedSharePercentage).toBe(60);
      expect(activeDb.group_members).toHaveLength(2);
    });
  });
});
