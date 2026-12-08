import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeGroupLedgerMetrics } from "@/services/engines/expense-ledger";
import { getCurrentCycleSlug } from "@/utils/cycles";
import {
  formatMinorUnits,
  parseCurrencyInputToMinorUnits,
} from "@/utils/money";

const getUserMock = vi.fn();
const fromMock = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: getUserMock,
    },
    from: fromMock,
  })),
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

import { app } from "@/app/api/[[...route]]/route";

const GRP_1 = "11111111-1111-4111-8111-111111111101";

describe("Money Utilities (Minor Units)", () => {
  it("parses currency inputs without floating-point drift", () => {
    expect(parseCurrencyInputToMinorUnits("19.99", "USD")).toBe(1999);
    expect(parseCurrencyInputToMinorUnits("4,500.50", "USD")).toBe(450050);
    expect(parseCurrencyInputToMinorUnits("100", "USD")).toBe(10000);
    expect(parseCurrencyInputToMinorUnits("12500", "JPY")).toBe(12500);
    expect(parseCurrencyInputToMinorUnits("12.345", "USD")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("-50", "USD")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("10.5", "JPY")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("", "USD")).toBeNull();
  });

  it("formats minor units cleanly in the group base currency", () => {
    expect(formatMinorUnits(46250, "USD", { showPlus: true })).toBe("+$462.50");
    expect(formatMinorUnits(-8500, "USD")).toBe("-$85.00");
    expect(formatMinorUnits(0, "USD")).toBe("$0.00");
    expect(formatMinorUnits(125050, "EUR")).toBe("€1,250.50");
    expect(formatMinorUnits(12500, "JPY")).toBe("¥12,500");
  });
});

describe("Group Ledger Metrics", () => {
  it("computes cycle turnover in window and cumulative net ledger across settlements", () => {
    const metrics = computeGroupLedgerMetrics({
      expenses: [
        {
          group_id: "g1",
          paid_by: "u1",
          amount_cents: 10000,
          split_breakdown: [
            { user_id: "u1", share_cents: 5000 },
            { user_id: "u2", share_cents: 5000 },
          ],
          deleted_at: null,
        },
        {
          group_id: "g1",
          paid_by: "u2",
          amount_cents: 4000,
          split_breakdown: [
            { user_id: "u1", share_cents: 2000 },
            { user_id: "u2", share_cents: 2000 },
          ],
          deleted_at: null,
        },
        {
          group_id: "g1",
          paid_by: "u1",
          amount_cents: 9999,
          split_breakdown: [{ user_id: "u1", share_cents: 9999 }],
          deleted_at: "2026-11-21T00:00:00.000Z",
        },
      ],
      settlements: [
        {
          group_id: "g1",
          payer_id: "u2",
          recipient_id: "u1",
          amount_cents: 1500,
          status: "CONFIRMED",
        },
      ],
      memberIds: ["u1", "u2"],
      currentUserId: "u1",
      cycleSlug: "2026-11",
      anchorDay: 15,
    });

    expect(metrics.cycleTurnoverCents).toBe(14000);
    expect(metrics.cycleTransactionCount).toBe(2);
    expect(metrics.userNetLedgerCents).toBe(1500);
    expect(metrics.netBalanceByUser.get("u2")).toBe(-1500);
  });
});

describe("POST /api/groups Integration", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-123";
    getUserMock.mockReset();
    fromMock.mockReset();
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnonKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnonKey;
  });

  it("returns 401 when request is unauthenticated", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });

    const res = await app.request("http://localhost:3000/api/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Apt 4B Roommates",
        category: "HOME",
        groupType: "RESIDENTIAL",
        baseCurrency: "USD",
        defaultSplitMode: "EQUAL",
        operationalBudgetCents: 450000,
        billingCycleAnchorDay: 1,
        memberEmails: [],
      }),
    });
    expect(res.status).toBe(401);
  });

  it("rejects invalid anchor days or negative budgets with 400", async () => {
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "usr-1", email: "alex@example.com" } },
      error: null,
    });

    const res = await app.request("http://localhost:3000/api/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "",
        category: "HOME",
        groupType: "RESIDENTIAL",
        baseCurrency: "US",
        defaultSplitMode: "EQUAL",
        operationalBudgetCents: -100,
        billingCycleAnchorDay: 31,
        memberEmails: [],
      }),
    });
    expect(res.status).toBe(400);
  });

  it("creates a group and assigns creator as initial ADMIN member", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "usr-creator-1",
          email: "alex@example.com",
          user_metadata: { full_name: "Alex Rivera" },
        },
      },
      error: null,
    });

    const createdGroupRow = {
      id: GRP_1,
      name: "Apt 4B Roommates",
      slug: "apt-4b-roommates",
      group_type: "RESIDENTIAL",
      category: "HOME",
      status: "ACTIVE",
      base_currency: "USD",
      default_split_mode: "EQUAL",
      simplify_debts: true,
      operational_budget_cents: 450000,
      billing_cycle_anchor_day: 15,
      cycle_reset_day: 15,
      auto_settle_on_reset: true,
      allow_any_member_add_expense: true,
      require_receipt_over_100: false,
      send_cycle_close_reminders: true,
      trip_auto_archive_enabled: false,
      trip_auto_archive_days: 14,
      residential_lease_prompt_enabled: true,
      zero_balance_since: null,
      lease_prompt_snoozed_until: null,
      archived_at: null,
      archived_by: null,
      invite_token: "tok-1",
      invite_token_version: 1,
      created_by: "usr-creator-1",
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-11-01T00:00:00.000Z",
    };

    const groupsInsertMock = vi.fn(() => ({
      select: () => ({
        maybeSingle: vi.fn().mockResolvedValue({ data: createdGroupRow, error: null }),
        single: vi.fn().mockResolvedValue({ data: createdGroupRow, error: null }),
      }),
    }));
    const membersInsertMock = vi.fn().mockResolvedValue({ error: null });

    fromMock.mockImplementation((table: string) => {
      if (table === "groups") {
        return {
          insert: groupsInsertMock,
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: createdGroupRow, error: null }),
              single: vi.fn().mockResolvedValue({ data: createdGroupRow, error: null }),
            }),
          }),
        };
      }
      if (table === "group_members") {
        return {
          insert: membersInsertMock,
          select: () => {
            const chain = {
              eq: () => chain,
              in: () => chain,
              order: async () => ({
                data: [
                  {
                    group_id: GRP_1,
                    user_id: "usr-creator-1",
                    role: "ADMIN",
                    status: "ACTIVE",
                    share_percentage: 100,
                    share_units: 1,
                    joined_at: "2026-11-01T00:00:00.000Z",
                  },
                ],
                error: null,
              }),
              then: (cb: (v: { data: unknown[]; error: null }) => unknown) =>
                Promise.resolve({ data: [], error: null }).then(cb),
            };
            return chain;
          },
        };
      }
      if (table === "users") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: "usr-creator-1",
                  full_name: "Alex Rivera",
                  email: "alex@example.com",
                },
                error: null,
              }),
            }),
            in: vi.fn().mockResolvedValue({
              data: [
                {
                  id: "usr-creator-1",
                  full_name: "Alex Rivera",
                  email: "alex@example.com",
                },
              ],
              error: null,
            }),
          }),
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
    });

    const res = await app.request("http://localhost:3000/api/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Apt 4B Roommates",
        category: "HOME",
        groupType: "RESIDENTIAL",
        baseCurrency: "USD",
        defaultSplitMode: "EQUAL",
        operationalBudgetCents: 450000,
        billingCycleAnchorDay: 15,
        memberEmails: [],
      }),
    });
    expect(res.status).toBe(201);

    const payload = (await res.json()) as {
      data: {
        id: string;
        currentUserRole: string;
        members: Array<{ userId: string; role: string; status: string; sharePercentage: number }>;
      };
    };

    expect(groupsInsertMock).toHaveBeenCalledTimes(1);
    expect(membersInsertMock).toHaveBeenCalledTimes(1);
    expect(payload.data.id).toBe(GRP_1);
    expect(payload.data.currentUserRole).toBe("ADMIN");
    expect(payload.data.members).toHaveLength(1);
    expect(payload.data.members[0]).toMatchObject({
      userId: "usr-creator-1",
      role: "ADMIN",
      status: "ACTIVE",
      sharePercentage: 100,
    });
  });

  it("updates a group via PATCH /api/groups/:groupId for ADMIN and rejects non-ADMIN with 403", async () => {
    const groupRow = {
      id: GRP_1,
      name: "Apartment 4B Shared",
      slug: "apt-4b",
      group_type: "RESIDENTIAL",
      category: "HOME",
      status: "ACTIVE",
      base_currency: "USD",
      default_split_mode: "EQUAL",
      simplify_debts: true,
      operational_budget_cents: null,
      billing_cycle_anchor_day: 1,
      cycle_reset_day: 1,
      auto_settle_on_reset: true,
      allow_any_member_add_expense: true,
      require_receipt_over_100: false,
      send_cycle_close_reminders: true,
      trip_auto_archive_enabled: false,
      trip_auto_archive_days: 14,
      residential_lease_prompt_enabled: true,
      zero_balance_since: null,
      lease_prompt_snoozed_until: null,
      archived_at: null,
      archived_by: null,
      invite_token: "tok-1",
      invite_token_version: 1,
      created_by: "usr-admin-1",
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
    };

    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "usr-admin-1",
          email: "jordan@example.com",
          user_metadata: { full_name: "Jordan Doe" },
        },
      },
      error: null,
    });

    fromMock.mockImplementation((table: string) => {
      if (table === "groups") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: groupRow, error: null }),
              single: vi.fn().mockResolvedValue({ data: groupRow, error: null }),
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: () => ({
              select: () => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { ...groupRow, ...patch },
                  error: null,
                }),
                single: vi.fn().mockResolvedValue({
                  data: { ...groupRow, ...patch },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "group_members") {
        return {
          select: () => {
            const chain = {
              eq: () => chain,
              in: () => chain,
              order: async () => ({
                data: [
                  {
                    group_id: GRP_1,
                    user_id: "usr-admin-1",
                    role: "ADMIN",
                    status: "ACTIVE",
                    share_percentage: 100,
                    share_units: 1,
                    joined_at: "2026-10-01T00:00:00Z",
                  },
                ],
                error: null,
              }),
              maybeSingle: async () => ({
                data: { role: "ADMIN", status: "ACTIVE" },
                error: null,
              }),
              then: (cb: (v: { data: unknown[]; error: null }) => unknown) =>
                Promise.resolve({
                  data: [
                    {
                      group_id: GRP_1,
                      user_id: "usr-admin-1",
                      role: "ADMIN",
                      status: "ACTIVE",
                      share_percentage: 100,
                      share_units: 1,
                      joined_at: "2026-10-01T00:00:00Z",
                    },
                  ],
                  error: null,
                }).then(cb),
            };
            return chain;
          },
        };
      }
      if (table === "users") {
        return {
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ id: "usr-admin-1", full_name: "Jordan Doe", email: "jordan@example.com" }],
              error: null,
            }),
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: "usr-admin-1", full_name: "Jordan Doe", email: "jordan@example.com" },
                error: null,
              }),
            }),
          }),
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
    });

    const okRes = await app.request(`http://localhost:3000/api/groups/${GRP_1}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Friday Supper Club",
        category: "DINING",
        defaultSplitMode: "PERCENTAGE",
        baseCurrency: "EUR",
      }),
    });
    expect(okRes.status).toBe(200);
    const payload = (await okRes.json()) as {
      data: {
        name: string;
        category: string;
        defaultSplitMode: string;
        baseCurrency: string;
      };
    };
    expect(payload.data.name).toBe("Friday Supper Club");
    expect(payload.data.category).toBe("DINING");
    expect(payload.data.defaultSplitMode).toBe("PERCENTAGE");
    expect(payload.data.baseCurrency).toBe("EUR");

    // Non-admin member -> 403
    getUserMock.mockResolvedValue({
      data: { user: { id: "usr-member-2", email: "marcus@example.com" } },
      error: null,
    });
    fromMock.mockImplementation((table: string) => {
      if (table === "groups") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: groupRow, error: null }),
            }),
          }),
        };
      }
      if (table === "group_members") {
        return {
          select: () => {
            const chain = {
              eq: () => chain,
              then: (cb: (v: { data: unknown[]; error: null }) => unknown) =>
                Promise.resolve({
                  data: [
                    {
                      group_id: GRP_1,
                      user_id: "usr-member-2",
                      role: "MEMBER",
                      status: "ACTIVE",
                      share_percentage: 50,
                    },
                  ],
                  error: null,
                }).then(cb),
            };
            return chain;
          },
        };
      }
      return {};
    });

    const forbiddenRes = await app.request(`http://localhost:3000/api/groups/${GRP_1}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Hijacked Name" }),
    });
    expect(forbiddenRes.status).toBe(403);
  });

  it("returns canonical { data, meta } envelope from GET /api/groups", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u1", email: "u1@example.com" } },
      error: null,
    });

    const activeGroup = {
      id: "g-active",
      name: "Apt 4B",
      slug: "apt-4b",
      group_type: "RESIDENTIAL",
      category: "HOME",
      status: "ACTIVE",
      base_currency: "USD",
      default_split_mode: "EQUAL",
      simplify_debts: true,
      operational_budget_cents: 400000,
      billing_cycle_anchor_day: 1,
      cycle_reset_day: 1,
      auto_settle_on_reset: true,
      allow_any_member_add_expense: true,
      require_receipt_over_100: false,
      send_cycle_close_reminders: true,
      trip_auto_archive_enabled: false,
      trip_auto_archive_days: 14,
      residential_lease_prompt_enabled: true,
      zero_balance_since: null,
      lease_prompt_snoozed_until: null,
      archived_at: null,
      archived_by: null,
      invite_token: "tok-1",
      invite_token_version: 1,
      created_at: "2026-10-01T00:00:00Z",
    };

    fromMock.mockImplementation((table: string) => {
      if (table === "users") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: "u1", base_currency: "USD" },
                error: null,
              }),
            }),
            in: vi.fn().mockResolvedValue({
              data: [
                { id: "u1", full_name: "Alex", email: "u1@example.com" },
                { id: "u2", full_name: "Elena", email: "u2@example.com" },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "groups") {
        return {
          select: () => {
            const chain = {
              eq: () => chain,
              in: () => chain,
              neq: () => chain,
              is: () => chain,
              order: vi.fn().mockResolvedValue({
                data: [activeGroup],
                error: null,
              }),
              maybeSingle: vi.fn().mockResolvedValue({
                data: activeGroup,
                error: null,
              }),
              single: vi.fn().mockResolvedValue({
                data: activeGroup,
                error: null,
              }),
              then: (cb: (v: { data: unknown[]; error: null }) => unknown) =>
                Promise.resolve({ data: [activeGroup], error: null }).then(cb),
            };
            return chain;
          },
        };
      }
      if (table === "group_members") {
        return {
          select: () => {
            const chain = {
              eq: () => chain,
              in: () => chain,
              order: async () => ({
                data: [
                  { group_id: "g-active", user_id: "u1", role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1 },
                  { group_id: "g-active", user_id: "u2", role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1 },
                ],
                error: null,
              }),
              then: (cb: (v: { data: unknown[]; error: null }) => unknown) =>
                Promise.resolve({
                  data: [
                    { group_id: "g-active", user_id: "u1", role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1 },
                  ],
                  error: null,
                }).then(cb),
            };
            return chain;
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
    });

    const res = await app.request("http://localhost:3000/api/groups");
    expect(res.status).toBe(200);
    const payload = (await res.json()) as {
      data: Array<{ id: string }>;
      meta: { cycleSlug: string };
    };
    expect(Array.isArray(payload.data)).toBe(true);
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0].id).toBe("g-active");
    expect(payload.meta.cycleSlug).toBe(getCurrentCycleSlug());
  });
});
