export function formatShortDate(
  isoDate: string,
  fallback?: string,
  dayFormat: "numeric" | "2-digit" = "numeric",
): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return fallback ?? isoDate;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: dayFormat,
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export function formatMonthDayDate(isoDate: string, fallback?: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return fallback ?? isoDate;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}
