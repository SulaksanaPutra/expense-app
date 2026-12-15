import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource } from "@/dto/expenses";
import { parseCycleParam } from "@/utils/cycles";

function clampAnchorDay(anchorDay: number): number {
  if (!Number.isFinite(anchorDay)) return 1;
  return Math.min(Math.max(Math.trunc(anchorDay), 1), 28);
}

export function getBillingCycleWindow(
  cycleSlug: string,
  anchorDay = 1,
): { startMs: number; endMs: number } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = clampAnchorDay(anchorDay);
  const startMs = Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0);
  const endMs = Date.UTC(year, monthIdx + 1, clampedAnchor, 0, 0, 0, 0);
  return { startMs, endMs };
}

export function getBillingCycleDateRange(
  cycleSlug: string,
  anchorDay = 1,
): { periodStart: string; periodEnd: string } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = clampAnchorDay(anchorDay);
  const startMs = Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0);
  const endInclusiveMs = Date.UTC(
    year,
    monthIdx + 1,
    clampedAnchor - 1,
    0,
    0,
    0,
    0,
  );
  return {
    periodStart: new Date(startMs).toISOString().slice(0, 10),
    periodEnd: new Date(endInclusiveMs).toISOString().slice(0, 10),
  };
}

export function isBillingCycleClosedForWindow(
  groupId: string,
  cycleSlug: string,
  anchorDay: number,
  billingCycles: readonly BillingCycleResource[],
): boolean {
  const { startMs, endMs } = getBillingCycleWindow(cycleSlug, anchorDay);
  const windowStartIso = new Date(startMs).toISOString().slice(0, 10);
  const windowEndIso = new Date(endMs).toISOString().slice(0, 10);

  return billingCycles.some((bc) => {
    if (bc.groupId !== groupId || bc.status !== "CLOSED") return false;
    const bcStart = bc.periodStart.slice(0, 10);
    const bcEnd = bc.periodEnd.slice(0, 10);
    return (
      (bcStart <= windowStartIso && bcEnd >= windowStartIso) ||
      (bcStart < windowEndIso && bcEnd >= windowEndIso) ||
      (bcStart >= windowStartIso && bcStart < windowEndIso)
    );
  });
}

export function stepCycleSlugSafe(
  cycleSlug: string,
  deltaMonths: number,
): string {
  const safe = parseCycleParam(cycleSlug);
  const [yStr, mStr] = safe.split("-");
  const safeDelta = Number.isFinite(deltaMonths) ? Math.trunc(deltaMonths) : 0;
  const d = new Date(
    Date.UTC(
      Number.parseInt(yStr, 10),
      Number.parseInt(mStr, 10) - 1 + safeDelta,
      1,
    ),
  );
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getUserShareCents(
  expense: Pick<ExpenseResource, "splitBreakdown">,
  userId: string,
): number {
  const entry = expense.splitBreakdown.find((item) => item.userId === userId);
  if (!entry || !Number.isFinite(entry.shareCents)) return 0;
  return Math.trunc(entry.shareCents) || 0;
}

export function formatShortCycleLabel(cycleSlug: string): string {
  const [yStr, mStr] = cycleSlug.split("-");
  const year = Number.parseInt(yStr, 10);
  const monthIdx = Number.parseInt(mStr, 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx)) {
    return cycleSlug;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthIdx, 1)));
}

export function formatCycleRangePill(cycleSlug: string, anchorDay = 1): string {
  const { periodStart, periodEnd } = getBillingCycleDateRange(cycleSlug, anchorDay);
  const start = new Date(`${periodStart}T00:00:00.000Z`);
  const end = new Date(`${periodEnd}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `Cycle: ${formatShortCycleLabel(cycleSlug)}`;
  }
  const monthFmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  const startMonth = monthFmt.format(start);
  const endMonth = monthFmt.format(end);
  const startDay = start.getUTCDate();
  const endDay = end.getUTCDate();
  if (startMonth === endMonth) {
    return `Cycle: ${startMonth} ${startDay}-${endDay}`;
  }
  return `Cycle: ${startMonth} ${startDay}-${endMonth} ${endDay}`;
}

export function getNextSettlementDate(
  cycleSlug: string,
  anchorDay = 1,
): { iso: string; label: string } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yStr, mStr] = safeCycle.split("-");
  const clampedAnchor = clampAnchorDay(anchorDay);
  const nextDate = new Date(
    Date.UTC(
      Number.parseInt(yStr, 10),
      Number.parseInt(mStr, 10),
      clampedAnchor,
    ),
  );
  return {
    iso: nextDate.toISOString().slice(0, 10),
    label: new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(nextDate),
  };
}
