import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DOMAIN_ERROR_CODES,
  DomainConflictError,
  ERROR_DETAIL_CODES,
  RateLimitExceededError,
  RecordNotFoundError,
  ValidationError,
} from "@/lib/errors";
import {
  MEMBER_ROLE,
  MEMBER_STATUS,
  REMINDER_BATCH_FAILURE_REASON,
  REMINDER_CHANNEL,
  REMINDER_DELIVERY_MODE,
  type GroupMember,
  type ReminderLog,
} from "@/types";

const {
  getUserIdMock,
  getByGroupAndUserMock,
  remindersListMock,
  remindersGetByIdMock,
  remindersUpdateMock,
  remindersRemoveMock,
  createReminderAtomicMock,
  createRemindersBatchAtomicMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  remindersListMock: vi.fn(),
  remindersGetByIdMock: vi.fn(),
  remindersUpdateMock: vi.fn(),
  remindersRemoveMock: vi.fn(),
  createReminderAtomicMock: vi.fn(),
  createRemindersBatchAtomicMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: { getByGroupAndUser: getByGroupAndUserMock },
}));

vi.mock("@/services/reminders.service", () => ({
  remindersService: {
    list: remindersListMock,
    getById: remindersGetByIdMock,
    update: remindersUpdateMock,
    remove: remindersRemoveMock,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    createReminderAtomic: createReminderAtomicMock,
    createRemindersBatchAtomic: createRemindersBatchAtomicMock,
  },
}));

import { remindersController } from "@/controllers/reminders.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const DEBTOR_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const REMINDER_ID = "44444444-4444-4444-8444-444444444444";
const NOW_ISO = "2026-12-10T12:00:00.000Z";
const SENT_AFTER_ISO = "2026-12-09T12:00:00.000Z";

const ACTIVE_MEMBER: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: NOW_ISO,
};

function makeLog(overrides: Partial<ReminderLog> = {}): ReminderLog {
  return {
    id: REMINDER_ID,
    group_id: GROUP_ID,
    creditor_id: USER_ID,
    debtor_id: DEBTOR_ID,
    channel: REMINDER_CHANNEL.PUSH,
    sent_at: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

describe("remindersController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW_ISO));
    getUserIdMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue(ACTIVE_MEMBER);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fresh module import evaluates 24h cooldown and 1h ms constants accurately", async () => {
    vi.resetModules();
    const { remindersController: freshController } = await import(
      "@/controllers/reminders.controller"
    );
    remindersListMock.mockResolvedValueOnce({
      logs: [makeLog({ id: "r-fresh", sent_at: "2026-12-10T10:00:00.000Z" })],
      totalCount: 1,
    });

    const res = await freshController.list();
    expect(remindersListMock).toHaveBeenCalledWith({
      creditorId: USER_ID,
      sentAfterIso: SENT_AFTER_ISO,
      page: undefined,
      pageSize: undefined,
    });
    expect(res.data[0]?.remainingHours).toBe(22);
    expect(res.data[0]?.nextAllowedAt).toBe("2026-12-11T10:00:00.000Z");
  });

  it("list() computes cooldown timing across active, near-zero, expired, future, and invalid sent_at values", async () => {
    remindersListMock.mockResolvedValueOnce({
      logs: [
        makeLog({ id: "r1", sent_at: "2026-12-10T10:00:00.000Z" }),
        makeLog({ id: "r2", sent_at: "2026-12-09T12:00:30.000Z" }),
        makeLog({ id: "r3", sent_at: "2026-12-09T11:00:00.000Z" }),
        makeLog({ id: "r4", sent_at: "2026-12-10T13:00:00.000Z" }),
        makeLog({ id: "r5", sent_at: "not-a-valid-date" }),
      ],
      totalCount: 5,
    });

    const res = await remindersController.list();
    expect(getByGroupAndUserMock).not.toHaveBeenCalled();
    expect(remindersListMock).toHaveBeenCalledWith({
      creditorId: USER_ID,
      sentAfterIso: SENT_AFTER_ISO,
      page: undefined,
      pageSize: undefined,
    });
    expect(res.meta).not.toHaveProperty("groupId");
    expect(res.data.map((r) => r.remainingHours)).toEqual([22, 1, 0, 24, 24]);
    expect(res.data[0]?.nextAllowedAt).toBe("2026-12-11T10:00:00.000Z");
    expect(res.data[4]?.nextAllowedAt).toBe("2026-12-11T12:00:00.000Z");
  });

  it("list() checks group membership and includes groupId in service call and meta when provided", async () => {
    remindersListMock.mockResolvedValueOnce({ logs: [], totalCount: 0 });
    const res = await remindersController.list({
      groupId: GROUP_ID,
      page: "2",
      pageSize: "5",
    });
    expect(getByGroupAndUserMock).toHaveBeenCalledWith(GROUP_ID, USER_ID);
    expect(remindersListMock).toHaveBeenCalledWith({
      groupId: GROUP_ID,
      creditorId: USER_ID,
      sentAfterIso: SENT_AFTER_ISO,
      page: 2,
      pageSize: 5,
    });
    expect(res.meta?.groupId).toBe(GROUP_ID);

    getByGroupAndUserMock.mockResolvedValueOnce(null);
    await expect(
      remindersController.list({ groupId: GROUP_ID }),
    ).rejects.toThrow(AccessDeniedError);
  });

  it("create() rejects self-reminders, non-members, missing reminder result, and rate limits with accurate retryAfterSeconds", async () => {
    await expect(
      remindersController.create({ groupId: GROUP_ID, debtorId: USER_ID }),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.SELF_REMINDER_NOT_ALLOWED },
    });

    createReminderAtomicMock.mockResolvedValueOnce({
      rateLimited: true,
      cooldownSentAt: "2026-12-10T10:00:00.000Z",
      reminder: null,
    });
    await expect(
      remindersController.create({ groupId: GROUP_ID, debtorId: DEBTOR_ID }),
    ).rejects.toMatchObject({
      code: DOMAIN_ERROR_CODES.RATE_LIMIT_EXCEEDED,
      details: {
        retryAfterSeconds: 22 * 3600,
        nextAllowedAt: "2026-12-11T10:00:00.000Z",
      },
    });
    expect(createReminderAtomicMock).toHaveBeenCalledWith({
      groupId: GROUP_ID,
      creditorId: USER_ID,
      debtorId: DEBTOR_ID,
      channel: REMINDER_CHANNEL.PUSH,
      sentAfterIso: SENT_AFTER_ISO,
    });

    createReminderAtomicMock.mockResolvedValueOnce({
      rateLimited: true,
      cooldownSentAt: "2026-12-09T11:00:00.000Z",
      reminder: null,
    });
    await expect(
      remindersController.create({ groupId: GROUP_ID, debtorId: DEBTOR_ID }),
    ).rejects.toMatchObject({
      details: { retryAfterSeconds: 1 },
    });

    createReminderAtomicMock.mockResolvedValueOnce({
      rateLimited: true,
      cooldownSentAt: undefined,
      reminder: null,
    });
    await expect(
      remindersController.create({ groupId: GROUP_ID, debtorId: DEBTOR_ID }),
    ).rejects.toMatchObject({
      details: { retryAfterSeconds: 24 * 3600 },
    });

    createReminderAtomicMock.mockResolvedValueOnce({
      rateLimited: false,
      reminder: null,
    });
    await expect(
      remindersController.create({ groupId: GROUP_ID, debtorId: DEBTOR_ID }),
    ).rejects.toThrow(DomainConflictError);
  });

  it("create() maps SMS and non-SMS deliveryMode accurately", async () => {
    createReminderAtomicMock.mockResolvedValueOnce({
      rateLimited: false,
      reminder: makeLog({ channel: REMINDER_CHANNEL.SMS }),
    });
    const smsRes = await remindersController.create({
      groupId: GROUP_ID,
      debtorId: DEBTOR_ID,
      channel: REMINDER_CHANNEL.SMS,
      amountCents: 2500,
    });
    expect(smsRes.data.deliveryMode).toBe(REMINDER_DELIVERY_MODE.SMS);
    expect(smsRes.data.reminderId).toBe(REMINDER_ID);

    createReminderAtomicMock.mockResolvedValueOnce({
      rateLimited: false,
      reminder: makeLog({ channel: REMINDER_CHANNEL.EMAIL }),
    });
    const emailRes = await remindersController.create({
      groupId: GROUP_ID,
      debtorId: DEBTOR_ID,
      channel: REMINDER_CHANNEL.EMAIL,
    });
    expect(emailRes.data.deliveryMode).toBe(REMINDER_DELIVERY_MODE.PUSH);
  });

  it("update() and remove() verify ownership and return updated/dismissed payloads", async () => {
    remindersGetByIdMock.mockResolvedValue(makeLog());
    remindersUpdateMock.mockResolvedValueOnce(
      makeLog({ channel: REMINDER_CHANNEL.EMAIL }),
    );

    const updated = await remindersController.update({
      reminderId: REMINDER_ID,
      channel: REMINDER_CHANNEL.EMAIL,
    });
    expect(remindersGetByIdMock).toHaveBeenCalledWith(REMINDER_ID);
    expect(getByGroupAndUserMock).toHaveBeenCalledWith(GROUP_ID, USER_ID);
    expect(remindersUpdateMock).toHaveBeenCalledWith(REMINDER_ID, USER_ID, {
      channel: REMINDER_CHANNEL.EMAIL,
    });
    expect(updated.data.channel).toBe(REMINDER_CHANNEL.EMAIL);
    expect(updated.data.remainingHours).toBe(22);

    remindersRemoveMock.mockResolvedValueOnce(makeLog());
    const removed = await remindersController.remove({
      reminderId: REMINDER_ID,
    });
    expect(remindersRemoveMock).toHaveBeenCalledWith(REMINDER_ID, USER_ID);
    expect(removed.data).toEqual({
      reminderId: REMINDER_ID,
      dismissedAt: NOW_ISO,
    });

    getByGroupAndUserMock.mockResolvedValueOnce(null);
    await expect(
      remindersController.remove({ reminderId: REMINDER_ID }),
    ).rejects.toThrow(AccessDeniedError);
  });

  it("sendBatch() maps sent, rateLimited, and all failed reason variants and rejects empty targets", async () => {
    await expect(
      remindersController.sendBatch({ targets: [] }),
    ).rejects.toThrow(ValidationError);

    createRemindersBatchAtomicMock.mockResolvedValueOnce({
      sent: [
        makeLog({ id: "s1", channel: REMINDER_CHANNEL.SMS }),
        makeLog({ id: "s2", channel: REMINDER_CHANNEL.PUSH }),
      ],
      rateLimited: [{ groupId: GROUP_ID, debtorId: DEBTOR_ID }],
      failed: [
        {
          groupId: GROUP_ID,
          debtorId: "55555555-5555-4555-8555-555555555555",
          reason: REMINDER_BATCH_FAILURE_REASON.RECORD_NOT_FOUND,
        },
        {
          groupId: GROUP_ID,
          debtorId: "66666666-6666-4666-8666-666666666666",
          reason: REMINDER_BATCH_FAILURE_REASON.GROUP_MEMBER_REQUIRED,
        },
        {
          groupId: GROUP_ID,
          debtorId: USER_ID,
          reason: REMINDER_BATCH_FAILURE_REASON.SELF_REMINDER_NOT_ALLOWED,
        },
        {
          groupId: GROUP_ID,
          debtorId: "77777777-7777-4777-8777-777777777777",
          reason: REMINDER_BATCH_FAILURE_REASON.DOMAIN_CONFLICT,
        },
      ],
    });

    const res = await remindersController.sendBatch({
      targets: [
        { groupId: GROUP_ID, debtorId: DEBTOR_ID },
        {
          groupId: GROUP_ID,
          debtorId: DEBTOR_ID,
          channel: REMINDER_CHANNEL.SMS,
        },
      ],
    });

    expect(createRemindersBatchAtomicMock).toHaveBeenCalledWith({
      creditorId: USER_ID,
      sentAfterIso: SENT_AFTER_ISO,
      targets: [
        {
          groupId: GROUP_ID,
          debtorId: DEBTOR_ID,
          channel: REMINDER_CHANNEL.PUSH,
        },
        {
          groupId: GROUP_ID,
          debtorId: DEBTOR_ID,
          channel: REMINDER_CHANNEL.SMS,
        },
      ],
    });

    expect(res.data.sent.map((s) => s.deliveryMode)).toEqual([
      REMINDER_DELIVERY_MODE.SMS,
      REMINDER_DELIVERY_MODE.PUSH,
    ]);
    expect(res.data.rateLimited).toEqual([
      {
        groupId: GROUP_ID,
        debtorId: DEBTOR_ID,
        message: new RateLimitExceededError().message,
      },
    ]);
    expect(res.data.failed.map((f) => f.code)).toEqual([
      DOMAIN_ERROR_CODES.RECORD_NOT_FOUND,
      DOMAIN_ERROR_CODES.ACCESS_DENIED,
      DOMAIN_ERROR_CODES.DOMAIN_CONFLICT,
      DOMAIN_ERROR_CODES.DOMAIN_CONFLICT,
    ]);
    expect(res.data.failed.map((f) => f.message)).toEqual([
      new RecordNotFoundError().message,
      new AccessDeniedError({ code: ERROR_DETAIL_CODES.GROUP_MEMBER_REQUIRED })
        .message,
      new DomainConflictError({
        code: ERROR_DETAIL_CODES.SELF_REMINDER_NOT_ALLOWED,
      }).message,
      new DomainConflictError().message,
    ]);
  });
});
