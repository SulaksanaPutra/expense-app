import { beforeEach, describe, expect, it, vi } from "vitest";
import { notificationsController } from "@/controllers/notifications.controller";
import { shellController } from "@/controllers/shell.controller";
import { NotificationResource } from "@/dto/notifications";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { notificationsService } from "@/services/notifications.service";
import type { GroupMember, Notification, User, UserSetting } from "@/types";

const getClientMock = vi.fn();
const getUserIdMock = vi.fn();
const getOptionalUserIdMock = vi.fn();

vi.mock("@/services/session.service", () => ({
  sessionService: {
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

describe("Notifications mapper & domain service", () => {
  beforeEach(() => {
    getClientMock.mockReset();
    getUserIdMock.mockReset();
    getOptionalUserIdMock.mockReset();
    getUserIdMock.mockResolvedValue("user-1");
    getOptionalUserIdMock.mockResolvedValue("user-1");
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

    const resource = NotificationResource.from(row);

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

    const resource = NotificationResource.from(row);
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
          count: 2,
          error: null,
        };
      }
      return { data: [], error: null };
    });

    getClientMock.mockResolvedValue(mockClient);

    const result = await notificationsService.list("user-1", { limit: 20 });

    expect(result.notifications).toHaveLength(2);
    expect(result.unreadCount).toBe(1);
    expect(result.notifications[0].is_read).toBe(false);
    expect(result.notifications[1].is_read).toBe(true);
  });

  it("marks notifications read and handles empty ids array gracefully in controller", async () => {
    const mockClient = createMockSupabase((step, filters) => {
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

    getClientMock.mockResolvedValue(mockClient);

    const emptyRes = await notificationsController.markRead({ ids: [] });
    expect(emptyRes).toEqual({ data: { updatedCount: 0 } });

    const specificRes = await notificationsService.markRead("user-1", {
      ids: ["n-1"],
    });
    expect(specificRes).toEqual({ updatedCount: 1 });
  });
});

describe("Shell context controller & service", () => {
  beforeEach(() => {
    getClientMock.mockReset();
    getUserIdMock.mockReset();
    getOptionalUserIdMock.mockReset();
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
      created_at: "2026-10-01T00:00:00.000Z",
      updated_at: "2026-11-01T00:00:00.000Z",
    };

    const userSettings: UserSetting = {
      user_id: "u-1",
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

      if (step.table === "user_settings") {
        return { data: userSettings, error: null };
      }

      if (step.table === "group_members") {
        return { data: memberships, error: null };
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
              invite_token: "inv-1",
              invite_token_version: 1,
              created_by: "u-1",
              created_at: "2026-10-01T00:00:00.000Z",
              updated_at: "2026-11-01T00:00:00.000Z",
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
          count: 1,
          error: null,
        };
      }

      return { data: [], error: null };
    });

    getClientMock.mockResolvedValue(mockClient);
    getOptionalUserIdMock.mockResolvedValue("u-1");

    const result = await shellController.getContext({ includeNotifications: true });

    expect(result.data.user).toEqual({
      id: "u-1",
      fullName: "Elena Rostova",
      email: "elena@example.com",
      avatarUrl: null,
      displayCurrency: "EUR",
      baseCurrency: "USD",
      personalShareCapCents: 150000,
      defaultSplitMethod: "PERCENTAGE",
      defaultPaymentRail: "VENMO",
    });

    expect(result.data.groups).toHaveLength(1);
    expect(result.data.groups[0]).toMatchObject({
      id: "grp-1",
      name: "Apt 4B",
      category: "HOME",
      splitMode: "PERCENTAGE",
      currentUserRole: "ADMIN",
      currentUserStatus: "ACTIVE",
    });

    expect(result.data.notifications).toHaveLength(1);
    expect(result.data.notifications[0]).toMatchObject({
      id: "n-1",
      isRead: false,
      unread: true,
      deltaCents: 3500,
    });
  });

  it("returns empty unauthenticated shell context when no user session exists", async () => {
    getClientMock.mockResolvedValue(createMockSupabase(() => ({ data: [], error: null })));
    getOptionalUserIdMock.mockResolvedValue(null);

    const result = await shellController.getContext();
    expect(result).toEqual({
      data: {
        user: null,
        groups: [],
        notifications: [],
      },
    });
  });
});
