export const ALL_GROUPS_VALUE = "all";

const CYCLE_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidCycleSlug(
  value: string | null | undefined,
): value is string {
  return typeof value === "string" && CYCLE_REGEX.test(value);
}

export function getCurrentCycleSlug(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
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
  const [yearStr, monthStr] = safe.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const stepped = new Date(Date.UTC(year, monthIdx + deltaMonths, 1));
  const steppedYear = stepped.getUTCFullYear();
  const steppedMonth = String(stepped.getUTCMonth() + 1).padStart(2, "0");
  return `${steppedYear}-${steppedMonth}`;
}
