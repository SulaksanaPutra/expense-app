import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { MEMBER_ROLE, MEMBER_STATUS, type GroupDebt, type User } from "@/types";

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

const GRP_APT4B = "11111111-1111-4111-8111-111111111101";
const U_ALEX = "22222222-2222-4222-8222-222222222201";
const U_ELENA = "22222222-2222-4222-8222-222222222202";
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

describe("groupDebtsController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(U_ALEX);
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
