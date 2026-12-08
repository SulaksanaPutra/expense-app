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
import {
  DomainConflictError,
  RateLimitExceededError,
  RecordNotFoundError,
  isDomainError,
} from "@/lib/errors";
import { buildPaginationMeta } from "@/lib/pagination";
import { parseInput } from "@/lib/validation";
import { remindersService } from "@/services/reminders.service";
import { sessionService } from "@/services/session.service";
import { REMINDER_CHANNEL, type ReminderChannel } from "@/types";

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

function resolveDeliveryMode(
  channel: ReminderChannel,
): "sms" | "sandbox_sms" | "push" {
  return channel === REMINDER_CHANNEL.SMS ? "sms" : "push";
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
  try {
    output = await remindersService.list({
      groupId: request.groupId,
      creditorId: userId,
      sentAfterIso,
      page: request.page,
      pageSize: request.pageSize,
    });
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          pagination: buildPaginationMeta(0, request.page, request.pageSize),
          ...(request.groupId ? { groupId: request.groupId } : {}),
          totalCount: 0,
        },
      };
    }
    throw err;
  }

  return {
    data: output.logs.map((log) =>
      ReminderCooldownResource.from({
        ...log,
        ...computeCooldownTiming(log.sent_at),
      }),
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
      deliveryMode: resolveDeliveryMode(created.channel),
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

async function dismiss(
  rawInput: unknown,
): Promise<ApiResponse<{ reminderId: string; dismissedAt: string }>> {
  const request = parseInput(
    z.object({
      reminderId: z.uuid(),
    }),
    rawInput,
  );

  const creditorId = await sessionService.getUserId();
  const dismissed = await remindersService.dismiss(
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

  const outcomes = await Promise.all(
    request.targets.map(async (target) => {
      try {
        const response = await create(target);
        return { kind: "sent" as const, data: response.data };
      } catch (err) {
        if (err instanceof RateLimitExceededError) {
          return {
            kind: "rateLimited" as const,
            item: {
              groupId: target.groupId,
              debtorId: target.debtorId,
              message: err.message,
            },
          };
        }
        if (isDomainError(err)) {
          return {
            kind: "failed" as const,
            item: {
              groupId: target.groupId,
              debtorId: target.debtorId,
              code: err.code,
              message: err.message,
            },
          };
        }
        throw err;
      }
    }),
  );

  const { sent, rateLimited, failed } = outcomes.reduce<{
    sent: SendReminderResponse["data"][];
    rateLimited: SendBatchRemindersResponse["data"]["rateLimited"];
    failed: SendBatchRemindersResponse["data"]["failed"];
  }>(
    (acc, outcome) => {
      if (outcome.kind === "sent") {
        acc.sent.push(outcome.data);
      } else if (outcome.kind === "rateLimited") {
        acc.rateLimited.push(outcome.item);
      } else {
        acc.failed.push(outcome.item);
      }
      return acc;
    },
    { sent: [], rateLimited: [], failed: [] },
  );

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
  dismiss,
  delete: dismiss,
  sendBatch,
};
