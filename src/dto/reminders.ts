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

export interface SendReminderResource {
  reminderId: Uuid;
  channel: ReminderChannel;
  deliveryMode: "sms" | "sandbox_sms" | "push";
  cooldown: ReminderCooldownResource;
}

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

export type ListRemindersResponse = ApiResponse<ReminderCooldownResource[]>;

export type SendReminderResponse = ApiResponse<SendReminderResource>;

export type SendBatchRemindersResponse =
  ApiResponse<SendBatchRemindersResource>;
