import { DEMO_USER_ID, type MockDbState } from "./mock-state";

export function enqueueMockReportOutboxEvent(
  db: MockDbState,
  eventType: string,
  payload: Record<string, unknown>,
  nowIso: string,
): void {
  db.tables.report_outbox.push({
    id: db.tables.report_outbox.length + 1,
    event_type: eventType,
    payload,
    status: "PENDING",
    claimed_at: null,
    created_at: nowIso,
    processed_at: null,
    last_error: null,
  });
}

export function processMockReportOutboxBatch(
  db: MockDbState,
  args: Record<string, unknown>,
  nowIso: string,
): {
  claimed_count: number;
  processed_count: number;
  failed_count: number;
  upserted_count: number;
  deleted_count: number;
  locked_count: number;
  last_synced_at: string | null;
} {
  const batchSize =
    typeof args.p_batch_size === "number" && Number.isFinite(args.p_batch_size)
      ? Math.max(1, Math.trunc(args.p_batch_size))
      : 100;
  const pending = (db.tables.report_outbox ?? [])
    .filter((row) => row.status === "PENDING")
    .sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0))
    .slice(0, batchSize);
  let upsertedCount = 0;
  let deletedCount = 0;
  let lockedCount = 0;
  let processedCount = 0;
  let failedCount = 0;
  for (const evt of pending) {
    const eventType = String(evt.event_type ?? "");
    const payload =
      evt.payload && typeof evt.payload === "object"
        ? (evt.payload as Record<string, unknown>)
        : {};
    if (eventType === "EXPENSE_CREATED" || eventType === "EXPENSE_UPDATED") {
      const expenseId = String(payload.expense_id ?? "");
      if (!expenseId) {
        evt.status = "FAILED";
        evt.last_error = "MISSING_EXPENSE_ID";
        failedCount += 1;
        continue;
      }
      const expDate = String(payload.expense_date ?? nowIso.slice(0, 10));
      const record: Record<string, unknown> = {
        expense_id: expenseId,
        group_id: payload.group_id,
        cycle_slug: String(payload.cycle_slug ?? expDate.slice(0, 7)),
        expense_date: expDate,
        description: payload.description ?? "Expense",
        category: payload.category ?? "General",
        paid_by: payload.paid_by ?? DEMO_USER_ID,
        amount_cents: Number(payload.amount_cents ?? 0),
        currency: payload.currency ?? "USD",
        split_method: payload.split_method ?? "EQUAL",
        is_locked: Boolean(payload.is_locked),
        synced_at: nowIso,
      };
      const existingIdx = db.tables.expense_reports.findIndex(
        (r) => String(r.expense_id ?? "") === expenseId,
      );
      if (existingIdx === -1) {
        db.tables.expense_reports.push(record);
      } else {
        db.tables.expense_reports[existingIdx] = record;
      }
      upsertedCount += 1;
    } else if (eventType === "EXPENSE_DELETED") {
      const expenseId = String(payload.expense_id ?? "");
      const beforeLen = db.tables.expense_reports.length;
      db.tables.expense_reports = db.tables.expense_reports.filter(
        (r) => String(r.expense_id ?? "") !== expenseId,
      );
      if (db.tables.expense_reports.length < beforeLen) {
        deletedCount += 1;
      }
    } else if (eventType === "EXPENSES_LOCKED") {
      const expenseIds = Array.isArray(payload.expense_ids)
        ? payload.expense_ids.map(String)
        : [];
      for (const row of db.tables.expense_reports) {
        if (expenseIds.includes(String(row.expense_id ?? ""))) {
          row.is_locked = true;
          row.synced_at = nowIso;
          lockedCount += 1;
        }
      }
    }
    evt.status = "PROCESSED";
    evt.processed_at = nowIso;
    evt.last_error = null;
    processedCount += 1;
  }
  return {
    claimed_count: pending.length,
    processed_count: processedCount,
    failed_count: failedCount,
    upserted_count: upsertedCount,
    deleted_count: deletedCount,
    locked_count: lockedCount,
    last_synced_at: pending.length > 0 ? nowIso : null,
  };
}
