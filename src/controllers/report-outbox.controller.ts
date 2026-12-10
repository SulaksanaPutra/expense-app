import { z } from "zod";
import {
  ReportOutboxRunResource,
  type RunReportOutboxCronResponse,
} from "@/dto/report-outbox";
import { AccessDeniedError, ValidationDomainError } from "@/lib/errors";
import { safeCompareSecret } from "@/lib/security/timing-safe";
import { parseInput } from "@/lib/validation";
import { expenseReportsService } from "@/services/expense-reports.service";
import { reportOutboxService } from "@/services/report-outbox.service";
import { transactionsService } from "@/services/transactions.service";
import {
  REPORT_OUTBOX_EVENT_TYPE,
  SPLIT_METHOD,
  type ExpenseReportInsert,
  type SplitMethod,
} from "@/types";

function asRecord(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ValidationDomainError({ code: "INVALID_OUTBOX_PAYLOAD" });
  }
  return payload as Record<string, unknown>;
}

function requireString(obj: Record<string, unknown>, key: string): string {
  const value = obj[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ValidationDomainError({
      code: "INVALID_OUTBOX_PAYLOAD",
      field: key,
    });
  }
  return value;
}

async function runCron(
  rawInput: unknown = {},
): Promise<RunReportOutboxCronResponse> {
  const request = parseInput(
    z.object({
      bearerToken: z.string().nullable().optional(),
      batchSize: z.coerce.number().int().positive().max(500).optional(),
      leaseTimeoutSeconds: z.coerce
        .number()
        .int()
        .positive()
        .max(3600)
        .optional(),
    }),
    rawInput,
  );

  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";
  const bearerToken = request.bearerToken?.trim() ?? "";
  if (
    !cronSecret ||
    !bearerToken ||
    !safeCompareSecret(bearerToken, cronSecret)
  ) {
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
  const validSplitMethods: readonly string[] = Object.values(SPLIT_METHOD);

  const {
    upsertRowsById,
    deleteIdSet,
    lockIdSet,
    succeededIds,
    failedIds,
    failedMessages,
  } = events.reduce<{
    upsertRowsById: Map<string, ExpenseReportInsert>;
    deleteIdSet: Set<string>;
    lockIdSet: Set<string>;
    succeededIds: number[];
    failedIds: number[];
    failedMessages: string[];
  }>(
    (acc, event) => {
      try {
        switch (event.event_type) {
          case REPORT_OUTBOX_EVENT_TYPE.EXPENSE_CREATED:
          case REPORT_OUTBOX_EVENT_TYPE.EXPENSE_UPDATED: {
            const obj = asRecord(event.payload);
            const amountCents = Number(obj.amount_cents);
            if (!Number.isFinite(amountCents) || amountCents <= 0) {
              throw new ValidationDomainError({
                code: "INVALID_OUTBOX_PAYLOAD",
                field: "amount_cents",
              });
            }

            const splitMethodRaw = requireString(obj, "split_method");
            if (!validSplitMethods.includes(splitMethodRaw)) {
              throw new ValidationDomainError({
                code: "INVALID_OUTBOX_PAYLOAD",
                field: "split_method",
              });
            }

            const row: ExpenseReportInsert = {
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
            acc.upsertRowsById.set(row.expense_id, row);
            acc.succeededIds.push(event.id);
            break;
          }
          case REPORT_OUTBOX_EVENT_TYPE.EXPENSE_DELETED: {
            const expenseId = requireString(
              asRecord(event.payload),
              "expense_id",
            );
            acc.deleteIdSet.add(expenseId);
            acc.succeededIds.push(event.id);
            break;
          }
          case REPORT_OUTBOX_EVENT_TYPE.EXPENSES_LOCKED: {
            const obj = asRecord(event.payload);
            const rawIds = obj.expense_ids;
            if (!Array.isArray(rawIds)) {
              throw new ValidationDomainError({
                code: "INVALID_OUTBOX_PAYLOAD",
                field: "expense_ids",
              });
            }
            rawIds
              .filter(
                (entry): entry is string =>
                  typeof entry === "string" && entry.trim().length > 0,
              )
              .forEach((entry) => acc.lockIdSet.add(entry));
            acc.succeededIds.push(event.id);
            break;
          }
          default:
            throw new ValidationDomainError({
              code: "UNSUPPORTED_OUTBOX_EVENT_TYPE",
            });
        }
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : "OUTBOX_PROCESSING_FAILED";
        acc.failedIds.push(event.id);
        acc.failedMessages.push(message);
      }
      return acc;
    },
    {
      upsertRowsById: new Map<string, ExpenseReportInsert>(),
      deleteIdSet: new Set<string>(),
      lockIdSet: new Set<string>(),
      succeededIds: [],
      failedIds: [],
      failedMessages: [],
    },
  );

  const upsertRows = Array.from(upsertRowsById.values());
  const deleteIds = Array.from(deleteIdSet);
  const lockIds = Array.from(lockIdSet);

  if (upsertRows.length > 0) {
    await expenseReportsService.upsertProjection(upsertRows);
  }
  if (deleteIds.length > 0) {
    await expenseReportsService.deleteByExpenseIds(deleteIds);
  }
  if (lockIds.length > 0) {
    await expenseReportsService.lockByExpenseIds(lockIds, syncedAt);
  }

  if (succeededIds.length > 0) {
    await reportOutboxService.markProcessed(succeededIds, syncedAt);
  }
  if (failedIds.length > 0) {
    await reportOutboxService.markFailed(
      failedIds,
      failedMessages.join("; "),
    );
  }

  return {
    data: ReportOutboxRunResource.from({
      claimedCount: events.length,
      processedCount: succeededIds.length,
      failedCount: failedIds.length,
      upsertedCount: upsertRows.length,
      deletedCount: deleteIds.length,
      lockedCount: lockIds.length,
      lastSyncedAt: succeededIds.length > 0 ? syncedAt : null,
    }),
  };
}

export const reportOutboxController = {
  runCron,
};
