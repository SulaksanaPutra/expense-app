import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationResource } from "@/dto/notifications";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { notificationsService } from "@/services/notifications.service";
import type { Notification } from "@/types";

const getClientMock = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: () => getClientMock(),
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
      dedupe_key: null,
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
      dedupe_key: null,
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

  it("marks notifications read via notificationsService.markRead", async () => {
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

    const specificRes = await notificationsService.markRead("user-1", {
      ids: ["n-1"],
    });
    expect(specificRes).toEqual({ updatedCount: 1 });
  });
});
