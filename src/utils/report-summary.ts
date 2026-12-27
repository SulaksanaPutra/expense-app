import { formatMinorUnits } from "./money";

export function formatQuickReportSummary(params: {
  rows: ReadonlyArray<{
    amountCents?: number;
    sumAmountCents?: number;
    currency?: string;
  }>;
  totalCount: number;
  cycleSlug?: string;
  timeWindow?: string;
  leadWithFound?: boolean;
}): string {
  const {
    rows,
    totalCount,
    cycleSlug,
    timeWindow,
    leadWithFound = false,
  } = params;
  const through = cycleSlug ? ` (through ${cycleSlug})` : "";
  const cycleSuffix =
    timeWindow === "YEAR_TO_DATE"
      ? ` year to date${through}`
      : timeWindow === "TRAILING_3_CYCLES"
        ? ` across the last 3 cycles${through}`
        : timeWindow === "TRAILING_6_CYCLES"
          ? ` across the last 6 cycles${through}`
          : cycleSlug
            ? ` for ${cycleSlug}`
            : "";

  if (rows.length === 0) {
    return `No matching expenses found${cycleSuffix}.`;
  }

  let sumCents = 0;
  let hasNumericAmount = false;
  const currencies = new Set<string>();

  for (const row of rows) {
    const val =
      typeof row.sumAmountCents === "number" &&
      Number.isFinite(row.sumAmountCents)
        ? row.sumAmountCents
        : typeof row.amountCents === "number" &&
            Number.isFinite(row.amountCents)
          ? row.amountCents
          : null;
    if (val !== null) {
      sumCents += val;
      hasNumericAmount = true;
    }
    if (typeof row.currency === "string" && row.currency.trim().length > 0) {
      currencies.add(row.currency.trim().toUpperCase());
    }
  }

  const countLabel =
    totalCount > rows.length
      ? `Showing ${rows.length} of ${totalCount} matching rows`
      : `${leadWithFound ? "Found " : ""}${rows.length} matching ${rows.length === 1 ? "row" : "rows"}`;

  if (hasNumericAmount && currencies.size === 1) {
    const onlyCurrency = Array.from(currencies)[0];
    if (onlyCurrency) {
      return `${countLabel} totaling ${formatMinorUnits(sumCents, onlyCurrency)}${cycleSuffix}.`;
    }
  }

  return `${countLabel}${cycleSuffix}.`;
}
