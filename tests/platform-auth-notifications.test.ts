import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DatabaseOperationError,
  DomainConflictError,
  RecordNotFoundError,
  ServiceNotConfiguredError,
  ValidationDomainError,
} from "@/lib/errors";
import {
  type SupabaseResponseLike,
  wrapSupabaseClient,
} from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  NOTIFICATION_TYPE,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type GroupSetting,
  type Notification,
} from "@/types";

const {
  getClientMock,
  getUserIdMock,
  hasSupabaseEnvMock,
  groupsGetByIdMock,
  groupMembersGetByGroupAndUserMock,
  groupSettingsGetByGroupMock,
  expensesListMock,
  settlementsListMock,
} = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
  hasSupabaseEnvMock: vi.fn(),
  groupsGetByIdMock: vi.fn(),
  groupMembersGetByGroupAndUserMock: vi.fn(),
  groupSettingsGetByGroupMock: vi.fn(),
  expensesListMock: vi.fn(),
  settlementsListMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: { getClient: getClientMock, getUserId: getUserIdMock },
}));
vi.mock("@/lib/auth/guards", () => ({ hasSupabaseEnv: hasSupabaseEnvMock }));
vi.mock("@/services/groups.service", () => ({
  groupsService: { getById: groupsGetByIdMock },
}));
vi.mock("@/services/group-members.service", () => ({
  groupMembersService: { getByGroupAndUser: groupMembersGetByGroupAndUserMock },
}));
vi.mock("@/services/group-settings.service", () => ({
  groupSettingsService: { getByGroup: groupSettingsGetByGroupMock },
}));
vi.mock("@/services/expenses.service", () => ({
  expensesService: { list: expensesListMock },
}));
vi.mock("@/services/settlements.service", () => ({
  settlementsService: { list: settlementsListMock },
}));

import { authController } from "@/controllers/auth.controller";
import { notificationsController } from "@/controllers/notifications.controller";
import { realtimeController } from "@/controllers/realtime.controller";
import { receiptsController } from "@/controllers/receipts.controller";
import { authService } from "@/services/auth.service";
import { notificationsService } from "@/services/notifications.service";
import { realtimeService } from "@/services/realtime.service";

const BUILDER_METHODS = [
  "select", "insert", "update", "upsert", "delete", "eq", "neq", "in", "is",
  "order", "limit", "range", "single", "maybeSingle",
] as const;

function createMockClient(
  dbResults: SupabaseResponseLike[],
  overrides?: {
    auth?: Record<string, unknown>;
    storage?: Record<string, unknown>;
  },
): {
  client: ReturnType<typeof wrapSupabaseClient>;
  calls: Array<{ method: string; args: unknown[] }>;
} {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const next = (): SupabaseResponseLike =>
    dbResults.length > 0
      ? (dbResults.shift() as SupabaseResponseLike)
      : { data: null, error: null };
  const builder: Record<string, unknown> = Object.fromEntries(
    BUILDER_METHODS.map((m) => [
      m,
      vi.fn((...args: unknown[]) => {
        calls.push({ method: m, args });
        return builder;
      }),
    ]),
  );
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(next()).then(onFulfilled, onRejected);

  const rawClient = {
    from: vi.fn((table: string) => {
      calls.push({ method: "from", args: [table] });
      return builder;
    }),
    rpc: vi.fn((fn: string, args?: unknown) => {
      calls.push({ method: "rpc", args: [fn, args] });
      return builder;
    }),
    auth: overrides?.auth ?? {},
    storage: overrides?.storage ?? {},
  };

  return { client: wrapSupabaseClient(rawClient), calls };
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const NOTIF_ID = "44444444-4444-4444-8444-444444444444";
const TS = "2026-12-05T10:00:00.000Z";

const MOCK_NOTIFICATION: Notification = {
  id: NOTIF_ID, user_id: USER_ID, group_id: GROUP_ID, actor_id: OTHER_USER_ID,
  expense_id: null, revision_id: null, type: NOTIFICATION_TYPE.NEW_EXPENSE,
  title: "New Expense", description: "Bob added Dinner", delta_cents: -2500,
  currency: "USD", href: `/groups/${GROUP_ID}`, is_read: false, created_at: TS,
};

const MOCK_GROUP: Group = {
  id: GROUP_ID, name: "House", slug: "house", group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME, status: GROUP_STATUS.ACTIVE, base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL, operational_budget_cents: null, billing_cycle_anchor_day: 1,
  cycle_reset_day: 1, trip_auto_archive_enabled: false, trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true, zero_balance_since: null,
  lease_prompt_snoozed_until: null, archived_at: null, archived_by: null,
  invite_token: "inv-1", invite_token_version: 1, created_by: USER_ID,
  created_at: TS, updated_at: TS,
};

const MOCK_MEMBERSHIP: GroupMember = {
  group_id: GROUP_ID, user_id: USER_ID, role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE, share_percentage: 50, share_units: 1, joined_at: TS,
};

const MOCK_SETTINGS: GroupSetting = {
  group_id: GROUP_ID, auto_settle_on_reset: false, allow_any_member_add_expense: true,
  require_receipt_over_100: false, send_cycle_close_reminders: true, updated_at: TS,
};

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(USER_ID);
  hasSupabaseEnvMock.mockReturnValue(true);
  groupsGetByIdMock.mockResolvedValue(MOCK_GROUP);
  groupMembersGetByGroupAndUserMock.mockResolvedValue(MOCK_MEMBERSHIP);
  groupSettingsGetByGroupMock.mockResolvedValue(MOCK_SETTINGS);
  expensesListMock.mockResolvedValue({ expenses: [], totalCount: 0 });
  settlementsListMock.mockResolvedValue({ settlements: [], totalCount: 0 });
});

describe("authService & authController", () => {
  it("sends magic link and throws typed domain errors when invalid or unconfigured", async () => {
    const signInWithOtp = vi.fn().mockResolvedValue({ error: null });
    const { client } = createMockClient([], { auth: { signInWithOtp } });
    getClientMock.mockResolvedValue(client);

    const res = await authController.sendMagicLink({ email: "alice@example.com", origin: "https://app.test" });
    expect(res.data.sent).toBe(true);
    expect(signInWithOtp).toHaveBeenCalledOnce();

    await expect(authService.sendMagicLink({ email: "bad" }, "https://app.test")).rejects.toThrow(ValidationDomainError);
    hasSupabaseEnvMock.mockReturnValue(false);
    await expect(authService.sendMagicLink({ email: "alice@example.com" }, "https://app.test")).rejects.toThrow(ServiceNotConfiguredError);
  });

  it("handles OAuth callback, signOut, and unsupported passkey/demo endpoints", async () => {
    const exchangeCodeForSession = vi.fn().mockResolvedValue({
      data: { user: { id: USER_ID, email: "alice@example.com", user_metadata: { full_name: "Alice" } } },
      error: null,
    });
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const { client, calls } = createMockClient([{ data: null, error: null }], {
      auth: { exchangeCodeForSession, signOut },
    });
    getClientMock.mockResolvedValue(client);

    const cb = await authController.handleCallback({ code: "code-1", origin: "https://app.test" });
    expect(cb.redirectUrl).toBe("https://app.test/dashboard");
    expect(calls.some((c) => c.method === "from" && c.args[0] === "users")).toBe(true);

    const out = await authController.signOut({ origin: "https://app.test" });
    expect(out.clearSupabaseCookies).toBe(false);
    await expect(authController.handlePasskeyProxy({})).rejects.toThrow(DomainConflictError);
    await expect(authController.devDemoLogin({})).rejects.toThrow(DomainConflictError);
  });
});

describe("notificationsService & notificationsController", () => {
  it("scopes queries and updates by sessionService.getUserId() with DB range pagination", async () => {
    const { client, calls } = createMockClient([
      { data: [MOCK_NOTIFICATION], error: null, count: 1 },
      { data: [{ id: NOTIF_ID }], error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const listRes = await notificationsController.list({ page: 2, pageSize: 10, unreadOnly: "true" });
    expect(listRes.data).toHaveLength(1);
    expect(calls.some((c) => c.method === "eq" && c.args[0] === "user_id" && c.args[1] === USER_ID)).toBe(true);
    expect(calls.some((c) => c.method === "range" && c.args[0] === 10 && c.args[1] === 19)).toBe(true);

    const markRes = await notificationsController.markRead({ ids: [NOTIF_ID] });
    expect(markRes.data.updatedCount).toBe(1);
  });

  it("maps RecordNotFoundError to [] on list and re-throws unexpected errors", async () => {
    const { client: emptyClient } = createMockClient([{ data: [], error: null, count: 0 }]);
    getClientMock.mockResolvedValue(emptyClient);

    const emptyRes = await notificationsController.list({});
    expect(emptyRes.data).toEqual([]);

    const { client: brokenClient } = createMockClient([
      { data: null, error: { code: "XX000", message: "db down" } },
    ]);
    getClientMock.mockResolvedValue(brokenClient);
    await expect(notificationsController.list({})).rejects.toThrow(DatabaseOperationError);
  });

  it("returns unreadCount and inserts notification batches", async () => {
    const { client } = createMockClient([{ data: null, error: null, count: 4 }, { data: null, error: null }]);
    getClientMock.mockResolvedValue(client);

    const countRes = await notificationsService.getUnreadCount(USER_ID);
    expect(countRes.unreadCount).toBe(4);
    const insertRes = await notificationsService.insertMany([MOCK_NOTIFICATION]);
    expect(insertRes.insertedCount).toBe(1);
  });
});

describe("receiptsService & receiptsController", () => {
  it("validates ownership or group membership before issuing signed download URLs", async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({ data: { signedUrl: "https://cdn.test/signed" }, error: null });
    const { client } = createMockClient([], { storage: { from: () => ({ createSignedUrl }) } });
    getClientMock.mockResolvedValue(client);

    const ownRes = await receiptsController.getSignedUrl({ path: `${USER_ID}/${GROUP_ID}/r.png` });
    expect(ownRes.data.signedUrl).toBe("https://cdn.test/signed");

    groupMembersGetByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(
      receiptsController.getSignedUrl({ path: `${OTHER_USER_ID}/${GROUP_ID}/r.png` }),
    ).rejects.toThrow(AccessDeniedError);
  });

  it("validates group status, membership, and non-empty magic bytes on upload", async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const list = vi.fn().mockResolvedValue({ data: [], error: null });
    const { client } = createMockClient([], { storage: { from: () => ({ upload, list }) } });
    getClientMock.mockResolvedValue(client);

    const uploaded = await receiptsController.upload(
      { groupId: GROUP_ID, fileName: "receipt.png", mimeType: "image/png", sizeBytes: PNG_BYTES.length },
      PNG_BYTES,
    );
    expect(uploaded.data.receiptUrl).toContain(`receipts://${USER_ID}/${GROUP_ID}/`);

    groupsGetByIdMock.mockResolvedValueOnce({ ...MOCK_GROUP, status: GROUP_STATUS.ARCHIVED });
    await expect(
      receiptsController.upload({ groupId: GROUP_ID, fileName: "r.png", mimeType: "image/png", sizeBytes: 9 }, PNG_BYTES),
    ).rejects.toThrow(DomainConflictError);

    await expect(
      receiptsController.upload({ fileName: "r.png", mimeType: "image/png", sizeBytes: 9 }),
    ).rejects.toThrow(ValidationDomainError);
  });
});

describe("realtimeService & realtimeController", () => {
  it("validates group membership before polling and computes cursor/hasChanges", async () => {
    const { client } = createMockClient([{ data: [MOCK_NOTIFICATION], error: null }]);
    getClientMock.mockResolvedValue(client);
    expensesListMock.mockResolvedValue({ expenses: [{ created_at: "2026-12-06T12:00:00.000Z" }], totalCount: 1 });
    settlementsListMock.mockResolvedValue({ settlements: [{ settled_at: "2026-12-06T13:00:00.000Z" }], totalCount: 1 });

    const polled = await realtimeController.poll({ groupId: GROUP_ID, since: "2026-12-01T00:00:00.000Z" });
    expect(polled.data.hasChanges).toBe(true);
    expect(polled.data.cursor).toBe("2026-12-06T13:00:00.000Z");

    groupMembersGetByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(realtimeController.poll({ groupId: GROUP_ID })).rejects.toThrow(AccessDeniedError);

    const channel = realtimeService.mintChannel(USER_ID, GROUP_ID);
    expect(channel.channel).toBe(`ledger:group:${GROUP_ID}`);
  });
});
