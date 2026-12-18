import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  PAYMENT_RAIL,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type User,
  type UserSetting,
} from "@/types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const HANDLE_ID = "44444444-4444-4444-8444-444444444444";
const NOW_ISO = "2026-12-08T00:00:00.000Z";

const mockGroup: Group = {
  id: GROUP_ID,
  name: "Apartment 4B",
  slug: "apartment-4b-1234",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
  operational_budget_cents: null,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  trip_auto_archive_enabled: true,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  invite_token: "tok.sig",
  invite_token_version: 1,
  created_by: USER_ID,
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

const mockMembership: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: NOW_ISO,
};

const mockUser: User = {
  id: USER_ID,
  full_name: "Jordan Doe",
  email: "jordan@example.com",
  phone_number: "+14155550100",
  phone_verified: true,
  timezone: "America/Los_Angeles",
  base_currency: "USD",
  display_currency: "USD",
  personal_share_cap_cents: 150000,
  is_guest: false,
  guest_created_by: null,
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

const mockUserSetting: UserSetting = {
  user_id: USER_ID,
  auto_include_in_expenses: true,
  notification_prefs: {},
  updated_at: NOW_ISO,
};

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
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createTableMockClient(tableRows: Record<string, unknown[]>) {
  return wrapSupabaseClient({
    from: vi.fn((table: string) => {
      let isSingle = false;
      const builder: Record<string, unknown> = Object.fromEntries(
        BUILDER_METHODS.map((m) => [
          m,
          vi.fn(() => {
            if (m === "single" || m === "maybeSingle") {
              isSingle = true;
            }
            return builder;
          }),
        ]),
      );
      builder.then = (
        onFulfilled?: (v: unknown) => unknown,
        onRejected?: (r: unknown) => unknown,
      ) => {
        const rows = tableRows[table] ?? [];
        const result = isSingle
          ? rows.length > 0
            ? { data: rows[0], error: null }
            : { data: null, error: { code: "PGRST116", message: "No rows" } }
          : { data: rows, error: null, count: rows.length };
        return Promise.resolve(result).then(onFulfilled, onRejected);
      };
      return builder;
    }),
    rpc: vi.fn(),
  });
}

const { getClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: vi.fn(async () => USER_ID),
    getOptionalUserId: vi.fn(async () => USER_ID),
    getProfile: vi.fn(async () => mockUser),
    getMemberships: vi.fn(async () => [mockMembership]),
    resolveRateLimitActorKey: vi.fn(async () => USER_ID),
    getClient: getClientMock,
    getAdminClient: vi.fn(async () => null),
    runWithRequestSessionCache: <T>(fn: () => Promise<T>) => fn(),
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    setDefaultSettlementHandle: vi.fn(async () => ({ handleId: HANDLE_ID })),
    createSettlementHandleAtomic: vi.fn(async () => ({
      id: HANDLE_ID,
      user_id: USER_ID,
      provider: PAYMENT_RAIL.VENMO,
      handle: "@jordan",
      display_note: null,
      is_default: true,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })),
    updateSettlementHandleAtomic: vi.fn(async () => ({
      id: HANDLE_ID,
      user_id: USER_ID,
      provider: PAYMENT_RAIL.VENMO,
      handle: "@jordan",
      display_note: null,
      is_default: true,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })),
  },
}));

vi.mock("@/services/settlement-handles.service", () => ({
  settlementHandlesService: {
    listByUser: vi.fn(async () => []),
    getById: vi.fn(async () => ({
      id: HANDLE_ID,
      user_id: USER_ID,
      provider: PAYMENT_RAIL.VENMO,
      handle: "@jordan",
      display_note: null,
      is_default: true,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })),
    create: vi.fn(async () => ({
      id: HANDLE_ID,
      user_id: USER_ID,
      provider: PAYMENT_RAIL.VENMO,
      handle: "@jordan",
      display_note: null,
      is_default: true,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })),
  },
}));

vi.mock("@/services/expense-reports.service", () => ({
  expenseReportsService: {
    list: vi.fn(async () => ({
      reports: [],
      totalCount: 0,
      truncated: false,
      limit: 1000,
      lastSyncedAt: null,
    })),
  },
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Settings, Handles & Expense Reports Hono Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getClientMock.mockResolvedValue(
      createTableMockClient({
        users: [mockUser],
        user_settings: [mockUserSetting],
        groups: [mockGroup],
        group_members: [mockMembership],
      }),
    );
  });

  it("handles settings, report, and settlement-handles routes", async () => {
    const getSettingsRes = await app.request("/api/settings/user");
    expect(getSettingsRes.status).toBe(200);

    const reportRes = await app.request("/api/expenses/report");
    expect(reportRes.status).toBe(200);

    const createHandleRes = await app.request("/api/settings/handles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "VENMO",
        handle: "@jordan",
        isDefault: true,
      }),
    });
    expect(createHandleRes.status).toBe(201);
  });
});
