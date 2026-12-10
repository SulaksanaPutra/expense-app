import { createTransformer } from "@/lib/transform";
import type { ReminderChannel, ReminderLog } from "@/types";
import type { ApiResponse, PaginationResponse } from "./common";

interface SendReminderOutput {
  reminderId: string;
  channel: ReminderChannel;
  deliveryMode: "sms" | "sandbox_sms" | "push";
  sentAt: string;
}

interface SendBatchRemindersOutput {
  sent: SendReminderOutput[];
  rateLimited: Array<{
    groupId: string;
    debtorId: string;
    message: string;
  }>;
  failed: Array<{
    groupId: string;
    debtorId: string;
    code: string;
    message: string;
  }>;
}

export interface ReminderCooldownResource {
  groupId: string;
  debtorId: string;
  creditorId: string;
  channel: ReminderChannel;
  sentAt: string;
  nextAllowedAt: string;
  remainingMs: number;
  remainingHours: number;
}

export const ReminderCooldownResource = createTransformer<
  ReminderLog & {
    nextAllowedAt: string;
    remainingMs: number;
    remainingHours: number;
  },
  ReminderCooldownResource
>("ReminderCooldownResource", {
  groupId: "group_id",
  debtorId: "debtor_id",
  creditorId: "creditor_id",
  channel: "channel",
  sentAt: "sent_at",
  nextAllowedAt: "nextAllowedAt",
  remainingMs: "remainingMs",
  remainingHours: "remainingHours",
});

export interface SendReminderResource {
  reminderId: string;
  channel: ReminderChannel;
  deliveryMode: "sms" | "sandbox_sms" | "push";
  cooldown: ReminderCooldownResource;
}

export const SendReminderResource = createTransformer<
  SendReminderOutput & { cooldown: ReminderCooldownResource },
  SendReminderResource
>("SendReminderResource", {
  reminderId: "reminderId",
  channel: "channel",
  deliveryMode: "deliveryMode",
  cooldown: "cooldown",
});

export interface SendBatchReminderItemResource {
  reminderId: string;
  channel: ReminderChannel;
  deliveryMode: "sms" | "sandbox_sms" | "push";
  sentAt: string;
}

const SendBatchReminderItemResource = createTransformer<
  SendReminderOutput,
  SendBatchReminderItemResource
>("SendBatchReminderItemResource", {
  reminderId: "reminderId",
  channel: "channel",
  deliveryMode: "deliveryMode",
  sentAt: "sentAt",
});

export interface SendBatchRemindersResource {
  sent: SendBatchReminderItemResource[];
  rateLimited: Array<{
    groupId: string;
    debtorId: string;
    message: string;
  }>;
  failed: Array<{
    groupId: string;
    debtorId: string;
    code: string;
    message: string;
  }>;
}

export const SendBatchRemindersResource = createTransformer<
  SendBatchRemindersOutput,
  SendBatchRemindersResource
>("SendBatchRemindersResource", {
  sent: (src) => SendBatchReminderItemResource.fromMany(src.sent),
  rateLimited: "rateLimited",
  failed: "failed",
});

export type ListRemindersResponse = ApiResponse<
  ReminderCooldownResource[],
  { pagination?: PaginationResponse; groupId?: string; totalCount?: number }
>;

export type SendReminderResponse = ApiResponse<SendReminderResource>;

export type SendBatchRemindersResponse =
  ApiResponse<SendBatchRemindersResource>;
