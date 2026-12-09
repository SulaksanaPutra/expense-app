import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminServiceNotConfiguredError,
  DatabaseOperationError,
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
  getAdminClientMock,
  deleteUserMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getAdminClientMock: vi.fn(),
  deleteUserMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: getUserIdMock,
    getAdminClient: getAdminClientMock,
  },
}));

import { buildAccountStatus } from "@/lib/account";
import { accountService } from "@/services/account.service";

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

describe("accountService", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    deleteUserMock.mockResolvedValue({ data: { user: null }, error: null });
    getAdminClientMock.mockResolvedValue({
      auth: {
        admin: {
          deleteUser: deleteUserMock,
        },
      },
    });
  });

  it("assembles empty account status with canDelete=true when user has no memberships", () => {
    const result = buildAccountStatus({
      memberships: [],
      groups: [],
      groupBalances: [],
    });

    expect(result).toEqual({
      canDelete: true,
      balances: [],
    });
  });

  it("computes canDelete=false when any group balance is non-zero", () => {
    const result = buildAccountStatus({
      memberships: [
        makeMembership({ group_id: GROUP_A_ID, role: MEMBER_ROLE.ADMIN }),
        makeMembership({ group_id: GROUP_B_ID, role: MEMBER_ROLE.MEMBER }),
      ],
      groups: [
        makeGroup({ id: GROUP_A_ID, name: "Apt 4B", base_currency: "USD" }),
        makeGroup({
          id: GROUP_B_ID,
          name: "Bali Trip",
          base_currency: "EUR",
          status: GROUP_STATUS.ARCHIVED,
        }),
      ],
      groupBalances: [
        makeBalance({ group_id: GROUP_A_ID, balance_cents: -1250 }),
        makeBalance({ group_id: GROUP_B_ID, balance_cents: 0 }),
      ],
    });

    expect(result.canDelete).toBe(false);
    expect(result.balances).toEqual([
      {
        groupId: GROUP_A_ID,
        groupName: "Apt 4B",
        groupStatus: GROUP_STATUS.ACTIVE,
        baseCurrency: "USD",
        memberStatus: MEMBER_STATUS.ACTIVE,
        role: MEMBER_ROLE.ADMIN,
        balanceCents: -1250,
      },
      {
        groupId: GROUP_B_ID,
        groupName: "Bali Trip",
        groupStatus: GROUP_STATUS.ARCHIVED,
        baseCurrency: "EUR",
        memberStatus: MEMBER_STATUS.ACTIVE,
        role: MEMBER_ROLE.MEMBER,
        balanceCents: 0,
      },
    ]);
  });

  it("deletes auth user via admin client", async () => {
    await accountService.remove(USER_ID);

    expect(getAdminClientMock).toHaveBeenCalledTimes(1);
    expect(deleteUserMock).toHaveBeenCalledWith(USER_ID);
  });

  it("throws DatabaseOperationError when auth admin deleteUser returns an error", async () => {
    deleteUserMock.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Auth deletion failed" },
    });

    await expect(accountService.remove(USER_ID)).rejects.toThrow(
      DatabaseOperationError,
    );
  });

  it("propagates AdminServiceNotConfiguredError when admin client is unavailable", async () => {
    getAdminClientMock.mockRejectedValueOnce(
      new AdminServiceNotConfiguredError(),
    );

    await expect(accountService.remove(USER_ID)).rejects.toThrow(
      AdminServiceNotConfiguredError,
    );
  });
});
