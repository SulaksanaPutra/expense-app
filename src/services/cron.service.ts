import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/dto/common";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";
import type {
  GroupStatus,
  NotificationInsert,
  SettlementInsert,
  SplitBreakdownItem,
} from "@/types";
import type { Database } from "@/types/database";
import {
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

export interface RunCycleResetCronRequest {
  bearerToken?: string | null;
  runDate?: string;
  groupId?: string;
  nowIso?: string;
}

export type CycleReminderAction =
  | "SENT"
  | "ALREADY_SENT"
  | "SKIPPED_DISABLED"
  | "SKIPPED_CYCLE_CLOSED"
  | "NOT_DUE";

export type CycleResetAction =
  | "AUTO_CLOSED_AND_SETTLED"
  | "AUTO_CLOSED_ZERO_BALANCE"
  | "ALREADY_CLOSED"
  | "SKIPPED_MANUAL_CLOSE"
  | "NOT_DUE";

export interface CycleResetGroupOutcome {
  groupId: string;
  groupName: string;
  cycleResetDay: number;
  autoSettleOnReset: boolean;
  sendCycleCloseReminders: boolean;
  reminderAction: CycleReminderAction;
  remindersSentCount: number;
  cycleResetAction: CycleResetAction;
  billingCycleId?: string;
  periodStart?: string;
  periodEnd?: string;
  lockedExpenseCount: number;
  autoSettlementsCreated: number;
  autoSettledTotalCents: number;
}

export interface CycleResetRunOutput {
  runDate: string;
  evaluatedGroups: number;
  remindersSent: number;
  reminderGroupsNotified: number;
  reminderGroupsSkippedAlreadySent: number;
  reminderGroupsSkippedDisabled: number;
  cyclesClosed: number;
  cyclesAlreadyClosed: number;
  manualGroupsLeftOpen: number;
  lockedExpenses: number;
  autoSettlementsCreated: number;
  autoSettledTotalCents: number;
  outcomes: CycleResetGroupOutcome[];
}

interface CycleWindowTarget {
  periodStart: string;
  periodEnd: string;
  cycleSlug: string;
  resetDateIso: string;
}

interface CandidateGroupRow {
  id: string;
  name: string;
  status: GroupStatus;
  base_currency: string;
  billing_cycle_anchor_day: number;
  cycle_reset_day?: number | null;
  auto_settle_on_reset?: boolean | null;
  send_cycle_close_reminders?: boolean | null;
}

interface SimplifiedDebtEdge {
  payerId: string;
  recipientId: string;
  amountCents: number;
}

function safeCompareSecret(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

export function isValidIsoDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map((part) => Number.parseInt(part, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function clampCycleResetDay(day: number | null | undefined): number {
  if (typeof day !== "number" || !Number.isFinite(day)) return 1;
  return Math.min(Math.max(Math.trunc(day), 1), 28);
}

function parseIsoDateUtc(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map((part) => Number.parseInt(part, 10));
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
}

function addUtcDays(isoDate: string, days: number): string {
  const dt = parseIsoDateUtc(isoDate);
  dt.setUTCDate(dt.getUTCDate() + Math.trunc(days));
  return dt.toISOString().slice(0, 10);
}

function isCycleResetDay(runDateIso: string, resetDay: number): boolean {
  if (!isValidIsoDateString(runDateIso)) return false;
  const safeResetDay = clampCycleResetDay(resetDay);
  const dt = parseIsoDateUtc(runDateIso);
  return dt.getUTCDate() === safeResetDay;
}

function getCycleClosingOnResetDate(
  resetDateIso: string,
  resetDay: number,
): CycleWindowTarget {
  const safeResetDay = clampCycleResetDay(resetDay);
  const resetDate = parseIsoDateUtc(resetDateIso);
  const periodStartDate = new Date(
    Date.UTC(
      resetDate.getUTCFullYear(),
      resetDate.getUTCMonth() - 1,
      safeResetDay,
      0,
      0,
      0,
      0,
    ),
  );
  const periodStart = periodStartDate.toISOString().slice(0, 10);
  const periodEnd = addUtcDays(resetDateIso, -1);
  const cycleSlug = periodStart.slice(0, 7);

  return {
    periodStart,
    periodEnd,
    cycleSlug,
    resetDateIso,
  };
}

function getPreCloseReminderTarget(
  runDateIso: string,
  resetDay: number,
): CycleWindowTarget | null {
  if (!isValidIsoDateString(runDateIso)) return null;
  const targetResetDateIso = addUtcDays(runDateIso, 2);
  if (!isCycleResetDay(targetResetDateIso, resetDay)) {
    return null;
  }
  return getCycleClosingOnResetDate(targetResetDateIso, resetDay);
}

function buildCycleCloseReminderDedupeKey(
  groupId: string,
  periodEnd: string,
  userId: string,
): string {
  return `cycle-close-reminder:${groupId}:${periodEnd}:${userId}`;
}

function isUniqueViolationError(
  error: { code?: string; message?: string } | null,
): boolean {
  if (!error) return false;
  if (error.code === "23505") return true;
  const msg = (error.message ?? "").toLowerCase();
  return msg.includes("duplicate key") || msg.includes("unique constraint");
}

function computeBipartiteSimplifiedDebts(params: {
  memberIds: string[];
  expenses: Array<{
    paid_by: string;
    amount_cents: number;
    split_breakdown: unknown;
  }>;
  settlements: Array<{
    payer_id: string;
    recipient_id: string;
    amount_cents: number;
  }>;
}): SimplifiedDebtEdge[] {
  const netByUser = new Map<string, number>();
  for (const uid of params.memberIds) {
    netByUser.set(uid, 0);
  }

  for (const exp of params.expenses) {
    const amountCents = Math.trunc(Number(exp.amount_cents));
    netByUser.set(exp.paid_by, (netByUser.get(exp.paid_by) ?? 0) + amountCents);
    const breakdown = Array.isArray(exp.split_breakdown)
      ? (exp.split_breakdown as SplitBreakdownItem[])
      : [];
    for (const part of breakdown) {
      if (!part || typeof part.user_id !== "string") continue;
      netByUser.set(
        part.user_id,
        (netByUser.get(part.user_id) ?? 0) - Math.trunc(part.share_cents ?? 0),
      );
    }
  }

  for (const s of params.settlements) {
    const amountCents = Math.trunc(Number(s.amount_cents));
    netByUser.set(s.payer_id, (netByUser.get(s.payer_id) ?? 0) + amountCents);
    netByUser.set(
      s.recipient_id,
      (netByUser.get(s.recipient_id) ?? 0) - amountCents,
    );
  }

  const debtors: Array<{ userId: string; amount: number }> = [];
  const creditors: Array<{ userId: string; amount: number }> = [];

  for (const [userId, balance] of netByUser.entries()) {
    if (balance < 0) debtors.push({ userId, amount: -balance });
    else if (balance > 0) creditors.push({ userId, amount: balance });
  }

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const edges: SimplifiedDebtEdge[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    if (pay > 0) {
      edges.push({
        payerId: debtors[i].userId,
        recipientId: creditors[j].userId,
        amountCents: pay,
      });
    }
    debtors[i].amount -= pay;
    creditors[j].amount -= pay;
    if (debtors[i].amount === 0) i += 1;
    if (creditors[j].amount === 0) j += 1;
  }

  return edges;
}

async function executeCycleReset(
  supabase: SupabaseClient<Database>,
  options: {
    runDate: string;
    groupId?: string;
    groupIds?: string[];
    nowIso: string;
  },
): Promise<ActionResult<CycleResetRunOutput>> {
  const { runDate, groupId, groupIds, nowIso } = options;

  let groupQuery = supabase
    .from("groups")
    .select(
      "id, name, status, base_currency, billing_cycle_anchor_day, cycle_reset_day, auto_settle_on_reset, send_cycle_close_reminders",
    )
    .neq("status", "ARCHIVED");

  if (groupId) {
    groupQuery = groupQuery.eq("id", groupId);
  } else if (groupIds) {
    if (groupIds.length === 0) {
      return {
        ok: true,
        data: {
          runDate,
          evaluatedGroups: 0,
          remindersSent: 0,
          reminderGroupsNotified: 0,
          reminderGroupsSkippedAlreadySent: 0,
          reminderGroupsSkippedDisabled: 0,
          cyclesClosed: 0,
          cyclesAlreadyClosed: 0,
          manualGroupsLeftOpen: 0,
          lockedExpenses: 0,
          autoSettlementsCreated: 0,
          autoSettledTotalCents: 0,
          outcomes: [],
        },
      };
    }
    groupQuery = groupQuery.in("id", groupIds);
  }

  const { data: rawGroups, error: groupsError } = await groupQuery;
  if (groupsError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        groupsError.message || "Unable to load groups for cycle reset.",
    };
  }

  const groups = ((rawGroups ?? []) as CandidateGroupRow[]).filter(
    (g) => g.status !== "ARCHIVED",
  );

  const summary: CycleResetRunOutput = {
    runDate,
    evaluatedGroups: groups.length,
    remindersSent: 0,
    reminderGroupsNotified: 0,
    reminderGroupsSkippedAlreadySent: 0,
    reminderGroupsSkippedDisabled: 0,
    cyclesClosed: 0,
    cyclesAlreadyClosed: 0,
    manualGroupsLeftOpen: 0,
    lockedExpenses: 0,
    autoSettlementsCreated: 0,
    autoSettledTotalCents: 0,
    outcomes: [],
  };

  for (const group of groups) {
    const cycleResetDay = clampCycleResetDay(
      group.cycle_reset_day ?? group.billing_cycle_anchor_day ?? 1,
    );
    const autoSettleOnReset = group.auto_settle_on_reset !== false;
    const sendCycleCloseReminders = group.send_cycle_close_reminders !== false;

    const outcome: CycleResetGroupOutcome = {
      groupId: group.id,
      groupName: group.name,
      cycleResetDay,
      autoSettleOnReset,
      sendCycleCloseReminders,
      reminderAction: "NOT_DUE",
      remindersSentCount: 0,
      cycleResetAction: "NOT_DUE",
      lockedExpenseCount: 0,
      autoSettlementsCreated: 0,
      autoSettledTotalCents: 0,
    };

    // 1. 48-hour pre-close reminder
    const reminderTarget = getPreCloseReminderTarget(runDate, cycleResetDay);
    if (reminderTarget) {
      outcome.periodStart = reminderTarget.periodStart;
      outcome.periodEnd = reminderTarget.periodEnd;

      if (!sendCycleCloseReminders) {
        outcome.reminderAction = "SKIPPED_DISABLED";
        summary.reminderGroupsSkippedDisabled += 1;
      } else {
        const { data: existingReminderCycle } = await supabase
          .from("billing_cycles")
          .select("id, status")
          .eq("group_id", group.id)
          .eq("period_start", reminderTarget.periodStart)
          .eq("period_end", reminderTarget.periodEnd)
          .maybeSingle();

        if (existingReminderCycle?.status === "CLOSED") {
          outcome.reminderAction = "SKIPPED_CYCLE_CLOSED";
        } else {
          const { data: activeMembers, error: membersError } = await supabase
            .from("group_members")
            .select("user_id, status")
            .eq("group_id", group.id)
            .eq("status", "ACTIVE");

          if (membersError) {
            return {
              ok: false,
              status: 500,
              code: "SERVER_ERROR",
              error:
                membersError.message ||
                "Unable to load group members for reminder.",
            };
          }

          const activeUserIds = (activeMembers ?? []).map((m) => m.user_id);
          if (activeUserIds.length > 0) {
            const href = `/expenses?group=${encodeURIComponent(group.id)}&cycle=${encodeURIComponent(reminderTarget.cycleSlug)}`;
            const { data: existingNotifs } = await supabase
              .from("notifications")
              .select("id, user_id, dedupe_key, href")
              .eq("group_id", group.id)
              .eq("type", "CYCLE_CLOSE_REMINDER");

            const alreadyKeys = new Set<string>();
            const alreadyUsersForHref = new Set<string>();
            for (const row of existingNotifs ?? []) {
              if (row.dedupe_key) alreadyKeys.add(row.dedupe_key);
              if (row.href === href) alreadyUsersForHref.add(row.user_id);
            }

            const recipients = activeUserIds.filter((uid) => {
              const key = buildCycleCloseReminderDedupeKey(
                group.id,
                reminderTarget.periodEnd,
                uid,
              );
              return !alreadyKeys.has(key) && !alreadyUsersForHref.has(uid);
            });

            if (recipients.length === 0) {
              outcome.reminderAction = "ALREADY_SENT";
              summary.reminderGroupsSkippedAlreadySent += 1;
            } else {
              const description = autoSettleOnReset
                ? `${group.name} billing cycle (${reminderTarget.periodStart} to ${reminderTarget.periodEnd}) closes in 48 hours on ${reminderTarget.resetDateIso}. Open simplified balances will auto-settle on reset.`
                : `${group.name} billing cycle (${reminderTarget.periodStart} to ${reminderTarget.periodEnd}) closes in 48 hours on ${reminderTarget.resetDateIso}. Review and settle open balances before close.`;

              const payloads: NotificationInsert[] = recipients.map((uid) => ({
                id: crypto.randomUUID(),
                user_id: uid,
                group_id: group.id,
                actor_id: null,
                expense_id: null,
                revision_id: null,
                type: "CYCLE_CLOSE_REMINDER",
                title: "Billing cycle closes in 48 hours",
                description,
                delta_cents: null,
                currency: group.base_currency,
                href,
                dedupe_key: buildCycleCloseReminderDedupeKey(
                  group.id,
                  reminderTarget.periodEnd,
                  uid,
                ),
                is_read: false,
                created_at: nowIso,
              }));

              const { error: insertNotifError } = await supabase
                .from("notifications")
                .insert(payloads);

              if (
                insertNotifError &&
                !isUniqueViolationError(insertNotifError)
              ) {
                return {
                  ok: false,
                  status: 500,
                  code: "SERVER_ERROR",
                  error:
                    insertNotifError.message ||
                    "Failed to persist cycle-close reminder notifications.",
                };
              }

              if (
                insertNotifError &&
                isUniqueViolationError(insertNotifError)
              ) {
                outcome.reminderAction = "ALREADY_SENT";
                summary.reminderGroupsSkippedAlreadySent += 1;
              } else {
                outcome.reminderAction = "SENT";
                outcome.remindersSentCount = payloads.length;
                summary.remindersSent += payloads.length;
                summary.reminderGroupsNotified += 1;
              }
            }
          } else {
            outcome.reminderAction = "ALREADY_SENT";
          }
        }
      }
    }

    // 2. Cycle reset auto-close
    if (isCycleResetDay(runDate, cycleResetDay)) {
      const closingCycle = getCycleClosingOnResetDate(runDate, cycleResetDay);
      outcome.periodStart = closingCycle.periodStart;
      outcome.periodEnd = closingCycle.periodEnd;

      if (!autoSettleOnReset) {
        outcome.cycleResetAction = "SKIPPED_MANUAL_CLOSE";
        summary.manualGroupsLeftOpen += 1;
      } else {
        const { data: existingCycle, error: existingCycleError } =
          await supabase
            .from("billing_cycles")
            .select("*")
            .eq("group_id", group.id)
            .eq("period_start", closingCycle.periodStart)
            .eq("period_end", closingCycle.periodEnd)
            .maybeSingle();

        if (existingCycleError) {
          return {
            ok: false,
            status: 500,
            code: "SERVER_ERROR",
            error:
              existingCycleError.message ||
              "Unable to verify billing cycle status.",
          };
        }

        if (existingCycle?.status === "CLOSED") {
          outcome.cycleResetAction = "ALREADY_CLOSED";
          outcome.billingCycleId = existingCycle.id;
          summary.cyclesAlreadyClosed += 1;
        } else {
          const [membersRes, expensesRes, settlementsRes] = await Promise.all([
            supabase
              .from("group_members")
              .select("user_id")
              .eq("group_id", group.id),
            supabase
              .from("expenses")
              .select(
                "id, group_id, paid_by, amount_cents, expense_date, split_breakdown, is_locked, deleted_at",
              )
              .eq("group_id", group.id)
              .is("deleted_at", null),
            supabase
              .from("settlements")
              .select(
                "id, group_id, payer_id, recipient_id, amount_cents, settled_at, status, payment_rail",
              )
              .eq("group_id", group.id),
          ]);

          if (membersRes.error || expensesRes.error || settlementsRes.error) {
            return {
              ok: false,
              status: 500,
              code: "SERVER_ERROR",
              error:
                membersRes.error?.message ||
                expensesRes.error?.message ||
                settlementsRes.error?.message ||
                "Unable to load group ledger for cycle reset.",
            };
          }

          const memberIds = (membersRes.data ?? []).map((m) => m.user_id);
          const allExpenses = (expensesRes.data ?? []).filter(
            (e) => e.deleted_at === null,
          );
          const expensesThroughEnd = allExpenses.filter(
            (e) =>
              new Date(e.expense_date).toISOString().slice(0, 10) <=
              closingCycle.periodEnd,
          );
          const expensesInPeriod = allExpenses.filter((e) => {
            const d = new Date(e.expense_date).toISOString().slice(0, 10);
            return d >= closingCycle.periodStart && d <= closingCycle.periodEnd;
          });

          const periodEndCutoffIso = `${closingCycle.periodEnd}T23:59:59.999Z`;
          const settlementsThroughEnd = (settlementsRes.data ?? []).filter(
            (s) =>
              (s as { status?: string | null }).status !==
                "PENDING_CONFIRMATION" &&
              (!s.settled_at || s.settled_at <= periodEndCutoffIso),
          );

          const simplifiedEdges = computeBipartiteSimplifiedDebts({
            memberIds,
            expenses: expensesThroughEnd,
            settlements: settlementsThroughEnd,
          });

          let autoSettledTotalCents = 0;
          let autoSettlementsCreated = 0;

          const existingAuto = (settlementsRes.data ?? []).filter(
            (s) =>
              s.payment_rail === "AUTO_SETTLED" &&
              typeof s.settled_at === "string" &&
              s.settled_at.slice(0, 10) >= closingCycle.resetDateIso,
          );

          if (simplifiedEdges.length > 0 && existingAuto.length === 0) {
            const settlementPayloads: SettlementInsert[] = simplifiedEdges.map(
              (edge) => ({
                id: crypto.randomUUID(),
                group_id: group.id,
                payer_id: edge.payerId,
                recipient_id: edge.recipientId,
                amount_cents: edge.amountCents,
                currency: group.base_currency,
                payment_rail: "AUTO_SETTLED",
                settlement_handle_id: null,
                settled_at: nowIso,
              }),
            );

            const { error: insertSetErr } = await supabase
              .from("settlements")
              .insert(settlementPayloads);

            if (insertSetErr) {
              return {
                ok: false,
                status: 500,
                code: "SERVER_ERROR",
                error:
                  insertSetErr.message ||
                  "Failed to create AUTO_SETTLED settlement records.",
              };
            }

            autoSettlementsCreated = settlementPayloads.length;
            autoSettledTotalCents = simplifiedEdges.reduce(
              (acc, edge) => acc + edge.amountCents,
              0,
            );
          }

          let billingCycleId: string | undefined;
          let racedAlreadyClosed = false;

          if (existingCycle) {
            const { data: updatedCycle, error: updateCycleErr } = await supabase
              .from("billing_cycles")
              .update({
                status: "CLOSED",
                closed_by: null,
                closed_at: nowIso,
              })
              .eq("id", existingCycle.id)
              .eq("group_id", group.id)
              .eq("status", "OPEN")
              .select("id")
              .maybeSingle();

            if (updateCycleErr) {
              return {
                ok: false,
                status: 500,
                code: "SERVER_ERROR",
                error:
                  updateCycleErr.message || "Failed to close billing cycle.",
              };
            }
            if (!updatedCycle) racedAlreadyClosed = true;
            else billingCycleId = updatedCycle.id;
          } else {
            const { data: insertedCycle, error: insertCycleErr } =
              await supabase
                .from("billing_cycles")
                .insert({
                  group_id: group.id,
                  period_start: closingCycle.periodStart,
                  period_end: closingCycle.periodEnd,
                  status: "CLOSED",
                  closed_by: null,
                  closed_at: nowIso,
                })
                .select("id")
                .maybeSingle();

            if (insertCycleErr) {
              if (isUniqueViolationError(insertCycleErr)) {
                racedAlreadyClosed = true;
              } else {
                return {
                  ok: false,
                  status: 500,
                  code: "SERVER_ERROR",
                  error:
                    insertCycleErr.message || "Failed to close billing cycle.",
                };
              }
            } else {
              billingCycleId = insertedCycle?.id;
            }
          }

          if (racedAlreadyClosed) {
            outcome.cycleResetAction = "ALREADY_CLOSED";
            summary.cyclesAlreadyClosed += 1;
          } else {
            const unlockedIds = expensesInPeriod
              .filter((e) => !e.is_locked)
              .map((e) => e.id);

            if (unlockedIds.length > 0) {
              await supabase
                .from("expenses")
                .update({ is_locked: true })
                .eq("group_id", group.id)
                .in("id", unlockedIds);
            }

            outcome.billingCycleId = billingCycleId;
            outcome.lockedExpenseCount = expensesInPeriod.length;
            outcome.autoSettlementsCreated = autoSettlementsCreated;
            outcome.autoSettledTotalCents = autoSettledTotalCents;
            outcome.cycleResetAction =
              autoSettlementsCreated > 0
                ? "AUTO_CLOSED_AND_SETTLED"
                : "AUTO_CLOSED_ZERO_BALANCE";

            summary.cyclesClosed += 1;
            summary.lockedExpenses += expensesInPeriod.length;
            summary.autoSettlementsCreated += autoSettlementsCreated;
            summary.autoSettledTotalCents += autoSettledTotalCents;
          }
        }
      }
    }

    summary.outcomes.push(outcome);
  }

  return {
    ok: true,
    data: summary,
  };
}

export async function runCycleResetCron(
  request: RunCycleResetCronRequest = {},
): Promise<ActionResult<CycleResetRunOutput>> {
  if (!hasSupabaseEnv()) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const nowIso = request.nowIso ?? new Date().toISOString();
  const runDate = request.runDate?.trim() || nowIso.slice(0, 10);
  const groupId = request.groupId?.trim() || undefined;

  if (!isValidIsoDateString(runDate)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_DATE",
      error: "date must be a valid YYYY-MM-DD date.",
    };
  }

  if (request.bearerToken !== undefined && request.bearerToken !== null) {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (!cronSecret || !safeCompareSecret(request.bearerToken, cronSecret)) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "Unauthorized cron invocation.",
      };
    }

    if (!hasSupabaseAdminEnv()) {
      return {
        ok: false,
        status: 503,
        code: "SERVICE_UNAVAILABLE",
        error: "Supabase service role environment is not configured.",
      };
    }

    const admin = createAdminClient();
    return executeCycleReset(admin, { runDate, groupId, nowIso });
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication or valid CRON_SECRET required.",
    };
  }

  const { data: memberships, error: memError } = await supabase
    .from("group_members")
    .select("group_id, role, status")
    .eq("user_id", userId)
    .eq("status", "ACTIVE")
    .eq("role", "ADMIN");

  if (memError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: memError.message || "Unable to verify group memberships.",
    };
  }

  const adminGroupIds = (memberships ?? []).map((m) => m.group_id);
  if (groupId && !adminGroupIds.includes(groupId)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error:
        "Only an active group admin can trigger cycle reset for this group.",
    };
  }

  return executeCycleReset(supabase, {
    runDate,
    groupId,
    groupIds: groupId ? undefined : adminGroupIds,
    nowIso,
  });
}
