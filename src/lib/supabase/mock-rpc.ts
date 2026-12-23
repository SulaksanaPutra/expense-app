import { randomUUID } from "node:crypto";
import { createSignedInviteToken } from "@/lib/security/invite-token";
import { DEMO_USER_ID, getMockDb, type MockDbState } from "./mock-state";
import {
  enqueueMockReportOutboxEvent,
  processMockReportOutboxBatch,
} from "./mock-report-rpc";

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

export async function handleMockRpc(
  fnName: string,
  args: Record<string, unknown> = {},
  db: MockDbState = getMockDb(),
): Promise<{
  data: unknown;
  error: { message: string; code?: string } | null;
}> {
  const nowIso = new Date().toISOString();

  switch (fnName) {
    case "consume_rate_limit":
      return {
        data: {
          allowed: true,
          remaining: Math.max(0, Number(args.p_limit ?? 100) - 1),
          retry_after_seconds: 0,
        },
        error: null,
      };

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
        allow_any_member_add_expense: Boolean(
          args.p_allow_any_member_add_expense ?? true,
        ),
        require_receipt_over_100: Boolean(
          args.p_require_receipt_over_100 ?? false,
        ),
        send_cycle_close_reminders: Boolean(
          args.p_send_cycle_close_reminders ?? true,
        ),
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
      return { data: { group_id: groupId, slug }, error: null };
    }

    case "create_expense_atomic": {
      const group = db.tables.groups.find((g) => g.id === args.p_group_id);
      const groupBaseCurrency =
        typeof group?.base_currency === "string" &&
        group.base_currency.trim().length > 0
          ? group.base_currency.trim().toUpperCase()
          : null;
      const requestedCurrency =
        typeof args.p_currency === "string" && args.p_currency.trim().length > 0
          ? args.p_currency.trim().toUpperCase()
          : null;
      if (
        requestedCurrency &&
        groupBaseCurrency &&
        requestedCurrency !== groupBaseCurrency
      ) {
        return {
          data: null,
          error: {
            message: `Expense currency ${requestedCurrency} does not match group base currency ${groupBaseCurrency}`,
            code: "P0001",
          },
        };
      }
      const resolvedCurrency = requestedCurrency ?? groupBaseCurrency ?? "USD";
      const expenseDate = String(args.p_expense_date ?? nowIso.slice(0, 10));
      const expense: Record<string, unknown> = {
        id: randomUUID(),
        group_id: args.p_group_id,
        paid_by: args.p_paid_by ?? DEMO_USER_ID,
        created_by: args.p_actor_id ?? args.p_created_by ?? DEMO_USER_ID,
        description: args.p_description ?? "Expense",
        category: args.p_category ?? "General",
        amount_cents: Number(args.p_amount_cents ?? 0),
        currency: resolvedCurrency,
        expense_date: expenseDate,
        split_method: args.p_split_method ?? "EQUAL",
        split_breakdown: args.p_split_breakdown ?? [],
        receipt_url: args.p_receipt_url ?? null,
        is_locked: false,
        deleted_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      db.tables.expenses.push(expense);
      enqueueMockReportOutboxEvent(
        db,
        "EXPENSE_CREATED",
        {
          expense_id: expense.id,
          group_id: expense.group_id,
          cycle_slug: expenseDate.slice(0, 7),
          expense_date: expense.expense_date,
          description: expense.description,
          category: expense.category,
          paid_by: expense.paid_by,
          amount_cents: expense.amount_cents,
          currency: expense.currency,
          split_method: expense.split_method,
          is_locked: false,
        },
        nowIso,
      );
      return { data: expense, error: null };
    }

    case "update_expense_atomic": {
      const id = String(args.p_expense_id || "");
      const idx = db.tables.expenses.findIndex((e) => e.id === id);
      if (idx === -1)
        return {
          data: null,
          error: { message: "Expense not found", code: "P0002" },
        };
      const existing = db.tables.expenses[idx];
      const nextReceiptUrl = args.p_clear_receipt_url
        ? null
        : args.p_receipt_url !== undefined && args.p_receipt_url !== null
          ? args.p_receipt_url
          : (existing.receipt_url ?? null);
      const updated: Record<string, unknown> = {
        ...existing,
        paid_by: args.p_paid_by ?? existing.paid_by,
        description: args.p_description ?? existing.description,
        category: args.p_category ?? existing.category,
        expense_date: args.p_expense_date ?? existing.expense_date,
        amount_cents: args.p_amount_cents ?? existing.amount_cents,
        currency: args.p_currency ?? existing.currency,
        split_method: args.p_split_method ?? existing.split_method,
        split_breakdown: args.p_split_breakdown ?? existing.split_breakdown,
        receipt_url: nextReceiptUrl,
        updated_at: nowIso,
      };
      db.tables.expenses[idx] = updated;

      if (!Array.isArray(db.tables.expense_revisions)) {
        db.tables.expense_revisions = [];
      }
      for (const rev of db.tables.expense_revisions) {
        if (rev.expense_id === id && rev.is_latest === true) {
          rev.is_latest = false;
        }
      }
      db.tables.expense_revisions.push({
        id: randomUUID(),
        expense_id: id,
        updated_by: String(args.p_actor_id ?? DEMO_USER_ID),
        old_snapshot: {
          paid_by: existing.paid_by,
          description: existing.description,
          category: existing.category,
          expense_date: existing.expense_date,
          amount_cents: existing.amount_cents,
          currency: existing.currency,
          split_method: existing.split_method,
          split_breakdown: existing.split_breakdown,
          receipt_url: existing.receipt_url ?? null,
        },
        new_snapshot: {
          paid_by: updated.paid_by,
          description: updated.description,
          category: updated.category,
          expense_date: updated.expense_date,
          amount_cents: updated.amount_cents,
          currency: updated.currency,
          split_method: updated.split_method,
          split_breakdown: updated.split_breakdown,
          receipt_url: updated.receipt_url ?? null,
        },
        is_latest: true,
        created_at: nowIso,
      });

      const updatedDate = String(updated.expense_date ?? nowIso.slice(0, 10));
      enqueueMockReportOutboxEvent(
        db,
        "EXPENSE_UPDATED",
        {
          expense_id: updated.id,
          group_id: updated.group_id,
          cycle_slug: updatedDate.slice(0, 7),
          expense_date: updated.expense_date,
          description: updated.description,
          category: updated.category,
          paid_by: updated.paid_by,
          amount_cents: updated.amount_cents,
          currency: updated.currency,
          split_method: updated.split_method,
          is_locked: Boolean(updated.is_locked),
        },
        nowIso,
      );
      return { data: db.tables.expenses[idx], error: null };
    }

    case "delete_expense_atomic": {
      const id = String(args.p_expense_id || "");
      const idx = db.tables.expenses.findIndex((e) => e.id === id);
      if (idx === -1)
        return {
          data: null,
          error: { message: "Expense not found", code: "P0002" },
        };
      db.tables.expenses[idx] = {
        ...db.tables.expenses[idx],
        status: "DELETED",
        deleted_at: nowIso,
        updated_at: nowIso,
      };
      enqueueMockReportOutboxEvent(
        db,
        "EXPENSE_DELETED",
        {
          expense_id: id,
          group_id: db.tables.expenses[idx].group_id,
        },
        nowIso,
      );
      return { data: db.tables.expenses[idx], error: null };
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
      return { data: settlement, error: null };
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
        return { data: db.tables.settlements[idx], error: null };
      }
      return { data: null, error: null };
    }

    case "delete_settlement_atomic": {
      const id = String(args.p_settlement_id || "");
      const idx = db.tables.settlements.findIndex((s) => s.id === id);
      const removed = idx >= 0 ? db.tables.settlements.splice(idx, 1)[0] : null;
      return { data: removed, error: null };
    }

    case "update_group_settings_atomic": {
      const groupId = String(args.p_group_id || "");
      const idx = db.tables.group_settings.findIndex(
        (g) => g.group_id === groupId,
      );
      const current = idx >= 0 ? db.tables.group_settings[idx] : undefined;
      if (current) {
        const next: Record<string, unknown> = {
          ...current,
          updated_at: nowIso,
        };
        if (args.p_auto_settle_on_reset != null)
          next.auto_settle_on_reset = Boolean(args.p_auto_settle_on_reset);
        if (args.p_allow_any_member_add_expense != null)
          next.allow_any_member_add_expense = Boolean(
            args.p_allow_any_member_add_expense,
          );
        if (args.p_require_receipt_over_100 != null)
          next.require_receipt_over_100 = Boolean(
            args.p_require_receipt_over_100,
          );
        if (args.p_send_cycle_close_reminders != null)
          next.send_cycle_close_reminders = Boolean(
            args.p_send_cycle_close_reminders,
          );
        db.tables.group_settings[idx] = next;
        return { data: next, error: null };
      }
      return { data: null, error: null };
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
      return { data: row, error: null };
    }

    case "update_settlement_handle_atomic": {
      const id = String(args.p_handle_id || "");
      const idx = db.tables.settlement_handles.findIndex((h) => h.id === id);
      const current = idx >= 0 ? db.tables.settlement_handles[idx] : undefined;
      if (current) {
        const next: Record<string, unknown> = {
          ...current,
          updated_at: nowIso,
        };
        if (args.p_provider != null) next.provider = args.p_provider;
        if (args.p_handle != null) next.handle = args.p_handle;
        if (args.p_clear_display_note) next.display_note = null;
        else if (args.p_display_note != null)
          next.display_note = args.p_display_note;
        if (args.p_is_default != null)
          next.is_default = Boolean(args.p_is_default);
        db.tables.settlement_handles[idx] = next;
        return { data: next, error: null };
      }
      return { data: null, error: null };
    }

    case "set_default_settlement_handle": {
      const id = String(args.p_handle_id || "");
      const userId = String(args.p_user_id || DEMO_USER_ID);
      for (const h of db.tables.settlement_handles) {
        if (h.user_id === userId) h.is_default = h.id === id;
      }
      return { data: { handle_id: id }, error: null };
    }

    case "close_billing_cycle_atomic":
      return {
        data: {
          billing_cycle_id: randomUUID(),
          auto_settlements_created: 0,
          locked_expense_count: 0,
        },
        error: null,
      };

    case "run_expense_report_query": {
      const groupIds = Array.isArray(args.p_group_ids)
        ? (args.p_group_ids as string[])
        : null;
      const cycleSlugs = Array.isArray(args.p_cycle_slugs)
        ? (args.p_cycle_slugs as string[])
        : null;
      const categories = Array.isArray(args.p_categories)
        ? (args.p_categories as string[])
        : null;
      const paidByIds = Array.isArray(args.p_paid_by_ids)
        ? (args.p_paid_by_ids as string[])
        : null;
      const splitMethods = Array.isArray(args.p_split_methods)
        ? (args.p_split_methods as string[])
        : null;
      const isLocked =
        typeof args.p_is_locked === "boolean" ? args.p_is_locked : null;
      const description =
        typeof args.p_description === "string" &&
        args.p_description.trim().length > 0
          ? args.p_description.trim().toLowerCase()
          : null;
      const dateFrom =
        typeof args.p_date_from === "string" && args.p_date_from.trim()
          ? args.p_date_from.trim()
          : null;
      const dateTo =
        typeof args.p_date_to === "string" && args.p_date_to.trim()
          ? args.p_date_to.trim()
          : null;
      const searchFields =
        Array.isArray(args.p_search_fields) && args.p_search_fields.length > 0
          ? (args.p_search_fields as string[])
          : ["description"];
      const groupBy = Array.isArray(args.p_group_by)
        ? (args.p_group_by as string[])
        : [];
      const sortField =
        typeof args.p_sort_field === "string"
          ? args.p_sort_field
          : groupBy.length > 0
            ? "SUM_AMOUNT"
            : "EXPENSE_DATE";
      const sortDirection = args.p_sort_direction === "ASC" ? "ASC" : "DESC";
      const page =
        typeof args.p_page === "number" && Number.isFinite(args.p_page)
          ? Math.max(1, Math.trunc(args.p_page))
          : 1;
      const pageSize =
        typeof args.p_page_size === "number" &&
        Number.isFinite(args.p_page_size)
          ? Math.max(1, Math.trunc(args.p_page_size))
          : 25;
      const exportAll = Boolean(args.p_export);

      const filtered = (db.tables.expense_reports ?? []).filter((e) => {
        if (groupIds?.length && !groupIds.includes(String(e.group_id ?? "")))
          return false;
        const rowCycleSlug = String(
          e.cycle_slug ?? String(e.expense_date ?? "").slice(0, 7),
        );
        if (cycleSlugs?.length && !cycleSlugs.includes(rowCycleSlug))
          return false;
        if (
          categories?.length &&
          !categories.includes(String(e.category ?? ""))
        )
          return false;
        if (paidByIds?.length && !paidByIds.includes(String(e.paid_by ?? "")))
          return false;
        if (
          splitMethods?.length &&
          !splitMethods.includes(String(e.split_method ?? ""))
        )
          return false;
        if (isLocked !== null && Boolean(e.is_locked) !== isLocked)
          return false;
        const expenseDate = String(e.expense_date ?? "");
        if (dateFrom && expenseDate < dateFrom) return false;
        if (dateTo && expenseDate > dateTo) return false;
        if (description) {
          const matchesAny = searchFields.some((field) => {
            if (field === "description") {
              return String(e.description ?? "")
                .toLowerCase()
                .includes(description);
            }
            if (field === "category") {
              return String(e.category ?? "")
                .toLowerCase()
                .includes(description);
            }
            if (field === "cycleSlug") {
              return String(e.cycle_slug ?? "")
                .toLowerCase()
                .includes(description);
            }
            if (field === "amountCents") {
              const cents = Number(e.amount_cents ?? 0);
              const decimal = (cents / 100).toFixed(2);
              return (
                decimal.toLowerCase().includes(description) ||
                String(cents).includes(description)
              );
            }
            return false;
          });
          if (!matchesAny) return false;
        }
        return true;
      });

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
          const dimFields: Record<string, string | number | boolean | null> =
            {};
          for (const dim of groupBy) {
            if (dim === "group_id") {
              dimFields.group_id = String(e.group_id ?? "");
              keyParts.push(String(dimFields.group_id));
            } else if (dim === "paid_by") {
              dimFields.paid_by_id = String(e.paid_by ?? "");
              keyParts.push(String(dimFields.paid_by_id));
            } else if (dim === "category") {
              dimFields.category = String(e.category ?? "");
              keyParts.push(String(dimFields.category));
            } else if (dim === "cycle_slug") {
              dimFields.cycle_slug = expDate.slice(0, 7);
              keyParts.push(String(dimFields.cycle_slug));
            } else if (dim === "split_method") {
              dimFields.split_method = String(e.split_method ?? "EQUAL");
              keyParts.push(String(dimFields.split_method));
            } else if (dim === "is_locked") {
              dimFields.is_locked = Boolean(e.is_locked);
              keyParts.push(String(dimFields.is_locked));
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
            if (expDate > existing.maxExpenseDate)
              existing.maxExpenseDate = expDate;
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
          avg_amount_cents:
            b.count > 0 ? Math.round(b.sumAmountCents / b.count) : 0,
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
            expense_id: String(e.expense_id ?? e.id ?? ""),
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
        return asc ? (av < bv ? -1 : 1) : av < bv ? 1 : -1;
      });

      const lastSyncedAt = filtered.reduce<string | null>((latest, row) => {
        const synced = typeof row.synced_at === "string" ? row.synced_at : null;
        if (!synced) return latest;
        if (!latest || synced > latest) return synced;
        return latest;
      }, null);

      const pagedRows = exportAll
        ? allRows
        : allRows.slice((page - 1) * pageSize, page * pageSize);
      return {
        data: {
          rows: pagedRows,
          total_count: allRows.length,
          truncated: false,
          last_synced_at: lastSyncedAt,
        },
        error: null,
      };
    }

    case "verify_receipt_upload_access": {
      const groupId = String(args.p_group_id || "");
      const group = db.tables.groups.find((g) => g.id === groupId);
      if (!group)
        return {
          data: null,
          error: { message: "GROUP_NOT_FOUND", code: "P0002" },
        };
      const settings = db.tables.group_settings.find(
        (s) => s.group_id === groupId,
      );
      return {
        data: {
          group_status: String(group.status ?? "ACTIVE"),
          allow_any_member_add_expense:
            settings?.allow_any_member_add_expense !== undefined
              ? Boolean(settings.allow_any_member_add_expense)
              : true,
        },
        error: null,
      };
    }

    case "get_group_invite_context_by_slug": {
      const group = db.tables.groups.find(
        (g) => g.slug === String(args.p_slug || ""),
      );
      if (!group)
        return {
          data: null,
          error: { message: "GROUP_NOT_FOUND", code: "P0002" },
        };
      return {
        data: {
          id: String(group.id),
          name: String(group.name ?? ""),
          slug: String(group.slug ?? ""),
          group_type: String(group.group_type ?? "RESIDENTIAL"),
          status: String(group.status ?? "ACTIVE"),
          base_currency: String(group.base_currency ?? "USD"),
          split_mode: String(group.split_mode ?? "EQUAL"),
          invite_token_version: Number(group.invite_token_version ?? 1),
        },
        error: null,
      };
    }

    case "create_group_invite_atomic": {
      const groupId = String(args.p_group_id || "");
      const group = db.tables.groups.find((g) => g.id === groupId);
      if (!group)
        return {
          data: null,
          error: { message: "GROUP_NOT_FOUND", code: "P0002" },
        };
      if (String(group.status ?? "ACTIVE") === "ARCHIVED") {
        return {
          data: null,
          error: { message: "GROUP_ARCHIVED", code: "P0001" },
        };
      }
      const expiresAt = String(
        args.p_expires_at ||
          new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
      );
      const expiresInMs = Math.max(1000, Date.parse(expiresAt) - Date.now());
      const token =
        typeof args.p_token === "string" && args.p_token.trim().length > 0
          ? args.p_token.trim()
          : createSignedInviteToken({
              groupId: String(group.id),
              slug: String(group.slug ?? ""),
              version: Number(group.invite_token_version ?? 1),
              issuedAtMs: Date.now(),
              expiresInMs,
            });
      const invite: Record<string, unknown> = {
        id: randomUUID(),
        group_id: String(group.id),
        invited_email: String(args.p_invited_email || "")
          .trim()
          .toLowerCase(),
        invited_by: String(args.p_user_id || DEMO_USER_ID),
        token,
        status: "PENDING",
        expires_at: expiresAt,
        created_at: nowIso,
      };
      db.tables.group_invites.push(invite);
      return {
        data: { invite, group_slug: String(group.slug ?? "") },
        error: null,
      };
    }

    case "accept_group_invite_atomic": {
      const slug = String(args.p_slug || "");
      const userId = String(args.p_user_id || DEMO_USER_ID);
      const token = String(args.p_token || "");
      const group = db.tables.groups.find((g) => g.slug === slug);
      if (!group)
        return {
          data: null,
          error: { message: "GROUP_NOT_FOUND", code: "P0002" },
        };
      if (String(group.status ?? "ACTIVE") === "ARCHIVED") {
        return {
          data: null,
          error: { message: "GROUP_ARCHIVED", code: "P0001" },
        };
      }
      if (
        typeof args.p_token_version === "number" &&
        Number(group.invite_token_version ?? 1) !== args.p_token_version
      ) {
        return { data: { rejected_code: "REVOKED" }, error: null };
      }
      const invite = db.tables.group_invites.find((i) => i.token === token);
      if (invite && String(invite.status ?? "PENDING") !== "PENDING") {
        return {
          data: null,
          error: { message: "INVITE_NOT_PENDING", code: "P0001" },
        };
      }
      let member = db.tables.group_members.find(
        (m) => m.group_id === group.id && m.user_id === userId,
      );
      if (!member) {
        member = {
          group_id: group.id,
          user_id: userId,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 0,
          share_units: 1,
          joined_at: nowIso,
        };
        db.tables.group_members.push(member);
      }
      if (invite) invite.status = "ACCEPTED";
      return {
        data: {
          group_id: String(group.id),
          slug: String(group.slug ?? slug),
          status: String(group.status ?? "ACTIVE"),
          joined_share_percentage: Number(member.share_percentage ?? 0),
        },
        error: null,
      };
    }

    case "create_reminder_atomic": {
      const groupId = String(args.p_group_id || "");
      const creditorId = String(args.p_creditor_id || "");
      const debtorId = String(args.p_debtor_id || "");
      const channel = String(args.p_channel || "PUSH");
      const sentAfter = String(args.p_sent_after || "");
      if (creditorId === debtorId)
        return {
          data: null,
          error: { message: "SELF_REMINDER_NOT_ALLOWED", code: "P0001" },
        };
      const hasDebt = (db.tables.group_debts ?? []).some(
        (d) =>
          String(d.group_id ?? "") === groupId &&
          String(d.recipient_id ?? "") === creditorId &&
          String(d.payer_id ?? "") === debtorId &&
          Number(d.amount_cents ?? 0) > 0,
      );
      if (!hasDebt)
        return {
          data: null,
          error: { message: "NO_POSITIVE_DEBT", code: "P0001" },
        };
      const cooldown = (db.tables.reminder_logs ?? []).find(
        (r) =>
          String(r.group_id ?? "") === groupId &&
          String(r.creditor_id ?? "") === creditorId &&
          String(r.debtor_id ?? "") === debtorId &&
          String(r.sent_at ?? "") >= sentAfter,
      );
      if (cooldown)
        return {
          data: {
            rate_limited: true,
            cooldown_sent_at: String(cooldown.sent_at),
          },
          error: null,
        };
      const reminder: Record<string, unknown> = {
        id: randomUUID(),
        group_id: groupId,
        creditor_id: creditorId,
        debtor_id: debtorId,
        channel,
        sent_at: nowIso,
      };
      db.tables.reminder_logs.push(reminder);
      return { data: { rate_limited: false, reminder }, error: null };
    }

    case "create_reminders_batch_atomic": {
      const creditorId = String(args.p_creditor_id || "");
      const sentAfter = String(args.p_sent_after || "");
      const targets = Array.isArray(args.p_targets)
        ? (args.p_targets as Array<Record<string, unknown>>)
        : [];
      const sent: Array<Record<string, unknown>> = [];
      const rateLimited: Array<{ group_id: string; debtor_id: string }> = [];
      const failed: Array<{
        group_id: string;
        debtor_id: string;
        reason: string;
      }> = [];
      for (const target of targets) {
        const groupId = String(target.group_id || "");
        const debtorId = String(target.debtor_id || "");
        const channel = String(target.channel || "PUSH");
        const membership = db.tables.group_members.find(
          (m) => m.group_id === groupId && m.user_id === creditorId,
        );
        if (!membership) {
          failed.push({
            group_id: groupId,
            debtor_id: debtorId,
            reason: "RECORD_NOT_FOUND",
          });
        } else if (String(membership.status ?? "") !== "ACTIVE") {
          failed.push({
            group_id: groupId,
            debtor_id: debtorId,
            reason: "GROUP_MEMBER_REQUIRED",
          });
        } else if (creditorId === debtorId) {
          failed.push({
            group_id: groupId,
            debtor_id: debtorId,
            reason: "SELF_REMINDER_NOT_ALLOWED",
          });
        } else if (
          !(db.tables.group_debts ?? []).some(
            (d) =>
              String(d.group_id ?? "") === groupId &&
              String(d.recipient_id ?? "") === creditorId &&
              String(d.payer_id ?? "") === debtorId &&
              Number(d.amount_cents ?? 0) > 0,
          )
        ) {
          failed.push({
            group_id: groupId,
            debtor_id: debtorId,
            reason: "DOMAIN_CONFLICT",
          });
        } else if (
          (db.tables.reminder_logs ?? []).some(
            (r) =>
              String(r.group_id ?? "") === groupId &&
              String(r.creditor_id ?? "") === creditorId &&
              String(r.debtor_id ?? "") === debtorId &&
              String(r.sent_at ?? "") >= sentAfter,
          )
        ) {
          rateLimited.push({ group_id: groupId, debtor_id: debtorId });
        } else {
          const reminder: Record<string, unknown> = {
            id: randomUUID(),
            group_id: groupId,
            creditor_id: creditorId,
            debtor_id: debtorId,
            channel,
            sent_at: nowIso,
          };
          db.tables.reminder_logs.push(reminder);
          sent.push(reminder);
        }
      }
      return { data: { sent, rate_limited: rateLimited, failed }, error: null };
    }

    case "claim_report_outbox_batch":
      return { data: [], error: null };

    case "process_report_outbox_batch_atomic":
      return {
        data: processMockReportOutboxBatch(db, args, nowIso),
        error: null,
      };

    default:
      return { data: null, error: null };
  }
}
