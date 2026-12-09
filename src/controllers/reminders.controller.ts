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
  DomainConflictError,
  RateLimitExceededError,
  RecordNotFoundError,
  isDomainError,
} from "@/lib/errors";
import { buildPaginationMeta } from "@/lib/pagination";
import {
  mapFailedTargets,
  mapRateLimitedTargets,
  partitionReminderBatchTargets,
} from "@/lib/reminders";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { remindersService } from "@/services/reminders.service";
import { sessionService } from "@/services/session.service";
import { REMINDER_CHANNEL, type GroupMember } from "@/types";

const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;

function computeCooldownTiming(
  sentAt: string,
  nowMs: number = Date.now(),
): {
  nextAllowedAt: string;
  remainingMs: number;
  remainingHours: number;
} {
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
  if (request.groupId) {
    const groupId = request.groupId;
    await assertActiveGroupMember(
      () => Promise.resolve(userId),
      (uid) => groupMembersService.getByGroupAndUser(groupId, uid),
    );
  }
  const sentAfterIso = new Date(Date.now() - REMINDER_COOLDOWN_MS).toISOString();

  const output = await remindersService.list({
    groupId: request.groupId,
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

  const creditorId = await sessionService.getUserId();
  await assertActiveGroupMember(
    () => Promise.resolve(creditorId),
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );
  if (creditorId === request.debtorId) {
    throw new DomainConflictError({ code: "SELF_REMINDER_NOT_ALLOWED" });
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
      deliveryMode: created.channel === REMINDER_CHANNEL.SMS ? "sms" : "push",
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

  const creditorId = await sessionService.getUserId();
  const updated = await remindersService.update(
    request.reminderId,
    creditorId,
    {
      channel: request.channel,
    },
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
  const request = parseInput(
    z.object({
      reminderId: z.uuid(),
    }),
    rawInput,
  );

  const creditorId = await sessionService.getUserId();
  const dismissed = await remindersService.remove(
    request.reminderId,
    creditorId,
  );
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

  const actorId = await sessionService.getUserId();

  const uniqueGroupIds = Array.from(
    new Set(request.targets.map((target) => target.groupId)),
  );
  let memberships: GroupMember[] = [];
  if (uniqueGroupIds.length > 0) {
    try {
      memberships = await groupMembersService.listByUserAndGroups(
        actorId,
        uniqueGroupIds,
      );
    } catch (err) {
      if (!(err instanceof RecordNotFoundError)) {
        throw err;
      }
    }
  }

  const membershipByGroupId = new Map(
    memberships.map((membership) => [membership.group_id, membership]),
  );

  const sent: SendReminderResponse["data"][] = [];
  const rateLimited: SendBatchRemindersResponse["data"]["rateLimited"] = [];
  const { eligibleTargets, failed } = partitionReminderBatchTargets(
    request.targets,
    actorId,
    membershipByGroupId,
  );

  if (eligibleTargets.length > 0) {
    const verifiedMembership = membershipByGroupId.get(
      eligibleTargets[0].groupId,
    );
    if (verifiedMembership) {
      await assertActiveGroupMember(
        () => Promise.resolve(actorId),
        () => Promise.resolve(verifiedMembership),
      );
    }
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
        createdLogs.map((created) => ({
          ...created,
          ...computeCooldownTiming(created.sent_at),
        })),
      );
      sent.push(
        ...SendReminderResource.fromMany(
          createdLogs.map((created, index) => ({
            reminderId: created.id,
            channel: created.channel,
            deliveryMode:
              created.channel === REMINDER_CHANNEL.SMS ? "sms" : "push",
            sentAt: created.sent_at,
            cooldown: cooldowns[index],
          })),
        ),
      );
    } catch (err) {
      if (err instanceof RateLimitExceededError) {
        rateLimited.push(
          ...mapRateLimitedTargets(eligibleTargets, err.message),
        );
      } else if (isDomainError(err)) {
        failed.push(
          ...mapFailedTargets(eligibleTargets, err.code, err.message),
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

export const remindersController = {
  list,
  create,
  update,
  remove,
  sendBatch,
};
