import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, hasSupabaseEnvMock } = vi.hoisted(() => ({
  createClientMock: vi.fn(),
  hasSupabaseEnvMock: vi.fn(() => true),
}));

vi.mock("@/lib/auth/guards", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/auth/guards")>(
      "@/lib/auth/guards",
    );
  return {
    ...actual,
    hasSupabaseEnv: hasSupabaseEnvMock,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: createClientMock,
}));

import { app } from "@/app/api/[[...route]]/route";

const GRP_1 = "11111111-1111-4111-8111-111111111101";
const USR_ADMIN = "22222222-2222-4222-8222-222222222201";
const USR_MEMBER = "22222222-2222-4222-8222-222222222202";

interface MockGroupRow {
  id: string;
  name: string;
  slug: string;
  group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
  category: "HOME" | "TRIP" | "DINING" | "UTILITIES" | "OTHER";
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  base_currency: string;
  default_split_mode: "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM" | "CUSTOM_RATIOS";
  operational_budget_cents: number | null;
  billing_cycle_anchor_day: number;
  cycle_reset_day: number;
  auto_settle_on_reset: boolean;
  allow_any_member_add_expense: boolean;
  require_receipt_over_100: boolean;
  send_cycle_close_reminders: boolean;
  trip_auto_archive_enabled: boolean;
  trip_auto_archive_days: number;
  residential_lease_prompt_enabled: boolean;
  zero_balance_since: string | null;
  lease_prompt_snoozed_until: string | null;
  archived_at: string | null;
  invite_token: string;
  invite_token_version: number;
}

interface MockMemberRow {
  group_id: string;
  user_id: string;
  role: "ADMIN" | "MEMBER";
  status: "ACTIVE" | "FORMER_MEMBER";
  share_percentage: number;
  share_units: number;
  joined_at: string;
}

function createMockSupabase(params: {
  actorId: string;
  actorEmail?: string;
  group: MockGroupRow;
  members: MockMemberRow[];
}) {
  const state = {
    group: { ...params.group },
    members: params.members.map((m) => ({ ...m })),
    invites: [] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  const client = {
    auth: {
      getUser: vi.fn(async () => ({
        data: {
          user: {
            id: params.actorId,
            email: params.actorEmail ?? "actor@example.com",
            user_metadata: { full_name: "Actor User" },
          },
        },
        error: null,
      })),
    },
    from: vi.fn((table: string) => {
      if (table === "groups") {
        return {
          select: vi.fn(() => {
            const filters: Record<string, unknown> = {};
            const chain = {
              eq: vi.fn((col: string, val: unknown) => {
                filters[col] = val;
                return chain;
              }),
              neq: vi.fn(() => chain),
              in: vi.fn(() => chain),
              order: vi.fn(async () => ({ data: [{ ...state.group }], error: null })),
              maybeSingle: vi.fn(async () => ({
                data: filters.id === state.group.id ? { ...state.group } : null,
                error: null,
              })),
              single: vi.fn(async () => ({
                data: filters.id === state.group.id ? { ...state.group } : null,
                error: null,
              })),
            };
            return chain;
          }),
          update: vi.fn((patch: Record<string, unknown>) => ({
            eq: vi.fn((_col: string, val: unknown) => {
              if (val === state.group.id) {
                Object.assign(state.group, patch);
              }
              return {
                select: vi.fn(() => ({
                  maybeSingle: vi.fn(async () => ({
                    data: { ...state.group },
                    error: null,
                  })),
                  single: vi.fn(async () => ({
                    data: { ...state.group },
                    error: null,
                  })),
                })),
                then: (resolve: (v: { error: null }) => void) =>
                  resolve({ error: null }),
              };
            }),
          })),
        };
      }

      if (table === "group_members") {
        return {
          select: vi.fn(() => {
            const filters: Record<string, unknown> = {};
            const run = async () => ({
              data: state.members.filter(
                (m) =>
                  (!filters.group_id || m.group_id === filters.group_id) &&
                  (!filters.user_id || m.user_id === filters.user_id) &&
                  (!filters.status || m.status === filters.status),
              ),
              error: null,
            });
            const chain = {
              eq: vi.fn((col: string, val: unknown) => {
                filters[col] = val;
                return chain;
              }),
              in: vi.fn(() => chain),
              order: vi.fn(async () => run()),
              maybeSingle: vi.fn(async () => {
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              }),
              single: vi.fn(async () => {
                const { data } = await run();
                return { data: data[0] ?? null, error: null };
              }),
              then: (resolve: (v: { data: MockMemberRow[]; error: null }) => unknown) =>
                run().then(resolve),
            };
            return chain;
          }),
          update: vi.fn((patch: Record<string, unknown>) => {
            const filters: Record<string, unknown> = {};
            const chain = {
              eq: vi.fn((col: string, val: unknown) => {
                filters[col] = val;
                if (filters.group_id && filters.user_id) {
                  const target = state.members.find(
                    (m) =>
                      m.group_id === filters.group_id &&
                      m.user_id === filters.user_id,
                  );
                  if (target) Object.assign(target, patch);
                }
                return chain;
              }),
              then: (resolve: (val: { error: null }) => void) =>
                resolve({ error: null }),
            };
            return chain;
          }),
        };
      }

      if (table === "users") {
        return {
          select: vi.fn(() => {
            const filters: Record<string, unknown> = {};
            const chain = {
              eq: vi.fn((col: string, val: unknown) => {
                filters[col] = val;
                return chain;
              }),
              in: vi.fn(async (_col: string, ids: string[]) => ({
                data: ids.map((id) => ({
                  id,
                  full_name: id === USR_ADMIN ? "Jordan Doe" : "Marcus Kim",
                  email: `${id}@example.com`,
                })),
                error: null,
              })),
              maybeSingle: vi.fn(async () => ({
                data: {
                  id: params.actorId,
                  full_name: "Jordan Doe",
                  email: params.actorEmail ?? "jordan@example.com",
                },
                error: null,
              })),
              single: vi.fn(async () => ({
                data: {
                  id: params.actorId,
                  full_name: "Jordan Doe",
                  email: params.actorEmail ?? "jordan@example.com",
                },
                error: null,
              })),
            };
            return chain;
          }),
        };
      }

      if (table === "group_invites") {
        return {
          insert: vi.fn((rows: Record<string, unknown> | Array<Record<string, unknown>>) => {
            const arr = Array.isArray(rows) ? rows : [rows];
            const created = arr.map((r, i) => ({
              id: `inv-${state.invites.length + i + 1}`,
              ...r,
            }));
            state.invites.push(...created);
            return {
              select: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: created[0] ?? null,
                  error: null,
                })),
                single: vi.fn(async () => ({
                  data: created[0] ?? null,
                  error: null,
                })),
              })),
              then: (resolve: (v: { error: null }) => void) =>
                resolve({ error: null }),
            };
          }),
        };
      }

      if (table === "group_audit_logs") {
        return {
          insert: vi.fn(async (row: Record<string, unknown>) => {
            state.auditLogs.push(row);
            return { error: null };
          }),
          select: vi.fn(() => {
            const chain = {
              eq: () => chain,
              order: () => chain,
              limit: async () => ({ data: [], error: null }),
            };
            return chain;
          }),
        };
      }

      return {
        select: vi.fn(() => {
          const chain = {
            eq: () => chain,
            in: () => chain,
            is: () => chain,
            order: () => chain,
            limit: () => chain,
            maybeSingle: async () => ({ data: null, error: null }),
            single: async () => ({ data: null, error: null }),
            then: (resolve: (v: { data: unknown[]; error: null }) => unknown) =>
              Promise.resolve({ data: [], error: null }).then(resolve),
          };
          return chain;
        }),
      };
    }),
  };

  return { client, state };
}

const BASE_GROUP: MockGroupRow = {
  id: GRP_1,
  name: "Apartment 4B Shared",
  slug: "apt-4b-8x9k",
  group_type: "RESIDENTIAL",
  category: "HOME",
  status: "ACTIVE",
  base_currency: "USD",
  default_split_mode: "EQUAL",
  operational_budget_cents: 400000,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  auto_settle_on_reset: true,
  allow_any_member_add_expense: true,
  require_receipt_over_100: false,
  send_cycle_close_reminders: true,
  trip_auto_archive_enabled: true,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  invite_token: "tok-v1",
  invite_token_version: 1,
};

const BASE_MEMBERS: MockMemberRow[] = [
  {
    group_id: GRP_1,
    user_id: USR_ADMIN,
    role: "ADMIN",
    status: "ACTIVE",
    share_percentage: 50,
    share_units: 1,
    joined_at: "2026-11-01T00:00:00.000Z",
  },
  {
    group_id: GRP_1,
    user_id: USR_MEMBER,
    role: "MEMBER",
    status: "ACTIVE",
    share_percentage: 50,
    share_units: 1,
    joined_at: "2026-11-02T00:00:00.000Z",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Issue #110 — Split Rules, Policies & Email Invites API", () => {
  it("blocks non-ADMIN member from saving Split Rules & Policies (403 Forbidden)", async () => {
    const { client, state } = createMockSupabase({
      actorId: USR_MEMBER,
      group: BASE_GROUP,
      members: BASE_MEMBERS,
    });
    createClientMock.mockResolvedValue(client);

    const res = await app.request(`http://localhost:3000/api/groups/${GRP_1}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        allowAnyMemberAddExpense: false,
        requireReceiptOver100: true,
      }),
    });
    expect(res.status).toBe(403);
    expect(state.group.allow_any_member_add_expense).toBe(true);
    expect(state.group.require_receipt_over_100).toBe(false);
  });

  it("validates 100% total allocation when saving PERCENTAGE or CUSTOM mode", async () => {
    const { client } = createMockSupabase({
      actorId: USR_ADMIN,
      group: BASE_GROUP,
      members: BASE_MEMBERS,
    });
    createClientMock.mockResolvedValue(client);

    const res = await app.request(`http://localhost:3000/api/groups/${GRP_1}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        defaultSplitMode: "PERCENTAGE",
        allocations: [
          { userId: USR_ADMIN, sharePercentage: 60 },
          { userId: USR_MEMBER, sharePercentage: 25 },
        ],
      }),
    });
    const body = (await res.json()) as { error?: string };
    expect(res.status).toBe(400);
    expect(body.error).toMatch(/100/i);
  });

  it("persists SHARES weights, currency, cycle reset day, and automation policy switches for ADMIN", async () => {
    const { client, state } = createMockSupabase({
      actorId: USR_ADMIN,
      group: BASE_GROUP,
      members: BASE_MEMBERS,
    });
    createClientMock.mockResolvedValue(client);

    const res = await app.request(`http://localhost:3000/api/groups/${GRP_1}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        defaultSplitMode: "SHARES",
        baseCurrency: "EUR",
        cycleResetDay: 15,
        autoSettleOnReset: false,
        allowAnyMemberAddExpense: false,
        requireReceiptOver100: true,
        sendCycleCloseReminders: false,
        allocations: [
          { userId: USR_ADMIN, shareUnits: 3 },
          { userId: USR_MEMBER, shareUnits: 1 },
        ],
      }),
    });
    const body = (await res.json()) as {
      data: {
        baseCurrency: string;
        defaultSplitMode: string;
        cycleResetDay: number;
        autoSettleOnReset: boolean;
        allowAnyMemberAddExpense: boolean;
        requireReceiptOver100: boolean;
        sendCycleCloseReminders: boolean;
      };
    };

    expect(res.status).toBe(200);
    expect(state.group.base_currency).toBe("EUR");
    expect(state.group.default_split_mode).toBe("SHARES");
    expect(state.group.cycle_reset_day).toBe(15);
    expect(state.group.auto_settle_on_reset).toBe(false);
    expect(state.group.allow_any_member_add_expense).toBe(false);
    expect(state.group.require_receipt_over_100).toBe(true);
    expect(state.group.send_cycle_close_reminders).toBe(false);
    expect(body.data.baseCurrency).toBe("EUR");
  });

  it("blocks non-ADMIN from sending Email Invites and creates a 14-day GroupInvite for ADMIN", async () => {
    const memberCtx = createMockSupabase({
      actorId: USR_MEMBER,
      group: BASE_GROUP,
      members: BASE_MEMBERS,
    });
    createClientMock.mockResolvedValue(memberCtx.client);

    const forbiddenRes = await app.request(
      "http://localhost:3000/api/group-invites",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: GRP_1, email: "alex.lee@example.com" }),
      },
    );
    expect(forbiddenRes.status).toBe(403);
    expect(memberCtx.state.invites).toHaveLength(0);

    const adminCtx = createMockSupabase({
      actorId: USR_ADMIN,
      actorEmail: "jordan@example.com",
      group: BASE_GROUP,
      members: BASE_MEMBERS,
    });
    createClientMock.mockResolvedValue(adminCtx.client);

    const okRes = await app.request("http://localhost:3000/api/group-invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_1, email: "Alex.Lee@Example.com" }),
    });
    const okBody = (await okRes.json()) as {
      data: { invitedEmail: string; status: string; expiresAt: string };
    };

    expect(okRes.status).toBe(201);
    expect(okBody.data.invitedEmail).toBe("alex.lee@example.com");
    expect(okBody.data.status).toBe("PENDING");
    expect(adminCtx.state.invites).toHaveLength(1);

    const createdMs = Date.now();
    const expiresMs = Date.parse(okBody.data.expiresAt);
    const diffDays = (expiresMs - createdMs) / (24 * 60 * 60 * 1000);
    expect(diffDays).toBeGreaterThan(13.9);
    expect(diffDays).toBeLessThanOrEqual(14.1);
  });
});
