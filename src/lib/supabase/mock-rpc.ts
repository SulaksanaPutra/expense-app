import { randomUUID } from "node:crypto";
import { DEMO_USER_ID, getMockDb, type MockDbState } from "./mock-state";

interface MockExpenseReportSummaryItem {
  kpi_key: string;
  currency: string | null;
  amount_cents: number | null;
  count: number | null;
  locked_count: number | null;
  total_count: number | null;
  percentage: number | null;
  entity_id: string | null;
  other_currency_count: number | null;
}

const REPORT_SORT_COLUMN_MAP: Record<string, string> = {
  SUM_AMOUNT: "sum_amount_cents",
  COUNT: "count",
  AVG_AMOUNT: "avg_amount_cents",
  MAX_EXPENSE_DATE: "max_expense_date",
  EXPENSE_DATE: "expense_date",
  AMOUNT_CENTS: "amount_cents",
  CATEGORY: "category",
  DESCRIPTION: "description",
  CYCLE_SLUG: "cycle_slug",
  SPLIT_METHOD: "split_method",
  IS_LOCKED: "is_locked",
  CURRENCY: "currency",
};

function makeSummaryItem(
  overrides: Partial<MockExpenseReportSummaryItem> & { kpi_key: string },
): MockExpenseReportSummaryItem {
  return {
    currency: null,
    amount_cents: null,
    count: null,
    locked_count: null,
    total_count: null,
    percentage: null,
    entity_id: null,
    other_currency_count: null,
    ...overrides,
  };
}

export function handleMockRpc(
  fnName: string,
  args: Record<string, unknown> = {},
  db: MockDbState = getMockDb(),
): Promise<{ data: unknown; error: { message: string; code?: string } | null }> {
  const nowIso = new Date().toISOString();

  switch (fnName) {
    case "consume_rate_limit":
      return Promise.resolve({ data: { allowed: true, remaining: 99 }, error: null });

    case "create_group_with_admin": {
      const groupId = randomUUID();
      const slug = String(args.p_slug || `group-${groupId.slice(0, 8)}`);
      const createdBy = String(args.p_created_by || DEMO_USER_ID);

      db.tables.groups.push({
        id: groupId,
        name: args.p_name || "Untitled Group",
        slug,
        group_type: args.p_group_type || "RESIDENTIAL",
        category: args.p_category || "HOME",
        status: "ACTIVE",
        base_currency: args.p_base_currency || "USD",
        split_mode: args.p_split_mode || "EQUAL",
        operational_budget_cents: args.p_operational_budget_cents ?? null,
        billing_cycle_anchor_day: args.p_billing_cycle_anchor_day ?? 1,
        cycle_reset_day: args.p_billing_cycle_anchor_day ?? 1,
        trip_auto_archive_enabled: false,
        trip_auto_archive_days: 14,
        residential_lease_prompt_enabled: true,
        zero_balance_since: null,
        lease_prompt_snoozed_until: null,
        archived_at: null,
        archived_by: null,
        invite_token: `invite-${groupId.slice(0, 8)}`,
        invite_token_version: 1,
        created_by: createdBy,
        created_at: nowIso,
        updated_at: nowIso,
      });

      db.tables.group_settings.push({
        group_id: groupId,
        auto_settle_on_reset: Boolean(args.p_auto_settle_on_reset ?? false),
        allow_any_member_add_expense: Boolean(args.p_allow_any_member_add_expense ?? true),
        require_receipt_over_100: Boolean(args.p_require_receipt_over_100 ?? false),
        send_cycle_close_reminders: Boolean(args.p_send_cycle_close_reminders ?? true),
        updated_at: nowIso,
      });

      db.tables.group_members.push({
        group_id: groupId,
        user_id: createdBy,
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 100,
        share_units: 1,
        joined_at: nowIso,
      });

      return Promise.resolve({ data: { group_id: groupId, slug }, error: null });
    }

    case "create_expense_atomic": {
      const expenseId = randomUUID();
      const expense: Record<string, unknown> = {
        id: expenseId,
        group_id: args.p_group_id,
        paid_by: args.p_paid_by ?? DEMO_USER_ID,
        created_by: args.p_actor_id ?? args.p_created_by ?? DEMO_USER_ID,
        description: args.p_description ?? "Expense",
        category: args.p_category ?? "General",
        amount_cents: Number(args.p_amount_cents ?? 0),
        currency: args.p_currency ?? "USD",
        expense_date: args.p_expense_date ?? nowIso.slice(0, 10),
        split_method: args.p_split_method ?? "EQUAL",
        split_breakdown: args.p_split_breakdown ?? [],
        receipt_url: args.p_receipt_url ?? null,
        is_locked: false,
        deleted_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      db.tables.expenses.push(expense);
      return Promise.resolve({ data: expense, error: null });
    }

    case "update_expense_atomic": {
      const id = String(args.p_expense_id || "");
      const idx = db.tables.expenses.findIndex((e) => e.id === id);
      if (idx === -1) {
        return Promise.resolve({ data: null, error: { message: "Expense not found", code: "P0002" } });
      }
      db.tables.expenses[idx] = {
        ...db.tables.expenses[idx],
        description: args.p_description ?? db.tables.expenses[idx].description,
        category: args.p_category ?? db.tables.expenses[idx].category,
        amount_cents: args.p_amount_cents ?? db.tables.expenses[idx].amount_cents,
        updated_at: nowIso,
      };
      return Promise.resolve({ data: db.tables.expenses[idx], error: null });
    }

    case "delete_expense_atomic": {
      const id = String(args.p_expense_id || "");
      const idx = db.tables.expenses.findIndex((e) => e.id === id);
      if (idx === -1) {
        return Promise.resolve({ data: null, error: { message: "Expense not found", code: "P0002" } });
      }
      db.tables.expenses[idx] = {
        ...db.tables.expenses[idx],
        status: "DELETED",
        deleted_at: nowIso,
        updated_at: nowIso,
      };
      return Promise.resolve({ data: db.tables.expenses[idx], error: null });
    }

    case "create_settlement_atomic": {
      const settlement: Record<string, unknown> = {
        id: randomUUID(),
        group_id: args.p_group_id,
        payer_id: args.p_payer_id ?? args.p_from_user_id,
        recipient_id: args.p_recipient_id ?? args.p_to_user_id,
        amount_cents: Number(args.p_amount_cents ?? 0),
        currency: args.p_currency ?? "USD",
        payment_rail: args.p_payment_rail ?? "OTHER",
        settlement_handle_id: args.p_settlement_handle_id ?? null,
        status: args.p_status ?? "PENDING_CONFIRMATION",
        confirmed_by: null,
        confirmed_at: null,
        settled_at: args.p_settled_at ?? nowIso,
      };
      db.tables.settlements.push(settlement);
      return Promise.resolve({ data: settlement, error: null });
    }

    case "confirm_settlement_atomic": {
      const id = String(args.p_settlement_id || "");
      const idx = db.tables.settlements.findIndex((s) => s.id === id);
      const current = idx >= 0 ? db.tables.settlements[idx] : undefined;
      if (current) {
        db.tables.settlements[idx] = {
          ...current,
          status: "CONFIRMED",
          confirmed_by: args.p_actor_id ?? DEMO_USER_ID,
          confirmed_at: nowIso,
        };
        return Promise.resolve({ data: db.tables.settlements[idx], error: null });
      }
      return Promise.resolve({ data: null, error: null });
    }

    case "delete_settlement_atomic": {
      const id = String(args.p_settlement_id || "");
      const idx = db.tables.settlements.findIndex((s) => s.id === id);
      const removed = idx >= 0 ? db.tables.settlements.splice(idx, 1)[0] : null;
      return Promise.resolve({ data: removed, error: null });
    }

    case "update_group_settings_atomic": {
      const groupId = String(args.p_group_id || "");
      const idx = db.tables.group_settings.findIndex((g) => g.group_id === groupId);
      const current = idx >= 0 ? db.tables.group_settings[idx] : undefined;
      if (current) {
        const next: Record<string, unknown> = { ...current, updated_at: nowIso };
        if (args.p_auto_settle_on_reset != null) {
          next.auto_settle_on_reset = Boolean(args.p_auto_settle_on_reset);
        }
        if (args.p_allow_any_member_add_expense != null) {
          next.allow_any_member_add_expense = Boolean(args.p_allow_any_member_add_expense);
        }
        if (args.p_require_receipt_over_100 != null) {
          next.require_receipt_over_100 = Boolean(args.p_require_receipt_over_100);
        }
        if (args.p_send_cycle_close_reminders != null) {
          next.send_cycle_close_reminders = Boolean(args.p_send_cycle_close_reminders);
        }
        db.tables.group_settings[idx] = next;
        return Promise.resolve({ data: next, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    }

    case "create_settlement_handle_atomic": {
      const row: Record<string, unknown> = {
        id: randomUUID(),
        user_id: args.p_user_id ?? DEMO_USER_ID,
        provider: args.p_provider ?? "VENMO",
        handle: args.p_handle ?? "@demo",
        display_note: args.p_display_note ?? null,
        is_default: Boolean(args.p_is_default),
        created_at: nowIso,
        updated_at: nowIso,
      };
      db.tables.settlement_handles.push(row);
      return Promise.resolve({ data: row, error: null });
    }

    case "update_settlement_handle_atomic": {
      const id = String(args.p_handle_id || "");
      const idx = db.tables.settlement_handles.findIndex((h) => h.id === id);
      const current = idx >= 0 ? db.tables.settlement_handles[idx] : undefined;
      if (current) {
        const next: Record<string, unknown> = { ...current, updated_at: nowIso };
        if (args.p_provider != null) next.provider = args.p_provider;
        if (args.p_handle != null) next.handle = args.p_handle;
        if (args.p_clear_display_note) next.display_note = null;
        else if (args.p_display_note != null) next.display_note = args.p_display_note;
        if (args.p_is_default != null) next.is_default = Boolean(args.p_is_default);
        db.tables.settlement_handles[idx] = next;
        return Promise.resolve({ data: next, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    }

    case "set_default_settlement_handle": {
      const id = String(args.p_handle_id || "");
      const userId = String(args.p_user_id || DEMO_USER_ID);
      for (const h of db.tables.settlement_handles) {
        if (h.user_id === userId) h.is_default = h.id === id;
      }
      return Promise.resolve({ data: { handle_id: id }, error: null });
    }

    case "close_billing_cycle_atomic": {
      const cycleId = randomUUID();
      return Promise.resolve({
        data: { billing_cycle_id: cycleId, auto_settlements_created: 0, locked_expense_count: 0 },
        error: null,
      });
    }

    case "run_expense_report_query": {
      const groupIds = Array.isArray(args.p_group_ids) ? (args.p_group_ids as string[]) : null;
      const cycleSlugs = Array.isArray(args.p_cycle_slugs) ? (args.p_cycle_slugs as string[]) : null;
      const categories = Array.isArray(args.p_categories) ? (args.p_categories as string[]) : null;
      const paidByIds = Array.isArray(args.p_paid_by_ids) ? (args.p_paid_by_ids as string[]) : null;
      const splitMethods = Array.isArray(args.p_split_methods) ? (args.p_split_methods as string[]) : null;
      const isLocked = typeof args.p_is_locked === "boolean" ? args.p_is_locked : null;
      const description =
        typeof args.p_description === "string" && args.p_description.trim().length > 0
          ? args.p_description.trim().toLowerCase()
          : null;
      const groupBy = Array.isArray(args.p_group_by) ? (args.p_group_by as string[]) : [];
      const sortField =
        typeof args.p_sort_field === "string"
          ? args.p_sort_field
          : groupBy.length > 0
            ? "SUM_AMOUNT"
            : "EXPENSE_DATE";
      const sortDirection = args.p_sort_direction === "ASC" ? "ASC" : "DESC";
      const kpis = Array.isArray(args.p_kpis)
        ? (args.p_kpis as string[])
        : ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE"];
      const page =
        typeof args.p_page === "number" && Number.isFinite(args.p_page)
          ? Math.max(1, Math.trunc(args.p_page))
          : 1;
      const pageSize =
        typeof args.p_page_size === "number" && Number.isFinite(args.p_page_size)
          ? Math.max(1, Math.trunc(args.p_page_size))
          : 25;
      const exportAll = Boolean(args.p_export);

      const filtered = (db.tables.expenses ?? []).filter((e) => {
        if (e.deleted_at != null) return false;
        if (groupIds?.length && !groupIds.includes(String(e.group_id ?? ""))) return false;
        if (cycleSlugs?.length && !cycleSlugs.includes(String(e.expense_date ?? "").slice(0, 7))) {
          return false;
        }
        if (categories?.length && !categories.includes(String(e.category ?? ""))) return false;
        if (paidByIds?.length && !paidByIds.includes(String(e.paid_by ?? ""))) return false;
        if (splitMethods?.length && !splitMethods.includes(String(e.split_method ?? ""))) {
          return false;
        }
        if (isLocked !== null && Boolean(e.is_locked) !== isLocked) return false;
        if (description && !String(e.description ?? "").toLowerCase().includes(description)) {
          return false;
        }
        return true;
      });

      const spendByCurrency = new Map<string, { amountCents: number; count: number }>();
      for (const e of filtered) {
        const currency = String(e.currency ?? "USD");
        const prev = spendByCurrency.get(currency) ?? { amountCents: 0, count: 0 };
        prev.amountCents += Number(e.amount_cents ?? 0);
        prev.count += 1;
        spendByCurrency.set(currency, prev);
      }
      const orderedCurrencies = Array.from(spendByCurrency.entries()).sort(
        (a, b) => b[1].amountCents - a[1].amountCents || a[0].localeCompare(b[0]),
      );

      const summary: MockExpenseReportSummaryItem[] = [];
      for (const kpi of kpis) {
        if (kpi === "TOTAL_SPEND") {
          for (const [currency, totals] of orderedCurrencies) {
            summary.push(
              makeSummaryItem({
                kpi_key: "TOTAL_SPEND",
                currency,
                amount_cents: totals.amountCents,
                count: totals.count,
              }),
            );
          }
        } else if (kpi === "TOP_SPENDER") {
          const otherCurrencyCount = Math.max(0, orderedCurrencies.length - 1);
          for (const [currency] of orderedCurrencies) {
            const byPayer = new Map<string, { amountCents: number; count: number }>();
            for (const e of filtered) {
              if (String(e.currency ?? "USD") !== currency) continue;
              const payerId = String(e.paid_by ?? "");
              const prev = byPayer.get(payerId) ?? { amountCents: 0, count: 0 };
              prev.amountCents += Number(e.amount_cents ?? 0);
              prev.count += 1;
              byPayer.set(payerId, prev);
            }
            const top = Array.from(byPayer.entries()).sort(
              (a, b) => b[1].amountCents - a[1].amountCents || a[0].localeCompare(b[0]),
            )[0];
            if (top) {
              summary.push(
                makeSummaryItem({
                  kpi_key: "TOP_SPENDER",
                  currency,
                  amount_cents: top[1].amountCents,
                  count: top[1].count,
                  entity_id: top[0],
                  other_currency_count: otherCurrencyCount,
                }),
              );
            }
          }
        } else if (kpi === "LOCK_COVERAGE" && filtered.length > 0) {
          const lockedCount = filtered.filter((e) => Boolean(e.is_locked)).length;
          summary.push(
            makeSummaryItem({
              kpi_key: "LOCK_COVERAGE",
              count: lockedCount,
              locked_count: lockedCount,
              total_count: filtered.length,
              percentage: Math.round((lockedCount / filtered.length) * 100),
            }),
          );
        }
      }

      let allRows: Array<Record<string, string | number | boolean | null>>;
      if (groupBy.length > 0) {
        const buckets = new Map<
          string,
          {
            row: Record<string, string | number | boolean | null>;
            sumAmountCents: number;
            count: number;
            lockedCount: number;
            maxExpenseDate: string;
          }
        >();
        for (const e of filtered) {
          const currency = String(e.currency ?? "USD");
          const expDate = String(e.expense_date ?? "");
          const keyParts: string[] = [];
          const dimFields: Record<string, string | number | boolean | null> = {};
          for (const dim of groupBy) {
            if (dim === "group_id") {
              const val = String(e.group_id ?? "");
              dimFields.group_id = val;
              keyParts.push(val);
            } else if (dim === "paid_by") {
              const val = String(e.paid_by ?? "");
              dimFields.paid_by_id = val;
              keyParts.push(val);
            } else if (dim === "category") {
              const val = String(e.category ?? "");
              dimFields.category = val;
              keyParts.push(val);
            } else if (dim === "cycle_slug") {
              const val = expDate.slice(0, 7);
              dimFields.cycle_slug = val;
              keyParts.push(val);
            } else if (dim === "split_method") {
              const val = String(e.split_method ?? "EQUAL");
              dimFields.split_method = val;
              keyParts.push(val);
            } else if (dim === "is_locked") {
              const val = Boolean(e.is_locked);
              dimFields.is_locked = val;
              keyParts.push(String(val));
            }
          }
          keyParts.push(currency);
          const bucketKey = keyParts.join("|");
          const existing = buckets.get(bucketKey);
          const amount = Number(e.amount_cents ?? 0);
          const locked = Boolean(e.is_locked) ? 1 : 0;
          if (existing) {
            existing.sumAmountCents += amount;
            existing.count += 1;
            existing.lockedCount += locked;
            if (expDate > existing.maxExpenseDate) existing.maxExpenseDate = expDate;
          } else {
            buckets.set(bucketKey, {
              row: { ...dimFields, currency },
              sumAmountCents: amount,
              count: 1,
              lockedCount: locked,
              maxExpenseDate: expDate,
            });
          }
        }
        allRows = Array.from(buckets.values()).map((b) => ({
          ...b.row,
          sum_amount_cents: b.sumAmountCents,
          count: b.count,
          avg_amount_cents: b.count > 0 ? Math.round(b.sumAmountCents / b.count) : 0,
          max_expense_date: b.maxExpenseDate,
          lock_state:
            b.lockedCount === 0
              ? "ALL_UNLOCKED"
              : b.lockedCount === b.count
                ? "ALL_LOCKED"
                : "MIXED",
        }));
      } else {
        allRows = filtered.map((e) => {
          const expDate = String(e.expense_date ?? "");
          return {
            expense_id: String(e.id ?? ""),
            group_id: String(e.group_id ?? ""),
            paid_by_id: String(e.paid_by ?? ""),
            category: String(e.category ?? ""),
            cycle_slug: expDate.slice(0, 7),
            expense_date: expDate,
            description: String(e.description ?? ""),
            split_method: String(e.split_method ?? "EQUAL"),
            is_locked: Boolean(e.is_locked),
            currency: String(e.currency ?? "USD"),
            amount_cents: Number(e.amount_cents ?? 0),
          };
        });
      }

      const sortCol = REPORT_SORT_COLUMN_MAP[sortField] ?? "sum_amount_cents";
      const asc = sortDirection === "ASC";
      allRows.sort((a, b) => {
        const av = a[sortCol];
        const bv = b[sortCol];
        if (av === bv) return 0;
        if (av == null) return asc ? -1 : 1;
        if (bv == null) return asc ? 1 : -1;
        const cmp = av < bv ? -1 : 1;
        return asc ? cmp : -cmp;
      });

      const pagedRows = exportAll
        ? allRows
        : allRows.slice((page - 1) * pageSize, page * pageSize);

      return Promise.resolve({
        data: {
          rows: pagedRows,
          total_count: allRows.length,
          truncated: false,
          last_synced_at: nowIso,
          summary,
        },
        error: null,
      });
    }

    case "claim_report_outbox_batch":
      return Promise.resolve({ data: [], error: null });

    default:
      return Promise.resolve({ data: null, error: null });
  }
}
