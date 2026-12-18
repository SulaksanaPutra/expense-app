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
