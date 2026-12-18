import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { getCurrentCycleSlug } from "@/utils/cycles";
import {
  formatMinorUnits,
  parseCurrencyInputToMinorUnits,
} from "@/utils/money";

const getUserMock = vi.fn();
const fromMock = vi.fn();
const rpcMock = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () =>
    wrapSupabaseClient({
      auth: { getUser: getUserMock },
      from: fromMock,
      rpc: rpcMock,
    }),
  ),
  createWrappedClient: vi.fn(async () =>
    wrapSupabaseClient({
      auth: { getUser: getUserMock },
      from: fromMock,
      rpc: rpcMock,
    }),
  ),
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

import { app } from "@/app/api/[[...route]]/route";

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

describe("POST /api/groups & GET /api/groups Integration", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-123";
    getUserMock.mockReset();
    fromMock.mockReset();
    rpcMock.mockReset();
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
        splitMode: "EQUAL",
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
        splitMode: "EQUAL",
        operationalBudgetCents: -100,
        billingCycleAnchorDay: 31,
        memberEmails: [],
      }),
    });
    expect(res.status).toBe(400);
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
      split_mode: "EQUAL",
      operational_budget_cents: 400000,
      billing_cycle_anchor_day: 1,
      cycle_reset_day: 1,
      trip_auto_archive_enabled: false,
      trip_auto_archive_days: 14,
      residential_lease_prompt_enabled: true,
      zero_balance_since: null,
      lease_prompt_snoozed_until: null,
      archived_at: null,
      archived_by: null,
      invite_token: "tok-1",
      invite_token_version: 1,
      created_by: "u1",
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
    };

    fromMock.mockImplementation((table: string) => {
      if (table === "groups") {
        return {
          select: () => {
            const chain = {
              eq: () => chain,
              in: () => chain,
              neq: () => chain,
              is: () => chain,
              order: () => chain,
              range: () => chain,
              maybeSingle: async () => ({ data: activeGroup, error: null }),
              single: async () => ({ data: activeGroup, error: null }),
              then: (
                cb: (v: {
                  data: unknown[];
                  count: number;
                  error: null;
                }) => unknown,
              ) =>
                Promise.resolve({
                  data: [activeGroup],
                  count: 1,
                  error: null,
                }).then(cb),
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
              order: () => chain,
              range: () => chain,
              then: (cb: (v: { data: unknown[]; error: null }) => unknown) =>
                Promise.resolve({
                  data: [
                    {
                      group_id: "g-active",
                      user_id: "u1",
                      role: "ADMIN",
                      status: "ACTIVE",
                      share_percentage: 50,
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
    });

    const cycleSlug = getCurrentCycleSlug();
    const res = await app.request(
      `http://localhost:3000/api/groups?cycleSlug=${cycleSlug}`,
    );
    expect(res.status).toBe(200);
    const payload = (await res.json()) as {
      data: Array<{ id: string }>;
      meta: { cycleSlug: string; totalCount: number };
    };
    expect(Array.isArray(payload.data)).toBe(true);
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0].id).toBe("g-active");
    expect(payload.meta.cycleSlug).toBe(cycleSlug);
    expect(payload.meta.totalCount).toBe(1);
  });
});
