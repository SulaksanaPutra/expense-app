import { createTransformer } from "@/lib/transform";
import type { ReminderChannel, ReminderLog } from "@/types";
import type {
  ApiResponse,
  IsoDateString,
  PaginationMeta,
  Uuid,
} from "./common";

interface SendReminderOutput {
  reminderId: Uuid;
  channel: ReminderChannel;
  deliveryMode: "sms" | "sandbox_sms" | "push";
  sentAt: IsoDateString;
}

interface SendBatchRemindersOutput {
  sent: SendReminderOutput[];
  rateLimited: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    message: string;
  }>;
  failed: Array<{
    groupId: Uuid;
    debtorId: Uuid;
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

type ReminderCooldownSource = ReminderLog & {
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
  sent: SendReminderOutput[];
  rateLimited: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    message: string;
  }>;
  failed: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    code: string;
    message: string;
  }>;
}

export const SendBatchRemindersResource = createTransformer<
  SendBatchRemindersOutput,
  SendBatchRemindersResource
>("SendBatchRemindersResource", {
  sent: "sent",
  rateLimited: "rateLimited",
  failed: "failed",
});

export type ListRemindersResponse = ApiResponse<
  ReminderCooldownResource[],
  { pagination?: PaginationMeta; groupId?: Uuid; totalCount?: number }
>;

export type SendReminderResponse = ApiResponse<SendReminderResource>;

export type SendBatchRemindersResponse =
  ApiResponse<SendBatchRemindersResource>;
