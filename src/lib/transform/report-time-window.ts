import { ValidationDomainError } from "@/lib/errors";
import { REPORT_TIME_WINDOW, type ReportTimeWindow } from "@/types";

const CYCLE_SLUG_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

function formatCycleSlug(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

function shiftCycleSlug(
  year: number,
  month: number,
  offsetMonths: number,
): string {
  const totalMonths = year * 12 + (month - 1) - offsetMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  return formatCycleSlug(targetYear, targetMonth);
}

export function getDefaultAnchorCycleSlug(now: Date = new Date()): string {
  return formatCycleSlug(now.getUTCFullYear(), now.getUTCMonth() + 1);
}

export function resolveTimeWindowCycles(
  anchorCycleSlug: string,
  timeWindow: ReportTimeWindow,
): string[] {
  const match = CYCLE_SLUG_PATTERN.exec(anchorCycleSlug);
  if (!match) {
    throw new ValidationDomainError({
      field: "anchorCycleSlug",
      value: anchorCycleSlug,
    });
  }

  const year = Number(match[1]);
  const month = Number(match[2]);

  if (timeWindow === REPORT_TIME_WINDOW.SINGLE_CYCLE) {
    return [formatCycleSlug(year, month)];
  }

  if (timeWindow === REPORT_TIME_WINDOW.TRAILING_3_CYCLES) {
    return [2, 1, 0].map((offset) => shiftCycleSlug(year, month, offset));
  }

  if (timeWindow === REPORT_TIME_WINDOW.TRAILING_6_CYCLES) {
    return [5, 4, 3, 2, 1, 0].map((offset) =>
      shiftCycleSlug(year, month, offset),
    );
  }

  const ytdCycles: string[] = [];
  for (let currentMonth = 1; currentMonth <= month; currentMonth += 1) {
    ytdCycles.push(formatCycleSlug(year, currentMonth));
  }
  return ytdCycles;
}
