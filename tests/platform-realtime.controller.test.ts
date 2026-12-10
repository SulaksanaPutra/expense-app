import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  MEMBER_ROLE,
  MEMBER_STATUS,
  NOTIFICATION_TYPE,
  type GroupMember,
  type Notification,
} from "@/types";

const {
  getClientMock,
  getUserIdMock,
  groupMembersGetByGroupAndUserMock,
  expensesListMock,
  settlementsListMock,
} = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
  groupMembersGetByGroupAndUserMock: vi.fn(),
  expensesListMock: vi.fn(),
  settlementsListMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: { getClient: getClientMock, getUserId: getUserIdMock },
}));
vi.mock("@/services/group-members.service", () => ({
  groupMembersService: { getByGroupAndUser: groupMembersGetByGroupAndUserMock },
}));
vi.mock("@/services/expenses.service", () => ({
  expensesService: { list: expensesListMock },
}));
vi.mock("@/services/settlements.service", () => ({
  settlementsService: { list: settlementsListMock },
}));

import { realtimeController } from "@/controllers/realtime.controller";

const BUILDER_METHODS = [
  "select", "insert", "update", "upsert", "delete", "eq", "neq", "in", "is",
  "order", "limit", "range", "single", "maybeSingle",
] as const;

function createMockClient(
  dbResults: { data: unknown; error: { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null; count?: number | null }[],
) {
  const next = () =>
    dbResults.length > 0
      ? (dbResults.shift() as { data: unknown; error: { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null; count?: number | null })
      : { data: null, error: null };
  const builder: Record<string, unknown> = Object.fromEntries(
    BUILDER_METHODS.map((m) => [m, vi.fn(() => builder)]),
  );
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(next()).then(onFulfilled, onRejected);

  return wrapSupabaseClient({
    from: vi.fn(() => builder),
    rpc: vi.fn(() => builder),
    auth: {},
    storage: {},
  });
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const NOTIF_ID = "44444444-4444-4444-8444-444444444444";
const TS = "2026-12-05T10:00:00.000Z";

const MOCK_NOTIFICATION: Notification = {
  id: NOTIF_ID, user_id: USER_ID, group_id: GROUP_ID, actor_id: OTHER_USER_ID,
  expense_id: null, revision_id: null, type: NOTIFICATION_TYPE.NEW_EXPENSE,
  title: "New Expense", description: "Bob added Dinner", delta_cents: -2500,
  currency: "USD", href: `/groups/${GROUP_ID}`, is_read: false, dedupe_key: null, created_at: TS,
};

const MOCK_MEMBERSHIP: GroupMember = {
  group_id: GROUP_ID, user_id: USER_ID, role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE, share_percentage: 50, share_units: 1, joined_at: TS,
};

describe("realtimeController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    groupMembersGetByGroupAndUserMock.mockResolvedValue(MOCK_MEMBERSHIP);
    expensesListMock.mockResolvedValue({ expenses: [], totalCount: 0 });
    settlementsListMock.mockResolvedValue({ settlements: [], totalCount: 0 });
  });

  it("validates group membership before polling and computes cursor/hasChanges", async () => {
    const client = createMockClient([{ data: [MOCK_NOTIFICATION], error: null }]);
    getClientMock.mockResolvedValue(client);
    expensesListMock.mockResolvedValue({ expenses: [{ created_at: "2026-12-06T12:00:00.000Z" }], totalCount: 1 });
    settlementsListMock.mockResolvedValue({ settlements: [{ settled_at: "2026-12-06T13:00:00.000Z" }], totalCount: 1 });

    const polled = await realtimeController.poll({ groupId: GROUP_ID, since: "2026-12-01T00:00:00.000Z" });
    expect(polled.data.hasChanges).toBe(true);
    expect(polled.data.cursor).toBe("2026-12-06T13:00:00.000Z");

    groupMembersGetByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(realtimeController.poll({ groupId: GROUP_ID })).rejects.toThrow(AccessDeniedError);
  });
});
