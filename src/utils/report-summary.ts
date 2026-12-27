import { formatUtcDate } from "./date";
import { formatMinorUnits } from "./money";

const CYCLE_SLUG_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

function formatCycleLabel(cycleSlug: string): string {
  const match = CYCLE_SLUG_RE.exec(cycleSlug.trim());
  if (!match?.[1] || !match[2]) return cycleSlug;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return formatUtcDate(new Date(Date.UTC(year, month - 1, 1)), {
    month: "long",
    year: "numeric",
  });
}

function getRowAmountCents(row: {
  amountCents?: number;
  sumAmountCents?: number;
}): number | null {
  if (typeof row.sumAmountCents === "number" && Number.isFinite(row.sumAmountCents)) {
    return row.sumAmountCents;
  }
  if (typeof row.amountCents === "number" && Number.isFinite(row.amountCents)) {
    return row.amountCents;
  }
  return null;
}

function getRowCurrency(row: { currency?: string }): string {
  return typeof row.currency === "string" && row.currency.trim().length > 0
    ? row.currency.trim().toUpperCase()
    : "USD";
}

function resolveRowSubject(
  row: {
    paidById?: string;
    groupId?: string;
    category?: string;
    cycleSlug?: string;
    lockState?: string;
    isLocked?: boolean;
    splitMethod?: string;
    description?: string;
  },
  entityLabels: ReadonlyMap<string, string>,
): { kind: "USER" | "GROUP" | "OTHER"; label: string } | null {
  if (typeof row.paidById === "string" && row.paidById.trim().length > 0) {
    const label =
      entityLabels.get(`USER:${row.paidById}`) ?? entityLabels.get(row.paidById);
    if (label) return { kind: "USER", label };
  }
  if (typeof row.groupId === "string" && row.groupId.trim().length > 0) {
    const label =
      entityLabels.get(`GROUP:${row.groupId}`) ?? entityLabels.get(row.groupId);
    if (label) return { kind: "GROUP", label };
  }
  if (typeof row.category === "string" && row.category.trim().length > 0) {
    return { kind: "OTHER", label: row.category.trim() };
  }
  if (row.lockState === "ALL_LOCKED" || row.isLocked === true) {
    return { kind: "OTHER", label: "Locked expenses" };
  }
  if (row.lockState === "PARTIAL") {
    return { kind: "OTHER", label: "Partially locked expenses" };
  }
  if (row.lockState === "OPEN" || row.isLocked === false) {
    return { kind: "OTHER", label: "Open expenses" };
  }
  if (typeof row.cycleSlug === "string" && row.cycleSlug.trim().length > 0) {
    return { kind: "OTHER", label: formatCycleLabel(row.cycleSlug) };
  }
  if (typeof row.splitMethod === "string" && row.splitMethod.trim().length > 0) {
    const formatted =
      row.splitMethod.charAt(0).toUpperCase() +
      row.splitMethod.slice(1).toLowerCase();
    return { kind: "OTHER", label: `${formatted} split` };
  }
  if (typeof row.description === "string" && row.description.trim().length > 0) {
    return { kind: "OTHER", label: row.description.trim() };
  }
  return null;
}

export function formatQuickReportSummary(params: {
  rows: ReadonlyArray<{
    amountCents?: number;
    sumAmountCents?: number;
    avgAmountCents?: number;
    count?: number;
    currency?: string;
    paidById?: string;
    groupId?: string;
    category?: string;
    cycleSlug?: string;
    lockState?: string;
    isLocked?: boolean;
    splitMethod?: string;
    description?: string;
  }>;
  totalCount: number;
  cycleSlug?: string;
  timeWindow?: string;
  entities?: ReadonlyArray<{
    entityType: string;
    id: string;
    label: string;
  }>;
  groupBy?: ReadonlyArray<string>;
  filterCategories?: ReadonlyArray<string>;
  sortField?: string;
  sortDirection?: "ASC" | "DESC";
  leadWithFound?: boolean;
}): string {
  const {
    rows,
    totalCount,
    cycleSlug,
    timeWindow,
    entities,
    groupBy,
    filterCategories,
    sortField,
    sortDirection = "DESC",
  } = params;

  const readableCycle = cycleSlug ? formatCycleLabel(cycleSlug) : "";
  const through = readableCycle ? ` (through ${readableCycle})` : "";
  const timePhrase =
    timeWindow === "YEAR_TO_DATE"
      ? `year to date${through}`
      : timeWindow === "TRAILING_3_CYCLES"
        ? `over the last 3 months${through}`
        : timeWindow === "TRAILING_6_CYCLES"
          ? `over the last 6 months${through}`
          : readableCycle
            ? `in ${readableCycle}`
            : "";
  const timeSuffix = timePhrase ? ` ${timePhrase}` : "";

  const cleanedCategories = (filterCategories ?? [])
    .map((c) => c.trim())
    .filter(Boolean);
  const categoryPhrase =
    cleanedCategories.length === 1
      ? ` on ${cleanedCategories[0]!.toLowerCase()}`
      : cleanedCategories.length === 2
        ? ` on ${cleanedCategories[0]!.toLowerCase()} and ${cleanedCategories[1]!.toLowerCase()}`
        : cleanedCategories.length > 2
          ? ` across ${cleanedCategories.length} categories`
          : "";

  if (rows.length === 0) {
    const emptyCategory =
      cleanedCategories.length === 1
        ? `${cleanedCategories[0]!.toLowerCase()} `
        : "";
    return `No ${emptyCategory}expenses found${timeSuffix}.`;
  }

  const entityLabels = new Map<string, string>();
  if (entities) {
    for (const entity of entities) {
      const label = entity.label.trim();
      if (!label) continue;
      entityLabels.set(`${entity.entityType}:${entity.id}`, label);
      if (!entityLabels.has(entity.id)) {
        entityLabels.set(entity.id, label);
      }
    }
  }

  let sumCents = 0;
  let hasNumericAmount = false;
  const currencies = new Set<string>();

  for (const row of rows) {
    const val = getRowAmountCents(row);
    if (val !== null) {
      sumCents += val;
      hasNumericAmount = true;
    }
    if (typeof row.currency === "string" && row.currency.trim().length > 0) {
      currencies.add(row.currency.trim().toUpperCase());
    }
  }

  if (rows.length === 1 && rows[0]) {
    const row = rows[0];
    const amountCents = getRowAmountCents(row);
    const subject = resolveRowSubject(row, entityLabels);
    const countSuffix =
      typeof row.count === "number" && row.count > 0
        ? ` (${row.count} ${row.count === 1 ? "expense" : "expenses"})`
        : "";

    if (amountCents !== null) {
      const amountText = formatMinorUnits(amountCents, getRowCurrency(row));
      if (subject?.kind === "USER") {
        return `${subject.label} spent ${amountText}${categoryPhrase}${timeSuffix}${countSuffix}.`;
      }
      if (subject?.kind === "GROUP") {
        return `${subject.label} totaled ${amountText}${categoryPhrase}${timeSuffix}${countSuffix}.`;
      }
      if (subject) {
        return `${subject.label} totaled ${amountText}${timeSuffix}${countSuffix}.`;
      }
      return `Total spending was ${amountText}${categoryPhrase}${timeSuffix}${countSuffix}.`;
    }

    if (subject) {
      return `Summary for ${subject.label}${categoryPhrase}${timeSuffix}${countSuffix}.`;
    }
    return `Found 1 result${categoryPhrase}${timeSuffix}.`;
  }

  const firstRow = rows[0];
  const isGrouped = Array.isArray(groupBy) && groupBy.length > 0;
  const isAmountSort =
    sortField === undefined ||
    sortField === "SUM_AMOUNT" ||
    sortField === "amount_cents" ||
    sortField === "AVG_AMOUNT";
  const allowRankLabel = isGrouped && isAmountSort;
  const topSubject =
    allowRankLabel && firstRow ? resolveRowSubject(firstRow, entityLabels) : null;
  const topAmountCents =
    allowRankLabel && firstRow ? getRowAmountCents(firstRow) : null;
  const topAmountText =
    firstRow && topAmountCents !== null
      ? formatMinorUnits(topAmountCents, getRowCurrency(firstRow))
      : null;
  const rankLabel = sortDirection === "ASC" ? "Lowest" : "Top";
  const isTruncated = totalCount > rows.length;
  const primaryGroupBy = groupBy?.[0];
  const unitLabel =
    primaryGroupBy === "paid_by"
      ? rows.length === 1
        ? "member"
        : "members"
      : primaryGroupBy === "group_id"
        ? rows.length === 1
          ? "group"
          : "groups"
        : primaryGroupBy === "category"
          ? rows.length === 1
            ? "category"
            : "categories"
          : primaryGroupBy === "cycle_slug"
            ? rows.length === 1
              ? "month"
              : "months"
            : rows.length === 1
              ? "result"
              : "results";

  if (hasNumericAmount && currencies.size === 1) {
    const onlyCurrency = Array.from(currencies)[0];
    if (onlyCurrency) {
      const totalText = formatMinorUnits(sumCents, onlyCurrency);
      if (topSubject && topAmountText) {
        if (isTruncated) {
          return `${rankLabel} was ${topSubject.label} at ${topAmountText}. Showing ${rows.length} of ${totalCount} ${unitLabel} (${totalText} shown)${categoryPhrase}${timeSuffix}.`;
        }
        return `${rankLabel} was ${topSubject.label} at ${topAmountText}, totaling ${totalText} across ${rows.length} ${unitLabel}${categoryPhrase}${timeSuffix}.`;
      }
      if (isTruncated) {
        return `Showing ${rows.length} of ${totalCount} ${unitLabel} totaling ${totalText}${categoryPhrase}${timeSuffix}.`;
      }
      return `Total spending was ${totalText} across ${rows.length} ${unitLabel}${categoryPhrase}${timeSuffix}.`;
    }
  }

  if (topSubject && topAmountText) {
    const countPart = isTruncated
      ? `${rows.length} of ${totalCount}`
      : `${rows.length}`;
    return `${rankLabel} was ${topSubject.label} at ${topAmountText} across ${countPart} ${unitLabel}${categoryPhrase}${timeSuffix}.`;
  }

  return isTruncated
    ? `Showing ${rows.length} of ${totalCount} ${unitLabel}${categoryPhrase}${timeSuffix}.`
    : `Found ${rows.length} ${unitLabel}${categoryPhrase}${timeSuffix}.`;
}
