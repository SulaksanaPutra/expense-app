import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DomainConflictError,
  ValidationError,
} from "@/lib/errors";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  type Group,
  type GroupBalance,
  type GroupMember,
} from "@/types";

const {
  getUserIdMock,
  removeAccountMock,
  listMembersByUserMock,
  listBalancesByUserMock,
  listGroupsByIdsMock,
  deleteAccountAtomicMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  removeAccountMock: vi.fn(),
  listMembersByUserMock: vi.fn(),
  listBalancesByUserMock: vi.fn(),
  listGroupsByIdsMock: vi.fn(),
  deleteAccountAtomicMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/account.service", () => ({
  accountService: {
    remove: removeAccountMock,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    listByUser: listMembersByUserMock,
  },
}));

vi.mock("@/services/group-balances.service", () => ({
  groupBalancesService: {
    listByUser: listBalancesByUserMock,
  },
}));

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    listByIds: listGroupsByIdsMock,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    deleteAccountAtomic: deleteAccountAtomicMock,
  },
}));

import { accountController } from "@/controllers/account.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_A_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_B_ID = "33333333-3333-4333-8333-333333333333";

function makeGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: GROUP_A_ID,
    name: "Apt 4B",
    slug: "apt-4b",
    group_type: GROUP_TYPE.RESIDENTIAL,
    category: GROUP_CATEGORY.HOME,
    status: GROUP_STATUS.ACTIVE,
    base_currency: "USD",
    split_mode: SPLIT_MODE.EQUAL,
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
    invite_token: "invite-token",
    invite_token_version: 1,
    created_by: USER_ID,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeMembership(overrides: Partial<GroupMember> = {}): GroupMember {
  return {
    group_id: GROUP_A_ID,
    user_id: USER_ID,
    role: MEMBER_ROLE.ADMIN,
    status: MEMBER_STATUS.ACTIVE,
    share_percentage: 50,
    share_units: 1,
    joined_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeBalance(overrides: Partial<GroupBalance> = {}): GroupBalance {
  return {
    group_id: GROUP_A_ID,
    user_id: USER_ID,
    currency: "USD",
    balance_cents: 0,
    unsettled_expense_count: 0,
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("accountController", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    removeAccountMock.mockResolvedValue(undefined);
    deleteAccountAtomicMock.mockResolvedValue({
      deleted_user_id: USER_ID,
      anonymized: false,
    });
  });

  it("returns AccountStatusResource with unsettledGroups filtered via DTO transformer", async () => {
    listMembersByUserMock.mockResolvedValueOnce([
      makeMembership({ group_id: GROUP_A_ID }),
      makeMembership({ group_id: GROUP_B_ID, role: MEMBER_ROLE.MEMBER }),
    ]);
    listBalancesByUserMock.mockResolvedValueOnce([
      makeBalance({ group_id: GROUP_A_ID, balance_cents: 2500 }),
      makeBalance({ group_id: GROUP_B_ID, balance_cents: 0 }),
    ]);
    listGroupsByIdsMock.mockResolvedValueOnce([
      makeGroup({ id: GROUP_A_ID, name: "Apt 4B" }),
      makeGroup({ id: GROUP_B_ID, name: "Weekend Trip" }),
    ]);

    const response = await accountController.getStatus();

    expect(listMembersByUserMock).toHaveBeenCalledWith(USER_ID);
    expect(listBalancesByUserMock).toHaveBeenCalledWith(USER_ID);
    expect(listGroupsByIdsMock).toHaveBeenCalledWith([GROUP_A_ID, GROUP_B_ID]);
    expect(response.data.canDelete).toBe(false);
    expect(response.data.balances).toHaveLength(2);
    expect(response.data.unsettledGroups).toEqual([
      {
        groupId: GROUP_A_ID,
        groupName: "Apt 4B",
        groupStatus: GROUP_STATUS.ACTIVE,
        baseCurrency: "USD",
        memberStatus: MEMBER_STATUS.ACTIVE,
        role: MEMBER_ROLE.ADMIN,
        balanceCents: 2500,
      },
    ]);
  });

  it("skips groups lookup when user has no group memberships", async () => {
    listMembersByUserMock.mockResolvedValueOnce([]);
    listBalancesByUserMock.mockResolvedValueOnce([]);

    const response = await accountController.getStatus();

    expect(listGroupsByIdsMock).not.toHaveBeenCalled();
    expect(response).toEqual({
      data: {
        canDelete: true,
        balances: [],
        unsettledGroups: [],
      },
    });
  });

  it("blocks auth user deletion when deleteAccountAtomic fails with DomainConflictError", async () => {
    deleteAccountAtomicMock.mockRejectedValueOnce(
      new DomainConflictError({ code: "UNSETTLED_BALANCES" }),
    );

    await expect(
      accountController.remove({ confirm: true }),
    ).rejects.toThrow(DomainConflictError);

    expect(deleteAccountAtomicMock).toHaveBeenCalledWith(USER_ID);
    expect(removeAccountMock).not.toHaveBeenCalled();
  });

  it("executes atomic DB deletion before auth user deletion on success", async () => {
    const callOrder: string[] = [];
    deleteAccountAtomicMock.mockImplementationOnce(async () => {
      callOrder.push("atomic");
      return { deleted_user_id: USER_ID, anonymized: true };
    });
    removeAccountMock.mockImplementationOnce(async () => {
      callOrder.push("auth");
    });

    const response = await accountController.remove({ confirm: true });

    expect(callOrder).toEqual(["atomic", "auth"]);
    expect(deleteAccountAtomicMock).toHaveBeenCalledWith(USER_ID);
    expect(removeAccountMock).toHaveBeenCalledWith(USER_ID);
    expect(response).toEqual({
      data: {
        deletedUserId: USER_ID,
      },
    });
  });

  it("validates deleteAccount input with Zod", async () => {
    await expect(
      accountController.remove({ confirm: "yes" }),
    ).rejects.toThrow(ValidationError);

    expect(deleteAccountAtomicMock).not.toHaveBeenCalled();
    expect(removeAccountMock).not.toHaveBeenCalled();
  });
});
