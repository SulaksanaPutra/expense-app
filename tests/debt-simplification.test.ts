import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { MEMBER_ROLE, MEMBER_STATUS, SPLIT_METHOD, type GroupDebt, type User } from "@/types";

const { getClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: getClientMock,
    getUserId: getUserIdMock,
  },
}));

import { groupDebtsController } from "@/controllers/group-debts.controller";
import {
  computeEqualSplit,
  computePercentageSplit,
  computeSharesSplit,
  resolveSplitBreakdown,
} from "@/lib/expense-splits";
import { groupDebtsService } from "@/services/group-debts.service";

const GRP_APT4B = "11111111-1111-4111-8111-111111111101";
const GRP_TAHOE = "11111111-1111-4111-8111-111111111102";
const U_ALEX = "22222222-2222-4222-8222-222222222201";
const U_ELENA = "22222222-2222-4222-8222-222222222202";
const U_MARCUS = "22222222-2222-4222-8222-222222222203";
const TS = "2026-12-01T00:00:00.000Z";

function createMockClient(results: Array<{ data: unknown; error: { code?: string; message?: string } | null }>) {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "in", "order", "single"]) {
    builder[method] = vi.fn(() => builder);
  }
  builder.then = (onFulfilled?: (v: unknown) => unknown, onRejected?: (r: unknown) => unknown) => {
    const next = results.shift() ?? { data: [], error: null };
    return Promise.resolve(next).then(onFulfilled, onRejected);
  };
  return wrapSupabaseClient({
    from: vi.fn(() => builder),
    rpc: vi.fn(),
  });
}

describe("expensesService Split Helpers & groupDebtsService / groupDebtsController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(U_ALEX);
  });

  it("computes deterministic equal splits with payer-first penny remainder", () => {
    const splits = computeEqualSplit({
      amountCents: 10000,
      paidBy: U_ALEX,
      participantIds: [U_ELENA, U_ALEX, U_MARCUS],
    });

    expect(splits).toEqual([
      { user_id: U_ELENA, share_cents: 3333, percentage: 33.33 },
      { user_id: U_ALEX, share_cents: 3334, percentage: 33.34 },
      { user_id: U_MARCUS, share_cents: 3333, percentage: 33.33 },
    ]);
    expect(splits.reduce((s, item) => s + item.share_cents, 0)).toBe(10000);
  });

  it("computes percentage, shares, and exact splits while preserving total minor units", () => {
    const pctSplits = computePercentageSplit({
      amountCents: 10000,
      paidBy: U_ALEX,
      participants: [
        { userId: U_ALEX, percentage: 50 },
        { userId: U_ELENA, percentage: 30 },
        { userId: U_MARCUS, percentage: 20 },
      ],
    });
    expect(pctSplits.map((s) => s.share_cents)).toEqual([5000, 3000, 2000]);

    const sharesSplits = computeSharesSplit({
      amountCents: 10000,
      paidBy: U_ALEX,
      participants: [
        { userId: U_ALEX, shares: 1 },
        { userId: U_ELENA, shares: 2 },
        { userId: U_MARCUS, shares: 3 },
      ],
    });
    expect(sharesSplits.reduce((s, item) => s + item.share_cents, 0)).toBe(10000);
    expect(sharesSplits[0].share_cents).toBe(1667);

    const exactSplits = resolveSplitBreakdown({
      amountCents: 9000,
      paidBy: U_ALEX,
      splitMethod: SPLIT_METHOD.EXACT,
      splitBreakdown: [
        { user_id: U_ALEX, share_cents: 4000 },
        { user_id: U_ELENA, share_cents: 5000 },
      ],
      activeMemberIds: [U_ALEX, U_ELENA],
    });
    expect(exactSplits).toEqual([
      { user_id: U_ALEX, share_cents: 4000 },
      { user_id: U_ELENA, share_cents: 5000 },
    ]);
  });

  it("lists per-group and multi-group debts via groupDebtsService", async () => {
    const aptDebt: GroupDebt = {
      id: "33333333-3333-4333-8333-333333333301",
      group_id: GRP_APT4B,
      payer_id: U_ELENA,
      recipient_id: U_ALEX,
      amount_cents: 10000,
      currency: "USD",
      updated_at: TS,
    };
    const tahoeDebt: GroupDebt = {
      id: "33333333-3333-4333-8333-333333333302",
      group_id: GRP_TAHOE,
      payer_id: U_ALEX,
      recipient_id: U_ELENA,
      amount_cents: 4000,
      currency: "USD",
      updated_at: TS,
    };

    getClientMock.mockResolvedValueOnce(createMockClient([{ data: [aptDebt], error: null }]));
    const singleGroup = await groupDebtsService.listByGroup(GRP_APT4B);
    expect(singleGroup).toEqual([aptDebt]);

    getClientMock.mockResolvedValueOnce(createMockClient([{ data: [aptDebt, tahoeDebt], error: null }]));
    const multiGroup = await groupDebtsService.listByGroups([GRP_APT4B, GRP_TAHOE]);
    expect(multiGroup).toHaveLength(2);
  });

  it("hydrates payer and recipient UserResource in groupDebtsController.list", async () => {
    const debts: GroupDebt[] = [
      {
        id: "33333333-3333-4333-8333-333333333301",
        group_id: GRP_APT4B,
        payer_id: U_ELENA,
        recipient_id: U_ALEX,
        amount_cents: 29000,
        currency: "USD",
        updated_at: TS,
      },
    ];
    const users: User[] = [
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
        created_at: TS,
        updated_at: TS,
      },
    ];

    getClientMock.mockResolvedValue(
      createMockClient([
        {
          data: {
            group_id: GRP_APT4B,
            user_id: U_ALEX,
            role: MEMBER_ROLE.ADMIN,
            status: MEMBER_STATUS.ACTIVE,
            share_percentage: 50,
            share_units: 1,
            joined_at: TS,
          },
          error: null,
        },
        { data: debts, error: null },
        { data: users, error: null },
      ]),
    );

    const res = await groupDebtsController.list({ groupId: GRP_APT4B });
    expect(res.data).toHaveLength(1);
    expect(res.data[0].payer.fullName).toBe("Elena Rostova");
    expect(res.data[0].recipient.fullName).toBe("Alex Rivera");
    expect(res.data[0].amountCents).toBe(29000);
  });
});
