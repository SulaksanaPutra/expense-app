import type {
  SettingsExportFormat,
  SettingsExportResource,
} from "@/dto/settings";
import {
  buildFullLedgerCsv,
  evaluateExpenseLockAndSettlement,
  getUserShareCents,
  type ExpenseBillingCycleRecord,
  type ExpenseLedgerRecord,
  type ExpenseSettlementRecord,
  type FullLedgerCsvSettlementItem,
} from "@/services/expenses/ledger";
import { formatMinorUnits, formatMinorUnitsDecimal } from "@/utils/money";
import type { SettingsSupabaseClient } from "./settlement-handles";

export async function buildFullLedgerExport(
  supabase: SettingsSupabaseClient,
  userId: string,
  format?: SettingsExportFormat,
): Promise<({ ok: true } & SettingsExportResource) | { ok: false; message: string }> {
  const { data: membershipRows, error: memErr } = await supabase
    .from("group_members")
    .select("group_id")
    .eq("user_id", userId);

  if (memErr) {
    return {
      ok: false,
      message:
        memErr.message || "Unable to verify group memberships for export.",
    };
  }

  const memberGroupIds = Array.from(
    new Set((membershipRows ?? []).map((m) => m.group_id)),
  );

  const wantCsv = !format || format === "csv";
  const wantJson = !format || format === "json";

  if (memberGroupIds.length === 0) {
    const emptyJson = wantJson
      ? JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            userId,
            groups: [],
            expenses: [],
            settlements: [],
          },
          null,
          2,
        )
      : "";
    return {
      ok: true,
      csv: wantCsv
        ? buildFullLedgerCsv({
            expenses: [],
            settlements: [],
            currentUserId: userId,
          })
        : "",
      json: emptyJson,
    };
  }

  const { data: groups, error: groupErr } = await supabase
    .from("groups")
    .select(
      "id, name, slug, group_type, status, base_currency, billing_cycle_anchor_day",
    )
    .in("id", memberGroupIds)
    .order("created_at", { ascending: true });

  if (groupErr) {
    return {
      ok: false,
      message: groupErr.message || "Unable to load groups for export.",
    };
  }

  const groupList = groups ?? [];
  const groupIds = groupList.map((g) => g.id);

  if (groupIds.length === 0) {
    const emptyJson = wantJson
      ? JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            userId,
            groups: [],
            expenses: [],
            settlements: [],
          },
          null,
          2,
        )
      : "";
    return {
      ok: true,
      csv: wantCsv
        ? buildFullLedgerCsv({
            expenses: [],
            settlements: [],
            currentUserId: userId,
          })
        : "",
      json: emptyJson,
    };
  }

  const [
    { data: expenseRows, error: expErr },
    { data: settlementRows, error: setErr },
    billingCyclesRes,
  ] = await Promise.all([
    supabase
      .from("expenses")
      .select("*")
      .in("group_id", groupIds)
      .is("deleted_at", null)
      .order("expense_date", { ascending: false }),
    supabase
      .from("settlements")
      .select("*")
      .in("group_id", groupIds)
      .order("settled_at", { ascending: false }),
    Promise.resolve(
      supabase
        .from("billing_cycles")
        .select("id, group_id, period_start, period_end, status")
        .in("group_id", groupIds),
    ).catch(() => ({ data: null, error: null })),
  ]);

  if (expErr || setErr) {
    return {
      ok: false,
      message:
        expErr?.message || setErr?.message || "Unable to export ledger history.",
    };
  }

  const relatedUserIds = Array.from(
    new Set([
      ...(expenseRows ?? []).map((e) => e.paid_by),
      ...(settlementRows ?? []).map((s) => s.payer_id),
      ...(settlementRows ?? []).map((s) => s.recipient_id),
    ]),
  );
  const usersById = new Map<string, string>();
  if (relatedUserIds.length > 0) {
    const { data: userRows } = await supabase
      .from("users")
      .select("id, full_name")
      .in("id", relatedUserIds);
    for (const u of userRows ?? []) {
      usersById.set(u.id, u.full_name || "Member");
    }
  }

  const groupMap = new Map(groupList.map((g) => [g.id, g]));
  const billingCycles: ExpenseBillingCycleRecord[] = (
    billingCyclesRes?.data ?? []
  ).map((bc) => ({
    id: bc.id,
    groupId: bc.group_id,
    periodStart: bc.period_start,
    periodEnd: bc.period_end,
    status: bc.status,
  }));

  const settlementRecords: ExpenseSettlementRecord[] = (settlementRows ?? []).map(
    (s) => ({
      id: s.id,
      groupId: s.group_id,
      payerId: s.payer_id,
      recipientId: s.recipient_id,
      amountCents: Math.trunc(Number(s.amount_cents)),
      currency: s.currency,
      settledAt: s.settled_at,
      status:
        (s as { status?: string | null }).status === "PENDING_CONFIRMATION"
          ? "PENDING_CONFIRMATION"
          : (s as { status?: string | null }).status === "CONFIRMED"
            ? "CONFIRMED"
            : undefined,
    }),
  );

  const ledgerRecords: ExpenseLedgerRecord[] = (expenseRows ?? []).map((row) => {
    const group = groupMap.get(row.group_id);
    const baseCurrency = (
      group?.base_currency ||
      row.currency ||
      "USD"
    ).toUpperCase();
    const breakdown: ExpenseLedgerRecord["splitBreakdown"] = Array.isArray(
      row.split_breakdown,
    )
      ? (row.split_breakdown as unknown as ExpenseLedgerRecord["splitBreakdown"])
      : [];
    const lockEval = evaluateExpenseLockAndSettlement({
      expense: {
        id: row.id,
        groupId: row.group_id,
        paidBy: row.paid_by,
        expenseDate: row.expense_date,
        isLocked: Boolean(row.is_locked),
        splitBreakdown: breakdown,
      },
      currentUserId: userId,
      billingCycles,
      settlements: settlementRecords,
    });

    return {
      id: row.id,
      groupId: row.group_id,
      groupName: group?.name ?? "Split Group",
      groupBaseCurrency: baseCurrency,
      groupBillingAnchorDay: group?.billing_cycle_anchor_day ?? 1,
      createdBy: row.created_by,
      paidBy: row.paid_by,
      payerName: usersById.get(row.paid_by) ?? "Member",
      description: row.description,
      category: row.category,
      expenseDate: row.expense_date,
      amountCents: Math.trunc(Number(row.amount_cents)),
      currency: baseCurrency,
      originalAmountCents: null,
      originalCurrency: null,
      exchangeRate: null,
      exchangeRateSource: null,
      splitMethod: row.split_method,
      splitBreakdown: breakdown,
      receiptUrl: row.receipt_url ?? null,
      isRecurringGenerated: false,
      recurringRuleId: null,
      adjustmentForExpenseId: row.adjustment_for_expense_id ?? null,
      isLocked: lockEval.isLocked,
      isCycleClosed: lockEval.isCycleClosed,
      isSettledByWatermark: lockEval.isSettledByWatermark,
      isSettledForUser: lockEval.isSettledForUser,
    };
  });

  const csvSettlements: FullLedgerCsvSettlementItem[] = wantCsv
    ? (settlementRows ?? [])
        .filter(
          (s) =>
            (s as { status?: string | null }).status !== "PENDING_CONFIRMATION",
        )
        .map((s) => {
          const group = groupMap.get(s.group_id);
          const baseCurrency = (
            group?.base_currency ||
            s.currency ||
            "USD"
          ).toUpperCase();
          return {
            id: s.id,
            groupId: s.group_id,
            groupName: group?.name ?? "Split Group",
            groupBaseCurrency: baseCurrency,
            payerId: s.payer_id,
            payerName: usersById.get(s.payer_id) ?? "Member",
            recipientId: s.recipient_id,
            recipientName: usersById.get(s.recipient_id) ?? "Member",
            amountCents: Math.trunc(Number(s.amount_cents)),
            paymentRail: s.payment_rail,
            settledAt: s.settled_at,
          };
        })
    : [];

  const csv = wantCsv
    ? buildFullLedgerCsv({
        expenses: ledgerRecords,
        settlements: csvSettlements,
        currentUserId: userId,
      })
    : "";

  const ledgerById = new Map(ledgerRecords.map((r) => [r.id, r]));
  const jsonExpenses = wantJson
    ? (expenseRows ?? []).map((row) => {
        const ledger = ledgerById.get(row.id);
        const group = groupMap.get(row.group_id);
        const baseCurrency = (
          group?.base_currency ||
          row.currency ||
          "USD"
        ).toUpperCase();
        const amountCents = Math.trunc(Number(row.amount_cents));
        const shareCents = ledger ? getUserShareCents(ledger, userId) : 0;
        const status = ledger?.isLocked
          ? "LOCKED"
          : ledger?.isSettledForUser
            ? "Settled"
            : "Pending";

        return {
          ...row,
          amount_cents: amountCents,
          currency: baseCurrency,
          base_currency: baseCurrency,
          group_name: group?.name ?? "Split Group",
          payer_name: usersById.get(row.paid_by) ?? "Member",
          amount_formatted: formatMinorUnits(amountCents, baseCurrency),
          amount_decimal: formatMinorUnitsDecimal(amountCents, baseCurrency),
          your_share_cents: shareCents,
          your_share_formatted: formatMinorUnits(shareCents, baseCurrency),
          your_share_decimal: formatMinorUnitsDecimal(shareCents, baseCurrency),
          status,
          fx_audit: null,
        };
      })
    : [];

  const jsonSettlements = wantJson
    ? (settlementRows ?? []).map((s) => {
        const group = groupMap.get(s.group_id);
        const baseCurrency = (
          group?.base_currency ||
          s.currency ||
          "USD"
        ).toUpperCase();
        const amountCents = Math.trunc(Number(s.amount_cents));
        return {
          ...s,
          amount_cents: amountCents,
          currency: baseCurrency,
          base_currency: baseCurrency,
          group_name: group?.name ?? "Split Group",
          payer_name: usersById.get(s.payer_id) ?? "Member",
          recipient_name: usersById.get(s.recipient_id) ?? "Member",
          amount_formatted: formatMinorUnits(amountCents, baseCurrency),
          amount_decimal: formatMinorUnitsDecimal(amountCents, baseCurrency),
        };
      })
    : [];

  const json = wantJson
    ? JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          userId,
          groups: groupList,
          expenses: jsonExpenses,
          settlements: jsonSettlements,
        },
        null,
        2,
      )
    : "";

  return { ok: true, csv, json };
}
