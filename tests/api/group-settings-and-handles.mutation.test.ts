import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SETTLEMENT_HANDLE_PROVIDER,
  type GroupMember,
  type GroupSetting,
  type SettlementHandle,
} from "@/types";

const { getClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getAdminClient: getClientMock,
    getUserId: getUserIdMock,
  },
}));

import { groupSettingsController } from "@/controllers/group-settings.controller";
import { settlementHandlesController } from "@/controllers/settlement-handles.controller";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

type CallLog = Array<{ method: string; args: unknown[] }>;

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
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createWrappedMockClient(resultQueue: MockSupabaseResult[]) {
  const calls: CallLog = [];
  const nextResult = () =>
    resultQueue.length > 0
      ? (resultQueue.shift() as MockSupabaseResult)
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

const mockClientWith = (results: MockSupabaseResult[]) => {
  const wrapped = createWrappedMockClient(results);
  getClientMock.mockResolvedValue(wrapped.client);
  return wrapped.calls;
};

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const HANDLE_ID = "55555555-5555-4555-8555-555555555555";
const TS = "2026-12-01T00:00:00.000Z";

const ADMIN_MEMBER: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const SAMPLE_SETTING: GroupSetting = {
  group_id: GROUP_ID,
  auto_settle_on_reset: true,
  allow_any_member_add_expense: false,
  require_receipt_over_100: true,
  send_cycle_close_reminders: false,
  updated_at: TS,
};

const SAMPLE_HANDLE: SettlementHandle = {
  id: HANDLE_ID,
  user_id: USER_ID,
  provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
  handle: "@alice",
  display_note: "Main Venmo",
  is_default: true,
  created_at: TS,
  updated_at: TS,
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(USER_ID);
});

describe("groupSettingsController mutation coverage", () => {
  it("validates groupId UUID on get and returns mapped GroupSettingResource for active member", async () => {
    await expect(
      groupSettingsController.get({ groupId: "not-a-uuid" }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: SAMPLE_SETTING, error: null },
    ]);

    const res = await groupSettingsController.get({ groupId: GROUP_ID });
    expect(res.data).toMatchObject({
      groupId: GROUP_ID,
      autoSettleOnReset: true,
      allowAnyMemberAddExpense: false,
      requireReceiptOver100: true,
      sendCycleCloseReminders: false,
    });
  });

  it("rejects inactive admin and active non-admin with GROUP_ADMIN_REQUIRED code on update", async () => {
    await expect(
      groupSettingsController.update({
        groupId: "bad-id",
        autoSettleOnReset: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupSettingsController.update({
        groupId: GROUP_ID,
        defaultSettlementHandleId: "not-a-uuid",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      {
        data: { ...ADMIN_MEMBER, status: MEMBER_STATUS.FORMER_MEMBER },
        error: null,
      },
    ]);
    await expect(
      groupSettingsController.update({
        groupId: GROUP_ID,
        autoSettleOnReset: false,
      }),
    ).rejects.toMatchObject({
      details: { code: GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED },
    });

    mockClientWith([
      {
        data: { ...ADMIN_MEMBER, role: MEMBER_ROLE.MEMBER },
        error: null,
      },
    ]);
    try {
      await groupSettingsController.update({
        groupId: GROUP_ID,
        autoSettleOnReset: false,
      });
      expect.fail("Expected AccessDeniedError");
    } catch (err) {
      expect(err).toBeInstanceOf(AccessDeniedError);
      expect((err as AccessDeniedError).details?.code).toBe(
        GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
      );
    }
  });

  it("passes defaultSettlementHandleId when provided and null when omitted on update", async () => {
    const callsWithHandle = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: { id: GROUP_ID, status: GROUP_STATUS.ACTIVE }, error: null },
      { data: SAMPLE_SETTING, error: null },
    ]);
    await groupSettingsController.update({
      groupId: GROUP_ID,
      autoSettleOnReset: true,
      allowAnyMemberAddExpense: false,
      requireReceiptOver100: true,
      sendCycleCloseReminders: false,
      defaultSettlementHandleId: HANDLE_ID,
    });
    const rpcWithHandle = callsWithHandle.find(
      (c) => c.method === "rpc" && c.args[0] === "update_group_settings_atomic",
    );
    expect(rpcWithHandle?.args[1]).toMatchObject({
      p_group_id: GROUP_ID,
      p_user_id: USER_ID,
      p_auto_settle_on_reset: true,
      p_allow_any_member_add_expense: false,
      p_require_receipt_over_100: true,
      p_send_cycle_close_reminders: false,
      p_default_settlement_handle_id: HANDLE_ID,
    });

    const callsWithoutHandle = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: { id: GROUP_ID, status: GROUP_STATUS.ACTIVE }, error: null },
      { data: SAMPLE_SETTING, error: null },
    ]);
    await groupSettingsController.update({
      groupId: GROUP_ID,
      autoSettleOnReset: false,
    });
    const rpcWithoutHandle = callsWithoutHandle.find(
      (c) => c.method === "rpc" && c.args[0] === "update_group_settings_atomic",
    );
    expect(rpcWithoutHandle?.args[1]).toMatchObject({
      p_default_settlement_handle_id: null,
    });
  });
});

describe("settlementHandlesController mutation coverage", () => {
  it("lists handles with totalCount metadata", async () => {
    mockClientWith([{ data: [SAMPLE_HANDLE], error: null }]);
    const res = await settlementHandlesController.list();
    expect(res.meta?.totalCount).toBe(1);
    expect(res.data).toHaveLength(1);
    expect(res.data[0]?.id).toBe(HANDLE_ID);
  });

  it("validates create bounds and forwards trimmed handle, displayNote, and isDefault", async () => {
    await expect(
      settlementHandlesController.create({
        provider: "INVALID_PROVIDER",
        handle: "@alice",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementHandlesController.create({
        provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
        handle: "   ",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementHandlesController.create({
        provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
        handle: "a".repeat(121),
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementHandlesController.create({
        provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
        handle: "@alice",
        displayNote: "n".repeat(121),
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const calls = mockClientWith([{ data: SAMPLE_HANDLE, error: null }]);
    const res = await settlementHandlesController.create({
      provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
      handle: "  @alice  ",
      displayNote: "  Main Venmo  ",
      isDefault: true,
    });
    expect(res.data.id).toBe(HANDLE_ID);
    const rpcCall = calls.find(
      (c) =>
        c.method === "rpc" && c.args[0] === "create_settlement_handle_atomic",
    );
    expect(rpcCall?.args[1]).toMatchObject({
      p_user_id: USER_ID,
      p_provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
      p_handle: "@alice",
      p_display_note: "Main Venmo",
      p_is_default: true,
    });
  });

  it("validates update bounds and toggles clearDisplayNote strictly when displayNote is null", async () => {
    await expect(
      settlementHandlesController.update({
        handleId: "not-a-uuid",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementHandlesController.update({
        handleId: HANDLE_ID,
        handle: "   ",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementHandlesController.update({
        handleId: HANDLE_ID,
        handle: "x".repeat(121),
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementHandlesController.update({
        handleId: HANDLE_ID,
        displayNote: "d".repeat(121),
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const callsClear = mockClientWith([
      { data: { ...SAMPLE_HANDLE, display_note: null }, error: null },
    ]);
    await settlementHandlesController.update({
      handleId: HANDLE_ID,
      provider: SETTLEMENT_HANDLE_PROVIDER.ZELLE,
      handle: "  alice@bank.com  ",
      displayNote: null,
      isDefault: false,
    });
    const rpcClear = callsClear.find(
      (c) =>
        c.method === "rpc" && c.args[0] === "update_settlement_handle_atomic",
    );
    expect(rpcClear?.args[1]).toMatchObject({
      p_handle_id: HANDLE_ID,
      p_user_id: USER_ID,
      p_provider: SETTLEMENT_HANDLE_PROVIDER.ZELLE,
      p_handle: "alice@bank.com",
      p_display_note: null,
      p_clear_display_note: true,
      p_is_default: false,
    });

    const callsKeep = mockClientWith([{ data: SAMPLE_HANDLE, error: null }]);
    await settlementHandlesController.update({
      handleId: HANDLE_ID,
      displayNote: "Updated Note",
    });
    const rpcKeep = callsKeep.find(
      (c) =>
        c.method === "rpc" && c.args[0] === "update_settlement_handle_atomic",
    );
    expect(rpcKeep?.args[1]).toMatchObject({
      p_display_note: "Updated Note",
      p_clear_display_note: false,
    });
  });

  it("validates remove and setDefault UUIDs and returns expected resources", async () => {
    await expect(
      settlementHandlesController.remove({ handleId: "bad" }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([{ data: SAMPLE_HANDLE, error: null }]);
    const removed = await settlementHandlesController.remove({
      handleId: HANDLE_ID,
    });
    expect(removed.data).toEqual({ deletedHandleId: HANDLE_ID });

    await expect(
      settlementHandlesController.setDefault({ handleId: "bad" }),
    ).rejects.toBeInstanceOf(ValidationError);

    const setDefaultCalls = mockClientWith([
      { data: { ...SAMPLE_HANDLE, is_default: false }, error: null },
      { data: { handle_id: HANDLE_ID }, error: null },
      { data: { ...SAMPLE_HANDLE, is_default: true }, error: null },
    ]);
    const defaulted = await settlementHandlesController.setDefault({
      handleId: HANDLE_ID,
    });
    expect(defaulted.data).toMatchObject({
      id: HANDLE_ID,
      isDefault: true,
    });
    const rpcSetDefault = setDefaultCalls.find(
      (c) =>
        c.method === "rpc" && c.args[0] === "set_default_settlement_handle",
    );
    expect(rpcSetDefault?.args[1]).toEqual({
      p_user_id: USER_ID,
      p_handle_id: HANDLE_ID,
    });
  });
});
