import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  ExpenseReportResource,
  type ListExpenseReportsOutput,
  type ListExpenseReportsResponse,
} from "@/dto/expense-reports";
import {
  ReportOutboxRunResource,
  type RunReportOutboxCronResponse,
} from "@/dto/report-outbox";
import { UserResource } from "@/dto/users";
import {
  AccessDeniedError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { expenseReportsService } from "@/services/expense-reports.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { reportOutboxService } from "@/services/report-outbox.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  MEMBER_STATUS,
  REPORT_OUTBOX_EVENT_TYPE,
  SPLIT_METHOD,
  type ExpenseReportInsert,
  type Group,
  type Json,
  type ReportOutboxEvent,
  type SplitMethod,
  type User,
} from "@/types";

function safeCompareSecret(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

function buildFallbackUserResource(userId: string): UserResource {
  return { id: userId, fullName: "Unknown User", email: "", avatarUrl: null };
}

async function hydrateUsersMap(userIds: string[]): Promise<Map<string, UserResource>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return new Map<string, UserResource>();

  let users: User[];
  try {
    users = await usersService.listByIds(uniqueIds);
  } catch (err) {
    if (err instanceof RecordNotFoundError) users = [];
    else throw err;
  }
  return new Map<string, UserResource>(users.map((user) => [user.id, UserResource.from(user)]));
}

async function hydrateGroupsMap(groupIds: string[]): Promise<Map<string, Group>> {
  const uniqueIds = Array.from(new Set(groupIds.filter(Boolean)));
  if (uniqueIds.length === 0) return new Map<string, Group>();

  let groups: Group[];
  try {
    groups = await groupsService.listByIds(uniqueIds);
  } catch (err) {
    if (err instanceof RecordNotFoundError) groups = [];
    else throw err;
  }
  return new Map<string, Group>(groups.map((group) => [group.id, group]));
}

function asRecord(payload: Json): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ValidationDomainError({ code: "INVALID_OUTBOX_PAYLOAD" });
  }
  return payload as Record<string, unknown>;
}

function requireString(obj: Record<string, unknown>, key: string): string {
  const value = obj[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ValidationDomainError({ code: "INVALID_OUTBOX_PAYLOAD", field: key });
  }
  return value;
}

function parseExpenseProjectionRow(payload: Json, syncedAt: string): ExpenseReportInsert {
  const obj = asRecord(payload);
  const amountCents = Number(obj.amount_cents);
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    throw new ValidationDomainError({ code: "INVALID_OUTBOX_PAYLOAD", field: "amount_cents" });
  }

  const splitMethodRaw = requireString(obj, "split_method");
  const validSplitMethods: readonly string[] = Object.values(SPLIT_METHOD);
  if (!validSplitMethods.includes(splitMethodRaw)) {
    throw new ValidationDomainError({ code: "INVALID_OUTBOX_PAYLOAD", field: "split_method" });
  }

  return {
    expense_id: requireString(obj, "expense_id"),
    group_id: requireString(obj, "group_id"),
    cycle_slug: requireString(obj, "cycle_slug"),
    expense_date: requireString(obj, "expense_date"),
    description: requireString(obj, "description"),
    category: requireString(obj, "category"),
    paid_by: requireString(obj, "paid_by"),
    amount_cents: Math.trunc(amountCents),
    currency: requireString(obj, "currency"),
    split_method: splitMethodRaw as SplitMethod,
    is_locked: Boolean(obj.is_locked),
    synced_at: syncedAt,
  };
}

function parseLockedExpenseIds(payload: Json): string[] {
  const obj = asRecord(payload);
  const rawIds = obj.expense_ids;
  if (!Array.isArray(rawIds)) {
    throw new ValidationDomainError({ code: "INVALID_OUTBOX_PAYLOAD", field: "expense_ids" });
  }
  return rawIds.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
}

function partitionOutboxEvents(
  events: ReportOutboxEvent[],
  syncedAt: string,
): { upsertRows: ExpenseReportInsert[]; deleteIds: string[]; lockIds: string[]; succeededIds: number[]; failedIds: number[]; failedMessages: string[] } {
  return events.reduce<{ upsertRows: ExpenseReportInsert[]; deleteIds: string[]; lockIds: string[]; succeededIds: number[]; failedIds: number[]; failedMessages: string[] }>(
    (acc, event) => {
      try {
        switch (event.event_type) {
          case REPORT_OUTBOX_EVENT_TYPE.EXPENSE_CREATED:
          case REPORT_OUTBOX_EVENT_TYPE.EXPENSE_UPDATED: {
            const row = parseExpenseProjectionRow(event.payload, syncedAt);
            return {
              ...acc,
              upsertRows: [...acc.upsertRows, row],
              succeededIds: [...acc.succeededIds, event.id],
            };
          }
          case REPORT_OUTBOX_EVENT_TYPE.EXPENSE_DELETED: {
            const expenseId = requireString(asRecord(event.payload), "expense_id");
            return {
              ...acc,
              deleteIds: [...acc.deleteIds, expenseId],
              succeededIds: [...acc.succeededIds, event.id],
            };
          }
          case REPORT_OUTBOX_EVENT_TYPE.EXPENSES_LOCKED: {
            const expenseIds = parseLockedExpenseIds(event.payload);
            return {
              ...acc,
              lockIds: [...acc.lockIds, ...expenseIds],
              succeededIds: [...acc.succeededIds, event.id],
            };
          }
          default:
            throw new ValidationDomainError({ code: "UNSUPPORTED_OUTBOX_EVENT_TYPE" });
        }
      } catch (err) {
        const message =
          err instanceof Error && err.message ? err.message : "OUTBOX_PROCESSING_FAILED";
        return {
          ...acc,
          failedIds: [...acc.failedIds, event.id],
          failedMessages: [...acc.failedMessages, message],
        };
      }
    },
    {
      upsertRows: [],
      deleteIds: [],
      lockIds: [],
      succeededIds: [],
      failedIds: [],
      failedMessages: [],
    },
  );
}

async function getReport(rawInput: unknown = {}): Promise<ListExpenseReportsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      cycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
      category: z.string().min(1).optional(),
      paidBy: z.uuid().optional(),
      searchQuery: z.string().optional(),
      limit: z.coerce.number().int().positive().max(5000).optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  if (request.groupId) {
    let membershipStatus: string;
    try {
      const membership = await groupMembersService.getByGroupAndUser(request.groupId, userId);
      membershipStatus = membership.status;
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({ code: "ACTIVE_GROUP_MEMBERSHIP_REQUIRED" });
      }
      throw err;
    }
    if (membershipStatus !== MEMBER_STATUS.ACTIVE) {
      throw new AccessDeniedError({ code: "ACTIVE_GROUP_MEMBERSHIP_REQUIRED" });
    }
  }

  let output: ListExpenseReportsOutput;
  try {
    output = await expenseReportsService.list(request);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      output = {
        reports: [],
        totalCount: 0,
        truncated: false,
        limit: request.limit ?? 1000,
        lastSyncedAt: null,
      };
    } else {
      throw err;
    }
  }

  const [groupById, userById] = await Promise.all([
    hydrateGroupsMap(output.reports.map((row) => row.group_id)),
    hydrateUsersMap(output.reports.map((row) => row.paid_by)),
  ]);

  const data = ExpenseReportResource.fromMany(
    output.reports.map((report) => ({
      ...report,
      groupName: groupById.get(report.group_id)?.name ?? "Group",
      payer: userById.get(report.paid_by) ?? buildFallbackUserResource(report.paid_by),
    })),
  );

  return {
    data,
    meta: {
      truncated: output.truncated,
      totalCount: output.totalCount,
      limit: output.limit,
      ...(request.groupId ? { groupId: request.groupId } : {}),
      ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
      lastSyncedAt: output.lastSyncedAt,
    },
  };
}

async function runCron(rawInput: unknown = {}): Promise<RunReportOutboxCronResponse> {
  const request = parseInput(
    z.object({
      bearerToken: z.string().nullable().optional(),
      batchSize: z.coerce.number().int().positive().max(500).optional(),
      leaseTimeoutSeconds: z.coerce.number().int().positive().max(3600).optional(),
    }),
    rawInput,
  );

  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";
  const bearerToken = request.bearerToken?.trim() ?? "";
  if (!cronSecret || !bearerToken || !safeCompareSecret(bearerToken, cronSecret)) {
    throw new AccessDeniedError({ code: "INVALID_CRON_SECRET" });
  }

  const events = await transactionsService.claimReportOutboxBatch({
    p_batch_size: request.batchSize ?? 100,
    p_lease_timeout_seconds: request.leaseTimeoutSeconds ?? 300,
  });

  if (events.length === 0) {
    return {
      data: ReportOutboxRunResource.from({
        claimedCount: 0,
        processedCount: 0,
        failedCount: 0,
        upsertedCount: 0,
        deletedCount: 0,
        lockedCount: 0,
        lastSyncedAt: null,
      }),
    };
  }

  const syncedAt = new Date().toISOString();
  const batch = partitionOutboxEvents(events, syncedAt);

  const upserted =
    batch.upsertRows.length > 0
      ? await expenseReportsService.upsertProjection(batch.upsertRows)
      : [];
  const deleted =
    batch.deleteIds.length > 0
      ? await expenseReportsService.deleteByExpenseIds(batch.deleteIds)
      : [];
  const locked =
    batch.lockIds.length > 0
      ? await expenseReportsService.lockByExpenseIds(batch.lockIds, syncedAt)
      : [];

  if (batch.succeededIds.length > 0) {
    await reportOutboxService.markProcessed(batch.succeededIds, syncedAt);
  }
  if (batch.failedIds.length > 0) {
    await reportOutboxService.markFailed(
      batch.failedIds,
      batch.failedMessages.join("; "),
    );
  }

  return {
    data: ReportOutboxRunResource.from({
      claimedCount: events.length,
      processedCount: batch.succeededIds.length,
      failedCount: batch.failedIds.length,
      upsertedCount: upserted.length,
      deletedCount: deleted.length,
      lockedCount: locked.length,
      lastSyncedAt: batch.succeededIds.length > 0 ? syncedAt : null,
    }),
  };
}

export const expenseReportsController = {
  getReport,
  runCron,
};
