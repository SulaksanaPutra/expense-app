import {
  AccessDeniedError,
  DomainConflictError,
  RecordNotFoundError,
} from "@/lib/errors";
import {
  MEMBER_STATUS,
  REMINDER_CHANNEL,
  type BatchReminderFailedItem,
  type BatchReminderRateLimitedItem,
  type EligibleReminderTarget,
  type GroupMember,
  type PartitionedReminderBatch,
  type ReminderBatchTarget,
} from "@/types";

export function partitionReminderBatchTargets(
  targets: readonly ReminderBatchTarget[],
  actorId: string,
  membershipByGroupId: ReadonlyMap<string, GroupMember>,
): PartitionedReminderBatch {
  const eligibleTargets: EligibleReminderTarget[] = [];
  const failed: BatchReminderFailedItem[] = [];

  for (const target of targets) {
    const membership = membershipByGroupId.get(target.groupId);
    if (!membership) {
      const err = new RecordNotFoundError();
      failed.push({
        groupId: target.groupId,
        debtorId: target.debtorId,
        code: err.code,
        message: err.message,
      });
      continue;
    }
    if (membership.status !== MEMBER_STATUS.ACTIVE) {
      const err = new AccessDeniedError({ code: "GROUP_MEMBER_REQUIRED" });
      failed.push({
        groupId: target.groupId,
        debtorId: target.debtorId,
        code: err.code,
        message: err.message,
      });
      continue;
    }
    if (actorId === target.debtorId) {
      const err = new DomainConflictError({
        code: "SELF_REMINDER_NOT_ALLOWED",
      });
      failed.push({
        groupId: target.groupId,
        debtorId: target.debtorId,
        code: err.code,
        message: err.message,
      });
      continue;
    }
    eligibleTargets.push({
      groupId: target.groupId,
      debtorId: target.debtorId,
      channel: target.channel ?? REMINDER_CHANNEL.PUSH,
    });
  }

  return { eligibleTargets, failed };
}

export function mapRateLimitedTargets(
  targets: readonly EligibleReminderTarget[],
  message: string,
): BatchReminderRateLimitedItem[] {
  return targets.map((target) => ({
    groupId: target.groupId,
    debtorId: target.debtorId,
    message,
  }));
}

export function mapFailedTargets(
  targets: readonly EligibleReminderTarget[],
  code: string,
  message: string,
): BatchReminderFailedItem[] {
  return targets.map((target) => ({
    groupId: target.groupId,
    debtorId: target.debtorId,
    code,
    message,
  }));
}
