import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseOperationError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_INVITE_STATUS,
  GROUP_STATUS,
  GROUP_TYPE,
  PAYMENT_RAIL,
  REMINDER_BATCH_FAILURE_REASON,
  REMINDER_CHANNEL,
  REPORT_GROUP_BY,
  REPORT_KPI_KEY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  SETTLEMENT_HANDLE_PROVIDER,
  SETTLEMENT_STATUS,
  SPLIT_METHOD,
  SPLIT_MODE,
  TRANSACTION_ERROR_CODES,
  TRANSACTION_RPC_NAME,
  type Expense,
  type ExpenseAdjustment,
  type GroupInvite,
  type GroupSetting,
  type ReminderLog,
  type ReportOutboxEvent,
  type Settlement,
  type SettlementHandle,
} from "@/types";

const { getClientMock, getAdminClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getAdminClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getAdminClient: getAdminClientMock,
    getUserId: getUserIdMock,
  },
}));

import { transactionsService } from "@/services/transactions.service";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

type RpcCall = { fn: string; args: unknown };

function createMockSupabase(results: MockSupabaseResult[]) {
  const rpcCalls: RpcCall[] = [];
  const queue = [...results];
  const nextResult = (): MockSupabaseResult =>
    queue.length > 0
      ? (queue.shift() as MockSupabaseResult)
      : { data: null, error: null };

  const builder: Record<string, unknown> = {};
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(nextResult()).then(onFulfilled, onRejected);

  const rawClient = {
    from: vi.fn(() => builder),
    rpc: vi.fn((fn: string, args?: unknown) => {
      rpcCalls.push({ fn, args });
      return builder;
    }),
  };

  return { client: wrapSupabaseClient(rawClient), rpcCalls };
}

function mockAdminRpc(results: MockSupabaseResult[]): RpcCall[] {
  const { client, rpcCalls } = createMockSupabase(results);
  getAdminClientMock.mockResolvedValueOnce(client);
  return rpcCalls;
}

function mockUserRpc(results: MockSupabaseResult[]): RpcCall[] {
  const { client, rpcCalls } = createMockSupabase(results);
  getClientMock.mockResolvedValueOnce(client);
  return rpcCalls;
}

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_1 = "22222222-2222-4222-8222-222222222222";
const USER_2 = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";
const SETTLEMENT_ID = "55555555-5555-4555-8555-555555555555";
const HANDLE_ID = "66666666-6666-4666-8666-666666666666";
const CYCLE_ID = "77777777-7777-4777-8777-777777777777";
const INVITE_ID = "88888888-8888-4888-8888-888888888888";
const REMINDER_ID = "99999999-9999-4999-8999-999999999999";
const TS = "2026-12-18T12:00:00.000Z";

const SAMPLE_EXPENSE: Expense = {
  id: EXPENSE_ID,
  group_id: GROUP_ID,
  created_by: USER_1,
  paid_by: USER_1,
  description: "Dinner",
  category: "Food",
  expense_date: TS,
  amount_cents: 4000,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [
    { user_id: USER_1, share_cents: 2000 },
    { user_id: USER_2, share_cents: 2000 },
  ],
  receipt_url: null,
  is_locked: false,
  deleted_at: null,
  created_at: TS,
  updated_at: TS,
};

const SAMPLE_ADJUSTMENT: ExpenseAdjustment = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  group_id: GROUP_ID,
  expense_id: EXPENSE_ID,
  created_by: USER_1,
  paid_by: USER_1,
  reason: "Fix",
  delta_cents: 100,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [],
  adjusted_at: TS,
};

const SAMPLE_SETTLEMENT: Settlement = {
  id: SETTLEMENT_ID,
  group_id: GROUP_ID,
  payer_id: USER_2,
  recipient_id: USER_1,
  amount_cents: 2000,
  currency: "USD",
  payment_rail: PAYMENT_RAIL.VENMO,
  settlement_handle_id: null,
  status: SETTLEMENT_STATUS.CONFIRMED,
  confirmed_by: USER_1,
  confirmed_at: TS,
  settled_at: TS,
};

const SAMPLE_INVITE: GroupInvite = {
  id: INVITE_ID,
  group_id: GROUP_ID,
  invited_email: "bob@example.com",
  invited_by: USER_1,
  token: "tok",
  status: GROUP_INVITE_STATUS.PENDING,
  expires_at: TS,
  created_at: TS,
};

const SAMPLE_REMINDER: ReminderLog = {
  id: REMINDER_ID,
  group_id: GROUP_ID,
  creditor_id: USER_1,
  debtor_id: USER_2,
  channel: REMINDER_CHANNEL.EMAIL,
  sent_at: TS,
};

const SAMPLE_SETTING: GroupSetting = {
  group_id: GROUP_ID,
  auto_settle_on_reset: true,
  allow_any_member_add_expense: true,
  require_receipt_over_100: false,
  send_cycle_close_reminders: true,
  updated_at: TS,
};

const SAMPLE_HANDLE: SettlementHandle = {
  id: HANDLE_ID,
  user_id: USER_1,
  provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
  handle: "@alice",
  display_note: "Main",
  is_default: true,
  created_at: TS,
  updated_at: TS,
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(USER_1);
});

describe("transactionsService mutation coverage", () => {
  it("delegates passthrough expense, adjustment, and settlement RPCs with exact names and args", async () => {
    const c1 = mockAdminRpc([{ data: SAMPLE_EXPENSE, error: null }]);
    const createExpArgs = {
      p_group_id: GROUP_ID,
      p_actor_id: USER_1,
      p_paid_by: USER_1,
      p_description: "Dinner",
      p_category: "Food",
      p_expense_date: TS,
      p_amount_cents: 4000,
      p_currency: "USD",
      p_split_method: SPLIT_METHOD.EQUAL,
      p_split_breakdown: [],
    };
    expect(
      await transactionsService.createExpenseAtomic(createExpArgs),
    ).toEqual(SAMPLE_EXPENSE);
    expect(c1).toEqual([
      { fn: TRANSACTION_RPC_NAME.CREATE_EXPENSE_ATOMIC, args: createExpArgs },
    ]);

    const c2 = mockAdminRpc([{ data: SAMPLE_EXPENSE, error: null }]);
    const updateExpArgs = {
      p_group_id: GROUP_ID,
      p_expense_id: EXPENSE_ID,
      p_actor_id: USER_1,
      p_description: "Updated",
    };
    expect(
      await transactionsService.updateExpenseAtomic(updateExpArgs),
    ).toEqual(SAMPLE_EXPENSE);
    expect(c2).toEqual([
      { fn: TRANSACTION_RPC_NAME.UPDATE_EXPENSE_ATOMIC, args: updateExpArgs },
    ]);

    const c3 = mockAdminRpc([{ data: SAMPLE_EXPENSE, error: null }]);
    const deleteExpArgs = {
      p_group_id: GROUP_ID,
      p_expense_id: EXPENSE_ID,
      p_actor_id: USER_1,
    };
    expect(
      await transactionsService.deleteExpenseAtomic(deleteExpArgs),
    ).toEqual(SAMPLE_EXPENSE);
    expect(c3).toEqual([
      { fn: TRANSACTION_RPC_NAME.DELETE_EXPENSE_ATOMIC, args: deleteExpArgs },
    ]);

    const c4 = mockAdminRpc([{ data: SAMPLE_ADJUSTMENT, error: null }]);
    const adjArgs = {
      p_group_id: GROUP_ID,
      p_expense_id: EXPENSE_ID,
      p_actor_id: USER_1,
      p_paid_by: USER_1,
      p_reason: "Fix",
      p_delta_cents: 100,
      p_currency: "USD",
      p_split_method: SPLIT_METHOD.EQUAL,
      p_split_breakdown: [],
    };
    expect(
      await transactionsService.createExpenseAdjustmentAtomic(adjArgs),
    ).toEqual(SAMPLE_ADJUSTMENT);
    expect(c4).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.CREATE_EXPENSE_ADJUSTMENT_ATOMIC,
        args: adjArgs,
      },
    ]);

    const c5 = mockAdminRpc([{ data: SAMPLE_SETTLEMENT, error: null }]);
    const createSetArgs = {
      p_group_id: GROUP_ID,
      p_actor_id: USER_1,
      p_payer_id: USER_2,
      p_recipient_id: USER_1,
      p_amount_cents: 2000,
      p_currency: "USD",
    };
    expect(
      await transactionsService.createSettlementAtomic(createSetArgs),
    ).toEqual(SAMPLE_SETTLEMENT);
    expect(c5).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.CREATE_SETTLEMENT_ATOMIC,
        args: createSetArgs,
      },
    ]);

    const c6 = mockAdminRpc([{ data: SAMPLE_SETTLEMENT, error: null }]);
    const confirmArgs = {
      p_group_id: GROUP_ID,
      p_settlement_id: SETTLEMENT_ID,
      p_actor_id: USER_1,
    };
    expect(
      await transactionsService.confirmSettlementAtomic(confirmArgs),
    ).toEqual(SAMPLE_SETTLEMENT);
    expect(c6).toEqual([
      { fn: TRANSACTION_RPC_NAME.CONFIRM_SETTLEMENT_ATOMIC, args: confirmArgs },
    ]);

    const c7 = mockAdminRpc([{ data: SAMPLE_SETTLEMENT, error: null }]);
    const delSetArgs = {
      p_group_id: GROUP_ID,
      p_settlement_id: SETTLEMENT_ID,
      p_actor_id: USER_1,
    };
    expect(
      await transactionsService.deleteSettlementAtomic(delSetArgs),
    ).toEqual(SAMPLE_SETTLEMENT);
    expect(c7).toEqual([
      { fn: TRANSACTION_RPC_NAME.DELETE_SETTLEMENT_ATOMIC, args: delSetArgs },
    ]);
  });

  it("closeBillingCycleAtomic trims groupId, handles default/explicit counts, and throws on missing billing_cycle_id", async () => {
    const calls = mockAdminRpc([
      {
        data: {
          billing_cycle_id: CYCLE_ID,
          auto_settlements_created: 2,
          locked_expense_count: 5,
        },
        error: null,
      },
    ]);
    const autoSettlements = [
      {
        payerId: USER_2,
        recipientId: USER_1,
        amountCents: 1000,
        currency: "USD",
      },
    ];
    const res = await transactionsService.closeBillingCycleAtomic({
      groupId: `  ${GROUP_ID}  `,
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      autoSettlements,
    });
    expect(res).toEqual({
      billingCycleId: CYCLE_ID,
      autoSettlementsCreated: 2,
      lockedExpenseCount: 5,
    });
    expect(calls).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.CLOSE_BILLING_CYCLE_ATOMIC,
        args: {
          p_group_id: GROUP_ID,
          p_period_start: "2026-12-01",
          p_period_end: "2026-12-31",
          p_closed_by: USER_1,
          p_auto_settlements: autoSettlements,
        },
      },
    ]);

    const callsDefaults = mockAdminRpc([
      { data: { billing_cycle_id: CYCLE_ID }, error: null },
    ]);
    const resDefaults = await transactionsService.closeBillingCycleAtomic({
      groupId: GROUP_ID,
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
    });
    expect(resDefaults).toEqual({
      billingCycleId: CYCLE_ID,
      autoSettlementsCreated: 0,
      lockedExpenseCount: 0,
    });
    expect(callsDefaults[0]?.args).toMatchObject({ p_auto_settlements: [] });

    mockAdminRpc([{ data: {}, error: null }]);
    await expect(
      transactionsService.closeBillingCycleAtomic({
        groupId: GROUP_ID,
        periodStart: "2026-12-01",
        periodEnd: "2026-12-31",
      }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });
  });

  it("createGroupWithAdmin trims name/slug, falls back to trimmed slug, and throws when group_id missing", async () => {
    const calls = mockAdminRpc([{ data: { group_id: GROUP_ID }, error: null }]);
    const res = await transactionsService.createGroupWithAdmin({
      name: "  Trip  ",
      slug: "  trip-2026  ",
      groupType: GROUP_TYPE.TRIP,
      category: GROUP_CATEGORY.TRIP,
      baseCurrency: "USD",
      splitMode: SPLIT_MODE.EQUAL,
      billingCycleAnchorDay: 1,
    });
    expect(res).toEqual({ groupId: GROUP_ID, slug: "trip-2026" });
    expect(calls).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.CREATE_GROUP_WITH_ADMIN,
        args: {
          p_name: "Trip",
          p_slug: "trip-2026",
          p_group_type: GROUP_TYPE.TRIP,
          p_category: GROUP_CATEGORY.TRIP,
          p_base_currency: "USD",
          p_split_mode: SPLIT_MODE.EQUAL,
          p_billing_cycle_anchor_day: 1,
          p_created_by: USER_1,
        },
      },
    ]);

    mockAdminRpc([
      { data: { group_id: GROUP_ID, slug: "returned-slug" }, error: null },
    ]);
    expect(
      await transactionsService.createGroupWithAdmin({
        name: "Trip",
        slug: "trip-2026",
        groupType: GROUP_TYPE.TRIP,
        category: GROUP_CATEGORY.TRIP,
        baseCurrency: "USD",
        splitMode: SPLIT_MODE.EQUAL,
        billingCycleAnchorDay: 1,
      }),
    ).toEqual({ groupId: GROUP_ID, slug: "returned-slug" });

    mockAdminRpc([{ data: {}, error: null }]);
    await expect(
      transactionsService.createGroupWithAdmin({
        name: "Trip",
        slug: "trip-2026",
        groupType: GROUP_TYPE.TRIP,
        category: GROUP_CATEGORY.TRIP,
        baseCurrency: "USD",
        splitMode: SPLIT_MODE.EQUAL,
        billingCycleAnchorDay: 1,
      }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });
  });

  it("setDefaultSettlementHandle trims handleId and throws when handle_id missing", async () => {
    const calls = mockAdminRpc([
      { data: { handle_id: HANDLE_ID }, error: null },
    ]);
    expect(
      await transactionsService.setDefaultSettlementHandle({
        handleId: `  ${HANDLE_ID}  `,
      }),
    ).toEqual({ handleId: HANDLE_ID });
    expect(calls).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.SET_DEFAULT_SETTLEMENT_HANDLE,
        args: { p_user_id: USER_1, p_handle_id: HANDLE_ID },
      },
    ]);

    mockAdminRpc([{ data: {}, error: null }]);
    await expect(
      transactionsService.setDefaultSettlementHandle({ handleId: HANDLE_ID }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });
  });

  it("createGroupInviteAtomic normalizes fields, handles null token, and throws when invite or group_slug missing", async () => {
    const calls = mockAdminRpc([
      {
        data: { invite: SAMPLE_INVITE, group_slug: "beach-house" },
        error: null,
      },
    ]);
    const res = await transactionsService.createGroupInviteAtomic({
      groupId: ` ${GROUP_ID} `,
      userId: ` ${USER_1} `,
      invitedEmail: "  Bob@Example.COM  ",
      expiresAt: TS,
    });
    expect(res).toEqual({ invite: SAMPLE_INVITE, groupSlug: "beach-house" });
    expect(calls).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.CREATE_GROUP_INVITE_ATOMIC,
        args: {
          p_group_id: GROUP_ID,
          p_user_id: USER_1,
          p_invited_email: "bob@example.com",
          p_expires_at: TS,
          p_token: null,
        },
      },
    ]);

    mockAdminRpc([{ data: { invite: SAMPLE_INVITE }, error: null }]);
    await expect(
      transactionsService.createGroupInviteAtomic({
        groupId: GROUP_ID,
        userId: USER_1,
        invitedEmail: "bob@example.com",
        expiresAt: TS,
        token: "custom",
      }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });

    mockAdminRpc([{ data: { group_slug: "beach-house" }, error: null }]);
    await expect(
      transactionsService.createGroupInviteAtomic({
        groupId: GROUP_ID,
        userId: USER_1,
        invitedEmail: "bob@example.com",
        expiresAt: TS,
      }),
    ).rejects.toBeInstanceOf(DatabaseOperationError);
  });

  it("acceptGroupInviteAtomic handles rejected_code, success, and missing required fields", async () => {
    const callsRej = mockAdminRpc([
      { data: { rejected_code: "INVITE_EXPIRED" }, error: null },
    ]);
    expect(
      await transactionsService.acceptGroupInviteAtomic({
        slug: "  beach-house  ",
        userId: `  ${USER_2}  `,
        token: "  tok-1  ",
        tokenVersion: 2,
      }),
    ).toEqual({
      groupId: "beach-house",
      slug: "beach-house",
      status: GROUP_STATUS.ACTIVE,
      joinedSharePercentage: 0,
      rejectedCode: "INVITE_EXPIRED",
    });
    expect(callsRej).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.ACCEPT_GROUP_INVITE_ATOMIC,
        args: {
          p_slug: "beach-house",
          p_user_id: USER_2,
          p_token: "tok-1",
          p_token_version: 2,
        },
      },
    ]);

    mockAdminRpc([
      {
        data: {
          group_id: GROUP_ID,
          slug: "beach-house",
          status: GROUP_STATUS.NEEDS_RATIO_UPDATE,
          joined_share_percentage: 25,
        },
        error: null,
      },
    ]);
    expect(
      await transactionsService.acceptGroupInviteAtomic({
        slug: "beach-house",
        userId: USER_2,
        token: "tok-1",
        tokenVersion: 1,
      }),
    ).toEqual({
      groupId: GROUP_ID,
      slug: "beach-house",
      status: GROUP_STATUS.NEEDS_RATIO_UPDATE,
      joinedSharePercentage: 25,
      rejectedCode: null,
    });

    mockAdminRpc([
      {
        data: { group_id: GROUP_ID, slug: "beach-house" },
        error: null,
      },
    ]);
    await expect(
      transactionsService.acceptGroupInviteAtomic({
        slug: "beach-house",
        userId: USER_2,
        token: "tok-1",
        tokenVersion: 1,
      }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });
  });

  it("createReminderAtomic handles rateLimited, success, and malformed RPC payloads", async () => {
    const callsLimited = mockAdminRpc([
      { data: { rate_limited: true, cooldown_sent_at: TS }, error: null },
    ]);
    expect(
      await transactionsService.createReminderAtomic({
        groupId: ` ${GROUP_ID} `,
        creditorId: ` ${USER_1} `,
        debtorId: ` ${USER_2} `,
        channel: REMINDER_CHANNEL.EMAIL,
        sentAfterIso: TS,
      }),
    ).toEqual({
      rateLimited: true,
      cooldownSentAt: TS,
      reminder: null,
    });
    expect(callsLimited).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.CREATE_REMINDER_ATOMIC,
        args: {
          p_group_id: GROUP_ID,
          p_creditor_id: USER_1,
          p_debtor_id: USER_2,
          p_channel: REMINDER_CHANNEL.EMAIL,
          p_sent_after: TS,
        },
      },
    ]);

    mockAdminRpc([{ data: { rate_limited: true }, error: null }]);
    expect(
      await transactionsService.createReminderAtomic({
        groupId: GROUP_ID,
        creditorId: USER_1,
        debtorId: USER_2,
        channel: REMINDER_CHANNEL.PUSH,
        sentAfterIso: TS,
      }),
    ).toEqual({ rateLimited: true, cooldownSentAt: null, reminder: null });

    mockAdminRpc([
      { data: { rate_limited: false, reminder: SAMPLE_REMINDER }, error: null },
    ]);
    expect(
      await transactionsService.createReminderAtomic({
        groupId: GROUP_ID,
        creditorId: USER_1,
        debtorId: USER_2,
        channel: REMINDER_CHANNEL.EMAIL,
        sentAfterIso: TS,
      }),
    ).toEqual({
      rateLimited: false,
      cooldownSentAt: null,
      reminder: SAMPLE_REMINDER,
    });

    mockAdminRpc([{ data: { rate_limited: false }, error: null }]);
    await expect(
      transactionsService.createReminderAtomic({
        groupId: GROUP_ID,
        creditorId: USER_1,
        debtorId: USER_2,
        channel: REMINDER_CHANNEL.EMAIL,
        sentAfterIso: TS,
      }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });

    mockAdminRpc([{ data: null, error: null }]);
    await expect(
      transactionsService.createReminderAtomic({
        groupId: GROUP_ID,
        creditorId: USER_1,
        debtorId: USER_2,
        channel: REMINDER_CHANNEL.EMAIL,
        sentAfterIso: TS,
      }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });
  });

  it("createRemindersBatchAtomic maps targets and results, and rejects invalid shapes", async () => {
    const calls = mockAdminRpc([
      {
        data: {
          sent: [SAMPLE_REMINDER],
          rate_limited: [{ group_id: GROUP_ID, debtor_id: USER_2 }],
          failed: [
            {
              group_id: GROUP_ID,
              debtor_id: USER_2,
              reason: REMINDER_BATCH_FAILURE_REASON.DOMAIN_CONFLICT,
            },
          ],
        },
        error: null,
      },
    ]);
    const res = await transactionsService.createRemindersBatchAtomic({
      creditorId: ` ${USER_1} `,
      sentAfterIso: TS,
      targets: [
        {
          groupId: GROUP_ID,
          debtorId: USER_2,
          channel: REMINDER_CHANNEL.SMS,
        },
      ],
    });
    expect(res).toEqual({
      sent: [SAMPLE_REMINDER],
      rateLimited: [{ groupId: GROUP_ID, debtorId: USER_2 }],
      failed: [
        {
          groupId: GROUP_ID,
          debtorId: USER_2,
          reason: REMINDER_BATCH_FAILURE_REASON.DOMAIN_CONFLICT,
        },
      ],
    });
    expect(calls).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.CREATE_REMINDERS_BATCH_ATOMIC,
        args: {
          p_creditor_id: USER_1,
          p_targets: [
            {
              group_id: GROUP_ID,
              debtor_id: USER_2,
              channel: REMINDER_CHANNEL.SMS,
            },
          ],
          p_sent_after: TS,
        },
      },
    ]);

    mockAdminRpc([{ data: { sent: [], rate_limited: [] }, error: null }]);
    await expect(
      transactionsService.createRemindersBatchAtomic({
        creditorId: USER_1,
        sentAfterIso: TS,
        targets: [],
      }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });
  });

  it("updateGroupSettingsAtomic, createSettlementHandleAtomic, and updateSettlementHandleAtomic normalize args", async () => {
    const cSettings = mockAdminRpc([{ data: SAMPLE_SETTING, error: null }]);
    expect(
      await transactionsService.updateGroupSettingsAtomic({
        groupId: ` ${GROUP_ID} `,
        userId: ` ${USER_1} `,
      }),
    ).toEqual(SAMPLE_SETTING);
    expect(cSettings).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.UPDATE_GROUP_SETTINGS_ATOMIC,
        args: {
          p_group_id: GROUP_ID,
          p_user_id: USER_1,
          p_auto_settle_on_reset: null,
          p_allow_any_member_add_expense: null,
          p_require_receipt_over_100: null,
          p_send_cycle_close_reminders: null,
          p_default_settlement_handle_id: null,
        },
      },
    ]);

    const cCreateHandle = mockAdminRpc([{ data: SAMPLE_HANDLE, error: null }]);
    expect(
      await transactionsService.createSettlementHandleAtomic({
        userId: ` ${USER_1} `,
        provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
        handle: "  @alice  ",
        displayNote: "  Primary  ",
        isDefault: true,
      }),
    ).toEqual(SAMPLE_HANDLE);
    expect(cCreateHandle).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.CREATE_SETTLEMENT_HANDLE_ATOMIC,
        args: {
          p_user_id: USER_1,
          p_provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
          p_handle: "@alice",
          p_display_note: "Primary",
          p_is_default: true,
        },
      },
    ]);

    const cCreateBlank = mockAdminRpc([{ data: SAMPLE_HANDLE, error: null }]);
    await transactionsService.createSettlementHandleAtomic({
      userId: USER_1,
      provider: SETTLEMENT_HANDLE_PROVIDER.ZELLE,
      handle: "a@b.com",
      displayNote: "   ",
    });
    expect(cCreateBlank[0]?.args).toMatchObject({
      p_display_note: null,
      p_is_default: false,
    });

    const cUpdateHandle = mockAdminRpc([{ data: SAMPLE_HANDLE, error: null }]);
    expect(
      await transactionsService.updateSettlementHandleAtomic({
        handleId: ` ${HANDLE_ID} `,
        userId: ` ${USER_1} `,
        provider: SETTLEMENT_HANDLE_PROVIDER.CASH_APP,
        handle: "  $alice  ",
        displayNote: "  Note  ",
        clearDisplayNote: true,
        isDefault: false,
      }),
    ).toEqual(SAMPLE_HANDLE);
    expect(cUpdateHandle).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.UPDATE_SETTLEMENT_HANDLE_ATOMIC,
        args: {
          p_handle_id: HANDLE_ID,
          p_user_id: USER_1,
          p_provider: SETTLEMENT_HANDLE_PROVIDER.CASH_APP,
          p_handle: "$alice",
          p_display_note: "Note",
          p_clear_display_note: true,
          p_is_default: false,
        },
      },
    ]);

    const cUpdateMinimal = mockAdminRpc([{ data: SAMPLE_HANDLE, error: null }]);
    await transactionsService.updateSettlementHandleAtomic({
      handleId: HANDLE_ID,
      userId: USER_1,
      displayNote: "   ",
    });
    expect(cUpdateMinimal[0]?.args).toEqual({
      p_handle_id: HANDLE_ID,
      p_user_id: USER_1,
      p_provider: null,
      p_handle: null,
      p_display_note: null,
      p_clear_display_note: false,
      p_is_default: null,
    });
  });

  it("claimReportOutboxBatch returns rows, [] on RecordNotFoundError, and rethrows other errors; deleteAccountAtomic resolves userId", async () => {
    const outboxEvent: ReportOutboxEvent = {
      id: 42,
      event_type: "EXPENSE_UPDATED",
      payload: {},
      status: "PROCESSING",
      claimed_at: TS,
      created_at: TS,
      processed_at: null,
      last_error: null,
    };
    const cClaim = mockAdminRpc([{ data: [outboxEvent], error: null }]);
    expect(
      await transactionsService.claimReportOutboxBatch({ p_batch_size: 10 }),
    ).toEqual([outboxEvent]);
    expect(cClaim).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.CLAIM_REPORT_OUTBOX_BATCH,
        args: { p_batch_size: 10 },
      },
    ]);

    mockAdminRpc([{ data: [], error: null }]);
    expect(await transactionsService.claimReportOutboxBatch()).toEqual([]);

    mockAdminRpc([
      { data: null, error: { code: "XX000", message: "db failure" } },
    ]);
    await expect(
      transactionsService.claimReportOutboxBatch(),
    ).rejects.toBeInstanceOf(DatabaseOperationError);

    const cDelDefault = mockAdminRpc([
      { data: { deleted: true }, error: null },
    ]);
    expect(await transactionsService.deleteAccountAtomic()).toEqual({
      deleted: true,
    });
    expect(cDelDefault).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.DELETE_ACCOUNT_ATOMIC,
        args: { p_user_id: USER_1 },
      },
    ]);

    const cDelExplicit = mockAdminRpc([{ data: true, error: null }]);
    expect(await transactionsService.deleteAccountAtomic(USER_2)).toBe(true);
    expect(cDelExplicit).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.DELETE_ACCOUNT_ATOMIC,
        args: { p_user_id: USER_2 },
      },
    ]);
  });

  it("runExpenseReportQuery applies defaults, clamps pagination, maps summary, and rejects missing rows", async () => {
    const cDefault = mockUserRpc([
      {
        data: {
          rows: [{ expense_id: EXPENSE_ID }],
          total_count: 1,
          truncated: false,
          last_synced_at: TS,
          summary: [
            {
              kpi_key: REPORT_KPI_KEY.TOTAL_SPEND,
              currency: "USD",
              amount_cents: 4000,
              count: 1,
              locked_count: 0,
              total_count: 1,
              percentage: 0,
              entity_id: USER_1,
              other_currency_count: 0,
            },
            {
              kpi_key: REPORT_KPI_KEY.TOP_SPENDER,
              currency: null,
              amount_cents: null,
              count: null,
              locked_count: null,
              total_count: null,
              percentage: null,
              entity_id: null,
              other_currency_count: null,
            },
          ],
        },
        error: null,
      },
    ]);

    const resDefault = await transactionsService.runExpenseReportQuery();
    expect(resDefault).toEqual({
      rows: [{ expense_id: EXPENSE_ID }],
      totalCount: 1,
      truncated: false,
      lastSyncedAt: TS,
      summary: [
        {
          kpiKey: REPORT_KPI_KEY.TOTAL_SPEND,
          currency: "USD",
          amountCents: 4000,
          count: 1,
          lockedCount: 0,
          totalCount: 1,
          percentage: 0,
          entityId: USER_1,
          otherCurrencyCount: 0,
        },
        {
          kpiKey: REPORT_KPI_KEY.TOP_SPENDER,
          currency: null,
          amountCents: null,
          count: null,
          lockedCount: null,
          totalCount: null,
          percentage: null,
          entityId: null,
          otherCurrencyCount: null,
        },
      ],
    });
    expect(cDefault).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.RUN_EXPENSE_REPORT_QUERY,
        args: {
          p_group_ids: null,
          p_cycle_slugs: null,
          p_categories: null,
          p_paid_by_ids: null,
          p_split_methods: null,
          p_is_locked: null,
          p_description: null,
          p_group_by: [],
          p_metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
          p_sort_field: REPORT_SORT_FIELD.EXPENSE_DATE,
          p_sort_direction: REPORT_SORT_DIRECTION.DESC,
          p_kpis: [
            REPORT_KPI_KEY.TOTAL_SPEND,
            REPORT_KPI_KEY.TOP_SPENDER,
            REPORT_KPI_KEY.LOCK_COVERAGE,
          ],
          p_page: 1,
          p_page_size: 25,
          p_export: false,
        },
      },
    ]);

    const cGrouped = mockUserRpc([
      {
        data: {
          rows: [],
          total_count: undefined,
          truncated: true,
          last_synced_at: 123,
          summary: null,
        },
        error: null,
      },
    ]);
    const resGrouped = await transactionsService.runExpenseReportQuery({
      groupBy: [REPORT_GROUP_BY.CATEGORY],
      splitMethods: [SPLIT_METHOD.EQUAL],
      page: 0,
      pageSize: REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE + 50,
      exportAll: true,
    });
    expect(resGrouped).toEqual({
      rows: [],
      totalCount: 0,
      truncated: true,
      lastSyncedAt: null,
      summary: [],
    });
    expect(cGrouped[0]?.args).toMatchObject({
      p_group_by: [REPORT_GROUP_BY.CATEGORY],
      p_split_methods: [SPLIT_METHOD.EQUAL],
      p_sort_field: REPORT_SORT_FIELD.SUM_AMOUNT,
      p_page: 1,
      p_page_size: REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE,
      p_export: true,
    });

    mockUserRpc([{ data: {}, error: null }]);
    await expect(
      transactionsService.runExpenseReportQuery({ splitMethods: [] }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });
  });

  it("verifyReceiptUploadAccess and getGroupInviteContextBySlug validate fields and defaults", async () => {
    const cVerifyTrue = mockAdminRpc([
      {
        data: {
          group_status: GROUP_STATUS.ACTIVE,
          allow_any_member_add_expense: true,
        },
        error: null,
      },
    ]);
    expect(
      await transactionsService.verifyReceiptUploadAccess({
        groupId: ` ${GROUP_ID} `,
        userId: ` ${USER_1} `,
      }),
    ).toEqual({
      groupStatus: GROUP_STATUS.ACTIVE,
      allowAnyMemberAddExpense: true,
    });
    expect(cVerifyTrue).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.VERIFY_RECEIPT_UPLOAD_ACCESS,
        args: { p_group_id: GROUP_ID, p_user_id: USER_1 },
      },
    ]);

    mockAdminRpc([
      {
        data: {
          group_status: GROUP_STATUS.ARCHIVED,
          allow_any_member_add_expense: false,
        },
        error: null,
      },
    ]);
    expect(
      await transactionsService.verifyReceiptUploadAccess({
        groupId: GROUP_ID,
        userId: USER_1,
      }),
    ).toEqual({
      groupStatus: GROUP_STATUS.ARCHIVED,
      allowAnyMemberAddExpense: false,
    });

    mockAdminRpc([{ data: {}, error: null }]);
    await expect(
      transactionsService.verifyReceiptUploadAccess({
        groupId: GROUP_ID,
        userId: USER_1,
      }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });

    const cCtx = mockUserRpc([
      {
        data: {
          id: GROUP_ID,
          slug: "beach-house",
          group_type: GROUP_TYPE.TRIP,
          status: GROUP_STATUS.ACTIVE,
          base_currency: "USD",
          split_mode: SPLIT_MODE.EQUAL,
        },
        error: null,
      },
    ]);
    expect(
      await transactionsService.getGroupInviteContextBySlug({
        slug: "  beach-house  ",
      }),
    ).toEqual({
      id: GROUP_ID,
      name: "",
      slug: "beach-house",
      groupType: GROUP_TYPE.TRIP,
      status: GROUP_STATUS.ACTIVE,
      baseCurrency: "USD",
      splitMode: SPLIT_MODE.EQUAL,
      inviteTokenVersion: 1,
    });
    expect(cCtx).toEqual([
      {
        fn: TRANSACTION_RPC_NAME.GET_GROUP_INVITE_CONTEXT_BY_SLUG,
        args: { p_slug: "beach-house" },
      },
    ]);

    mockUserRpc([
      {
        data: {
          id: GROUP_ID,
          name: "Beach",
          slug: "beach-house",
          group_type: GROUP_TYPE.TRIP,
          status: GROUP_STATUS.ACTIVE,
          base_currency: "USD",
        },
        error: null,
      },
    ]);
    await expect(
      transactionsService.getGroupInviteContextBySlug({ slug: "beach-house" }),
    ).rejects.toMatchObject({
      details: { code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED },
    });
  });
});
