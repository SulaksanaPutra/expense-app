import { beforeEach, describe, expect, it, vi } from "vitest";
import { notificationsController } from "@/controllers/notifications.controller";
import { shellController } from "@/controllers/shell.controller";
import { UnauthenticatedError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import type { GroupMember, User } from "@/types";

const getClientMock = vi.fn();
const getUserIdMock = vi.fn();
const getOptionalUserIdMock = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: () => getClientMock(),
    getUserId: () => getUserIdMock(),
    getOptionalUserId: () => getOptionalUserIdMock(),
  },
}));

interface MockQueryResult<T = unknown> {
  data: T | null;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

interface QueryStep {
  table: string;
  op: "select" | "update";
  columns?: string;
}

function createMockSupabase(
  handler: (
    step: QueryStep,
    filters: Array<{ op: string; col: string; val: unknown }>,
  ) => MockQueryResult,
) {
  function makeBuilder(
    table: string,
    op: "select" | "update",
    columns?: string,
    initialFilters: Array<{ op: string; col: string; val: unknown }> = [],
  ) {
    const filters = [...initialFilters];
    const run = async () => handler({ table, op, columns }, filters);
    const builder = {
      select: (cols?: string) => {
        if (op === "update") {
          return makeBuilder(table, "update", cols, filters);
        }
        return builder;
      },
      eq: (col: string, val: unknown) => {
        filters.push({ op: "eq", col, val });
        return builder;
      },
      neq: (col: string, val: unknown) => {
        filters.push({ op: "neq", col, val });
        return builder;
      },
      in: (col: string, val: unknown[]) => {
        filters.push({ op: "in", col, val });
        return builder;
      },
      is: (col: string, val: unknown) => {
        filters.push({ op: "is", col, val });
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      range: () => builder,
      single: () => builder,
      maybeSingle: () => builder,
      then: (
        onFulfilled?: ((val: MockQueryResult) => unknown) | null,
        onRejected?: ((err: unknown) => unknown) | null,
      ) => run().then(onFulfilled, onRejected),
    };
    return builder;
  }

  return wrapSupabaseClient({
    from: (table: string) => ({
      select: (columns?: string) => makeBuilder(table, "select", columns),
      update: () => makeBuilder(table, "update"),
    }),
    rpc: () => makeBuilder("rpc", "select"),
  });
}

describe("Notifications controller", () => {
  beforeEach(() => {
    getClientMock.mockReset();
    getUserIdMock.mockReset();
    getOptionalUserIdMock.mockReset();
    getUserIdMock.mockResolvedValue("user-1");
    getOptionalUserIdMock.mockResolvedValue("user-1");
  });

  it("handles empty ids array gracefully in notificationsController.markRead", async () => {
    const mockClient = createMockSupabase((step, filters) => {
      if (step.table === "notifications" && step.op === "update") {
        const idsFilter = filters.find((f) => f.op === "in");
        const ids = Array.isArray(idsFilter?.val)
          ? idsFilter.val
          : ["n-1", "n-2"];
        return {
          data: ids.map((id) => ({ id })),
          error: null,
        };
      }
      return { data: [], error: null };
    });

    getClientMock.mockResolvedValue(mockClient);

    const emptyRes = await notificationsController.markRead({ ids: [] });
    expect(emptyRes).toEqual({ data: { updatedCount: 0 } });
  });
});

describe("Shell context controller", () => {
  beforeEach(() => {
    getClientMock.mockReset();
    getUserIdMock.mockReset();
    getOptionalUserIdMock.mockReset();
  });

  it("loads scoped user summary and memberships", async () => {
    const profile: User = {
      id: "u-1",
      full_name: "Elena Rostova",
      email: "elena@example.com",
      phone_number: null,
      phone_verified: false,
      timezone: "UTC",
      base_currency: "USD",
      display_currency: "EUR",
      personal_share_cap_cents: 150000,
      is_guest: false,
      guest_created_by: null,
      created_at: "2026-10-01T00:00:00.000Z",
      updated_at: "2026-11-01T00:00:00.000Z",
    };

    const memberships: GroupMember[] = [
      {
        group_id: "grp-1",
        user_id: "u-1",
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 60,
        share_units: 3,
        joined_at: "2026-10-01T00:00:00.000Z",
      },
    ];

    const mockClient = createMockSupabase((step) => {
      if (step.table === "users") {
        return { data: profile, error: null };
      }

      if (step.table === "group_members") {
        return { data: memberships, error: null };
      }

      return { data: [], error: null };
    });

    getClientMock.mockResolvedValue(mockClient);
    getUserIdMock.mockResolvedValue("u-1");
    getOptionalUserIdMock.mockResolvedValue("u-1");

    const result = await shellController.getContext();

    expect(result.data.user).toEqual({
      id: "u-1",
      fullName: "Elena Rostova",
      email: "elena@example.com",
      avatarUrl: null,
      displayCurrency: "EUR",
      baseCurrency: "USD",
      personalShareCapCents: 150000,
    });

    expect(result.data.memberships).toHaveLength(1);
    expect(result.data.memberships[0]).toEqual({
      groupId: "grp-1",
      role: "ADMIN",
      status: "ACTIVE",
      sharePercentage: 60,
      shareUnits: 3,
      joinedAt: "2026-10-01T00:00:00.000Z",
    });
  });

  it("returns empty unauthenticated shell context when no user session exists", async () => {
    getClientMock.mockResolvedValue(
      createMockSupabase(() => ({ data: [], error: null })),
    );
    getUserIdMock.mockRejectedValue(new UnauthenticatedError());
    getOptionalUserIdMock.mockResolvedValue(null);

    const result = await shellController.getContext();
    expect(result).toEqual({
      data: {
        user: null,
        memberships: [],
      },
    });
  });
});
