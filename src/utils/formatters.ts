/**
 * Pure, stateless display formatters for dates, percentages, counts, and labels.
 * Client-safe: zero database, auth, or domain service imports.
 */

function parseDateSafe(input: string | Date | null | undefined): Date | null {
  if (!input) return null;
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatShortDate(
  input: string | Date | null | undefined,
  timeZone = "UTC",
): string {
  const date = parseDateSafe(input);
  if (!date) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  }
}

export function formatMonthDay(
  input: string | Date | null | undefined,
  timeZone = "UTC",
): string {
  const date = parseDateSafe(input);
  if (!date) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(date);
  }
}

export function formatMonthYear(
  input: string | Date | null | undefined,
  timeZone = "UTC",
): string {
  const date = parseDateSafe(input);
  if (!date) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
      timeZone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  }
}

export function formatDateTime(
  input: string | Date | null | undefined,
  timeZone = "UTC",
): string {
  const date = parseDateSafe(input);
  if (!date) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(date);
  }
}

export function formatPercentage(
  value: number,
  fractionDigits = 1,
): string {
  if (!Number.isFinite(value)) return "0%";
  const safeDigits = Math.max(0, Math.min(4, Math.trunc(fractionDigits)));
  const fixed = value.toFixed(safeDigits);
  const trimmed = fixed.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
  return `${trimmed}%`;
}

export function formatMemberCount(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  return `${safe} ${safe === 1 ? "member" : "members"}`;
}

export function formatShareCount(shares: number): string {
  if (!Number.isFinite(shares)) return "0 shares";
  const safe = Math.max(0, shares);
  const label = safe === 1 ? "share" : "shares";
  const formatted = Number.isInteger(safe)
    ? String(safe)
    : safe.toFixed(2).replace(/\.?0+$/, "");
  return `${formatted} ${label}`;
}

export function formatInitials(
  name: string | null | undefined,
  fallback = "?",
): string {
  const trimmed = name?.trim();
  if (!trimmed) return fallback;
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function truncateDisplayLabel(
  text: string | null | undefined,
  maxLength = 32,
): string {
  if (!text) return "";
  const trimmed = text.trim();
  if (maxLength <= 1 || trimmed.length <= maxLength) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLength - 1).trimEnd()}…`;
}
