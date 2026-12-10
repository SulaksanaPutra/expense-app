import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MEMBER_ROLE,
  MEMBER_STATUS,
  type GroupDebt,
  type User,
} from "@/types";

const {
  getUserIdMock,
  getByGroupAndUserMock,
  listDebtsByGroupMock,
  listUsersByIdsMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  listDebtsByGroupMock: vi.fn(),
  listUsersByIdsMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    getByGroupAndUser: getByGroupAndUserMock,
  },
}));

vi.mock("@/services/group-debts.service", () => ({
  groupDebtsService: {
    listByGroup: listDebtsByGroupMock,
  },
}));

vi.mock("@/services/users.service", () => ({
  usersService: {
    listByIds: listUsersByIdsMock,
  },
}));

import { groupDebtsController } from "@/controllers/group-debts.controller";

const GRP_AUTO = "11111111-1111-4111-8111-111111111101";
const U_ALEX = "22222222-2222-4222-8222-222222222201";
const U_ELENA = "22222222-2222-4222-8222-222222222202";
const DEBT_ID = "44444444-4444-4444-8444-444444444401";
const TS = "2026-12-01T00:00:00.000Z";

const SAMPLE_USERS: User[] = [
  {
    id: U_ALEX,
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
    created_at: TS,
    updated_at: TS,
  },
  {
    id: U_ELENA,
    full_name: "Elena Rostova",
    email: "elena@example.com",
    phone_number: null,
    phone_verified: false,
    timezone: "UTC",
    base_currency: "USD",
    display_currency: "USD",
    personal_share_cap_cents: null,
    is_guest: false,
    guest_created_by: null,
    created_at: TS,
    updated_at: TS,
  },
];

describe("Issue #116 — Group Debts Controller", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns hydrated GroupDebtResource[] via groupDebtsController.list", async () => {
    const debts: GroupDebt[] = [
      {
        id: DEBT_ID,
        group_id: GRP_AUTO,
        payer_id: U_ELENA,
        recipient_id: U_ALEX,
        amount_cents: 4500,
        currency: "USD",
        updated_at: TS,
      },
    ];
    getUserIdMock.mockResolvedValue(U_ALEX);
    getByGroupAndUserMock.mockResolvedValue({
      group_id: GRP_AUTO,
      user_id: U_ALEX,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 50,
      share_units: 1,
      joined_at: TS,
    });
    listDebtsByGroupMock.mockResolvedValue(debts);
    listUsersByIdsMock.mockResolvedValue(SAMPLE_USERS);

    const res = await groupDebtsController.list({ groupId: GRP_AUTO });

    expect(res.data).toHaveLength(1);
    expect(res.data[0]).toMatchObject({
      id: DEBT_ID,
      groupId: GRP_AUTO,
      payerId: U_ELENA,
      recipientId: U_ALEX,
      amountCents: 4500,
      payer: { id: U_ELENA, fullName: "Elena Rostova" },
      recipient: { id: U_ALEX, fullName: "Alex Rivera" },
    });
    expect(res.meta?.totalCount).toBe(1);
  });
});
