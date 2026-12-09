import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DatabaseOperationError,
  DomainConflictError,
  RateLimitExceededError,
  RecordNotFoundError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_AUDIT_EVENT_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  REMINDER_CHANNEL,
  type GroupAuditLog,
  type GroupMember,
  type ReminderLog,
  type User,
} from "@/types";

const { getClientMock, getAdminClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getAdminClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: getClientMock,
    getAdminClient: getAdminClientMock,
    getUserId: getUserIdMock,
  },
}));

import { auditLogsController } from "@/controllers/audit-logs.controller";
import { remindersController } from "@/controllers/reminders.controller";
import { auditLogsService } from "@/services/audit-logs.service";
import { remindersService } from "@/services/reminders.service";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

type CallLog = Array<{ method: string; args: unknown[] }>;

const BUILDER_METHODS = [
  "select", "insert", "update", "delete", "eq", "neq", "in", "is",
  "gte", "lt", "lte", "ilike", "order", "limit", "range", "single", "maybeSingle",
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

const hasCall = (calls: CallLog, method: string, ...args: unknown[]) =>
  calls.some((c) => c.method === method && args.every((a, i) => c.args[i] === a));

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const ACTOR_ID = "22222222-2222-4222-8222-222222222222";
const DEBTOR_ID = "33333333-3333-4333-8333-333333333333";
const AUDIT_ID = "44444444-4444-4444-8444-444444444444";
const REMINDER_ID = "55555555-5555-4555-8555-555555555555";
const TS = "2026-12-08T10:00:00.000Z";

const MOCK_USER: User = {
  id: ACTOR_ID, email: "alice@example.com", full_name: "Alice Doe",
  phone_number: null, phone_verified: false, timezone: "UTC", base_currency: "USD",
  display_currency: "USD", personal_share_cap_cents: null, is_guest: false,
  created_at: TS, updated_at: TS,
};

const MOCK_AUDIT_LOG: GroupAuditLog = {
  id: AUDIT_ID, group_id: GROUP_ID, actor_id: ACTOR_ID,
  event_type: GROUP_AUDIT_EVENT_TYPE.RATIOS_UPDATED,
  summary: "Updated split ratios",
  metadata: { details: ["Alice 60%", "Bob 40%"] },
  created_at: TS,
};

const MOCK_REMINDER: ReminderLog = {
  id: REMINDER_ID, creditor_id: ACTOR_ID, debtor_id: DEBTOR_ID,
  group_id: GROUP_ID, channel: REMINDER_CHANNEL.PUSH, sent_at: TS,
};

const MOCK_ACTIVE_MEMBER: GroupMember = {
  group_id: GROUP_ID,
  user_id: ACTOR_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const mockClientWith = (results: MockSupabaseResult[]) => {
  const wrapped = createWrappedMockClient(results);
  getClientMock.mockResolvedValue(wrapped.client);
  return wrapped.calls;
};

const mockAdminClientWith = (results: MockSupabaseResult[]) => {
  const wrapped = createWrappedMockClient(results);
  getAdminClientMock.mockResolvedValue(wrapped.client);
  return wrapped.calls;
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(ACTOR_ID);
});

describe("auditLogsService", () => {
  it("lists audit logs with DB-level range pagination, filter, and searchQuery", async () => {
    const calls = mockClientWith([{ data: [MOCK_AUDIT_LOG], error: null, count: 7 }]);
    const result = await auditLogsService.list({
      groupId: GROUP_ID, filter: "RULES", searchQuery: "ratios", page: 2, pageSize: 3,
    });

    expect(result).toEqual({ groupId: GROUP_ID, entries: [MOCK_AUDIT_LOG], totalCount: 7 });
    expect(hasCall(calls, "from", "group_audit_logs")).toBe(true);
    expect(hasCall(calls, "range", 3, 5)).toBe(true);
    expect(hasCall(calls, "ilike", "summary", "%ratios%")).toBe(true);
  });

  it("gets an audit log by id and appends using admin client when requested", async () => {
    const clientCalls = mockClientWith([{ data: MOCK_AUDIT_LOG, error: null }]);
    expect(await auditLogsService.getById(AUDIT_ID, GROUP_ID)).toEqual(MOCK_AUDIT_LOG);
    expect(hasCall(clientCalls, "single")).toBe(true);

    const adminCalls = mockAdminClientWith([{ data: MOCK_AUDIT_LOG, error: null }]);
    const appended = await auditLogsService.create({
      groupId: GROUP_ID, actorId: ACTOR_ID, eventType: GROUP_AUDIT_EVENT_TYPE.RATIOS_UPDATED,
      summary: "Updated split ratios", useAdminClient: true,
    });
    expect(appended).toEqual(MOCK_AUDIT_LOG);
    expect(hasCall(adminCalls, "insert")).toBe(true);
  });
});

describe("remindersService", () => {
  it("lists reminders with DB-level range pagination and filters", async () => {
    const calls = mockClientWith([{ data: [MOCK_REMINDER], error: null, count: 4 }]);
    const result = await remindersService.list({
      groupId: GROUP_ID, creditorId: ACTOR_ID, sentAfterIso: TS, page: 2, pageSize: 2,
    });

    expect(result).toEqual({ logs: [MOCK_REMINDER], totalCount: 4 });
    expect(hasCall(calls, "from", "reminder_logs")).toBe(true);
    expect(hasCall(calls, "range", 2, 3)).toBe(true);
    expect(hasCall(calls, "gte", "sent_at", TS)).toBe(true);
  });

  it("supports getById, create, and creditor-scoped update and dismiss on reminder_logs", async () => {
    const calls = mockClientWith([
      { data: MOCK_REMINDER, error: null },
      { data: MOCK_REMINDER, error: null },
      { data: { ...MOCK_REMINDER, channel: REMINDER_CHANNEL.EMAIL }, error: null },
      { data: MOCK_REMINDER, error: null },
    ]);

    expect(await remindersService.getById(REMINDER_ID)).toEqual(MOCK_REMINDER);
    expect(
      await remindersService.create({
        creditor_id: ACTOR_ID, debtor_id: DEBTOR_ID, group_id: GROUP_ID, channel: REMINDER_CHANNEL.PUSH,
      }),
    ).toEqual(MOCK_REMINDER);
    expect(
      await remindersService.update(REMINDER_ID, ACTOR_ID, { channel: REMINDER_CHANNEL.EMAIL }),
    ).toEqual({ ...MOCK_REMINDER, channel: REMINDER_CHANNEL.EMAIL });
    expect(await remindersService.remove(REMINDER_ID, ACTOR_ID)).toEqual(MOCK_REMINDER);
    expect(calls.filter((c) => c.method === "eq" && c.args[0] === "creditor_id" && c.args[1] === ACTOR_ID)).toHaveLength(2);
  });
});

describe("auditLogsController", () => {
  it("propagates RecordNotFoundError and re-throws unexpected errors", async () => {
    mockClientWith([
      { data: MOCK_ACTIVE_MEMBER, error: null },
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    ]);
    await expect(
      auditLogsController.list({ groupId: GROUP_ID, page: 1, pageSize: 10 }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);

    mockClientWith([
      { data: MOCK_ACTIVE_MEMBER, error: null },
      { data: null, error: { code: "42P01", message: "relation missing" } },
    ]);
    await expect(auditLogsController.list({ groupId: GROUP_ID })).rejects.toBeInstanceOf(DatabaseOperationError);
  });

  it("batch-hydrates actor UserResource in one users query via GroupAuditLogResource", async () => {
    const systemEntry: GroupAuditLog = {
      ...MOCK_AUDIT_LOG, id: "66666666-6666-4666-8666-666666666666",
      actor_id: null, event_type: GROUP_AUDIT_EVENT_TYPE.BILLING_CYCLE_CLOSED,
    };
    const calls = mockClientWith([
      { data: MOCK_ACTIVE_MEMBER, error: null },
      { data: [MOCK_AUDIT_LOG, systemEntry], error: null, count: 2 },
      { data: [MOCK_USER], error: null },
    ]);

    const res = await auditLogsController.list({ groupId: GROUP_ID, page: 1, pageSize: 20 });
    expect(res.data).toHaveLength(2);
    expect(res.data[0].actor).toEqual({
      id: ACTOR_ID, fullName: "Alice Doe", email: "alice@example.com", avatarUrl: null,
    });
    expect(res.data[0].category).toBe("RATIOS");
    expect(res.data[0].details).toEqual(["Alice 60%", "Bob 40%"]);
    expect(res.data[1].actor).toBeNull();
    expect(res.data[1].category).toBe("LEDGER");
    expect(calls.filter((c) => c.method === "from" && c.args[0] === "users")).toHaveLength(1);
  });
});

describe("remindersController", () => {
  it("propagates RecordNotFoundError on list and re-throws unexpected errors", async () => {
    mockClientWith([
      { data: MOCK_ACTIVE_MEMBER, error: null },
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    ]);
    await expect(
      remindersController.list({ groupId: GROUP_ID, page: 1, pageSize: 10 }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);

    mockClientWith([
      { data: MOCK_ACTIVE_MEMBER, error: null },
      { data: null, error: { code: "42P01", message: "relation missing" } },
    ]);
    await expect(remindersController.list({ groupId: GROUP_ID })).rejects.toBeInstanceOf(DatabaseOperationError);
  });

  it("lists, creates, updates, and dismisses reminders with creditorId scoping", async () => {
    const calls = mockClientWith([
      { data: MOCK_ACTIVE_MEMBER, error: null },
      { data: [MOCK_REMINDER], error: null, count: 1 },
      { data: MOCK_ACTIVE_MEMBER, error: null },
      { data: MOCK_ACTIVE_MEMBER, error: null },
      { data: MOCK_REMINDER, error: null },
      { data: { ...MOCK_REMINDER, channel: REMINDER_CHANNEL.SMS }, error: null },
      { data: MOCK_REMINDER, error: null },
    ]);

    const listRes = await remindersController.list({ groupId: GROUP_ID });
    expect(listRes.data).toHaveLength(1);
    expect(listRes.data[0].channel).toBe(REMINDER_CHANNEL.PUSH);

    await expect(
      remindersController.create({ groupId: GROUP_ID, debtorId: ACTOR_ID }),
    ).rejects.toBeInstanceOf(DomainConflictError);

    const created = await remindersController.create({
      groupId: GROUP_ID, debtorId: DEBTOR_ID, channel: REMINDER_CHANNEL.PUSH,
    });
    expect(created.data.reminderId).toBe(REMINDER_ID);

    const updated = await remindersController.update({
      reminderId: REMINDER_ID, channel: REMINDER_CHANNEL.SMS,
    });
    expect(updated.data.channel).toBe(REMINDER_CHANNEL.SMS);

    const dismissed = await remindersController.remove({ reminderId: REMINDER_ID });
    expect(dismissed.data.reminderId).toBe(REMINDER_ID);
    expect(calls.filter((c) => c.method === "eq" && c.args[0] === "creditor_id" && c.args[1] === ACTOR_ID)).toHaveLength(3);
  });

  it("sends batch reminders and partitions sent, rateLimited, and failed outcomes", async () => {
    const calls = mockClientWith([
      { data: [MOCK_ACTIVE_MEMBER], error: null },
      { data: [MOCK_ACTIVE_MEMBER], error: null },
    ]);
    const createBatchSpy = vi
      .spyOn(remindersService, "createBatch")
      .mockResolvedValueOnce([MOCK_REMINDER])
      .mockRejectedValueOnce(new RateLimitExceededError({ retryAfterSeconds: 60 }));

    const res = await remindersController.sendBatch({
      targets: [
        { groupId: GROUP_ID, debtorId: DEBTOR_ID, channel: REMINDER_CHANNEL.PUSH },
        { groupId: GROUP_ID, debtorId: ACTOR_ID },
      ],
    });

    expect(res.data.sent).toHaveLength(1);
    expect(res.data.sent[0].reminderId).toBe(REMINDER_ID);
    expect(res.data.rateLimited).toHaveLength(0);
    expect(res.data.failed).toHaveLength(1);
    expect(res.data.failed[0].code).toBe("DOMAIN_CONFLICT");
    expect(calls.some((c) => c.method === "in" && c.args[0] === "group_id")).toBe(true);

    const rateLimitedRes = await remindersController.sendBatch({
      targets: [
        { groupId: GROUP_ID, debtorId: DEBTOR_ID },
      ],
    });

    createBatchSpy.mockRestore();
    expect(rateLimitedRes.data.sent).toHaveLength(0);
    expect(rateLimitedRes.data.rateLimited).toHaveLength(1);
    expect(rateLimitedRes.data.failed).toHaveLength(0);
  });
});
