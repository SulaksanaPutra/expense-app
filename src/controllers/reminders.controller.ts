import { z } from "zod";
import type {
  ListRemindersRequest,
  ListRemindersResponse,
  ReminderCooldownResource,
  SendBatchRemindersRequest,
  SendBatchRemindersResponse,
  SendReminderRequest,
  SendReminderResource,
  SendReminderResponse,
} from "@/dto/reminders";
import { ValidationError } from "@/lib/errors";
import { insertNotifications } from "@/services/notifications.service";
import {
  REMINDER_COOLDOWN_MS,
  computeReminderCooldownWindow,
  listReminders,
  sendBatchReminders,
  sendReminder,
} from "@/services/reminders.service";
import { getAuthenticatedUserId } from "@/services/session.service";
import type { ReminderChannel, ReminderLog } from "@/types";

const listRemindersInputSchema: z.ZodType<ListRemindersRequest> = z.object({
  groupId: z.string().uuid().optional(),
});

const singleTargetSchema: z.ZodType<SendReminderRequest> = z.object({
  groupId: z.string().uuid(),
  debtorId: z.string().uuid(),
  amountCents: z.number().int().positive().nullable().optional(),
});

const sendBatchRemindersInputSchema: z.ZodType<SendBatchRemindersRequest> =
  z.object({
    targets: z.array(singleTargetSchema).min(1),
  });

function parseOrThrow<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(
      firstIssue?.message || "Validation failed",
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

function buildCooldownResource(params: {
  groupId: string;
  debtorId: string;
  creditorId: string;
  channel: ReminderChannel;
  sentAt: string;
}): ReminderCooldownResource {
  const window = computeReminderCooldownWindow(params.sentAt);
  if (window) {
    return {
      groupId: params.groupId,
      debtorId: params.debtorId,
      creditorId: params.creditorId,
      channel: params.channel,
      sentAt: window.sentAt,
      nextAllowedAt: window.nextAllowedAt,
      remainingMs: window.remainingMs,
      remainingHours: window.remainingHours,
    };
  }

  const sentMs = Date.parse(params.sentAt);
  const nextAllowedAt = Number.isFinite(sentMs)
    ? new Date(sentMs + REMINDER_COOLDOWN_MS).toISOString()
    : new Date(Date.now() + REMINDER_COOLDOWN_MS).toISOString();

  return {
    groupId: params.groupId,
    debtorId: params.debtorId,
    creditorId: params.creditorId,
    channel: params.channel,
    sentAt: params.sentAt,
    nextAllowedAt,
    remainingMs: REMINDER_COOLDOWN_MS,
    remainingHours: 24,
  };
}

function mapReminderLogToCooldown(log: ReminderLog): ReminderCooldownResource {
  return buildCooldownResource({
    groupId: log.group_id,
    debtorId: log.debtor_id,
    creditorId: log.creditor_id,
    channel: log.channel,
    sentAt: log.sent_at,
  });
}

export async function listRemindersController(
  rawInput: unknown = {},
): Promise<ListRemindersResponse> {
  const request = parseOrThrow(listRemindersInputSchema, rawInput);
  const output = await listReminders(request);

  return {
    data: output.logs.map(mapReminderLogToCooldown),
  };
}

export async function sendReminderController(
  rawInput: unknown,
): Promise<SendReminderResponse> {
  const request = parseOrThrow(singleTargetSchema, rawInput);
  const output = await sendReminder(request);

  const creditorId = (await getAuthenticatedUserId()) ?? "";
  await insertNotifications([
    {
      id: crypto.randomUUID(),
      user_id: request.debtorId,
      group_id: request.groupId,
      actor_id: creditorId || null,
      expense_id: null,
      revision_id: null,
      type: "REMINDER_NUDGE",
      title: "Settlement reminder",
      description: "You received a settlement reminder for an open balance.",
      delta_cents: request.amountCents ?? null,
      currency: null,
      href: `/expenses?group=${encodeURIComponent(request.groupId)}`,
      is_read: false,
      created_at: output.sentAt,
    },
  ]).catch(() => {});

  const resource: SendReminderResource = {
    reminderId: output.reminderId,
    channel: output.channel,
    deliveryMode: output.deliveryMode,
    cooldown: buildCooldownResource({
      groupId: request.groupId,
      debtorId: request.debtorId,
      creditorId,
      channel: output.channel,
      sentAt: output.sentAt,
    }),
  };

  return {
    data: resource,
  };
}

export async function sendBatchRemindersController(
  rawInput: unknown,
): Promise<SendBatchRemindersResponse> {
  const request = parseOrThrow(sendBatchRemindersInputSchema, rawInput);
  const output = await sendBatchReminders(request);

  const creditorId = (await getAuthenticatedUserId()) ?? "";
  const nowIso = new Date().toISOString();

  const sentResources: SendReminderResource[] = output.sent.map(
    (item, idx) => {
      const target = request.targets[idx];
      return {
        reminderId: item.reminderId,
        channel: item.channel,
        deliveryMode: item.deliveryMode,
        cooldown: buildCooldownResource({
          groupId: target?.groupId ?? "",
          debtorId: target?.debtorId ?? "",
          creditorId,
          channel: item.channel,
          sentAt: item.sentAt,
        }),
      };
    },
  );

  if (output.sent.length > 0) {
    const notifs = request.targets
      .slice(0, output.sent.length)
      .map((target) => ({
        id: crypto.randomUUID(),
        user_id: target.debtorId,
        group_id: target.groupId,
        actor_id: creditorId || null,
        expense_id: null,
        revision_id: null,
        type: "REMINDER_NUDGE" as const,
        title: "Settlement reminder",
        description: "You received a settlement reminder for an open balance.",
        delta_cents: target.amountCents ?? null,
        currency: null,
        href: `/expenses?group=${encodeURIComponent(target.groupId)}`,
        is_read: false,
        created_at: nowIso,
      }));
    await insertNotifications(notifs).catch(() => {});
  }

  return {
    data: {
      sent: sentResources,
      rateLimited: output.rateLimited.map((item) => ({
        groupId: item.groupId,
        debtorId: item.debtorId,
        message: item.message,
        cooldown: buildCooldownResource({
          groupId: item.groupId,
          debtorId: item.debtorId,
          creditorId,
          channel: "PUSH",
          sentAt: nowIso,
        }),
      })),
      failed: output.failed,
    },
  };
}
