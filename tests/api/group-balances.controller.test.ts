import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GroupBalance, User } from "@/types";

const { getUserIdMock, listBalancesByUserMock, listUsersByIdsMock } =
  vi.hoisted(() => ({
    getUserIdMock: vi.fn(),
    listBalancesByUserMock: vi.fn(),
    listUsersByIdsMock: vi.fn(),
  }));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/group-balances.service", () => ({
  groupBalancesService: {
    listByUser: listBalancesByUserMock,
  },
}));

vi.mock("@/services/users.service", () => ({
  usersService: {
    listByIds: listUsersByIdsMock,
  },
}));

import { groupBalancesController } from "@/controllers/group-balances.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_A_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_B_ID = "33333333-3333-4333-8333-333333333333";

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

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: USER_ID,
    full_name: "Alex Rivera",
    email: "alex@example.com",
    phone_number: null,
    phone_verified: false,
    timezone: "UTC",
    base_currency: "USD",
    display_currency: "USD",
    personal_share_cap_cents: null,
    is_guest: false,
    guest_created_by: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("groupBalancesController.listByUser", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
  });

  it("returns hydrated GroupBalanceResource rows for the authenticated user", async () => {
    listBalancesByUserMock.mockResolvedValueOnce([
      makeBalance({
        group_id: GROUP_A_ID,
        balance_cents: 2500,
        unsettled_expense_count: 2,
      }),
      makeBalance({
        group_id: GROUP_B_ID,
        balance_cents: 0,
        unsettled_expense_count: 0,
      }),
    ]);
    listUsersByIdsMock.mockResolvedValueOnce([makeUser()]);

    const response = await groupBalancesController.listByUser();

    expect(getUserIdMock).toHaveBeenCalledTimes(1);
    expect(listBalancesByUserMock).toHaveBeenCalledWith(USER_ID);
    expect(listUsersByIdsMock).toHaveBeenCalledWith([USER_ID]);
    expect(response.meta).toEqual({ totalCount: 2 });
    expect(response.data).toHaveLength(2);
    expect(response.data[0]?.groupId).toBe(GROUP_A_ID);
    expect(response.data[0]?.balanceCents).toBe(2500);
    expect(response.data[0]?.user.fullName).toBe("Alex Rivera");
    expect(response.data[1]?.groupId).toBe(GROUP_B_ID);
    expect(response.data[1]?.balanceCents).toBe(0);
  });

  it("returns an empty list without calling usersService when user has no balances", async () => {
    listBalancesByUserMock.mockResolvedValueOnce([]);

    const response = await groupBalancesController.listByUser();

    expect(listUsersByIdsMock).not.toHaveBeenCalled();
    expect(response).toEqual({
      data: [],
      meta: { totalCount: 0 },
    });
  });
});
