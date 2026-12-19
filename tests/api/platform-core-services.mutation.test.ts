import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseOperationError, RecordNotFoundError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  COMMON_DB_COUNT,
  COMMON_DB_SELECT,
  NOTIFICATION_TYPE,
  NOTIFICATIONS_COLUMN,
  NOTIFICATIONS_SELECT,
  NOTIFICATIONS_TABLE,
  REMINDER_CHANNEL,
  REMINDERS_COLUMN,
  REMINDERS_TABLE,
  REPORT_OUTBOX_ERROR_CODES,
  REPORT_OUTBOX_STATUS,
  REPORT_OUTBOX_TABLE,
  SPLIT_METHOD,
  TRANSACTION_RPC_NAME,
  USER_SETTINGS_COLUMN,
  USER_SETTINGS_TABLE,
  USERS_COLUMN,
  USERS_TABLE,
  type Notification,
  type ReminderLog,
  type User,
  type UserSetting,
} from "@/types";

const { getClientMock, getAdminClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getAdminClientMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getAdminClient: getAdminClientMock,
  },
}));

import { notificationsService } from "@/services/notifications.service";
import { remindersService } from "@/services/reminders.service";
import { reportOutboxService } from "@/services/report-outbox.service";
import { userSettingsService } from "@/services/user-settings.service";
import { usersService } from "@/services/users.service";

type DbResult = {
  data: unknown;
  error: {
    code?: string | null;
    message?: string | null;
    details?: string | null;
    hint?: string | null;
  } | null;
  count?: number | null;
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
  "gte",
  "lte",
  "gt",
  "lt",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

type BuilderMock = Record<
  (typeof BUILDER_METHODS)[number],
  ReturnType<typeof vi.fn>
> & {
  then: (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise<unknown>;
};

function createSpyClient(results: DbResult[]) {
  const queue = [...results];
  const next = (): DbResult =>
    queue.length > 0
      ? (queue.shift() as DbResult)
      : { data: null, error: null };

  const builder = Object.fromEntries(
    BUILDER_METHODS.map((m) => [m, vi.fn(() => builder)]),
  ) as unknown as BuilderMock;

  builder.then = (onFulfilled, onRejected) =>
    Promise.resolve(next()).then(onFulfilled, onRejected);

  const rawClient = {
    from: vi.fn(() => builder),
    rpc: vi.fn(() => builder),
    auth: {},
    storage: {},
  };

  return {
    client: wrapSupabaseClient(rawClient),
    rawClient,
    builder,
  };
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID_2 = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const REMINDER_ID = "44444444-4444-4444-8444-444444444444";
const NOTIF_ID_1 = "55555555-5555-4555-8555-555555555555";
const NOTIF_ID_2 = "66666666-6666-4666-8666-666666666666";
const TS = "2026-12-10T12:00:00.000Z";

const MOCK_USER: User = {
  id: USER_ID,
  email: "alice@example.com",
  full_name: "Alice",
  phone_number: "+15550001111",
  phone_verified: true,
  timezone: "UTC",
  base_currency: "USD",
  display_currency: "USD",
  personal_share_cap_cents: 5000,
  is_guest: false,
  guest_created_by: null,
  created_at: TS,
  updated_at: TS,
};

const MOCK_REMINDER: ReminderLog = {
  id: REMINDER_ID,
  group_id: GROUP_ID,
  creditor_id: USER_ID,
  debtor_id: USER_ID_2,
  channel: REMINDER_CHANNEL.PUSH,
  sent_at: TS,
};

const MOCK_NOTIFICATION: Notification = {
  id: NOTIF_ID_1,
  user_id: USER_ID,
  group_id: GROUP_ID,
  actor_id: USER_ID_2,
  expense_id: null,
  revision_id: null,
  type: NOTIFICATION_TYPE.NEW_EXPENSE,
  title: "New Expense",
  description: "Bob added Dinner",
  delta_cents: -2500,
  currency: "USD",
  href: `/groups/${GROUP_ID}`,
  is_read: false,
  dedupe_key: null,
  created_at: TS,
};

const MOCK_USER_SETTING: UserSetting = {
  user_id: USER_ID,
  auto_include_in_expenses: true,
  notification_prefs: {
    new_expense_added: true,
    settlement_recorded: false,
  },
  updated_at: TS,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("usersService mutation coverage", () => {
  it("getById queries users table by id with single()", async () => {
    const { client, rawClient, builder } = createSpyClient([
      { data: MOCK_USER, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const res = await usersService.getById(USER_ID);
    expect(res).toEqual(MOCK_USER);
    expect(rawClient.from).toHaveBeenCalledWith(USERS_TABLE.USERS);
    expect(builder.select).toHaveBeenCalledWith(COMMON_DB_SELECT.ALL);
    expect(builder.eq).toHaveBeenCalledWith(USERS_COLUMN.ID, USER_ID);
    expect(builder.single).toHaveBeenCalledTimes(1);
  });

  it("listByIds deduplicates userIds before calling .in()", async () => {
    const { client, rawClient, builder } = createSpyClient([
      { data: [MOCK_USER], error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const res = await usersService.listByIds([USER_ID, USER_ID_2, USER_ID]);
    expect(res).toEqual([MOCK_USER]);
    expect(rawClient.from).toHaveBeenCalledWith(USERS_TABLE.USERS);
    expect(builder.select).toHaveBeenCalledWith(COMMON_DB_SELECT.ALL);
    expect(builder.in).toHaveBeenCalledWith(USERS_COLUMN.ID, [
      USER_ID,
      USER_ID_2,
    ]);
  });

  it("ensureProfile upserts user row with onConflict id and ignoreDuplicates true", async () => {
    const { client, rawClient, builder } = createSpyClient([
      { data: null, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    await usersService.ensureProfile({
      id: USER_ID,
      email: "alice@example.com",
      fullName: "Alice",
    });

    expect(rawClient.from).toHaveBeenCalledWith(USERS_TABLE.USERS);
    expect(builder.upsert).toHaveBeenCalledWith(
      {
        id: USER_ID,
        email: "alice@example.com",
        full_name: "Alice",
      },
      { onConflict: USERS_COLUMN.ID, ignoreDuplicates: true },
    );
  });

  it("updateProfile includes only provided optional fields plus updated_at", async () => {
    const { client, builder } = createSpyClient([
      { data: MOCK_USER, error: null },
      { data: MOCK_USER, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    await usersService.updateProfile(USER_ID, {
      fullName: "Alice Updated",
      phoneNumber: "+15559998888",
      timezone: "America/New_York",
      displayCurrency: "EUR",
      personalShareCapCents: 12000,
    });

    const fullPayload = builder.update.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(fullPayload.full_name).toBe("Alice Updated");
    expect(fullPayload.phone_number).toBe("+15559998888");
    expect(fullPayload.timezone).toBe("America/New_York");
    expect(fullPayload.display_currency).toBe("EUR");
    expect(fullPayload.personal_share_cap_cents).toBe(12000);
    expect(typeof fullPayload.updated_at).toBe("string");
    expect(builder.eq).toHaveBeenCalledWith(USERS_COLUMN.ID, USER_ID);
    expect(builder.select).toHaveBeenCalledWith(COMMON_DB_SELECT.ALL);
    expect(builder.single).toHaveBeenCalledTimes(1);

    await usersService.updateProfile(USER_ID, {});
    const emptyPayload = builder.update.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >;
    expect(Object.keys(emptyPayload)).toEqual(["updated_at"]);
  });
});

describe("remindersService mutation coverage", () => {
  it("list applies default pagination, ordering, optional filters, and count fallback", async () => {
    const { client, rawClient, builder } = createSpyClient([
      { data: [MOCK_REMINDER], error: null, count: 9 },
      { data: [MOCK_REMINDER], error: null, count: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const first = await remindersService.list({
      groupId: GROUP_ID,
      creditorId: USER_ID,
      sentAfterIso: TS,
      page: 2,
      pageSize: 10,
    });
    expect(first).toEqual({ logs: [MOCK_REMINDER], totalCount: 9 });
    expect(rawClient.from).toHaveBeenCalledWith(REMINDERS_TABLE.REMINDER_LOGS);
    expect(builder.select).toHaveBeenCalledWith(COMMON_DB_SELECT.ALL, {
      count: COMMON_DB_COUNT.EXACT,
    });
    expect(builder.order).toHaveBeenCalledWith(REMINDERS_COLUMN.SENT_AT, {
      ascending: false,
    });
    expect(builder.eq).toHaveBeenCalledWith(
      REMINDERS_COLUMN.GROUP_ID,
      GROUP_ID,
    );
    expect(builder.eq).toHaveBeenCalledWith(
      REMINDERS_COLUMN.CREDITOR_ID,
      USER_ID,
    );
    expect(builder.gte).toHaveBeenCalledWith(REMINDERS_COLUMN.SENT_AT, TS);
    expect(builder.range).toHaveBeenCalledWith(10, 19);

    vi.clearAllMocks();
    getClientMock.mockResolvedValue(client);
    const second = await remindersService.list();
    expect(second).toEqual({ logs: [MOCK_REMINDER], totalCount: 1 });
    expect(builder.eq).not.toHaveBeenCalled();
    expect(builder.gte).not.toHaveBeenCalled();
  });

  it("getById, update, and remove scope queries properly", async () => {
    const { client, builder } = createSpyClient([
      { data: MOCK_REMINDER, error: null },
      { data: MOCK_REMINDER, error: null },
      { data: MOCK_REMINDER, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    expect(await remindersService.getById(REMINDER_ID)).toEqual(MOCK_REMINDER);
    expect(builder.eq).toHaveBeenCalledWith(REMINDERS_COLUMN.ID, REMINDER_ID);

    expect(
      await remindersService.update(REMINDER_ID, USER_ID, {
        channel: REMINDER_CHANNEL.EMAIL,
      }),
    ).toEqual(MOCK_REMINDER);
    expect(builder.update).toHaveBeenCalledWith({
      channel: REMINDER_CHANNEL.EMAIL,
    });
    expect(builder.eq).toHaveBeenCalledWith(
      REMINDERS_COLUMN.CREDITOR_ID,
      USER_ID,
    );

    expect(await remindersService.remove(REMINDER_ID, USER_ID)).toEqual(
      MOCK_REMINDER,
    );
    expect(builder.delete).toHaveBeenCalledTimes(1);
  });

  it("create and createBatch populate default id and sent_at or preserve explicit values", async () => {
    const { client, builder } = createSpyClient([
      { data: MOCK_REMINDER, error: null },
      { data: MOCK_REMINDER, error: null },
      { data: [MOCK_REMINDER], error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    await remindersService.create({
      group_id: GROUP_ID,
      creditor_id: USER_ID,
      debtor_id: USER_ID_2,
      channel: REMINDER_CHANNEL.PUSH,
    });
    const autoRecord = builder.insert.mock.calls[0]?.[0] as ReminderLog;
    expect(autoRecord.id).toBeTruthy();
    expect(autoRecord.sent_at).toBeTruthy();

    await remindersService.create({
      id: REMINDER_ID,
      sent_at: TS,
      group_id: GROUP_ID,
      creditor_id: USER_ID,
      debtor_id: USER_ID_2,
      channel: REMINDER_CHANNEL.PUSH,
    });
    const explicitRecord = builder.insert.mock.calls[1]?.[0] as ReminderLog;
    expect(explicitRecord.id).toBe(REMINDER_ID);
    expect(explicitRecord.sent_at).toBe(TS);

    const batchRes = await remindersService.createBatch([
      {
        group_id: GROUP_ID,
        creditor_id: USER_ID,
        debtor_id: USER_ID_2,
        channel: REMINDER_CHANNEL.PUSH,
      },
      {
        id: REMINDER_ID,
        sent_at: TS,
        group_id: GROUP_ID,
        creditor_id: USER_ID,
        debtor_id: USER_ID_2,
        channel: REMINDER_CHANNEL.SMS,
      },
    ]);
    expect(batchRes).toEqual([MOCK_REMINDER]);
    const batchRecords = builder.insert.mock.calls[2]?.[0] as ReminderLog[];
    expect(batchRecords[0]?.id).toBeTruthy();
    expect(batchRecords[0]?.sent_at).toBeTruthy();
    expect(batchRecords[1]?.id).toBe(REMINDER_ID);
    expect(batchRecords[1]?.sent_at).toBe(TS);
  });

  it("listRecentForCooldown returns logs, swallows RecordNotFoundError to [], and rethrows other errors", async () => {
    const { client } = createSpyClient([
      { data: [MOCK_REMINDER], error: null, count: 1 },
      { data: null, error: { code: "PGRST116", message: "not found" } },
      { data: null, error: { code: "XX000", message: "db failure" } },
    ]);
    getClientMock.mockResolvedValue(client);

    expect(
      await remindersService.listRecentForCooldown({ groupId: GROUP_ID }),
    ).toEqual([MOCK_REMINDER]);

    expect(
      await remindersService.listRecentForCooldown({ groupId: GROUP_ID }),
    ).toEqual([]);

    await expect(
      remindersService.listRecentForCooldown({ groupId: GROUP_ID }),
    ).rejects.toThrow(DatabaseOperationError);
  });
});

describe("reportOutboxService mutation coverage", () => {
  it("processBatchAtomic maps defaults, custom params, partial/null data, and RecordNotFoundError vs other errors", async () => {
    const adminRpcMock = vi.fn();
    getAdminClientMock.mockResolvedValue({ rpc: adminRpcMock });

    adminRpcMock.mockResolvedValueOnce({
      claimed_count: 5,
      processed_count: 4,
      failed_count: 1,
      upserted_count: 3,
      deleted_count: 2,
      locked_count: 1,
      last_synced_at: TS,
    });
    const full = await reportOutboxService.processBatchAtomic({
      batchSize: 50,
      leaseTimeoutSeconds: 120,
    });
    expect(adminRpcMock).toHaveBeenCalledWith(
      TRANSACTION_RPC_NAME.PROCESS_REPORT_OUTBOX_BATCH_ATOMIC,
      { p_batch_size: 50, p_lease_timeout_seconds: 120 },
    );
    expect(full).toEqual({
      claimedCount: 5,
      processedCount: 4,
      failedCount: 1,
      upsertedCount: 3,
      deletedCount: 2,
      lockedCount: 1,
      lastSyncedAt: TS,
    });

    adminRpcMock.mockResolvedValueOnce({
      last_synced_at: 12345,
    });
    const partial = await reportOutboxService.processBatchAtomic();
    expect(adminRpcMock).toHaveBeenLastCalledWith(
      TRANSACTION_RPC_NAME.PROCESS_REPORT_OUTBOX_BATCH_ATOMIC,
      { p_batch_size: 100, p_lease_timeout_seconds: 300 },
    );
    expect(partial).toEqual({
      claimedCount: 0,
      processedCount: 0,
      failedCount: 0,
      upsertedCount: 0,
      deletedCount: 0,
      lockedCount: 0,
      lastSyncedAt: null,
    });

    adminRpcMock.mockResolvedValueOnce(null);
    const nullRes = await reportOutboxService.processBatchAtomic();
    expect(nullRes).toEqual({
      claimedCount: 0,
      processedCount: 0,
      failedCount: 0,
      upsertedCount: 0,
      deletedCount: 0,
      lockedCount: 0,
      lastSyncedAt: null,
    });

    adminRpcMock.mockRejectedValueOnce(new RecordNotFoundError());
    const notFoundRes = await reportOutboxService.processBatchAtomic();
    expect(notFoundRes).toEqual({
      claimedCount: 0,
      processedCount: 0,
      failedCount: 0,
      upsertedCount: 0,
      deletedCount: 0,
      lockedCount: 0,
      lastSyncedAt: null,
    });

    adminRpcMock.mockRejectedValueOnce(new DatabaseOperationError());
    await expect(reportOutboxService.processBatchAtomic()).rejects.toThrow(
      DatabaseOperationError,
    );
  });

  it("markProcessed and markFailed deduplicate IDs, set status/error fields, and truncate long errors to 1000 chars", async () => {
    const { client, rawClient, builder } = createSpyClient([
      { data: null, error: null },
      { data: null, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    getAdminClientMock.mockResolvedValue(client);

    await reportOutboxService.markProcessed([1, 2, 1], TS);
    expect(rawClient.from).toHaveBeenCalledWith(
      REPORT_OUTBOX_TABLE.REPORT_OUTBOX,
    );
    expect(builder.update).toHaveBeenCalledWith({
      status: REPORT_OUTBOX_STATUS.PROCESSED,
      processed_at: TS,
      last_error: null,
    });
    expect(builder.in).toHaveBeenCalledWith("id", [1, 2]);

    await reportOutboxService.markProcessed([3]);
    const defaultProcessedPayload = builder.update.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >;
    expect(typeof defaultProcessedPayload.processed_at).toBe("string");

    await reportOutboxService.markFailed([4, 4, 5]);
    expect(builder.update).toHaveBeenCalledWith({
      status: REPORT_OUTBOX_STATUS.FAILED,
      last_error: REPORT_OUTBOX_ERROR_CODES.OUTBOX_PROCESSING_FAILED,
    });
    expect(builder.in).toHaveBeenCalledWith("id", [4, 5]);

    const longErr = "x".repeat(1500);
    await reportOutboxService.markFailed([6], longErr);
    const failedPayload = builder.update.mock.calls[3]?.[0] as {
      status: string;
      last_error: string;
    };
    expect(failedPayload.status).toBe(REPORT_OUTBOX_STATUS.FAILED);
    expect(failedPayload.last_error).toHaveLength(1000);
  });
});

describe("notificationsService mutation coverage", () => {
  it("list handles pagination, limit fallback, unreadOnly filter, unreadCount, and count fallback", async () => {
    const readNotif: Notification = {
      ...MOCK_NOTIFICATION,
      id: NOTIF_ID_2,
      is_read: true,
    };
    const { client, rawClient, builder } = createSpyClient([
      { data: [MOCK_NOTIFICATION, readNotif], error: null, count: 12 },
      { data: [MOCK_NOTIFICATION], error: null, count: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const res1 = await notificationsService.list(USER_ID, {
      page: 1,
      limit: 5,
      unreadOnly: true,
    });
    expect(res1).toEqual({
      notifications: [MOCK_NOTIFICATION, readNotif],
      unreadCount: 1,
      totalCount: 12,
    });
    expect(rawClient.from).toHaveBeenCalledWith(
      NOTIFICATIONS_TABLE.NOTIFICATIONS,
    );
    expect(builder.select).toHaveBeenCalledWith(NOTIFICATIONS_SELECT.LIST, {
      count: COMMON_DB_COUNT.EXACT,
    });
    expect(builder.eq).toHaveBeenCalledWith(
      NOTIFICATIONS_COLUMN.USER_ID,
      USER_ID,
    );
    expect(builder.eq).toHaveBeenCalledWith(
      NOTIFICATIONS_COLUMN.IS_READ,
      false,
    );
    expect(builder.order).toHaveBeenCalledWith(
      NOTIFICATIONS_COLUMN.CREATED_AT,
      { ascending: false },
    );
    expect(builder.range).toHaveBeenCalledWith(0, 4);

    vi.clearAllMocks();
    getClientMock.mockResolvedValue(client);
    const res2 = await notificationsService.list(USER_ID);
    expect(res2).toEqual({
      notifications: [MOCK_NOTIFICATION],
      unreadCount: 1,
      totalCount: 1,
    });
    expect(builder.range).toHaveBeenCalledWith(0, 29);
    expect(builder.eq).toHaveBeenCalledTimes(1);
  });

  it("getUnreadCount returns count or 0 when count is null", async () => {
    const { client, builder } = createSpyClient([
      { data: null, error: null, count: 7 },
      { data: null, error: null, count: null },
    ]);
    getClientMock.mockResolvedValue(client);

    expect(await notificationsService.getUnreadCount(USER_ID)).toEqual({
      unreadCount: 7,
    });
    expect(builder.select).toHaveBeenCalledWith(NOTIFICATIONS_SELECT.ID, {
      count: COMMON_DB_COUNT.EXACT,
      head: true,
    });
    expect(builder.eq).toHaveBeenCalledWith(
      NOTIFICATIONS_COLUMN.USER_ID,
      USER_ID,
    );
    expect(builder.eq).toHaveBeenCalledWith(
      NOTIFICATIONS_COLUMN.IS_READ,
      false,
    );

    expect(await notificationsService.getUnreadCount(USER_ID)).toEqual({
      unreadCount: 0,
    });
  });

  it("markRead trims/filters ids, skips .in when ids omitted, and handles non-array return fallback", async () => {
    const { client, builder } = createSpyClient([
      { data: [{ id: NOTIF_ID_1 }], error: null },
      { data: [{ id: NOTIF_ID_1 }, { id: NOTIF_ID_2 }], error: null },
      { data: { id: NOTIF_ID_1 }, error: null },
      { data: { id: NOTIF_ID_1 }, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const resWithIds = await notificationsService.markRead(USER_ID, {
      ids: [`  ${NOTIF_ID_1}  `, "   ", NOTIF_ID_2],
    });
    expect(resWithIds).toEqual({ updatedCount: 1 });
    expect(builder.update).toHaveBeenCalledWith({ is_read: true });
    expect(builder.eq).toHaveBeenCalledWith(
      NOTIFICATIONS_COLUMN.USER_ID,
      USER_ID,
    );
    expect(builder.eq).toHaveBeenCalledWith(
      NOTIFICATIONS_COLUMN.IS_READ,
      false,
    );
    expect(builder.in).toHaveBeenCalledWith(NOTIFICATIONS_COLUMN.ID, [
      NOTIF_ID_1,
      NOTIF_ID_2,
    ]);
    expect(builder.select).toHaveBeenCalledWith(NOTIFICATIONS_SELECT.ID);

    vi.clearAllMocks();
    getClientMock.mockResolvedValue(client);
    const resAll = await notificationsService.markRead(USER_ID);
    expect(resAll).toEqual({ updatedCount: 2 });
    expect(builder.in).not.toHaveBeenCalled();

    const resNonArrayWithIds = await notificationsService.markRead(USER_ID, {
      ids: [NOTIF_ID_1, NOTIF_ID_2],
    });
    expect(resNonArrayWithIds).toEqual({ updatedCount: 2 });

    const resNonArrayNoIds = await notificationsService.markRead(USER_ID);
    expect(resNonArrayNoIds).toEqual({ updatedCount: 0 });
  });

  it("insertMany inserts rows and returns insertedCount", async () => {
    const { client, rawClient, builder } = createSpyClient([
      { data: null, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const res = await notificationsService.insertMany([MOCK_NOTIFICATION]);
    expect(res).toEqual({ insertedCount: 1 });
    expect(rawClient.from).toHaveBeenCalledWith(
      NOTIFICATIONS_TABLE.NOTIFICATIONS,
    );
    expect(builder.insert).toHaveBeenCalledWith([MOCK_NOTIFICATION]);
  });
});

describe("userSettingsService mutation coverage", () => {
  it("getByUserId queries user_settings by user_id with single()", async () => {
    const { client, rawClient, builder } = createSpyClient([
      { data: MOCK_USER_SETTING, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const res = await userSettingsService.getByUserId(USER_ID);
    expect(res).toEqual(MOCK_USER_SETTING);
    expect(rawClient.from).toHaveBeenCalledWith(
      USER_SETTINGS_TABLE.USER_SETTINGS,
    );
    expect(builder.select).toHaveBeenCalledWith(COMMON_DB_SELECT.ALL);
    expect(builder.eq).toHaveBeenCalledWith(
      USER_SETTINGS_COLUMN.USER_ID,
      USER_ID,
    );
    expect(builder.single).toHaveBeenCalledTimes(1);
  });

  it("upsert builds full and partial notification_prefs with existingPrefs merge and onConflict", async () => {
    const { client, builder } = createSpyClient([
      { data: MOCK_USER_SETTING, error: null },
      { data: MOCK_USER_SETTING, error: null },
      { data: MOCK_USER_SETTING, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    await userSettingsService.upsert(
      USER_ID,
      {
        autoIncludeInExpenses: false,
        notificationPrefs: {
          newExpenseAdded: true,
          settlementRecorded: false,
          cycleCloseReminder: true,
          monthlySummaryDigest: false,
          smsNudgesOptIn: true,
          autoSettlementReminders: false,
          defaultSplitMethod: SPLIT_METHOD.EXACT,
        },
      },
      { new_expense_added: false },
    );

    const fullPayload = builder.upsert.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(fullPayload.user_id).toBe(USER_ID);
    expect(fullPayload.auto_include_in_expenses).toBe(false);
    expect(fullPayload.notification_prefs).toEqual({
      new_expense_added: true,
      settlement_recorded: false,
      cycle_close_reminder: true,
      monthly_summary_digest: false,
      sms_nudges_opt_in: true,
      auto_settlement_reminders: false,
      default_split_method: SPLIT_METHOD.EXACT,
    });
    expect(typeof fullPayload.updated_at).toBe("string");
    expect(builder.upsert.mock.calls[0]?.[1]).toEqual({
      onConflict: USER_SETTINGS_COLUMN.USER_ID,
    });

    await userSettingsService.upsert(USER_ID, {});
    const minimalPayload = builder.upsert.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >;
    expect(Object.keys(minimalPayload).sort()).toEqual([
      "updated_at",
      "user_id",
    ]);

    await userSettingsService.upsert(
      USER_ID,
      { notificationPrefs: {} },
      { settlement_recorded: true },
    );
    const mergedPayload = builder.upsert.mock.calls[2]?.[0] as Record<
      string,
      unknown
    >;
    expect(mergedPayload.notification_prefs).toEqual({
      settlement_recorded: true,
    });
    expect(
      Object.keys(mergedPayload.notification_prefs as Record<string, unknown>),
    ).toEqual(["settlement_recorded"]);
  });

  it("update builds full and empty payloads and scopes by user_id", async () => {
    const { client, builder } = createSpyClient([
      { data: MOCK_USER_SETTING, error: null },
      { data: MOCK_USER_SETTING, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    await userSettingsService.update(USER_ID, {
      autoIncludeInExpenses: true,
      notificationPrefs: {
        newExpenseAdded: false,
        settlementRecorded: true,
      },
    });
    const fullPayload = builder.update.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(fullPayload.auto_include_in_expenses).toBe(true);
    expect(fullPayload.notification_prefs).toEqual({
      new_expense_added: false,
      settlement_recorded: true,
    });
    expect(builder.eq).toHaveBeenCalledWith(
      USER_SETTINGS_COLUMN.USER_ID,
      USER_ID,
    );

    await userSettingsService.update(USER_ID, {});
    const emptyPayload = builder.update.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >;
    expect(Object.keys(emptyPayload)).toEqual(["updated_at"]);
  });
});
