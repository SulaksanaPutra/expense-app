import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DatabaseOperationError,
  RecordNotFoundError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  SETTLEMENT_HANDLE_PROVIDER,
  SPLIT_METHOD,
  type SettlementHandle,
  type UserSetting,
} from "@/types";

const { getClientMock, getUserIdMock, setDefaultSettlementHandleMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
  setDefaultSettlementHandleMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: { getClient: getClientMock, getUserId: getUserIdMock },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    setDefaultSettlementHandle: setDefaultSettlementHandleMock,
  },
}));

import { securitySessionsController } from "@/controllers/security-sessions.controller";
import { settlementHandlesController } from "@/controllers/settlement-handles.controller";
import { userSettingsController } from "@/controllers/user-settings.controller";
import { securitySessionsService } from "@/services/security-sessions.service";
import { settlementHandlesService } from "@/services/settlement-handles.service";
import { userSettingsService } from "@/services/user-settings.service";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

type CallLog = Array<{ method: string; args: unknown[] }>;

const BUILDER_METHODS = [
  "select",
  "insert",
  "upsert",
  "update",
  "delete",
  "eq",
  "neq",
  "in",
  "is",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createWrappedMockClient(
  resultQueue: MockSupabaseResult[],
  authOverrides: {
    user?: { id: string; email?: string; app_metadata?: Record<string, unknown>; identities?: Array<{ provider: string }> } | null;
    authError?: { message: string } | null;
    accessToken?: string | null;
    signOutError?: { message: string } | null;
  } = {},
) {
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
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: authOverrides.user === undefined ? { id: USER_ID, email: "alice@example.com", app_metadata: { provider: "google" }, identities: [{ provider: "google" }] } : authOverrides.user },
        error: authOverrides.authError ?? null,
      })),
      getSession: vi.fn(async () => ({
        data: {
          session: authOverrides.accessToken ? { access_token: authOverrides.accessToken } : null,
        },
        error: null,
      })),
      signOut: vi.fn(async (opts?: { scope?: string }) => {
        calls.push({ method: "signOut", args: [opts] });
        return { error: authOverrides.signOutError ?? null };
      }),
    },
  };

  return { client: wrapSupabaseClient(rawClient), calls };
}

const hasCall = (calls: CallLog, method: string, ...args: unknown[]) =>
  calls.some(
    (c) =>
      c.method === method &&
      args.every((a, i) =>
        typeof a === "object" && a !== null
          ? JSON.stringify(c.args[i]) === JSON.stringify(a)
          : c.args[i] === a,
      ),
  );

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "99999999-9999-4999-8999-999999999999";
const HANDLE_ID = "22222222-2222-4222-8222-222222222222";
const TS = "2026-12-01T00:00:00.000Z";

const MOCK_USER_SETTING: UserSetting = {
  user_id: USER_ID,
  auto_include_in_expenses: true,
  notification_prefs: {
    new_expense_added: true,
    settlement_recorded: false,
    cycle_close_reminder: true,
    monthly_summary_digest: false,
    sms_nudges_opt_in: false,
    auto_settlement_reminders: true,
    default_split_method: SPLIT_METHOD.EQUAL,
  },
  updated_at: TS,
};

const MOCK_HANDLE: SettlementHandle = {
  id: HANDLE_ID,
  user_id: USER_ID,
  provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
  handle: "@alice-venmo",
  display_note: "Primary Venmo",
  is_default: true,
  created_at: TS,
  updated_at: TS,
};

const mockClientWith = (
  results: MockSupabaseResult[],
  authOverrides: Parameters<typeof createWrappedMockClient>[1] = {},
) => {
  const wrapped = createWrappedMockClient(results, authOverrides);
  getClientMock.mockResolvedValue(wrapped.client);
  return wrapped.calls;
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(USER_ID);
  setDefaultSettlementHandleMock.mockResolvedValue({ handleId: HANDLE_ID });
});

describe("userSettingsService & userSettingsController", () => {
  it("fetches user settings for the authenticated user and maps to UserSettingResource", async () => {
    const calls = mockClientWith([{ data: MOCK_USER_SETTING, error: null }]);
    const response = await userSettingsController.get();

    expect(hasCall(calls, "from", "user_settings")).toBe(true);
    expect(hasCall(calls, "eq", "user_id", USER_ID)).toBe(true);
    expect(response.data).toEqual({
      userId: USER_ID,
      autoIncludeInExpenses: true,
      notificationPrefs: {
        newExpenseAdded: true,
        settlementRecorded: false,
        cycleCloseReminder: true,
        monthlySummaryDigest: false,
        smsNudgesOptIn: false,
        autoSettlementReminders: true,
        defaultSplitMethod: SPLIT_METHOD.EQUAL,
      },
      updatedAt: TS,
    });
  });

  it("upserts user settings when no existing row is found (RecordNotFoundError)", async () => {
    const updatedRow: UserSetting = {
      ...MOCK_USER_SETTING,
      auto_include_in_expenses: false,
      notification_prefs: {
        ...MOCK_USER_SETTING.notification_prefs,
        monthly_summary_digest: true,
      },
    };
    const calls = mockClientWith([
      { data: null, error: { code: "PGRST116", message: "No rows" } },
      { data: updatedRow, error: null },
    ]);

    const response = await userSettingsController.update({
      autoIncludeInExpenses: false,
      notificationPrefs: { monthlySummaryDigest: true },
    });

    expect(hasCall(calls, "upsert")).toBe(true);
    expect(response.data.autoIncludeInExpenses).toBe(false);
    expect(response.data.notificationPrefs.monthlySummaryDigest).toBe(true);
  });

  it("updates user settings directly via userSettingsService.update", async () => {
    const calls = mockClientWith([{ data: MOCK_USER_SETTING, error: null }]);
    const result = await userSettingsService.update(USER_ID, {
      autoIncludeInExpenses: true,
    });

    expect(result).toEqual(MOCK_USER_SETTING);
    expect(hasCall(calls, "update")).toBe(true);
    expect(hasCall(calls, "eq", "user_id", USER_ID)).toBe(true);
  });
});

describe("settlementHandlesService & settlementHandlesController", () => {
  it("returns empty array on RecordNotFoundError and re-throws unexpected errors on list", async () => {
    mockClientWith([{ data: null, error: { code: "PGRST116", message: "No rows" } }]);
    const empty = await settlementHandlesController.list();
    expect(empty).toEqual({ data: [], meta: { totalCount: 0 } });

    mockClientWith([{ data: null, error: { code: "42P01", message: "relation missing" } }]);
    await expect(settlementHandlesController.list()).rejects.toBeInstanceOf(
      DatabaseOperationError,
    );
  });

  it("creates handle and sets default atomically via transactionsService", async () => {
    const nonDefault: SettlementHandle = { ...MOCK_HANDLE, is_default: false };
    const calls = mockClientWith([
      { data: nonDefault, error: null },
      { data: MOCK_HANDLE, error: null },
    ]);

    const response = await settlementHandlesController.create({
      provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
      handle: "@alice-venmo",
      displayNote: "Primary Venmo",
      isDefault: true,
    });

    expect(hasCall(calls, "from", "settlement_handles")).toBe(true);
    expect(setDefaultSettlementHandleMock).toHaveBeenCalledWith({ handleId: HANDLE_ID });
    expect(response.data.isDefault).toBe(true);
    expect(response.data.handle).toBe("@alice-venmo");
  });

  it("enforces userId IDOR scoping on update, delete, and setDefault", async () => {
    const calls = mockClientWith([{ data: MOCK_HANDLE, error: null }]);
    const updated = await settlementHandlesController.update({
      handleId: HANDLE_ID,
      displayNote: "Updated note",
    });
    expect(hasCall(calls, "eq", "id", HANDLE_ID)).toBe(true);
    expect(hasCall(calls, "eq", "user_id", USER_ID)).toBe(true);
    expect(updated.data.id).toBe(HANDLE_ID);

    mockClientWith([{ data: null, error: { code: "PGRST116", message: "No rows" } }]);
    await expect(
      settlementHandlesController.delete({ handleId: HANDLE_ID }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);

    mockClientWith([{ data: null, error: { code: "PGRST116", message: "No rows" } }]);
    await expect(
      settlementHandlesController.setDefault({ handleId: HANDLE_ID }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);
    expect(setDefaultSettlementHandleMock).not.toHaveBeenCalled();
  });

  it("lists handles by user via settlementHandlesService.listByUser", async () => {
    const calls = mockClientWith([{ data: [MOCK_HANDLE], error: null }]);
    const handles = await settlementHandlesService.listByUser(USER_ID);
    expect(handles).toEqual([MOCK_HANDLE]);
    expect(hasCall(calls, "eq", "user_id", USER_ID)).toBe(true);
  });
});

describe("securitySessionsService & securitySessionsController", () => {
  it("lists current session and SSO status, and maps RecordNotFoundError to empty sessions", async () => {
    const tokenPayload = Buffer.from(JSON.stringify({ session_id: "sess-123" })).toString("base64url");
    mockClientWith([], { accessToken: `hdr.${tokenPayload}.sig` });

    const response = await securitySessionsController.list({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/120.0",
      ipAddress: "203.0.113.10",
      location: "San Francisco",
    });

    expect(response.data.sso.googleConnected).toBe(true);
    expect(response.data.sessions).toHaveLength(1);
    expect(response.data.sessions[0].id).toBe("sess-123");
    expect(response.data.sessions[0].isCurrent).toBe(true);

    getUserIdMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(securitySessionsController.list({})).rejects.toBeInstanceOf(
      RecordNotFoundError,
    );
  });

  it("revokes other sessions and local session with IDOR userId check", async () => {
    const calls = mockClientWith([]);
    const revokeOthersRes = await securitySessionsController.revokeOthers({});
    expect(hasCall(calls, "signOut", { scope: "others" })).toBe(true);
    expect(revokeOthersRes.data.scope).toBe("others");
    expect(revokeOthersRes.data.signedOutLocal).toBe(false);

    const localCalls = mockClientWith([]);
    const revokeLocalRes = await securitySessionsController.revoke({ scope: "local" });
    expect(hasCall(localCalls, "signOut", { scope: "local" })).toBe(true);
    expect(revokeLocalRes.data.signedOutLocal).toBe(true);
    expect(revokeLocalRes.data.sessions).toEqual([]);

    mockClientWith([], { user: { id: OTHER_USER_ID } });
    await expect(
      securitySessionsService.revoke(USER_ID, { scope: "others" }),
    ).rejects.toBeInstanceOf(AccessDeniedError);
  });
});
