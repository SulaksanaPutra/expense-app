import type { ReportOutboxBatchOutput } from "@/dto/report-outbox";
import { ValidationDomainError } from "@/lib/errors";
import {
  REPORT_OUTBOX_EVENT_TYPE,
  SPLIT_METHOD,
  type ExpenseReportInsert,
  type Json,
  type ReportOutboxEvent,
  type SplitMethod,
} from "@/types";

function asRecord(payload: Json): Record<string, unknown> {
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

export function partitionOutboxBatch(
  events: ReportOutboxEvent[],
  syncedAt: string,
): ReportOutboxBatchOutput {
  const upsertRowsById = new Map<string, ExpenseReportInsert>();
  const deleteIdSet = new Set<string>();
  const lockIdSet = new Set<string>();
  const succeededIds: number[] = [];
  const failedIds: number[] = [];
  const failedMessages: string[] = [];

  for (const event of events) {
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
          const validSplitMethods: readonly string[] =
            Object.values(SPLIT_METHOD);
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
          upsertRowsById.set(row.expense_id, row);
          succeededIds.push(event.id);
          break;
        }
        case REPORT_OUTBOX_EVENT_TYPE.EXPENSE_DELETED: {
          const expenseId = requireString(
            asRecord(event.payload),
            "expense_id",
          );
          deleteIdSet.add(expenseId);
          succeededIds.push(event.id);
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
          for (const entry of rawIds) {
            if (typeof entry === "string" && entry.trim().length > 0) {
              lockIdSet.add(entry);
            }
          }
          succeededIds.push(event.id);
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
      failedIds.push(event.id);
      failedMessages.push(message);
    }
  }

  return {
    upsertRows: Array.from(upsertRowsById.values()),
    deleteIds: Array.from(deleteIdSet),
    lockIds: Array.from(lockIdSet),
    succeededIds,
    failedIds,
    failedMessages,
  };
}
