import { describe, expect, it } from "vitest";
import {
  formatNotificationTimestamp,
  listNotifications,
  mapNotificationEntityToResource,
  markNotificationsRead,
  type NotificationDbRow,
  type NotificationsSupabaseClient,
} from "@/services/notifications";
import {
  loadShellContextWithClient,
  type ShellSupabaseClient,
} from "@/services/shell";

interface MockQueryResult<T = unknown> {
  data: T | null;
  error: { code?: string; message?: string } | null;
}

interface QueryStep {
  table: string;
  op: "select" | "update";
  columns?: string;
}

function createMockSupabase(
  handler: (step: QueryStep, filters: Array<{ op: string; col: string; val: unknown }>) => MockQueryResult,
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
      maybeSingle: async () => run(),
      then: (onFulfilled: (val: MockQueryResult) => unknown) =>
        run().then(onFulfilled),
    };
    return builder;
  }

  return {
    from: (table: string) => ({
      select: (columns?: string) => makeBuilder(table, "select", columns),
      update: () => makeBuilder(table, "update"),
    }),
  };
}

describe("Notifications mapper & domain service", () => {
  it("maps NotificationEntity rows to NotificationResource DTOs", () => {
    const row: NotificationDbRow = {
      id: "notif-1",
      user_id: "user-1",
      group_id: "grp-1",
      actor_id: "user-2",
      expense_id: "exp-1",
      revision_id: null,
      type: "NEW_EXPENSE",
      title: "New Expense Logged",
      description: 'Alex added "Groceries" ($84.50).',
      delta_cents: 4225,
      currency: "USD",
      href: "/expenses?group=grp-1",
      is_read: false,
      created_at: "2026-11-15T14:30:00.000Z",
    };

    const resource = mapNotificationEntityToResource(row);

    expect(resource).toEqual({
      id: "notif-1",
      type: "NEW_EXPENSE",
      title: "New Expense Logged",
      description: 'Alex added "Groceries" ($84.50).',
      deltaCents: 4225,
      currency: "USD",
      href: "/expenses?group=grp-1",
      isRead: false,
      unread: true,
      timestamp: formatNotificationTimestamp("2026-11-15T14:30:00.000Z"),
      createdAt: "2026-11-15T14:30:00.000Z",
      groupId: "grp-1",
      actorId: "user-2",
      expenseId: "exp-1",
      revisionId: null,
    });
  });

  it("handles nullable notification fields and invalid timestamps gracefully", () => {
    const row: NotificationDbRow = {
      id: "notif-2",
      type: "REMINDER_NUDGE",
      title: "Reminder",
      description: "Please settle up.",
      delta_cents: null,
      currency: null,
      href: null,
      is_read: true,
      created_at: "not-a-date",
    };

    const resource = mapNotificationEntityToResource(row);
    expect(resource.isRead).toBe(true);
    expect(resource.unread).toBe(false);
    expect(resource.deltaCents).toBeNull();
    expect(resource.currency).toBeNull();
    expect(resource.href).toBeNull();
    expect(resource.timestamp).toBe("not-a-date");
  });

  it("lists notifications and computes unreadCount", async () => {
    const mockClient = createMockSupabase((step) => {
      if (step.table === "notifications" && step.op === "select") {
        return {
          data: [
            {
              id: "n-1",
              type: "NEW_EXPENSE",
              title: "Expense A",
              description: "Desc A",
              delta_cents: 1200,
              currency: "USD",
              href: "/expenses",
              is_read: false,
              created_at: "2026-11-15T10:00:00.000Z",
            },
            {
              id: "n-2",
              type: "SETTLEMENT_CONFIRMATION",
              title: "Settled",
              description: "Desc B",
              delta_cents: 500,
              currency: "USD",
              href: null,
              is_read: true,
              created_at: "2026-11-14T10:00:00.000Z",
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    }) as unknown as NotificationsSupabaseClient;

    const result = await listNotifications(mockClient, {
      actorUserId: "user-1",
      limit: 20,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.notifications).toHaveLength(2);
      expect(result.data.unreadCount).toBe(1);
      expect(result.data.notifications[0].unread).toBe(true);
      expect(result.data.notifications[1].unread).toBe(false);
    }
  });

  it("marks notifications read and short-circuits empty ids array", async () => {
    let queryCount = 0;
    const mockClient = createMockSupabase((step, filters) => {
      queryCount += 1;
      if (step.table === "notifications" && step.op === "update") {
        const idsFilter = filters.find((f) => f.op === "in");
        const ids = Array.isArray(idsFilter?.val) ? idsFilter.val : ["n-1", "n-2"];
        return {
          data: ids.map((id) => ({ id })),
          error: null,
        };
      }
      return { data: [], error: null };
    }) as unknown as NotificationsSupabaseClient;

    const emptyRes = await markNotificationsRead(mockClient, {
      actorUserId: "user-1",
      ids: [],
    });
    expect(emptyRes).toEqual({ ok: true, data: { updatedCount: 0 } });
    expect(queryCount).toBe(0);

    const specificRes = await markNotificationsRead(mockClient, {
      actorUserId: "user-1",
      ids: ["n-1"],
    });
    expect(specificRes).toEqual({ ok: true, data: { updatedCount: 1 } });
    expect(queryCount).toBe(1);
  });
});

describe("Shell context domain service", () => {
  it("loads user summary, active groups with members/counts, and mapped notifications", async () => {
    const mockClient = createMockSupabase((step) => {
      if (step.table === "users" && step.columns?.includes("notification_prefs")) {
        return {
          data: {
            id: "u-1",
            full_name: "Elena Rostova",
            email: "elena@example.com",
            base_currency: "USD",
            display_currency: "EUR",
            personal_share_cap_cents: 150000,
            auto_include_in_expenses: false,
            notification_prefs: {
              default_split_method: "PERCENTAGE",
              payment_methods: [{ rail: "VENMO", is_default: true }],
            },
          },
          error: null,
        };
      }

      if (step.table === "groups") {
        return {
          data: [
            {
              id: "grp-1",
              name: "Apt 4B",
              slug: "apt-4b",
              group_type: "RESIDENTIAL",
              category: "HOME",
              status: "ACTIVE",
              base_currency: "USD",
              default_split_mode: "PERCENTAGE",
              allow_any_member_add_expense: false,
              require_receipt_over_100: true,
            },
          ],
          error: null,
        };
      }

      if (step.table === "notifications") {
        return {
          data: [
            {
              id: "n-1",
              type: "NEW_EXPENSE",
              title: "New Expense",
              description: "Alex added Internet",
              delta_cents: 3500,
              currency: "USD",
              href: "/expenses?group=grp-1",
              is_read: false,
              created_at: "2026-11-16T09:00:00.000Z",
            },
          ],
          error: null,
        };
      }

      if (step.table === "group_members") {
        return {
          data: [
            {
              group_id: "grp-1",
              user_id: "u-1",
              role: "ADMIN",
              status: "ACTIVE",
              share_percentage: 60,
              share_units: 3,
              joined_at: "2026-10-01T00:00:00.000Z",
            },
            {
              group_id: "grp-1",
              user_id: "u-2",
              role: "MEMBER",
              status: "ACTIVE",
              share_percentage: 40,
              share_units: 2,
              joined_at: "2026-10-02T00:00:00.000Z",
            },
            {
              group_id: "grp-1",
              user_id: "u-3",
              role: "MEMBER",
              status: "FORMER_MEMBER",
              share_percentage: 0,
              share_units: 0,
              joined_at: "2026-10-03T00:00:00.000Z",
            },
          ],
          error: null,
        };
      }

      if (step.table === "expenses") {
        return {
          data: [{ group_id: "grp-1" }, { group_id: "grp-1" }],
          error: null,
        };
      }

      if (step.table === "users") {
        return {
          data: [
            { id: "u-1", full_name: "Elena Rostova" },
            { id: "u-2", full_name: "Alex Rivera" },
          ],
          error: null,
        };
      }

      return { data: [], error: null };
    }) as unknown as ShellSupabaseClient;

    const result = await loadShellContextWithClient(mockClient, {
      actorUserId: "u-1",
      email: "elena@example.com",
      avatarUrl: "https://example.com/avatar.png",
    });

    expect(result.user).toEqual({
      id: "u-1",
      fullName: "Elena Rostova",
      email: "elena@example.com",
      avatarUrl: "https://example.com/avatar.png",
      displayCurrency: "EUR",
      baseCurrency: "EUR",
      instantSettlementTag: null,
      personalShareCapCents: 150000,
      autoIncludeInExpenses: false,
      defaultSplitMethod: "PERCENTAGE",
      defaultPaymentRail: "VENMO",
    });

    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({
      id: "grp-1",
      name: "Apt 4B",
      category: "HOME",
      allowAnyMemberAddExpense: false,
      requireReceiptOver100: true,
      currentUserRole: "ADMIN",
      currentUserStatus: "ACTIVE",
      activeSplitCount: 2,
    });
    expect(result.groups[0].members).toEqual([
      { id: "u-1", name: "Elena Rostova", sharePercentage: 60, shareUnits: 3 },
      { id: "u-2", name: "Alex Rivera", sharePercentage: 40, shareUnits: 2 },
    ]);

    expect(result.notifications).toHaveLength(1);
    expect(result.notifications[0]).toMatchObject({
      id: "n-1",
      isRead: false,
      unread: true,
      deltaCents: 3500,
    });
  });

  it("falls back cleanly when legacy schema columns are missing (42703 / PGRST204)", async () => {
    const mockClient = createMockSupabase((step) => {
      if (step.table === "users" && step.columns?.includes("display_currency")) {
        return {
          data: null,
          error: { code: "42703", message: "column display_currency does not exist" },
        };
      }
      if (step.table === "users" && step.columns?.includes("notification_prefs")) {
        return {
          data: {
            id: "u-1",
            full_name: "Legacy User",
            email: "legacy@example.com",
            base_currency: "GBP",
            personal_share_cap_cents: null,
            notification_prefs: {},
          },
          error: null,
        };
      }

      if (step.table === "groups" && step.columns?.includes("require_receipt_over_100")) {
        return {
          data: null,
          error: { code: "PGRST204", message: "Could not find column in schema cache" },
        };
      }
      if (step.table === "groups") {
        return {
          data: [
            {
              id: "grp-trip",
              name: "Tahoe Trip",
              slug: "tahoe-trip",
              group_type: "TRIP",
              status: "ACTIVE",
              base_currency: "USD",
              default_split_mode: "EQUAL",
            },
          ],
          error: null,
        };
      }

      if (step.table === "group_members" && step.columns?.includes("share_units")) {
        return {
          data: null,
          error: { code: "42703", message: "column share_units does not exist" },
        };
      }
      if (step.table === "group_members") {
        return {
          data: [
            {
              group_id: "grp-trip",
              user_id: "u-1",
              role: "ADMIN",
              status: "ACTIVE",
              share_percentage: 100,
              joined_at: "2026-10-01T00:00:00.000Z",
            },
          ],
          error: null,
        };
      }

      if (step.table === "users") {
        return {
          data: [{ id: "u-1", full_name: "Legacy User" }],
          error: null,
        };
      }

      return { data: [], error: null };
    }) as unknown as ShellSupabaseClient;

    const result = await loadShellContextWithClient(mockClient, {
      actorUserId: "u-1",
    });

    expect(result.user).toMatchObject({
      id: "u-1",
      fullName: "Legacy User",
      displayCurrency: "GBP",
      baseCurrency: "GBP",
      autoIncludeInExpenses: true,
    });

    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({
      id: "grp-trip",
      category: "TRIP",
      allowAnyMemberAddExpense: true,
      requireReceiptOver100: false,
      members: [
        { id: "u-1", name: "Legacy User", sharePercentage: 100, shareUnits: 1 },
      ],
    });
  });
});
