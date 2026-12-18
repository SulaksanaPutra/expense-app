import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  SETTLEMENT_HANDLE_PROVIDER,
  SPLIT_METHOD,
  type SettlementHandle,
  type UserSetting,
} from "@/types";

const { getClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getClient: getClientMock },
}));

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
    user?: {
      id: string;
      email?: string;
      app_metadata?: Record<string, unknown>;
      identities?: Array<{ provider: string }>;
    } | null;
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
        data: {
          user:
            authOverrides.user === undefined
              ? {
                  id: USER_ID,
                  email: "alice@example.com",
                  app_metadata: { provider: "google" },
                  identities: [{ provider: "google" }],
                }
              : authOverrides.user,
        },
        error: authOverrides.authError ?? null,
      })),
      getSession: vi.fn(async () => ({
        data: {
          session: authOverrides.accessToken
            ? { access_token: authOverrides.accessToken }
            : null,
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
});

describe("userSettingsService", () => {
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

describe("settlementHandlesService", () => {
  it("lists handles by user via settlementHandlesService.listByUser", async () => {
    const calls = mockClientWith([{ data: [MOCK_HANDLE], error: null }]);
    const handles = await settlementHandlesService.listByUser(USER_ID);
    expect(handles).toEqual([MOCK_HANDLE]);
    expect(hasCall(calls, "eq", "user_id", USER_ID)).toBe(true);
  });
});

describe("securitySessionsService", () => {
  it("enforces IDOR userId check on securitySessionsService.revoke", async () => {
    mockClientWith([], { user: { id: OTHER_USER_ID } });
    await expect(
      securitySessionsService.revoke(USER_ID, { scope: "others" }),
    ).rejects.toBeInstanceOf(AccessDeniedError);
  });
});
