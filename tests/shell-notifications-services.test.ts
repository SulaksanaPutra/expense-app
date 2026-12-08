import { beforeEach, describe, expect, it, vi } from "vitest";
import { mapNotificationToResource } from "@/controllers/notifications.controller";
import { getShellContextController } from "@/controllers/shell.controller";
import {
  listNotifications,
  markNotificationsRead,
} from "@/services/notifications.service";
import type { GroupMember, Notification, User } from "@/types";

const getRequestSupabaseClientMock = vi.fn();
const getAuthenticatedUserIdMock = vi.fn();
const getAuthenticatedProfileMock = vi.fn();
const getAuthenticatedMembershipsMock = vi.fn();

vi.mock("@/services/session.service", () => ({
  getRequestSupabaseClient: () => getRequestSupabaseClientMock(),
  getAuthenticatedUserId: () => getAuthenticatedUserIdMock(),
  getAuthenticatedProfile: () => getAuthenticatedProfileMock(),
  getAuthenticatedMemberships: () => getAuthenticatedMembershipsMock(),
}));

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
  beforeEach(() => {
    getRequestSupabaseClientMock.mockReset();
    getAuthenticatedUserIdMock.mockReset();
    getAuthenticatedProfileMock.mockReset();
    getAuthenticatedMembershipsMock.mockReset();
    getAuthenticatedUserIdMock.mockResolvedValue("user-1");
  });

  it("maps Notification rows to NotificationResource DTOs", () => {
    const row: Notification = {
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

    const resource = mapNotificationToResource(row);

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
      timestamp: "2026-11-15T14:30:00.000Z",
      createdAt: "2026-11-15T14:30:00.000Z",
      groupId: "grp-1",
      actorId: "user-2",
      expenseId: "exp-1",
      revisionId: null,
    });
  });

  it("handles nullable notification fields cleanly", () => {
    const row: Notification = {
      id: "notif-2",
      user_id: "user-1",
      group_id: null,
      actor_id: null,
      expense_id: null,
      revision_id: null,
      type: "REMINDER_NUDGE",
      title: "Reminder",
      description: "Please settle up.",
      delta_cents: null,
      currency: null,
      href: null,
      is_read: true,
      created_at: "not-a-date",
    };

    const resource = mapNotificationToResource(row);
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
              user_id: "user-1",
              group_id: null,
              actor_id: null,
              expense_id: null,
              revision_id: null,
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
              user_id: "user-1",
              group_id: null,
              actor_id: null,
              expense_id: null,
              revision_id: null,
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
    });

    getRequestSupabaseClientMock.mockResolvedValue(mockClient);

    const result = await listNotifications({ limit: 20 });

    expect(result.notifications).toHaveLength(2);
    expect(result.unreadCount).toBe(1);
    expect(result.notifications[0].is_read).toBe(false);
    expect(result.notifications[1].is_read).toBe(true);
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
    });

    getRequestSupabaseClientMock.mockResolvedValue(mockClient);

    const emptyRes = await markNotificationsRead({ ids: [] });
    expect(emptyRes).toEqual({ updatedCount: 0 });
    expect(queryCount).toBe(0);

    const specificRes = await markNotificationsRead({ ids: ["n-1"] });
    expect(specificRes).toEqual({ updatedCount: 1 });
    expect(queryCount).toBe(1);
  });
});

describe("Shell context controller & service", () => {
  beforeEach(() => {
    getRequestSupabaseClientMock.mockReset();
    getAuthenticatedUserIdMock.mockReset();
    getAuthenticatedProfileMock.mockReset();
    getAuthenticatedMembershipsMock.mockReset();
  });

  it("loads user summary, active groups with memberships, and mapped notifications", async () => {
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
      auto_include_in_expenses: false,
      notification_prefs: {
        default_split_method: "PERCENTAGE",
        payment_methods: [
          {
            id: "pm-1",
            rail: "VENMO",
            label: "Venmo",
            handle: "@elena",
            is_default: true,
          },
        ],
      },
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
              user_id: "u-1",
              group_id: "grp-1",
              actor_id: "u-2",
              expense_id: null,
              revision_id: null,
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

      return { data: [], error: null };
    });

    getRequestSupabaseClientMock.mockResolvedValue(mockClient);
    getAuthenticatedProfileMock.mockResolvedValue(profile);
    getAuthenticatedMembershipsMock.mockResolvedValue(memberships);

    const result = await getShellContextController({ includeNotifications: true });

    expect(result.data.user).toEqual({
      id: "u-1",
      fullName: "Elena Rostova",
      email: "elena@example.com",
      avatarUrl: null,
      displayCurrency: "EUR",
      baseCurrency: "USD",
      personalShareCapCents: 150000,
      autoIncludeInExpenses: false,
      defaultSplitMethod: "PERCENTAGE",
      defaultPaymentRail: "VENMO",
    });

    expect(result.data.groups).toHaveLength(1);
    expect(result.data.groups[0]).toMatchObject({
      id: "grp-1",
      name: "Apt 4B",
      category: "HOME",
      allowAnyMemberAddExpense: false,
      requireReceiptOver100: true,
      currentUserRole: "ADMIN",
      currentUserStatus: "ACTIVE",
    });
    expect(result.data.groups[0].members).toEqual([
      {
        id: "u-1",
        name: "Elena Rostova",
        initials: "ER",
        sharePercentage: 60,
        shareUnits: 3,
      },
    ]);

    expect(result.data.notifications).toHaveLength(1);
    expect(result.data.notifications[0]).toMatchObject({
      id: "n-1",
      isRead: false,
      unread: true,
      deltaCents: 3500,
    });
  });

  it("returns empty unauthenticated shell context when no user session exists", async () => {
    getRequestSupabaseClientMock.mockResolvedValue(createMockSupabase(() => ({ data: [], error: null })));
    getAuthenticatedProfileMock.mockResolvedValue(null);
    getAuthenticatedMembershipsMock.mockResolvedValue([]);

    const result = await getShellContextController();
    expect(result).toEqual({
      data: {
        user: null,
        groups: [],
        notifications: [],
      },
    });
  });
});
