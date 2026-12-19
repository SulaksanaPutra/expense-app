import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseOperationError, RecordNotFoundError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_INVITE_STATUS,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SETTLEMENT_HANDLE_PROVIDER,
  SPLIT_MODE,
  type Group,
  type GroupBalance,
  type GroupCycleSummary,
  type GroupDebt,
  type GroupInvite,
  type GroupMember,
  type GroupSetting,
  type SettlementHandle,
} from "@/types";

const { getClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
  },
}));

import { groupBalancesService } from "@/services/group-balances.service";
import { groupCycleSummariesService } from "@/services/group-cycle-summaries.service";
import { groupDebtsService } from "@/services/group-debts.service";
import { groupInvitesService } from "@/services/group-invites.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupSettingsService } from "@/services/group-settings.service";
import { groupsService } from "@/services/groups.service";
import { settlementHandlesService } from "@/services/settlement-handles.service";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

type CallEntry = { method: string; args: unknown[] };

const BUILDER_METHODS = [
  "select",
  "insert",
  "update",
  "upsert",
  "delete",
  "eq",
  "neq",
  "in",
  "is",
  "gte",
  "lt",
  "lte",
  "ilike",
  "or",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createMockSupabase(results: MockSupabaseResult[]) {
  const calls: CallEntry[] = [];
  const queue = [...results];
  const nextResult = (): MockSupabaseResult =>
    queue.length > 0
      ? (queue.shift() as MockSupabaseResult)
      : { data: null, error: null };

  const builder: Record<string, unknown> = {};
  for (const method of BUILDER_METHODS) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(nextResult()).then(onFulfilled, onRejected);

  const rawClient = {
    from: vi.fn((table: string) => {
      calls.push({ method: "from", args: [table] });
      return builder;
    }),
    rpc: vi.fn((fn: string, args?: unknown) => {
      calls.push({ method: "rpc", args: [fn, args] });
      return builder;
    }),
  };

  return { client: wrapSupabaseClient(rawClient), calls };
}

function mockUserClient(results: MockSupabaseResult[]): CallEntry[] {
  const { client, calls } = createMockSupabase(results);
  getClientMock.mockResolvedValueOnce(client);
  return calls;
}

const GROUP_1 = "11111111-1111-4111-8111-111111111111";
const GROUP_2 = "11111111-1111-4111-8111-111111111112";
const USER_1 = "22222222-2222-4222-8222-222222222222";
const USER_2 = "33333333-3333-4333-8333-333333333333";
const INVITE_ID = "44444444-4444-4444-8444-444444444444";
const DEBT_ID = "55555555-5555-4555-8555-555555555555";
const HANDLE_ID = "66666666-6666-4666-8666-666666666666";
const FIXED_NOW = "2026-12-18T12:00:00.000Z";

const SAMPLE_BALANCE: GroupBalance = {
  group_id: GROUP_1,
  user_id: USER_1,
  currency: "USD",
  balance_cents: 4500,
  unsettled_expense_count: 2,
  updated_at: FIXED_NOW,
};

const SAMPLE_SUMMARY: GroupCycleSummary = {
  id: "77777777-7777-4777-8777-777777777777",
  group_id: GROUP_1,
  billing_cycle_id: null,
  cycle_slug: "2026-12",
  currency: "USD",
  total_expenses_cents: 12000,
  total_settled_cents: 4500,
  transaction_count: 4,
  category_totals: [],
  member_totals: [],
  updated_at: FIXED_NOW,
};

const SAMPLE_DEBT: GroupDebt = {
  id: DEBT_ID,
  group_id: GROUP_1,
  payer_id: USER_2,
  recipient_id: USER_1,
  amount_cents: 4500,
  currency: "USD",
  updated_at: FIXED_NOW,
};

const SAMPLE_INVITE: GroupInvite = {
  id: INVITE_ID,
  group_id: GROUP_1,
  invited_email: "alice@example.com",
  invited_by: USER_1,
  token: "invite-tok-123",
  status: GROUP_INVITE_STATUS.PENDING,
  expires_at: FIXED_NOW,
  created_at: FIXED_NOW,
};

const SAMPLE_MEMBER: GroupMember = {
  group_id: GROUP_1,
  user_id: USER_1,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: FIXED_NOW,
};

const SAMPLE_SETTING: GroupSetting = {
  group_id: GROUP_1,
  auto_settle_on_reset: true,
  allow_any_member_add_expense: false,
  require_receipt_over_100: true,
  send_cycle_close_reminders: false,
  updated_at: FIXED_NOW,
};

const SAMPLE_GROUP: Group = {
  id: GROUP_1,
  name: "Beach House",
  slug: "beach-house",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
  operational_budget_cents: 100_000,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  trip_auto_archive_enabled: true,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  invite_token: "tok",
  invite_token_version: 1,
  created_by: USER_1,
  created_at: FIXED_NOW,
  updated_at: FIXED_NOW,
};

const SAMPLE_HANDLE: SettlementHandle = {
  id: HANDLE_ID,
  user_id: USER_1,
  provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
  handle: "@alice",
  display_note: "Primary",
  is_default: true,
  created_at: FIXED_NOW,
  updated_at: FIXED_NOW,
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("groupBalancesService mutation coverage", () => {
  it("listByGroup queries group_balances ordered by user_id asc", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_BALANCE], error: null }]);
    expect(await groupBalancesService.listByGroup(GROUP_1)).toEqual([
      SAMPLE_BALANCE,
    ]);
    expect(calls).toEqual([
      { method: "from", args: ["group_balances"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "order", args: ["user_id", { ascending: true }] },
    ]);
  });

  it("listByUser queries group_balances ordered by group_id asc", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_BALANCE], error: null }]);
    expect(await groupBalancesService.listByUser(USER_1)).toEqual([
      SAMPLE_BALANCE,
    ]);
    expect(calls).toEqual([
      { method: "from", args: ["group_balances"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["user_id", USER_1] },
      { method: "order", args: ["group_id", { ascending: true }] },
    ]);
  });

  it("listByGroups deduplicates groupIds and orders by group_id asc", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_BALANCE], error: null }]);
    expect(
      await groupBalancesService.listByGroups([GROUP_1, GROUP_2, GROUP_1]),
    ).toEqual([SAMPLE_BALANCE]);
    expect(calls).toEqual([
      { method: "from", args: ["group_balances"] },
      { method: "select", args: ["*"] },
      { method: "in", args: ["group_id", [GROUP_1, GROUP_2]] },
      { method: "order", args: ["group_id", { ascending: true }] },
    ]);
  });
});

describe("groupCycleSummariesService mutation coverage", () => {
  it("list queries group_cycle_summaries without cycleSlug by default", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_SUMMARY], error: null }]);
    expect(await groupCycleSummariesService.list(GROUP_1)).toEqual([
      SAMPLE_SUMMARY,
    ]);
    expect(calls).toEqual([
      { method: "from", args: ["group_cycle_summaries"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "order", args: ["cycle_slug", { ascending: false }] },
    ]);
  });

  it("list filters by cycleSlug when provided", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_SUMMARY], error: null }]);
    expect(
      await groupCycleSummariesService.list(GROUP_1, { cycleSlug: "2026-12" }),
    ).toEqual([SAMPLE_SUMMARY]);
    expect(calls).toEqual([
      { method: "from", args: ["group_cycle_summaries"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "eq", args: ["cycle_slug", "2026-12"] },
      { method: "order", args: ["cycle_slug", { ascending: false }] },
    ]);
  });
});

describe("groupDebtsService mutation coverage", () => {
  it("listByGroup queries group_debts ordered by amount_cents desc", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_DEBT], error: null }]);
    expect(await groupDebtsService.listByGroup(GROUP_1)).toEqual([SAMPLE_DEBT]);
    expect(calls).toEqual([
      { method: "from", args: ["group_debts"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "order", args: ["amount_cents", { ascending: false }] },
    ]);
  });

  it("listByGroups deduplicates groupIds and orders by amount_cents desc", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_DEBT], error: null }]);
    expect(
      await groupDebtsService.listByGroups([GROUP_1, GROUP_2, GROUP_1]),
    ).toEqual([SAMPLE_DEBT]);
    expect(calls).toEqual([
      { method: "from", args: ["group_debts"] },
      { method: "select", args: ["*"] },
      { method: "in", args: ["group_id", [GROUP_1, GROUP_2]] },
      { method: "order", args: ["amount_cents", { ascending: false }] },
    ]);
  });

  it("findByGroups returns debts on success, [] on RecordNotFoundError, and rethrows other errors", async () => {
    mockUserClient([{ data: [SAMPLE_DEBT], error: null }]);
    expect(await groupDebtsService.findByGroups([GROUP_1])).toEqual([
      SAMPLE_DEBT,
    ]);

    mockUserClient([{ data: [], error: null }]);
    expect(await groupDebtsService.findByGroups([GROUP_1])).toEqual([]);

    mockUserClient([
      { data: null, error: { code: "XX000", message: "boom" } },
    ]);
    await expect(
      groupDebtsService.findByGroups([GROUP_1]),
    ).rejects.toBeInstanceOf(DatabaseOperationError);
  });
});

describe("groupInvitesService mutation coverage", () => {
  it("listByGroup paginates invites ordered by created_at desc and handles count fallback", async () => {
    const calls = mockUserClient([
      { data: [SAMPLE_INVITE], error: null, count: null },
    ]);
    const res = await groupInvitesService.listByGroup(GROUP_1, {
      page: 2,
      pageSize: 5,
    });
    expect(res).toEqual({ invites: [SAMPLE_INVITE], totalCount: 1 });
    expect(calls).toEqual([
      { method: "from", args: ["group_invites"] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "order", args: ["created_at", { ascending: false }] },
      { method: "range", args: [5, 9] },
    ]);

    mockUserClient([{ data: [SAMPLE_INVITE], error: null, count: 9 }]);
    const resCount = await groupInvitesService.listByGroup(GROUP_1);
    expect(resCount.totalCount).toBe(9);
  });

  it("getById queries with and without groupId, and getByToken queries by token", async () => {
    const callsNoGroup = mockUserClient([{ data: SAMPLE_INVITE, error: null }]);
    expect(await groupInvitesService.getById(INVITE_ID)).toEqual(SAMPLE_INVITE);
    expect(callsNoGroup).toEqual([
      { method: "from", args: ["group_invites"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", INVITE_ID] },
      { method: "single", args: [] },
    ]);

    const callsWithGroup = mockUserClient([
      { data: SAMPLE_INVITE, error: null },
    ]);
    expect(await groupInvitesService.getById(INVITE_ID, GROUP_1)).toEqual(
      SAMPLE_INVITE,
    );
    expect(callsWithGroup).toEqual([
      { method: "from", args: ["group_invites"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", INVITE_ID] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "single", args: [] },
    ]);

    const callsToken = mockUserClient([{ data: SAMPLE_INVITE, error: null }]);
    expect(await groupInvitesService.getByToken("invite-tok-123")).toEqual(
      SAMPLE_INVITE,
    );
    expect(callsToken).toEqual([
      { method: "from", args: ["group_invites"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["token", "invite-tok-123"] },
      { method: "single", args: [] },
    ]);
  });

  it("create defaults status to PENDING and preserves explicit status", async () => {
    const callsDefault = mockUserClient([{ data: SAMPLE_INVITE, error: null }]);
    await groupInvitesService.create({
      group_id: GROUP_1,
      invited_email: "alice@example.com",
      invited_by: USER_1,
      token: "tok",
      expires_at: FIXED_NOW,
    });
    expect(callsDefault).toEqual([
      { method: "from", args: ["group_invites"] },
      {
        method: "insert",
        args: [
          {
            group_id: GROUP_1,
            invited_email: "alice@example.com",
            invited_by: USER_1,
            token: "tok",
            expires_at: FIXED_NOW,
            status: GROUP_INVITE_STATUS.PENDING,
          },
        ],
      },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsExplicit = mockUserClient([
      {
        data: { ...SAMPLE_INVITE, status: GROUP_INVITE_STATUS.ACCEPTED },
        error: null,
      },
    ]);
    await groupInvitesService.create({
      group_id: GROUP_1,
      invited_email: "alice@example.com",
      invited_by: USER_1,
      token: "tok",
      expires_at: FIXED_NOW,
      status: GROUP_INVITE_STATUS.ACCEPTED,
    });
    expect(callsExplicit[1]).toEqual({
      method: "insert",
      args: [
        {
          group_id: GROUP_1,
          invited_email: "alice@example.com",
          invited_by: USER_1,
          token: "tok",
          expires_at: FIXED_NOW,
          status: GROUP_INVITE_STATUS.ACCEPTED,
        },
      ],
    });
  });

  it("revoke and accept update pending invites with exact filters", async () => {
    const callsRevoke = mockUserClient([
      {
        data: { ...SAMPLE_INVITE, status: GROUP_INVITE_STATUS.REVOKED },
        error: null,
      },
    ]);
    expect(await groupInvitesService.revoke(GROUP_1, INVITE_ID)).toMatchObject({
      status: GROUP_INVITE_STATUS.REVOKED,
    });
    expect(callsRevoke).toEqual([
      { method: "from", args: ["group_invites"] },
      { method: "update", args: [{ status: GROUP_INVITE_STATUS.REVOKED }] },
      { method: "eq", args: ["id", INVITE_ID] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "eq", args: ["status", GROUP_INVITE_STATUS.PENDING] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsAccept = mockUserClient([
      {
        data: { ...SAMPLE_INVITE, status: GROUP_INVITE_STATUS.ACCEPTED },
        error: null,
      },
    ]);
    expect(await groupInvitesService.accept(INVITE_ID)).toMatchObject({
      status: GROUP_INVITE_STATUS.ACCEPTED,
    });
    expect(callsAccept).toEqual([
      { method: "from", args: ["group_invites"] },
      { method: "update", args: [{ status: GROUP_INVITE_STATUS.ACCEPTED }] },
      { method: "eq", args: ["id", INVITE_ID] },
      { method: "eq", args: ["status", GROUP_INVITE_STATUS.PENDING] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);
  });
});

describe("groupMembersService mutation coverage", () => {
  it("listByGroup, listByGroups, listByUser, listByUserAndGroups, and getByGroupAndUser build exact queries", async () => {
    const callsByGroup = mockUserClient([
      { data: [SAMPLE_MEMBER], error: null, count: null },
    ]);
    expect(
      await groupMembersService.listByGroup(GROUP_1, { page: 2, pageSize: 5 }),
    ).toEqual({ members: [SAMPLE_MEMBER], totalCount: 1 });
    expect(callsByGroup).toEqual([
      { method: "from", args: ["group_members"] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "order", args: ["joined_at", { ascending: true }] },
      { method: "range", args: [5, 9] },
    ]);

    mockUserClient([{ data: [SAMPLE_MEMBER], error: null, count: 4 }]);
    expect((await groupMembersService.listByGroup(GROUP_1)).totalCount).toBe(4);

    const callsByGroups = mockUserClient([
      { data: [SAMPLE_MEMBER], error: null },
    ]);
    expect(
      await groupMembersService.listByGroups([GROUP_1, "", GROUP_2, GROUP_1]),
    ).toEqual([SAMPLE_MEMBER]);
    expect(callsByGroups).toEqual([
      { method: "from", args: ["group_members"] },
      { method: "select", args: ["*"] },
      { method: "in", args: ["group_id", [GROUP_1, GROUP_2]] },
      { method: "order", args: ["joined_at", { ascending: true }] },
    ]);

    const callsByUser = mockUserClient([
      { data: [SAMPLE_MEMBER], error: null },
    ]);
    expect(await groupMembersService.listByUser(USER_1)).toEqual([
      SAMPLE_MEMBER,
    ]);
    expect(callsByUser).toEqual([
      { method: "from", args: ["group_members"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["user_id", USER_1] },
      { method: "order", args: ["joined_at", { ascending: true }] },
    ]);

    const callsUserGroups = mockUserClient([
      { data: [SAMPLE_MEMBER], error: null },
    ]);
    expect(
      await groupMembersService.listByUserAndGroups(USER_1, [
        GROUP_1,
        GROUP_2,
        GROUP_1,
      ]),
    ).toEqual([SAMPLE_MEMBER]);
    expect(callsUserGroups).toEqual([
      { method: "from", args: ["group_members"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["user_id", USER_1] },
      { method: "in", args: ["group_id", [GROUP_1, GROUP_2]] },
    ]);

    const callsSingle = mockUserClient([{ data: SAMPLE_MEMBER, error: null }]);
    expect(
      await groupMembersService.getByGroupAndUser(GROUP_1, USER_1),
    ).toEqual(SAMPLE_MEMBER);
    expect(callsSingle).toEqual([
      { method: "from", args: ["group_members"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "eq", args: ["user_id", USER_1] },
      { method: "single", args: [] },
    ]);
  });

  it("add applies defaults and preserves explicit values; updateRole, update, and remove build exact queries", async () => {
    const callsDefaultAdd = mockUserClient([
      { data: SAMPLE_MEMBER, error: null },
    ]);
    await groupMembersService.add({ group_id: GROUP_1, user_id: USER_2 });
    expect(callsDefaultAdd).toEqual([
      { method: "from", args: ["group_members"] },
      {
        method: "insert",
        args: [
          {
            group_id: GROUP_1,
            user_id: USER_2,
            role: MEMBER_ROLE.MEMBER,
            status: MEMBER_STATUS.ACTIVE,
            share_percentage: 0,
            share_units: 1,
          },
        ],
      },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsExplicitAdd = mockUserClient([
      { data: SAMPLE_MEMBER, error: null },
    ]);
    await groupMembersService.add({
      group_id: GROUP_1,
      user_id: USER_2,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.FORMER_MEMBER,
      share_percentage: 30,
      share_units: 3,
    });
    expect(callsExplicitAdd[1]).toEqual({
      method: "insert",
      args: [
        {
          group_id: GROUP_1,
          user_id: USER_2,
          role: MEMBER_ROLE.ADMIN,
          status: MEMBER_STATUS.FORMER_MEMBER,
          share_percentage: 30,
          share_units: 3,
        },
      ],
    });

    const callsRole = mockUserClient([{ data: SAMPLE_MEMBER, error: null }]);
    expect(
      await groupMembersService.updateRole(GROUP_1, USER_2, MEMBER_ROLE.ADMIN),
    ).toEqual(SAMPLE_MEMBER);
    expect(callsRole).toEqual([
      { method: "from", args: ["group_members"] },
      { method: "update", args: [{ role: MEMBER_ROLE.ADMIN }] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "eq", args: ["user_id", USER_2] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsUpdate = mockUserClient([{ data: SAMPLE_MEMBER, error: null }]);
    expect(
      await groupMembersService.update(GROUP_1, USER_2, {
        share_percentage: 40,
      }),
    ).toEqual(SAMPLE_MEMBER);
    expect(callsUpdate).toEqual([
      { method: "from", args: ["group_members"] },
      { method: "update", args: [{ share_percentage: 40 }] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "eq", args: ["user_id", USER_2] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsRemove = mockUserClient([{ data: SAMPLE_MEMBER, error: null }]);
    expect(await groupMembersService.remove(GROUP_1, USER_2)).toEqual(
      SAMPLE_MEMBER,
    );
    expect(callsRemove).toEqual([
      { method: "from", args: ["group_members"] },
      { method: "delete", args: [] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "eq", args: ["user_id", USER_2] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);
  });
});

describe("groupSettingsService mutation coverage", () => {
  it("getByGroup fetches single settings row by group_id", async () => {
    const calls = mockUserClient([{ data: SAMPLE_SETTING, error: null }]);
    expect(await groupSettingsService.getByGroup(GROUP_1)).toEqual(
      SAMPLE_SETTING,
    );
    expect(calls).toEqual([
      { method: "from", args: ["group_settings"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "single", args: [] },
    ]);
  });

  it("upsert includes only defined fields and sets updated_at with onConflict group_id", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FIXED_NOW));

    const callsFull = mockUserClient([{ data: SAMPLE_SETTING, error: null }]);
    expect(
      await groupSettingsService.upsert(GROUP_1, {
        autoSettleOnReset: false,
        allowAnyMemberAddExpense: true,
        requireReceiptOver100: false,
        sendCycleCloseReminders: true,
      }),
    ).toEqual(SAMPLE_SETTING);
    expect(callsFull).toEqual([
      { method: "from", args: ["group_settings"] },
      {
        method: "upsert",
        args: [
          {
            group_id: GROUP_1,
            auto_settle_on_reset: false,
            allow_any_member_add_expense: true,
            require_receipt_over_100: false,
            send_cycle_close_reminders: true,
            updated_at: FIXED_NOW,
          },
          { onConflict: "group_id" },
        ],
      },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsEmpty = mockUserClient([{ data: SAMPLE_SETTING, error: null }]);
    await groupSettingsService.upsert(GROUP_1, {});
    expect(callsEmpty[1]).toStrictEqual({
      method: "upsert",
      args: [
        { group_id: GROUP_1, updated_at: FIXED_NOW },
        { onConflict: "group_id" },
      ],
    });
  });

  it("update includes only defined fields and updates by group_id", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FIXED_NOW));

    const callsFull = mockUserClient([{ data: SAMPLE_SETTING, error: null }]);
    expect(
      await groupSettingsService.update(GROUP_1, {
        autoSettleOnReset: true,
        allowAnyMemberAddExpense: false,
        requireReceiptOver100: true,
        sendCycleCloseReminders: false,
      }),
    ).toEqual(SAMPLE_SETTING);
    expect(callsFull).toEqual([
      { method: "from", args: ["group_settings"] },
      {
        method: "update",
        args: [
          {
            auto_settle_on_reset: true,
            allow_any_member_add_expense: false,
            require_receipt_over_100: true,
            send_cycle_close_reminders: false,
            updated_at: FIXED_NOW,
          },
        ],
      },
      { method: "eq", args: ["group_id", GROUP_1] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsEmpty = mockUserClient([{ data: SAMPLE_SETTING, error: null }]);
    await groupSettingsService.update(GROUP_1, {});
    expect(callsEmpty[1]).toStrictEqual({
      method: "update",
      args: [{ updated_at: FIXED_NOW }],
    });
  });
});

describe("groupsService mutation coverage", () => {
  it("list supports status filter, sanitized search query, punctuation-only RecordNotFoundError, and count fallback", async () => {
    const callsFiltered = mockUserClient([
      { data: [SAMPLE_GROUP], error: null, count: null },
    ]);
    const res = await groupsService.list({
      status: GROUP_STATUS.ACTIVE,
      q: '  Beach%_\\,()"House  ',
      page: 2,
      pageSize: 10,
    });
    expect(res).toEqual({ groups: [SAMPLE_GROUP], totalCount: 1 });
    expect(callsFiltered).toEqual([
      { method: "from", args: ["groups"] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "order", args: ["created_at", { ascending: true }] },
      { method: "eq", args: ["status", GROUP_STATUS.ACTIVE] },
      {
        method: "or",
        args: ["name.ilike.%Beach       House%,slug.ilike.%Beach       House%"],
      },
      { method: "range", args: [10, 19] },
    ]);

    mockUserClient([]);
    await expect(
      groupsService.list({ q: '  %_\\,()"  ' }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);

    const callsDefault = mockUserClient([
      { data: [SAMPLE_GROUP], error: null, count: 5 },
    ]);
    const resDefault = await groupsService.list();
    expect(resDefault).toEqual({ groups: [SAMPLE_GROUP], totalCount: 5 });
    expect(callsDefault).toEqual([
      { method: "from", args: ["groups"] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "order", args: ["created_at", { ascending: true }] },
      { method: "range", args: [0, 19] },
    ]);
  });

  it("getById, getBySlug, listByIds, update, archive, restore, and remove build exact queries", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FIXED_NOW));

    const callsId = mockUserClient([{ data: SAMPLE_GROUP, error: null }]);
    expect(await groupsService.getById(GROUP_1)).toEqual(SAMPLE_GROUP);
    expect(callsId).toEqual([
      { method: "from", args: ["groups"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", GROUP_1] },
      { method: "single", args: [] },
    ]);

    const callsSlug = mockUserClient([{ data: SAMPLE_GROUP, error: null }]);
    expect(await groupsService.getBySlug("beach-house")).toEqual(SAMPLE_GROUP);
    expect(callsSlug).toEqual([
      { method: "from", args: ["groups"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["slug", "beach-house"] },
      { method: "single", args: [] },
    ]);

    const callsIds = mockUserClient([{ data: [SAMPLE_GROUP], error: null }]);
    expect(
      await groupsService.listByIds([GROUP_1, "", GROUP_2, GROUP_1]),
    ).toEqual([SAMPLE_GROUP]);
    expect(callsIds).toEqual([
      { method: "from", args: ["groups"] },
      { method: "select", args: ["*"] },
      { method: "in", args: ["id", [GROUP_1, GROUP_2]] },
      { method: "order", args: ["created_at", { ascending: true }] },
    ]);

    const callsUpdate = mockUserClient([{ data: SAMPLE_GROUP, error: null }]);
    expect(await groupsService.update(GROUP_1, { name: "Updated" })).toEqual(
      SAMPLE_GROUP,
    );
    expect(callsUpdate).toEqual([
      { method: "from", args: ["groups"] },
      { method: "update", args: [{ name: "Updated", updated_at: FIXED_NOW }] },
      { method: "eq", args: ["id", GROUP_1] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsArchiveMinimal = mockUserClient([
      { data: SAMPLE_GROUP, error: null },
    ]);
    await groupsService.archive(GROUP_1, USER_1);
    expect(callsArchiveMinimal).toEqual([
      { method: "from", args: ["groups"] },
      {
        method: "update",
        args: [
          {
            status: GROUP_STATUS.ARCHIVED,
            archived_at: FIXED_NOW,
            archived_by: USER_1,
            updated_at: FIXED_NOW,
          },
        ],
      },
      { method: "eq", args: ["id", GROUP_1] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsArchiveFull = mockUserClient([
      { data: SAMPLE_GROUP, error: null },
    ]);
    await groupsService.archive(GROUP_1, USER_1, {
      tripAutoArchiveEnabled: false,
      tripAutoArchiveDays: 7,
      residentialLeasePromptEnabled: false,
      leasePromptSnoozedUntil: null,
    });
    expect(callsArchiveFull[1]).toEqual({
      method: "update",
      args: [
        {
          status: GROUP_STATUS.ARCHIVED,
          archived_at: FIXED_NOW,
          archived_by: USER_1,
          updated_at: FIXED_NOW,
          trip_auto_archive_enabled: false,
          trip_auto_archive_days: 7,
          residential_lease_prompt_enabled: false,
          lease_prompt_snoozed_until: null,
        },
      ],
    });

    const callsRestoreDefault = mockUserClient([
      { data: SAMPLE_GROUP, error: null },
    ]);
    await groupsService.restore(GROUP_1);
    expect(callsRestoreDefault).toEqual([
      { method: "from", args: ["groups"] },
      {
        method: "update",
        args: [
          {
            status: GROUP_STATUS.ACTIVE,
            archived_at: null,
            archived_by: null,
            updated_at: FIXED_NOW,
          },
        ],
      },
      { method: "eq", args: ["id", GROUP_1] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsRestoreExplicit = mockUserClient([
      { data: SAMPLE_GROUP, error: null },
    ]);
    await groupsService.restore(GROUP_1, GROUP_STATUS.NEEDS_RATIO_UPDATE);
    expect(callsRestoreExplicit[1]).toEqual({
      method: "update",
      args: [
        {
          status: GROUP_STATUS.NEEDS_RATIO_UPDATE,
          archived_at: null,
          archived_by: null,
          updated_at: FIXED_NOW,
        },
      ],
    });

    const callsRemove = mockUserClient([{ data: SAMPLE_GROUP, error: null }]);
    expect(await groupsService.remove(GROUP_1)).toEqual(SAMPLE_GROUP);
    expect(callsRemove).toEqual([
      { method: "from", args: ["groups"] },
      { method: "delete", args: [] },
      { method: "eq", args: ["id", GROUP_1] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);
  });
});

describe("settlementHandlesService mutation coverage", () => {
  it("listByUser orders by is_default desc then created_at asc, and getById scopes by id and user_id", async () => {
    const callsList = mockUserClient([{ data: [SAMPLE_HANDLE], error: null }]);
    expect(await settlementHandlesService.listByUser(USER_1)).toEqual([
      SAMPLE_HANDLE,
    ]);
    expect(callsList).toEqual([
      { method: "from", args: ["settlement_handles"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["user_id", USER_1] },
      { method: "order", args: ["is_default", { ascending: false }] },
      { method: "order", args: ["created_at", { ascending: true }] },
    ]);

    const callsGet = mockUserClient([{ data: SAMPLE_HANDLE, error: null }]);
    expect(await settlementHandlesService.getById(HANDLE_ID, USER_1)).toEqual(
      SAMPLE_HANDLE,
    );
    expect(callsGet).toEqual([
      { method: "from", args: ["settlement_handles"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", HANDLE_ID] },
      { method: "eq", args: ["user_id", USER_1] },
      { method: "single", args: [] },
    ]);
  });

  it("create trims handle/displayNote, converts blank displayNote to null, and coerces isDefault", async () => {
    const callsTrimmed = mockUserClient([{ data: SAMPLE_HANDLE, error: null }]);
    await settlementHandlesService.create(USER_1, {
      provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
      handle: "  @alice  ",
      displayNote: "  Main  ",
      isDefault: true,
    });
    expect(callsTrimmed).toEqual([
      { method: "from", args: ["settlement_handles"] },
      {
        method: "insert",
        args: [
          {
            user_id: USER_1,
            provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
            handle: "@alice",
            display_note: "Main",
            is_default: true,
          },
        ],
      },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsBlankNote = mockUserClient([
      { data: SAMPLE_HANDLE, error: null },
    ]);
    await settlementHandlesService.create(USER_1, {
      provider: SETTLEMENT_HANDLE_PROVIDER.ZELLE,
      handle: "alice@bank.com",
      displayNote: "   ",
    });
    expect(callsBlankNote[1]).toEqual({
      method: "insert",
      args: [
        {
          user_id: USER_1,
          provider: SETTLEMENT_HANDLE_PROVIDER.ZELLE,
          handle: "alice@bank.com",
          display_note: null,
          is_default: false,
        },
      ],
    });

    const callsUndefinedNote = mockUserClient([
      { data: SAMPLE_HANDLE, error: null },
    ]);
    await settlementHandlesService.create(USER_1, {
      provider: SETTLEMENT_HANDLE_PROVIDER.PAYPAL,
      handle: "@alice",
    });
    expect(callsUndefinedNote[1]).toEqual({
      method: "insert",
      args: [
        {
          user_id: USER_1,
          provider: SETTLEMENT_HANDLE_PROVIDER.PAYPAL,
          handle: "@alice",
          display_note: null,
          is_default: false,
        },
      ],
    });
  });

  it("update builds partial payloads with trimming and remove deletes by id and user_id", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FIXED_NOW));

    const callsFull = mockUserClient([{ data: SAMPLE_HANDLE, error: null }]);
    await settlementHandlesService.update(HANDLE_ID, USER_1, {
      provider: SETTLEMENT_HANDLE_PROVIDER.CASH_APP,
      handle: "  $alice  ",
      displayNote: "  Cash  ",
      isDefault: false,
    });
    expect(callsFull).toEqual([
      { method: "from", args: ["settlement_handles"] },
      {
        method: "update",
        args: [
          {
            provider: SETTLEMENT_HANDLE_PROVIDER.CASH_APP,
            handle: "$alice",
            display_note: "Cash",
            is_default: false,
            updated_at: FIXED_NOW,
          },
        ],
      },
      { method: "eq", args: ["id", HANDLE_ID] },
      { method: "eq", args: ["user_id", USER_1] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);

    const callsBlankNote = mockUserClient([
      { data: SAMPLE_HANDLE, error: null },
    ]);
    await settlementHandlesService.update(HANDLE_ID, USER_1, {
      displayNote: "   ",
    });
    expect(callsBlankNote[1]).toEqual({
      method: "update",
      args: [{ display_note: null, updated_at: FIXED_NOW }],
    });

    const callsEmpty = mockUserClient([{ data: SAMPLE_HANDLE, error: null }]);
    await settlementHandlesService.update(HANDLE_ID, USER_1, {});
    expect(callsEmpty[1]).toStrictEqual({
      method: "update",
      args: [{ updated_at: FIXED_NOW }],
    });

    const callsRemove = mockUserClient([{ data: SAMPLE_HANDLE, error: null }]);
    expect(await settlementHandlesService.remove(HANDLE_ID, USER_1)).toEqual(
      SAMPLE_HANDLE,
    );
    expect(callsRemove).toEqual([
      { method: "from", args: ["settlement_handles"] },
      { method: "delete", args: [] },
      { method: "eq", args: ["id", HANDLE_ID] },
      { method: "eq", args: ["user_id", USER_1] },
      { method: "select", args: ["*"] },
      { method: "single", args: [] },
    ]);
  });
});
