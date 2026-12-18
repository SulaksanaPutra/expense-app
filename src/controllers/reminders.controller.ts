import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import {
  ReminderCooldownResource,
  SendBatchRemindersResource,
  SendReminderResource,
  type ListRemindersResponse,
  type SendBatchRemindersResponse,
  type SendReminderResponse,
} from "@/dto/reminders";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import {
  AccessDeniedError,
  DomainConflictError,
  ERROR_DETAIL_CODES,
  RateLimitExceededError,
  RecordNotFoundError,
} from "@/lib/errors";
import { buildPaginationMeta } from "@/lib/api/pagination";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { remindersService } from "@/services/reminders.service";
import { transactionsService } from "@/services/transactions.service";
import { authSession } from "@/lib/auth/session";
import {
  REMINDER_BATCH_FAILURE_REASON,
  REMINDER_CHANNEL,
  REMINDER_DELIVERY_MODE,
  type ReminderLog,
} from "@/types";

const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;

function computeCooldownTiming(
  sentAt: string,
  nowMs: number = Date.now(),
): { nextAllowedAt: string; remainingMs: number; remainingHours: number } {
  const sentAtMs = new Date(sentAt).getTime();
  const validSentMs = Number.isFinite(sentAtMs) ? sentAtMs : nowMs;
  const remainingMs = Math.max(
    0,
    REMINDER_COOLDOWN_MS - Math.max(0, nowMs - validSentMs),
  );
  return {
    nextAllowedAt: new Date(validSentMs + REMINDER_COOLDOWN_MS).toISOString(),
    remainingMs,
    remainingHours:
      remainingMs > 0 ? Math.max(1, Math.ceil(remainingMs / MS_PER_HOUR)) : 0,
  };
}

async function getOwnedReminder(
  reminderId: string,
  creditorId: string,
): Promise<ReminderLog> {
  const existing = await remindersService.getById(reminderId);
  await assertActiveGroupMember(
    async () => creditorId,
    (uid) => groupMembersService.getByGroupAndUser(existing.group_id, uid),
  );
  return existing;
}

async function list(rawInput: unknown = {}): Promise<ListRemindersResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );
  const userId = await authSession.getUserId();
  const sentAfterIso = new Date(
    Date.now() - REMINDER_COOLDOWN_MS,
  ).toISOString();
  if (request.groupId) {
    const groupId = request.groupId;
    await assertActiveGroupMember(
      async () => userId,
      (uid) => groupMembersService.getByGroupAndUser(groupId, uid),
    );
  }
  const output = await remindersService.list({
    ...(request.groupId ? { groupId: request.groupId } : {}),
    creditorId: userId,
    sentAfterIso,
    page: request.page,
    pageSize: request.pageSize,
  });
  return {
    data: ReminderCooldownResource.fromMany(
      output.logs.map((log) => ({
        ...log,
        ...computeCooldownTiming(log.sent_at),
      })),
    ),
    meta: {
      pagination: buildPaginationMeta(
        output.totalCount,
        request.page,
        request.pageSize,
      ),
      ...(request.groupId ? { groupId: request.groupId } : {}),
      totalCount: output.totalCount,
    },
  };
}

async function create(rawInput: unknown): Promise<SendReminderResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      debtorId: z.uuid(),
      channel: z
        .enum([
          REMINDER_CHANNEL.PUSH,
          REMINDER_CHANNEL.EMAIL,
          REMINDER_CHANNEL.SMS,
        ])
        .optional(),
      amountCents: z.number().int().positive().nullable().optional(),
    }),
    rawInput,
  );
  const creditorId = await authSession.getUserId();
  await assertActiveGroupMember(
    async () => creditorId,
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );
  if (creditorId === request.debtorId) {
    throw new DomainConflictError({
      code: ERROR_DETAIL_CODES.SELF_REMINDER_NOT_ALLOWED,
    });
  }
  const sentAfterIso = new Date(
    Date.now() - REMINDER_COOLDOWN_MS,
  ).toISOString();
  const result = await transactionsService.createReminderAtomic({
    groupId: request.groupId,
    creditorId,
    debtorId: request.debtorId,
    channel: request.channel ?? REMINDER_CHANNEL.PUSH,
    sentAfterIso,
  });
  if (result.rateLimited) {
    const timing = computeCooldownTiming(
      result.cooldownSentAt ?? new Date().toISOString(),
    );
    throw new RateLimitExceededError({
      retryAfterSeconds: Math.max(1, Math.ceil(timing.remainingMs / 1000)),
      nextAllowedAt: timing.nextAllowedAt,
    });
  }
  const created = result.reminder;
  if (!created) {
    throw new DomainConflictError();
  }
  return {
    data: SendReminderResource.from({
      reminderId: created.id,
      channel: created.channel,
      deliveryMode:
        created.channel === REMINDER_CHANNEL.SMS
          ? REMINDER_DELIVERY_MODE.SMS
          : REMINDER_DELIVERY_MODE.PUSH,
      sentAt: created.sent_at,
      cooldown: ReminderCooldownResource.from({
        ...created,
        ...computeCooldownTiming(created.sent_at),
      }),
    }),
  };
}

async function update(
  rawInput: unknown,
): Promise<ApiResponse<ReminderCooldownResource>> {
  const request = parseInput(
    z.object({
      reminderId: z.uuid(),
      channel: z.enum([
        REMINDER_CHANNEL.PUSH,
        REMINDER_CHANNEL.EMAIL,
        REMINDER_CHANNEL.SMS,
      ]),
    }),
    rawInput,
  );
  const creditorId = await authSession.getUserId();
  await getOwnedReminder(request.reminderId, creditorId);
  const updated = await remindersService.update(
    request.reminderId,
    creditorId,
    { channel: request.channel },
  );
  return {
    data: ReminderCooldownResource.from({
      ...updated,
      ...computeCooldownTiming(updated.sent_at),
    }),
  };
}

async function remove(
  rawInput: unknown,
): Promise<ApiResponse<{ reminderId: string; dismissedAt: string }>> {
  const request = parseInput(z.object({ reminderId: z.uuid() }), rawInput);
  const creditorId = await authSession.getUserId();
  await getOwnedReminder(request.reminderId, creditorId);
  const dismissed = await remindersService.remove(
    request.reminderId,
    creditorId,
  );
  return {
    data: { reminderId: dismissed.id, dismissedAt: new Date().toISOString() },
  };
}

async function sendBatch(
  rawInput: unknown,
): Promise<SendBatchRemindersResponse> {
  const request = parseInput(
    z.object({
      targets: z
        .array(
          z.object({
            groupId: z.uuid(),
            debtorId: z.uuid(),
            channel: z
              .enum([
                REMINDER_CHANNEL.PUSH,
                REMINDER_CHANNEL.EMAIL,
                REMINDER_CHANNEL.SMS,
              ])
              .optional(),
            amountCents: z.number().int().positive().nullable().optional(),
          }),
        )
        .min(1),
    }),
    rawInput,
  );
  const actorId = await authSession.getUserId();
  const sentAfterIso = new Date(
    Date.now() - REMINDER_COOLDOWN_MS,
  ).toISOString();
  const batchResult = await transactionsService.createRemindersBatchAtomic({
    creditorId: actorId,
    sentAfterIso,
    targets: request.targets.map((target) => ({
      groupId: target.groupId,
      debtorId: target.debtorId,
      channel: target.channel ?? REMINDER_CHANNEL.PUSH,
    })),
  });

  const rateLimitError = new RateLimitExceededError();
  const rateLimited: SendBatchRemindersResponse["data"]["rateLimited"] =
    batchResult.rateLimited.map((item) => ({
      groupId: item.groupId,
      debtorId: item.debtorId,
      message: rateLimitError.message,
    }));

  const failed: SendBatchRemindersResponse["data"]["failed"] =
    batchResult.failed.map((item) => {
      const err =
        item.reason === REMINDER_BATCH_FAILURE_REASON.RECORD_NOT_FOUND
          ? new RecordNotFoundError()
          : item.reason === REMINDER_BATCH_FAILURE_REASON.GROUP_MEMBER_REQUIRED
            ? new AccessDeniedError({
                code: ERROR_DETAIL_CODES.GROUP_MEMBER_REQUIRED,
              })
            : item.reason ===
                REMINDER_BATCH_FAILURE_REASON.SELF_REMINDER_NOT_ALLOWED
              ? new DomainConflictError({
                  code: ERROR_DETAIL_CODES.SELF_REMINDER_NOT_ALLOWED,
                })
              : new DomainConflictError();
      return {
        groupId: item.groupId,
        debtorId: item.debtorId,
        code: err.code,
        message: err.message,
      };
    });

  return {
    data: SendBatchRemindersResource.from({
      sent: batchResult.sent.map((item) => ({
        reminderId: item.id,
        channel: item.channel,
        deliveryMode:
          item.channel === REMINDER_CHANNEL.SMS
            ? REMINDER_DELIVERY_MODE.SMS
            : REMINDER_DELIVERY_MODE.PUSH,
        sentAt: item.sent_at,
      })),
      rateLimited,
      failed,
    }),
  };
}

export const remindersController = { list, create, update, remove, sendBatch };
