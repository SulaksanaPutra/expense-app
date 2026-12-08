import { createTransformer } from "@/lib/transform";
import type { ReminderChannel, ReminderLog } from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";

export interface ListRemindersRequest {
  groupId?: Uuid;
}

export interface SendReminderRequest {
  groupId: Uuid;
  debtorId: Uuid;
  amountCents?: number | null;
}

export interface SendBatchRemindersRequest {
  targets: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    amountCents?: number | null;
  }>;
}

export interface ListRemindersOutput {
  logs: ReminderLog[];
}

export interface SendReminderOutput {
  reminderId: Uuid;
  channel: ReminderChannel;
  deliveryMode: "sms" | "sandbox_sms" | "push";
  sentAt: IsoDateString;
}

export interface SendBatchRemindersOutput {
  sent: SendReminderOutput[];
  rateLimited: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    message: string;
  }>;
  failed: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    status: number;
    code: string;
    message: string;
  }>;
}

export interface ReminderCooldownResource {
  groupId: Uuid;
  debtorId: Uuid;
  creditorId: Uuid;
  channel: ReminderChannel;
  sentAt: IsoDateString;
  nextAllowedAt: IsoDateString;
  remainingMs: number;
  remainingHours: number;
}

export type ReminderCooldownSource = ReminderLog & {
  nextAllowedAt: IsoDateString;
  remainingMs: number;
  remainingHours: number;
};

export const ReminderCooldownResource = createTransformer<
  ReminderCooldownSource,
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
  reminderId: Uuid;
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

export interface SendBatchRemindersResource {
  sent: SendReminderResource[];
  rateLimited: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    message: string;
    cooldown: ReminderCooldownResource;
  }>;
  failed: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    status: number;
    code: string;
    message: string;
  }>;
}

export const SendBatchRemindersResource = createTransformer<
  SendBatchRemindersResource,
  SendBatchRemindersResource
>("SendBatchRemindersResource", {
  sent: "sent",
  rateLimited: "rateLimited",
  failed: "failed",
});

export type ListRemindersResponse = ApiResponse<ReminderCooldownResource[]>;

export type SendReminderResponse = ApiResponse<SendReminderResource>;

export type SendBatchRemindersResponse =
  ApiResponse<SendBatchRemindersResource>;
