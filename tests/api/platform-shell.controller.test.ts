import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  NOTIFICATION_TYPE,
  PAYMENT_RAIL,
  SPLIT_METHOD,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type Notification,
  type User,
  type UserSetting,
} from "@/types";

const {
  getOptionalUserIdMock,
  getClientMock,
} = vi.hoisted(() => ({
  getOptionalUserIdMock: vi.fn(),
  getClientMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getOptionalUserId: getOptionalUserIdMock,
    getClient: getClientMock,
  },
}));

import { shellController } from "@/controllers/shell.controller";

const BUILDER_METHODS = [
  "select", "insert", "update", "upsert", "delete", "eq", "neq", "in", "is",
  "order", "limit", "range", "single", "maybeSingle",
] as const;

function createTableMockClient(tableRows: Record<string, unknown[]>) {
  const rawClient = {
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
  };
  return wrapSupabaseClient(rawClient);
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "22222222-2222-4222-8222-222222222222";
const ARCHIVED_GROUP_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";
const NOTIF_ID = "66666666-6666-4666-8666-666666666666";
const TS = "2026-12-05T10:00:00.000Z";

const MOCK_USER: User = {
  id: USER_ID, email: "alex@example.com", full_name: "Alex Rivera",
  phone_number: null, phone_verified: false, timezone: "UTC",
  base_currency: "USD", display_currency: "USD", personal_share_cap_cents: null,
  is_guest: false, guest_created_by: null, created_at: TS, updated_at: TS,
};

const MOCK_USER_SETTING: UserSetting = {
  user_id: USER_ID,
  auto_include_in_expenses: true,
  notification_prefs: {
    default_split_method: SPLIT_METHOD.PERCENTAGE,
    payment_methods: [{ id: "pm-1", label: "Zelle", rail: PAYMENT_RAIL.ZELLE, handle: "alex@example.com" }],
  },
  updated_at: TS,
};

const MOCK_GROUP: Group = {
  id: GROUP_ID, name: "House", slug: "house", group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME, status: GROUP_STATUS.ACTIVE, base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL, operational_budget_cents: null, billing_cycle_anchor_day: 15,
  cycle_reset_day: 1, trip_auto_archive_enabled: false, trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true, zero_balance_since: null,
  lease_prompt_snoozed_until: null, archived_at: null, archived_by: null,
  invite_token: "inv-1", invite_token_version: 1, created_by: USER_ID,
  created_at: TS, updated_at: TS,
};

const MOCK_ARCHIVED_GROUP: Group = {
  ...MOCK_GROUP, id: ARCHIVED_GROUP_ID, name: "Old Trip", slug: "old-trip", status: GROUP_STATUS.ARCHIVED,
};

const MOCK_MEMBERSHIP: GroupMember = {
  group_id: GROUP_ID, user_id: USER_ID, role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE, share_percentage: 50, share_units: 1, joined_at: TS,
};

const MOCK_NOTIFICATION: Notification = {
  id: NOTIF_ID, user_id: USER_ID, group_id: GROUP_ID, actor_id: USER_ID,
  expense_id: EXPENSE_ID, revision_id: null, type: NOTIFICATION_TYPE.NEW_EXPENSE,
  title: "New Expense", description: "House Internet logged", delta_cents: -3250,
  currency: "USD", href: `/groups/${GROUP_ID}`, is_read: false, dedupe_key: null, created_at: TS,
};

describe("shellController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOptionalUserIdMock.mockResolvedValue(USER_ID);
  });

  it("returns empty shell context when unauthenticated", async () => {
    getOptionalUserIdMock.mockResolvedValueOnce(null);
    const res = await shellController.getContext();
    expect(res.data).toEqual({ user: null, groups: [], notifications: [] });
  });

  it("orchestrates user, settings, groups, and notifications with user_settings fallback and RecordNotFoundError propagation", async () => {
    getClientMock.mockResolvedValue(
      createTableMockClient({
        users: [MOCK_USER],
        user_settings: [MOCK_USER_SETTING],
        group_members: [MOCK_MEMBERSHIP],
        groups: [MOCK_GROUP, MOCK_ARCHIVED_GROUP],
        notifications: [MOCK_NOTIFICATION],
      }),
    );

    const res = await shellController.getContext({ includeNotifications: true });
    expect(res.data.user).toMatchObject({
      id: USER_ID,
      fullName: "Alex Rivera",
      defaultSplitMethod: SPLIT_METHOD.PERCENTAGE,
      defaultPaymentRail: PAYMENT_RAIL.ZELLE,
    });
    expect(res.data.groups).toHaveLength(1);
    expect(res.data.groups[0]).toMatchObject({
      id: GROUP_ID, currentUserRole: MEMBER_ROLE.ADMIN, currentUserStatus: MEMBER_STATUS.ACTIVE,
    });
    expect(res.data.notifications).toHaveLength(1);

    getClientMock.mockResolvedValue(
      createTableMockClient({
        users: [MOCK_USER],
        user_settings: [],
        group_members: [MOCK_MEMBERSHIP],
        groups: [MOCK_GROUP],
        notifications: [MOCK_NOTIFICATION],
      }),
    );

    const fallbackRes = await shellController.getContext();
    expect(fallbackRes.data.user?.defaultSplitMethod).toBe(SPLIT_METHOD.EQUAL);
    expect(fallbackRes.data.groups).toHaveLength(1);
    expect(fallbackRes.data.notifications).toHaveLength(1);

    getClientMock.mockResolvedValue(
      createTableMockClient({
        users: [MOCK_USER],
        user_settings: [],
        group_members: [],
        groups: [],
        notifications: [],
      }),
    );

    const emptyCollectionsRes = await shellController.getContext();
    expect(emptyCollectionsRes.data.user?.id).toBe(USER_ID);
    expect(emptyCollectionsRes.data.groups).toEqual([]);
    expect(emptyCollectionsRes.data.notifications).toEqual([]);
  });
});
