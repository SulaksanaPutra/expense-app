export const ALL_GROUPS_VALUE = "all";

const CYCLE_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_CYCLE_MONTHS = 9999 * 12 + 11;

export function clampAnchorDay(anchorDay: number): number {
  if (!Number.isFinite(anchorDay)) return 1;
  return Math.min(Math.max(Math.trunc(anchorDay), 1), 28);
}

export function resolveGroupCycleAnchorDay(
  group:
    | { cycleResetDay?: number | null; billingCycleAnchorDay?: number | null }
    | null
    | undefined,
): number {
  return clampAnchorDay(
    group?.cycleResetDay ?? group?.billingCycleAnchorDay ?? 1,
  );
}

export function isValidCycleSlug(
  value: string | null | undefined,
): value is string {
  return typeof value === "string" && CYCLE_REGEX.test(value);
}

export function getCurrentCycleSlug(now: Date = new Date()): string {
  const safeDate =
    now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const year = Math.min(Math.max(safeDate.getUTCFullYear(), 0), 9999);
  const month = String(safeDate.getUTCMonth() + 1).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${month}`;
}

export function parseCycleParam(
  raw: string | null | undefined,
  fallback?: string,
): string {
  if (isValidCycleSlug(raw)) {
    return raw;
  }
  if (isValidCycleSlug(fallback)) {
    return fallback;
  }
  return getCurrentCycleSlug();
}

export function stepCycleSlug(cycle: string, deltaMonths: number): string {
  const safe = parseCycleParam(cycle);
  if (typeof deltaMonths !== "number" || !Number.isFinite(deltaMonths)) {
    return safe;
  }
  const [yearStr, monthStr] = safe.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const totalMonths = Math.min(
    Math.max(year * 12 + monthIdx + Math.trunc(deltaMonths), 0),
    MAX_CYCLE_MONTHS,
  );
  const steppedYear = Math.floor(totalMonths / 12);
  const steppedMonth = (totalMonths % 12) + 1;
  return `${String(steppedYear).padStart(4, "0")}-${String(steppedMonth).padStart(2, "0")}`;
}
