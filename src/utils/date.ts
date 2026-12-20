const ISO_DATE_PREFIX_REGEX = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/;
const NAIVE_ISO_DATETIME_REGEX =
  /^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/;

export function formatShortDate(isoDate: string, fallback?: string): string {
  if (typeof isoDate !== "string") {
    return fallback ?? "";
  }
  const trimmed = isoDate.trim();
  if (!trimmed) {
    return fallback ?? isoDate;
  }

  const datePrefixMatch = ISO_DATE_PREFIX_REGEX.exec(trimmed);
  if (datePrefixMatch) {
    const year = Number.parseInt(datePrefixMatch[1], 10);
    const month = Number.parseInt(datePrefixMatch[2], 10);
    const day = Number.parseInt(datePrefixMatch[3], 10);
    const calendarCheck = new Date(0);
    calendarCheck.setUTCFullYear(year, month - 1, day);
    if (
      calendarCheck.getUTCFullYear() !== year ||
      calendarCheck.getUTCMonth() !== month - 1 ||
      calendarCheck.getUTCDate() !== day
    ) {
      return fallback ?? isoDate;
    }
  }

  const naiveMatch = NAIVE_ISO_DATETIME_REGEX.exec(trimmed);
  const normalized = naiveMatch
    ? `${naiveMatch[1]}T${naiveMatch[2]}Z`
    : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return fallback ?? isoDate;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

function toDateObject(value: Date | string): Date | null {
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatUtcDate(
  value: Date | string,
  options: Intl.DateTimeFormatOptions,
  fallback = "",
): string {
  const parsed = toDateObject(value);
  if (!parsed) {
    return typeof value === "string" ? (fallback || value) : fallback;
  }
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...options,
  }).format(parsed);
}

export function formatShortMonthYear(date: Date): string {
  return formatUtcDate(date, { month: "short", year: "numeric" });
}

export function formatLongMonthYear(year: number, monthIndex: number): string {
  return formatUtcDate(new Date(Date.UTC(year, monthIndex, 1)), {
    month: "long",
    year: "numeric",
  });
}

export function formatShortMonth(date: Date): string {
  return formatUtcDate(date, { month: "short" });
}

export function formatShortMonthDay(
  value: Date | string,
  fallback?: string,
): string {
  return formatUtcDate(
    value,
    { month: "short", day: "numeric" },
    fallback ?? (typeof value === "string" ? value : ""),
  );
}

export function formatShortDatePaddedDay(
  value: Date | string,
  fallback?: string,
): string {
  return formatUtcDate(
    value,
    { month: "short", day: "2-digit", year: "numeric" },
    fallback ?? (typeof value === "string" ? value : ""),
  );
}

export function formatUtcTime(
  value: Date | string,
  fallback = "",
): string {
  return formatUtcDate(
    value,
    { hour: "numeric", minute: "2-digit" },
    fallback,
  );
}

export function formatUtcMonthDayTime(
  value: Date | string,
  fallback?: string,
): string {
  return formatUtcDate(
    value,
    { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
    fallback ?? (typeof value === "string" ? value : ""),
  );
}

export function formatUtcDateTime(
  value: Date | string,
  fallback?: string,
): string {
  return formatUtcDate(
    value,
    {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    },
    fallback ?? (typeof value === "string" ? value : ""),
  );
}
