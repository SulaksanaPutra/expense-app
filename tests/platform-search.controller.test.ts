import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DatabaseOperationError,
  RecordNotFoundError,
} from "@/lib/errors";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_METHOD,
  SPLIT_MODE,
  type Expense,
  type Group,
  type GroupMember,
} from "@/types";

const {
  getUserIdMock,
  groupMembersListByUserMock,
  groupsListByIdsMock,
  expensesListMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  groupMembersListByUserMock: vi.fn(),
  groupsListByIdsMock: vi.fn(),
  expensesListMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: { getUserId: getUserIdMock },
}));
vi.mock("@/services/group-members.service", () => ({
  groupMembersService: { listByUser: groupMembersListByUserMock },
}));
vi.mock("@/services/groups.service", () => ({
  groupsService: { listByIds: groupsListByIdsMock },
}));
vi.mock("@/services/expenses.service", () => ({
  expensesService: { list: expensesListMock },
}));

import { searchController } from "@/controllers/search.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "22222222-2222-4222-8222-222222222222";
const ARCHIVED_GROUP_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_EXPENSE_ID = "55555555-5555-4555-8555-555555555555";
const TS = "2026-12-05T10:00:00.000Z";

const MOCK_GROUP: Group = {
  id: GROUP_ID, name: "House", slug: "house", group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME, status: GROUP_STATUS.ACTIVE, base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL, operational_budget_cents: null, billing_cycle_anchor_day: 15,
  cycle_reset_day: 1, trip_auto_archive_enabled: false, trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true, zero_balance_since: null,
  lease_prompt_snoozed_until: null, archived_at: null, archived_by: null,
  invite_token: "inv-1", invite_token_version: 1, created_by: USER_ID,
  created_at: TS, updated_at: TS,
};

const MOCK_ARCHIVED_GROUP: Group = {
  ...MOCK_GROUP, id: ARCHIVED_GROUP_ID, name: "Old Trip", slug: "old-trip", status: GROUP_STATUS.ARCHIVED,
};

const MOCK_MEMBERSHIP: GroupMember = {
  group_id: GROUP_ID, user_id: USER_ID, role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE, share_percentage: 50, share_units: 1, joined_at: TS,
};

const MOCK_EXPENSE: Expense = {
  id: EXPENSE_ID, group_id: GROUP_ID, created_by: USER_ID, paid_by: USER_ID,
  description: "House Internet", category: "Housing & Utilities", expense_date: "2026-12-10",
  amount_cents: 6500, currency: "USD", split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [{ user_id: USER_ID, share_cents: 6500 }], receipt_url: null,
  is_locked: false, deleted_at: null, created_at: TS, updated_at: TS,
};

describe("searchController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
  });

  it("scopes results to active user memberships and computes cycle slugs", async () => {
    groupMembersListByUserMock.mockResolvedValue([
      MOCK_MEMBERSHIP,
      { ...MOCK_MEMBERSHIP, group_id: ARCHIVED_GROUP_ID, status: MEMBER_STATUS.ACTIVE },
      { ...MOCK_MEMBERSHIP, group_id: "77777777-7777-4777-8777-777777777777", status: MEMBER_STATUS.FORMER_MEMBER },
    ]);
    groupsListByIdsMock.mockResolvedValue([MOCK_GROUP, MOCK_ARCHIVED_GROUP]);
    expensesListMock.mockResolvedValue({
      expenses: [MOCK_EXPENSE, { ...MOCK_EXPENSE, id: OTHER_EXPENSE_ID, group_id: ARCHIVED_GROUP_ID }],
      totalCount: 2,
    });

    const res = await searchController.search({ q: "House" });
    expect(res.data.groups).toHaveLength(1);
    expect(res.data.groups[0].id).toBe(GROUP_ID);
    expect(res.data.expenses).toHaveLength(1);
    expect(res.data.expenses[0]).toMatchObject({
      id: EXPENSE_ID, groupName: "House", cycleSlug: "2026-11",
    });
  });

  it("returns empty lists when memberships are empty and propagates RecordNotFoundError and unexpected errors", async () => {
    groupMembersListByUserMock.mockResolvedValueOnce([]);
    const emptyRes = await searchController.search({ q: "anything" });
    expect(emptyRes.data).toEqual({ groups: [], expenses: [] });

    groupMembersListByUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(searchController.search({ q: "anything" })).rejects.toThrow(RecordNotFoundError);

    groupMembersListByUserMock.mockResolvedValueOnce([MOCK_MEMBERSHIP]);
    groupsListByIdsMock.mockResolvedValueOnce([MOCK_GROUP]);
    expensesListMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(searchController.search({ q: "House" })).rejects.toThrow(RecordNotFoundError);

    groupMembersListByUserMock.mockRejectedValueOnce(new DatabaseOperationError({ code: "DB_DOWN" }));
    await expect(searchController.search({ q: "House" })).rejects.toThrow(DatabaseOperationError);
  });
});
