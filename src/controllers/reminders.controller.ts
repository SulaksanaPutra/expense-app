import type { ActionResult } from "@/dto/common";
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
  request: ListRemindersRequest = {},
): Promise<ActionResult<ListRemindersResponse>> {
  const result = await listReminders(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: result.data.logs.map(mapReminderLogToCooldown),
    },
  };
}

export async function sendReminderController(
  request: SendReminderRequest,
): Promise<ActionResult<SendReminderResponse>> {
  const result = await sendReminder(request);
  if (!result.ok) {
    return result;
  }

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
      created_at: result.data.sentAt,
    },
  ]).catch(() => {});

  const resource: SendReminderResource = {
    reminderId: result.data.reminderId,
    channel: result.data.channel,
    deliveryMode: result.data.deliveryMode,
    cooldown: buildCooldownResource({
      groupId: request.groupId,
      debtorId: request.debtorId,
      creditorId,
      channel: result.data.channel,
      sentAt: result.data.sentAt,
    }),
  };

  return {
    ok: true,
    data: {
      data: resource,
    },
  };
}

export async function sendBatchRemindersController(
  request: SendBatchRemindersRequest,
): Promise<ActionResult<SendBatchRemindersResponse>> {
  const result = await sendBatchReminders(request);
  if (!result.ok) {
    return result;
  }

  const creditorId = (await getAuthenticatedUserId()) ?? "";
  const nowIso = new Date().toISOString();

  const sentResources: SendReminderResource[] = result.data.sent.map(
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

  if (result.data.sent.length > 0) {
    const notifs = request.targets
      .slice(0, result.data.sent.length)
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
    ok: true,
    data: {
      data: {
        sent: sentResources,
        rateLimited: result.data.rateLimited.map((item) => ({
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
        failed: result.data.failed,
      },
    },
  };
}
