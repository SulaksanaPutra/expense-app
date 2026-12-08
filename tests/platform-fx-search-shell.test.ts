import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DatabaseOperationError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import {
  FX_RATE_SOURCE,
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  NOTIFICATION_TYPE,
  PAYMENT_RAIL,
  SPLIT_METHOD,
  SPLIT_MODE,
  type Expense,
  type Group,
  type GroupMember,
  type Notification,
  type User,
  type UserSetting,
} from "@/types";

const {
  getUserIdMock,
  getOptionalUserIdMock,
  hasSupabaseEnvMock,
  usersGetByIdMock,
  userSettingsGetByUserIdMock,
  groupMembersListByUserMock,
  groupsListByIdsMock,
  expensesListMock,
  notificationsListMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getOptionalUserIdMock: vi.fn(),
  hasSupabaseEnvMock: vi.fn(),
  usersGetByIdMock: vi.fn(),
  userSettingsGetByUserIdMock: vi.fn(),
  groupMembersListByUserMock: vi.fn(),
  groupsListByIdsMock: vi.fn(),
  expensesListMock: vi.fn(),
  notificationsListMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: { getUserId: getUserIdMock, getOptionalUserId: getOptionalUserIdMock },
}));
vi.mock("@/lib/auth/guards", () => ({ hasSupabaseEnv: hasSupabaseEnvMock }));
vi.mock("@/services/users.service", () => ({ usersService: { getById: usersGetByIdMock } }));
vi.mock("@/services/user-settings.service", () => ({
  userSettingsService: { getByUserId: userSettingsGetByUserIdMock },
}));
vi.mock("@/services/group-members.service", () => ({
  groupMembersService: { listByUser: groupMembersListByUserMock },
}));
vi.mock("@/services/groups.service", () => ({ groupsService: { listByIds: groupsListByIdsMock } }));
vi.mock("@/services/expenses.service", () => ({ expensesService: { list: expensesListMock } }));
vi.mock("@/services/notifications.service", () => ({
  notificationsService: { list: notificationsListMock },
}));

import { fxController } from "@/controllers/fx.controller";
import { healthController } from "@/controllers/health.controller";
import { searchController } from "@/controllers/search.controller";
import { shellController } from "@/controllers/shell.controller";
import { fxService } from "@/services/fx.service";
import { healthService } from "@/services/health.service";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "22222222-2222-4222-8222-222222222222";
const ARCHIVED_GROUP_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_EXPENSE_ID = "55555555-5555-4555-8555-555555555555";
const NOTIF_ID = "66666666-6666-4666-8666-666666666666";
const TS = "2026-12-05T10:00:00.000Z";

const MOCK_USER: User = {
  id: USER_ID, email: "alex@example.com", full_name: "Alex Rivera",
  phone_number: null, phone_verified: false, timezone: "UTC",
  base_currency: "USD", display_currency: "USD", personal_share_cap_cents: null,
  is_guest: false, notification_prefs: {}, created_at: TS, updated_at: TS,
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

const MOCK_EXPENSE: Expense = {
  id: EXPENSE_ID, group_id: GROUP_ID, created_by: USER_ID, paid_by: USER_ID,
  description: "House Internet", category: "Housing & Utilities", expense_date: "2026-12-10",
  amount_cents: 6500, currency: "USD", split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [{ user_id: USER_ID, share_cents: 6500 }], receipt_url: null,
  is_locked: false, deleted_at: null, created_at: TS, updated_at: TS,
};

const MOCK_NOTIFICATION: Notification = {
  id: NOTIF_ID, user_id: USER_ID, group_id: GROUP_ID, actor_id: USER_ID,
  expense_id: EXPENSE_ID, revision_id: null, type: NOTIFICATION_TYPE.NEW_EXPENSE,
  title: "New Expense", description: "House Internet logged", delta_cents: -3250,
  currency: "USD", href: `/groups/${GROUP_ID}`, is_read: false, created_at: TS,
};

describe("Platform FX, Search, Shell & Health (ADR-0011)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fxService.clearCacheForTests();
    healthService.resetReadyProbeCacheForTests();
    hasSupabaseEnvMock.mockReturnValue(true);
    getUserIdMock.mockResolvedValue(USER_ID);
    getOptionalUserIdMock.mockResolvedValue(USER_ID);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("fxService & fxController", () => {
    it("returns rate 1 for identical currencies and caches upstream live rates", async () => {
      const same = await fxController.getRate({ from: "usd", to: "USD" });
      expect(same.data).toEqual({
        from: "USD", to: "USD", rate: 1, source: FX_RATE_SOURCE.API, isFallback: false,
      });

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ rates: { EUR: 0.921234 } }), { status: 200 }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const live = await fxController.getRate({ from: "USD", to: "EUR" });
      expect(live.data).toEqual({
        from: "USD", to: "EUR", rate: 0.921234, source: FX_RATE_SOURCE.API, isFallback: false,
      });

      const cached = await fxController.getRate({ from: "USD", to: "EUR" });
      expect(cached.data.source).toBe(FX_RATE_SOURCE.CACHE);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("falls back on upstream error and enforces validation errors", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
      const fallback = await fxController.getRate({ from: "USD", to: "GBP" });
      expect(fallback.data.isFallback).toBe(true);
      expect(fallback.data.source).toBe(FX_RATE_SOURCE.FALLBACK);

      await expect(fxService.getRate({ from: "U1D", to: "EUR" })).rejects.toThrow(ValidationDomainError);
    });
  });

  describe("searchController & searchService", () => {
    it("scopes results to active user memberships and computes cycle slugs", async () => {
      groupMembersListByUserMock.mockResolvedValue([
        MOCK_MEMBERSHIP,
        { ...MOCK_MEMBERSHIP, group_id: ARCHIVED_GROUP_ID, status: MEMBER_STATUS.ACTIVE },
        { ...MOCK_MEMBERSHIP, group_id: "77777777-7777-4777-8777-777777777777", status: MEMBER_STATUS.DEPARTED },
      ]);
      groupsListByIdsMock.mockResolvedValue([MOCK_GROUP, MOCK_ARCHIVED_GROUP]);
      expensesListMock.mockResolvedValue({
        expenses: [MOCK_EXPENSE, { ...MOCK_EXPENSE, id: OTHER_EXPENSE_ID, group_id: ARCHIVED_GROUP_ID }],
        totalCount: 2,
      });

      const res = await searchController.search({ q: "House" });
      expect(res.data.groups).toHaveLength(1);
      expect(res.data.groups[0].id).toBe(GROUP_ID);
      expect(res.data.expenses).toHaveLength(1);
      expect(res.data.expenses[0]).toMatchObject({
        id: EXPENSE_ID, groupName: "House", cycleSlug: "2026-11",
      });
    });

    it("maps RecordNotFoundError to empty lists and rethrows unexpected errors", async () => {
      groupMembersListByUserMock.mockRejectedValueOnce(new RecordNotFoundError());
      const emptyRes = await searchController.search({ q: "anything" });
      expect(emptyRes.data).toEqual({ groups: [], expenses: [] });

      groupMembersListByUserMock.mockResolvedValueOnce([MOCK_MEMBERSHIP]);
      groupsListByIdsMock.mockResolvedValueOnce([MOCK_GROUP]);
      expensesListMock.mockRejectedValueOnce(new RecordNotFoundError());
      const noExpensesRes = await searchController.search({ q: "House" });
      expect(noExpensesRes.data.groups).toHaveLength(1);
      expect(noExpensesRes.data.expenses).toEqual([]);

      groupMembersListByUserMock.mockRejectedValueOnce(new DatabaseOperationError({ code: "DB_DOWN" }));
      await expect(searchController.search({ q: "House" })).rejects.toThrow(DatabaseOperationError);
    });
  });

  describe("shellController & shellService", () => {
    it("returns empty shell context when unauthenticated", async () => {
      getOptionalUserIdMock.mockResolvedValueOnce(null);
      const res = await shellController.getContext();
      expect(res.data).toEqual({ user: null, groups: [], notifications: [] });
    });

    it("orchestrates user, settings, groups, and notifications with RecordNotFoundError resilience", async () => {
      usersGetByIdMock.mockResolvedValueOnce(MOCK_USER);
      userSettingsGetByUserIdMock.mockResolvedValueOnce(MOCK_USER_SETTING);
      groupMembersListByUserMock.mockResolvedValueOnce([MOCK_MEMBERSHIP]);
      groupsListByIdsMock.mockResolvedValueOnce([MOCK_GROUP, MOCK_ARCHIVED_GROUP]);
      notificationsListMock.mockResolvedValueOnce({
        notifications: [MOCK_NOTIFICATION], unreadCount: 1, totalCount: 1,
      });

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

      usersGetByIdMock.mockResolvedValueOnce(MOCK_USER);
      userSettingsGetByUserIdMock.mockRejectedValueOnce(new RecordNotFoundError());
      groupMembersListByUserMock.mockRejectedValueOnce(new RecordNotFoundError());
      notificationsListMock.mockRejectedValueOnce(new RecordNotFoundError());
      const fallbackRes = await shellController.getContext();
      expect(fallbackRes.data.user?.defaultSplitMethod).toBe(SPLIT_METHOD.EQUAL);
      expect(fallbackRes.data.groups).toEqual([]);
      expect(fallbackRes.data.notifications).toEqual([]);
    });
  });

  describe("healthController & healthService", () => {
    it("returns liveness and readiness probe statuses with caching", async () => {
      const health = await healthController.getHealth();
      expect(health).toMatchObject({ ok: true, status: "ok" });

      hasSupabaseEnvMock.mockReturnValueOnce(false);
      const missingEnv = await healthController.getReady();
      expect(missingEnv).toEqual({
        ok: false, status: "degraded", checks: { env: "missing", supabase: "skipped" },
      });

      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      const ready = await healthController.getReady();
      expect(ready).toEqual({
        ok: true, status: "ready", checks: { env: "ok", supabase: "ok" },
      });

      const readyCached = await healthController.getReady();
      expect(readyCached.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
