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
  DomainError,
  ERROR_DETAIL_CODES,
  RateLimitExceededError,
  RecordNotFoundError,
} from "@/lib/errors";
import { buildPaginationMeta } from "@/lib/pagination";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { remindersService } from "@/services/reminders.service";
import { sessionService } from "@/services/session.service";
import {
  MEMBER_STATUS,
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
  const sentAtMs = Date.parse(sentAt);
  const validSentMs = Number.isFinite(sentAtMs) ? sentAtMs : nowMs;
  const elapsedMs = Math.max(0, nowMs - validSentMs);
  const remainingMs = Math.max(0, REMINDER_COOLDOWN_MS - elapsedMs);
  const remainingHours =
    remainingMs > 0 ? Math.max(1, Math.ceil(remainingMs / MS_PER_HOUR)) : 0;

  return {
    nextAllowedAt: new Date(validSentMs + REMINDER_COOLDOWN_MS).toISOString(),
    remainingMs,
    remainingHours,
  };
}

async function loadOwnedReminder(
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

  const userId = await sessionService.getUserId();
  const sentAfterIso = new Date(Date.now() - REMINDER_COOLDOWN_MS).toISOString();

  let output: Awaited<ReturnType<typeof remindersService.list>>;
  if (request.groupId) {
    const groupId = request.groupId;
    await assertActiveGroupMember(
      async () => userId,
      (uid) => groupMembersService.getByGroupAndUser(groupId, uid),
    );
    output = await remindersService.list({
      groupId,
      creditorId: userId,
      sentAfterIso,
      page: request.page,
      pageSize: request.pageSize,
    });
  } else {
    output = await remindersService.list({
      creditorId: userId,
      sentAfterIso,
      page: request.page,
      pageSize: request.pageSize,
    });
  }

  return {
    data: ReminderCooldownResource.fromMany(
      output.logs.map((log) => ({ ...log, ...computeCooldownTiming(log.sent_at) })),
    ),
    meta: {
      pagination: buildPaginationMeta(output.totalCount, request.page, request.pageSize),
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
      channel: z.enum([REMINDER_CHANNEL.PUSH, REMINDER_CHANNEL.EMAIL, REMINDER_CHANNEL.SMS]).optional(),
      amountCents: z.number().int().positive().nullable().optional(),
    }),
    rawInput,
  );

  const creditorId = await sessionService.getUserId();
  await assertActiveGroupMember(
    async () => creditorId,
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );
  if (creditorId === request.debtorId) {
    throw new DomainConflictError({
      code: ERROR_DETAIL_CODES.SELF_REMINDER_NOT_ALLOWED,
    });
  }

  const channel = request.channel ?? REMINDER_CHANNEL.PUSH;
  const created = await remindersService.create({
    creditor_id: creditorId,
    debtor_id: request.debtorId,
    group_id: request.groupId,
    channel,
  });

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
      channel: z.enum([REMINDER_CHANNEL.PUSH, REMINDER_CHANNEL.EMAIL, REMINDER_CHANNEL.SMS]),
    }),
    rawInput,
  );

  const creditorId = await sessionService.getUserId();
  await loadOwnedReminder(request.reminderId, creditorId);
  const updated = await remindersService.update(request.reminderId, creditorId, {
    channel: request.channel,
  });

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
  const creditorId = await sessionService.getUserId();
  await loadOwnedReminder(request.reminderId, creditorId);
  const dismissed = await remindersService.remove(request.reminderId, creditorId);
  return {
    data: {
      reminderId: dismissed.id,
      dismissedAt: new Date().toISOString(),
    },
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
            channel: z.enum([REMINDER_CHANNEL.PUSH, REMINDER_CHANNEL.EMAIL, REMINDER_CHANNEL.SMS]).optional(),
            amountCents: z.number().int().positive().nullable().optional(),
          }),
        )
        .min(1),
    }),
    rawInput,
  );

  const actorId = await sessionService.getUserId();
  const uniqueGroupIds = Array.from(new Set(request.targets.map((t) => t.groupId)));
  const memberships =
    uniqueGroupIds.length > 0
      ? await groupMembersService.listByUserAndGroups(actorId, uniqueGroupIds)
      : [];
  const membershipByGroupId = new Map(memberships.map((m) => [m.group_id, m]));
  const sent: SendReminderResponse["data"][] = [];
  const rateLimited: SendBatchRemindersResponse["data"]["rateLimited"] = [];
  const { eligibleTargets, failed } = request.targets.reduce<{
    eligibleTargets: Array<{
      groupId: string;
      debtorId: string;
      channel: SendBatchRemindersResponse["data"]["sent"][number]["channel"];
    }>;
    failed: SendBatchRemindersResponse["data"]["failed"];
  }>(
    (acc, target) => {
      const membership = membershipByGroupId.get(target.groupId);
      if (!membership) {
        const err = new RecordNotFoundError();
        acc.failed.push({ groupId: target.groupId, debtorId: target.debtorId, code: err.code, message: err.message });
      } else if (membership.status !== MEMBER_STATUS.ACTIVE) {
        const err = new AccessDeniedError({
          code: ERROR_DETAIL_CODES.GROUP_MEMBER_REQUIRED,
        });
        acc.failed.push({ groupId: target.groupId, debtorId: target.debtorId, code: err.code, message: err.message });
      } else if (actorId === target.debtorId) {
        const err = new DomainConflictError({
          code: ERROR_DETAIL_CODES.SELF_REMINDER_NOT_ALLOWED,
        });
        acc.failed.push({ groupId: target.groupId, debtorId: target.debtorId, code: err.code, message: err.message });
      } else {
        acc.eligibleTargets.push({
          groupId: target.groupId,
          debtorId: target.debtorId,
          channel: target.channel ?? REMINDER_CHANNEL.PUSH,
        });
      }
      return acc;
    },
    { eligibleTargets: [], failed: [] },
  );

  if (eligibleTargets.length > 0) {
    const firstGroupId = eligibleTargets[0].groupId;
    await assertActiveGroupMember(
      async () => actorId,
      (uid) => groupMembersService.getByGroupAndUser(firstGroupId, uid),
    );
    try {
      const createdLogs = await remindersService.createBatch(
        eligibleTargets.map((target) => ({
          creditor_id: actorId,
          debtor_id: target.debtorId,
          group_id: target.groupId,
          channel: target.channel,
        })),
      );
      const cooldowns = ReminderCooldownResource.fromMany(
        createdLogs.map((created) => ({ ...created, ...computeCooldownTiming(created.sent_at) })),
      );
      sent.push(
        ...SendReminderResource.fromMany(
          createdLogs.map((created, index) => ({
            reminderId: created.id,
            channel: created.channel,
            deliveryMode:
              created.channel === REMINDER_CHANNEL.SMS
                ? REMINDER_DELIVERY_MODE.SMS
                : REMINDER_DELIVERY_MODE.PUSH,
            sentAt: created.sent_at,
            cooldown: cooldowns[index],
          })),
        ),
      );
    } catch (err) {
      if (err instanceof RateLimitExceededError) {
        rateLimited.push(
          ...eligibleTargets.map((target) => ({
            groupId: target.groupId,
            debtorId: target.debtorId,
            message: err.message,
          })),
        );
      } else if (err instanceof DomainError) {
        failed.push(
          ...eligibleTargets.map((target) => ({
            groupId: target.groupId,
            debtorId: target.debtorId,
            code: err.code,
            message: err.message,
          })),
        );
      } else {
        throw err;
      }
    }
  }

  return {
    data: SendBatchRemindersResource.from({
      sent: sent.map((item) => ({
        reminderId: item.reminderId,
        channel: item.channel,
        deliveryMode: item.deliveryMode,
        sentAt: item.cooldown.sentAt,
      })),
      rateLimited,
      failed,
    }),
  };
}

export const remindersController = { list, create, update, remove, sendBatch };
