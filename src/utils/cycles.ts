import type { CycleOption } from "@/types/utils";

export const ALL_GROUPS_VALUE = "all";

const CYCLE_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidCycleSlug(
  value: string | null | undefined,
): value is string {
  return typeof value === "string" && CYCLE_REGEX.test(value);
}

export function formatCycleSlug(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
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
  return formatCycleSlug(stepped);
}

export function formatCycleLabel(
  cycle: string,
  monthFormat: "long" | "short" = "long",
): string {
  const safe = parseCycleParam(cycle);
  const [yearStr, monthStr] = safe.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const date = new Date(Date.UTC(year, monthIdx, 1));

  return new Intl.DateTimeFormat("en-US", {
    month: monthFormat,
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function getCyclePickerOptions(
  activeCycle: string,
  monthsBack = 11,
  monthsForward = 1,
): CycleOption[] {
  const current = getCurrentCycleSlug();
  const safeActive = parseCycleParam(activeCycle);
  const optionsMap = new Map<string, CycleOption>();

  for (let offset = monthsForward; offset >= -monthsBack; offset -= 1) {
    const slug = stepCycleSlug(current, offset);
    optionsMap.set(slug, {
      value: slug,
      label: formatCycleLabel(slug, "long"),
    });
  }

  for (let offset = 3; offset >= -3; offset -= 1) {
    const slug = stepCycleSlug(safeActive, offset);
    if (!optionsMap.has(slug)) {
      optionsMap.set(slug, {
        value: slug,
        label: formatCycleLabel(slug, "long"),
      });
    }
  }

  return Array.from(optionsMap.values()).sort((a, b) =>
    b.value.localeCompare(a.value),
  );
}

export function computeCycleDateRange(
  cycleSlug: string,
  anchorDay = 1,
): { periodStart: string; periodEnd: string } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);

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

export function computeCycleSlugForDate(
  expenseDate: string,
  anchorDay: number,
): string {
  const parsed = new Date(expenseDate);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().slice(0, 7);
  }
  const safeAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);
  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth();
  const day = parsed.getUTCDate();
  const effectiveDate =
    day >= safeAnchor
      ? new Date(Date.UTC(year, month, 1))
      : new Date(Date.UTC(year, month - 1, 1));
  const y = effectiveDate.getUTCFullYear();
  const m = String(effectiveDate.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function resolveCycleWindowBounds(cycleSlug: string): {
  startIso: string;
  endIso: string;
} {
  const [yearStr, monthStr] = cycleSlug.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  return {
    startIso: new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0)).toISOString(),
    endIso: new Date(Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0)).toISOString(),
  };
}
