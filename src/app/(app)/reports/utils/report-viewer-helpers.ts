import { formatNumberEnUs } from "@/utils/money";
import { formatUtcDate, formatUtcMonthDayTime } from "@/utils/date";
import { fetchJsonOrNull, HttpRequestError, fetchResponse} from "@/utils/http";
import type {
  ReportSpecRequest,
  ReportSpecResource,
} from "@/dto/report-templates";
import type {
  ReportExecutionDataResource,
  ReportExecutionResponse,
} from "@/dto/reports";
import { getDynamicReportCellValue } from "@/utils/export";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import { toReportSpecRequest } from "@/app/(app)/reports/utils/ai-report-builder-helpers";
import {
  REPORT_GROUP_BY_LABELS,
  REPORT_TIME_WINDOW_LABELS,
} from "@/app/(app)/reports/utils/report-labels";

export const FALLBACK_MEMBER_LABEL = "Former Member";
export const FALLBACK_GROUP_LABEL = "Group";

export const DEFAULT_REPORT_CATEGORIES = [
  "Groceries",
  "Housing & Utilities",
  "Dining & Social",
  "Travel & Fuel",
  "Supplies & Misc",
  "Entertainment",
  "General",
];

const ROW_FIELD_TO_SORT_FIELD: Record<string, string> = {
  expenseDate: "expense_date",
  amountCents: "amount_cents",
  category: "category",
  description: "description",
  cycleSlug: "cycle_slug",
  splitMethod: "split_method",
  isLocked: "is_locked",
  lockState: "is_locked",
  currency: "currency",
  sumAmountCents: "SUM_AMOUNT",
  count: "COUNT",
  avgAmountCents: "AVG_AMOUNT",
  maxExpenseDate: "MAX_EXPENSE_DATE",
};

export const getReportRowValue = getDynamicReportCellValue;

export function mergeReportSpecWithOverrides(params: {
  templateSpec: ReportSpecResource;
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  categories: string[];
  paidById: string;
  paidByIds?: string[];
  splitMethod: string;
  splitMethods?: string[];
  isLocked: boolean | null;
  searchQuery: string;
  sortField: string;
  sortDirection: "ASC" | "DESC";
}): ReportSpecRequest {
  const base = toReportSpecRequest(params.templateSpec);
  const trimmedSearch = params.searchQuery.trim();
  const trimmedDate = params.date?.trim() ?? "";
  const trimmedDateFrom = params.dateFrom?.trim() ?? "";
  const trimmedDateTo = params.dateTo?.trim() ?? "";
  const resolvedPaidByIds =
    params.paidByIds !== undefined
      ? params.paidByIds
      : params.paidById
        ? [params.paidById]
        : [];
  const resolvedSplitMethods =
    params.splitMethods !== undefined
      ? params.splitMethods
      : params.splitMethod
        ? [params.splitMethod]
        : [];
  const isDefaultPrimarySort =
    params.sortField === params.templateSpec.sortField &&
    params.sortDirection === params.templateSpec.sortDirection;
  const preservedSorts =
    isDefaultPrimarySort &&
    params.templateSpec.sortFields?.length &&
    params.templateSpec.sortDirections?.length
      ? params.templateSpec.sortFields.map((field, idx) => ({
          field,
          direction:
            params.templateSpec.sortDirections?.[idx] ??
            params.templateSpec.sortDirection,
        }))
      : [
          {
            field: params.sortField as ReportSpecRequest["sort"]["field"],
            direction: params.sortDirection,
          },
        ];
  return {
    ...base,
    filters: {
      date: trimmedDate ? trimmedDate : undefined,
      dateFrom: trimmedDateFrom ? trimmedDateFrom : undefined,
      dateTo: trimmedDateTo ? trimmedDateTo : undefined,
      categories:
        params.categories.length > 0 ? [...params.categories] : undefined,
      paidByIds:
        resolvedPaidByIds.length > 0 ? [...resolvedPaidByIds] : undefined,
      splitMethods:
        resolvedSplitMethods.length > 0
          ? (resolvedSplitMethods as NonNullable<
              ReportSpecRequest["filters"]["splitMethods"]
            >)
          : undefined,
      isLocked: params.isLocked,
      search: trimmedSearch ? trimmedSearch : undefined,
    },
    sort: {
      field: params.sortField as ReportSpecRequest["sort"]["field"],
      direction: params.sortDirection,
    },
    sorts: preservedSorts,
  };
}

export async function executeReportSpec(
  params: {
    spec: ReportSpecRequest;
    activeGroupId: string;
    groupIds?: string[];
    cycleSlug?: string;
    page?: number;
    pageSize?: number;
    exportAll?: boolean;
  },
  signal?: AbortSignal,
): Promise<ReportExecutionResponse> {
  const hasSpecificGroup =
    Boolean(params.activeGroupId) && params.activeGroupId !== ALL_GROUPS_VALUE;
  const payload = await fetchJsonOrNull<ReportExecutionResponse>(
    "/api/reports/execute",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spec: params.spec,
        ...(hasSpecificGroup
          ? { groupId: params.activeGroupId }
          : params.groupIds && params.groupIds.length > 0
            ? { groupIds: params.groupIds }
            : {}),
        ...(params.cycleSlug ? { cycleSlug: params.cycleSlug } : {}),
        ...(params.page !== undefined ? { page: params.page } : {}),
        ...(params.pageSize !== undefined ? { pageSize: params.pageSize } : {}),
        ...(params.exportAll ? { export: true } : {}),
      }),
      signal,
    },
  );
  if (!payload) {
    throw new HttpRequestError("Report query failed (404)", 404);
  }
  return payload;
}

export async function recordTemplateRunMetadata(
  templateId: string,
  metadata: { lastRunAt: string; lastRunRowCount: number },
  signal?: AbortSignal,
): Promise<void> {
  await fetchResponse(`/api/report-templates/${encodeURIComponent(templateId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(metadata),
    signal,
  });
}

export function mergeGroupEntities(
  entities: ReportExecutionDataResource["entities"],
  groups: ReadonlyArray<{ id: string; name: string; baseCurrency?: string | null }>,
): ReportExecutionDataResource["entities"] {
  if (groups.length === 0) return entities;
  const existingGroupIds = new Set(
    entities
      .filter((entity) => entity.entityType === "GROUP")
      .map((entity) => entity.id),
  );
  const hydratedGroups: ReportExecutionDataResource["entities"] = [];
  for (const group of groups) {
    if (existingGroupIds.has(group.id)) continue;
    existingGroupIds.add(group.id);
    hydratedGroups.push({
      entityType: "GROUP",
      id: group.id,
      label: group.name,
      secondaryLabel: group.baseCurrency ?? null,
      avatarUrl: null,
    });
  }
  return hydratedGroups.length > 0 ? [...hydratedGroups, ...entities] : entities;
}

export function indexReportEntities(
  entities: ReportExecutionDataResource["entities"],
): Map<string, ReportExecutionDataResource["entities"][number]> {
  const map = new Map<string, ReportExecutionDataResource["entities"][number]>();
  for (const entity of entities) {
    map.set(`${entity.entityType}:${entity.id}`, entity);
    if (!map.has(entity.id)) {
      map.set(entity.id, entity);
    }
  }
  return map;
}

export function resolveReportSortField(columnKey: string): string {
  return ROW_FIELD_TO_SORT_FIELD[columnKey] ?? columnKey;
}

export function formatReportDateCell(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "—";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return formatUtcDate(parsed, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatReportNumberCell(raw: unknown): string {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return "—";
  return formatNumberEnUs(raw);
}

export function getReportColumnAlignClass(
  column: ReportExecutionDataResource["columns"][number],
): string {
  if (column.align === "RIGHT") return "text-right";
  if (column.align === "CENTER") return "text-center";
  if (column.align === "LEFT") return "text-left";
  if (column.type === "MONEY" || column.type === "NUMBER") return "text-right";
  if (column.type === "BADGE" || column.type === "BOOLEAN") return "text-center";
  return "text-left";
}

export function formatGroupingSummary(groupBy: string[]): string {
  if (groupBy.length === 0) return "Itemized expenses";
  const labels = REPORT_GROUP_BY_LABELS as Record<string, string>;
  return `Grouped by ${groupBy.map((g) => labels[g] ?? g).join(" & ")}`;
}

export function formatTimeWindowLabel(timeWindow: string): string {
  const labels = REPORT_TIME_WINDOW_LABELS as Record<string, string>;
  return labels[timeWindow] ?? timeWindow;
}

export function formatSyncedTimestamp(iso: string | null | undefined): string {
  if (!iso) return "Sync pending";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Sync pending";
  const formatted = formatUtcMonthDayTime(parsed);
  return `Last synced ${formatted} UTC`;
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((val, idx) => val === b[idx]);
}

export function areReportInlineFiltersEqual(
  a: { date?: string; dateFrom?: string; dateTo?: string; categories: string[]; paidById: string; paidByIds?: string[]; splitMethod: string; splitMethods?: string[]; isLocked: boolean | null; searchQuery: string },
  b: { date?: string; dateFrom?: string; dateTo?: string; categories: string[]; paidById: string; paidByIds?: string[]; splitMethod: string; splitMethods?: string[]; isLocked: boolean | null; searchQuery: string },
): boolean {
  const aPaidBy = a.paidByIds ?? (a.paidById ? [a.paidById] : []);
  const bPaidBy = b.paidByIds ?? (b.paidById ? [b.paidById] : []);
  const aSplit = a.splitMethods ?? (a.splitMethod ? [a.splitMethod] : []);
  const bSplit = b.splitMethods ?? (b.splitMethod ? [b.splitMethod] : []);
  return (
    sameStringArray(a.categories, b.categories) &&
    (a.date ?? "") === (b.date ?? "") &&
    (a.dateFrom ?? "") === (b.dateFrom ?? "") &&
    (a.dateTo ?? "") === (b.dateTo ?? "") &&
    sameStringArray(aPaidBy, bPaidBy) &&
    sameStringArray(aSplit, bSplit) &&
    a.isLocked === b.isLocked &&
    a.searchQuery === b.searchQuery
  );
}

export function parseReportUrlFilters(
  search: string,
  defaults: { date?: string; dateFrom?: string; dateTo?: string; categories: string[]; paidById: string; paidByIds?: string[]; splitMethod: string; splitMethods?: string[]; isLocked: boolean | null; searchQuery: string },
): { filters: { date: string; dateFrom: string; dateTo: string; categories: string[]; paidById: string; paidByIds: string[]; splitMethod: string; splitMethods: string[]; isLocked: boolean | null; searchQuery: string }; hasUrlOverrides: boolean } {
  const params = new URLSearchParams(search);
  const date = params.has("date")
    ? (params.get("date") ?? "").trim()
    : (defaults.date ?? "");
  const dateFrom = params.has("dateFrom")
    ? (params.get("dateFrom") ?? "").trim()
    : (defaults.dateFrom ?? "");
  const dateTo = params.has("dateTo")
    ? (params.get("dateTo") ?? "").trim()
    : (defaults.dateTo ?? "");
  const categories = params.has("categories")
    ? (params.get("categories") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
    : defaults.categories;
  const defaultPaidByIds = defaults.paidByIds ?? (defaults.paidById ? [defaults.paidById] : []);
  const paidByIds = params.has("paidById")
    ? (params.get("paidById") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
    : defaultPaidByIds;
  const paidById = paidByIds[0] ?? "";
  const defaultSplitMethods = defaults.splitMethods ?? (defaults.splitMethod ? [defaults.splitMethod] : []);
  const splitMethods = params.has("splitMethod")
    ? (params.get("splitMethod") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
    : defaultSplitMethods;
  const splitMethod = splitMethods[0] ?? "";

  let isLocked = defaults.isLocked;
  if (params.has("isLocked")) {
    const rawLocked = (params.get("isLocked") ?? "").trim().toLowerCase();
    if (rawLocked === "true") isLocked = true;
    else if (rawLocked === "false") isLocked = false;
    else if (rawLocked === "all" || rawLocked === "null" || rawLocked === "") isLocked = null;
  }

  const searchQuery = params.has("search")
    ? (params.get("search") ?? "")
    : defaults.searchQuery;

  const filters = { date, dateFrom, dateTo, categories, paidById, paidByIds, splitMethod, splitMethods, isLocked, searchQuery };
  return { filters, hasUrlOverrides: !areReportInlineFiltersEqual(filters, defaults) };
}

export function buildReportFilterUrl(
  currentHref: string,
  filters: { date?: string; dateFrom?: string; dateTo?: string; categories: string[]; paidById: string; paidByIds?: string[]; splitMethod: string; splitMethods?: string[]; isLocked: boolean | null; searchQuery: string },
  defaults: { date?: string; dateFrom?: string; dateTo?: string; categories: string[]; paidById: string; paidByIds?: string[]; splitMethod: string; splitMethods?: string[]; isLocked: boolean | null; searchQuery: string },
): string {
  const url = new URL(currentHref, "https://ledgersplit.invalid");
  const params = url.searchParams;
  if ((filters.date ?? "") === (defaults.date ?? "")) params.delete("date");
  else params.set("date", filters.date ?? "");

  if ((filters.dateFrom ?? "") === (defaults.dateFrom ?? "")) params.delete("dateFrom");
  else params.set("dateFrom", filters.dateFrom ?? "");

  if ((filters.dateTo ?? "") === (defaults.dateTo ?? "")) params.delete("dateTo");
  else params.set("dateTo", filters.dateTo ?? "");
  const sameCategories = sameStringArray(filters.categories, defaults.categories);

  if (sameCategories) params.delete("categories");
  else params.set("categories", filters.categories.join(","));

  const filterPaidBy = filters.paidByIds ?? (filters.paidById ? [filters.paidById] : []);
  const defaultPaidBy = defaults.paidByIds ?? (defaults.paidById ? [defaults.paidById] : []);
  if (sameStringArray(filterPaidBy, defaultPaidBy)) params.delete("paidById");
  else params.set("paidById", filterPaidBy.join(","));

  const filterSplits = filters.splitMethods ?? (filters.splitMethod ? [filters.splitMethod] : []);
  const defaultSplits = defaults.splitMethods ?? (defaults.splitMethod ? [defaults.splitMethod] : []);
  if (sameStringArray(filterSplits, defaultSplits)) params.delete("splitMethod");
  else params.set("splitMethod", filterSplits.join(","));

  if (filters.isLocked === defaults.isLocked) params.delete("isLocked");
  else params.set("isLocked", filters.isLocked === null ? "all" : String(filters.isLocked));

  const trimmedSearch = filters.searchQuery.trim();
  if (trimmedSearch === defaults.searchQuery.trim()) params.delete("search");
  else params.set("search", trimmedSearch);

  const qs = params.toString();
  return `${url.pathname}${qs ? `?${qs}` : ""}${url.hash}`;
}

export function createReportRunQueryString(params: {
  activeGroupId: string;
  cycle: string;
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  categories: string[];
  paidById: string;
  paidByIds?: string[];
  splitMethod: string;
  splitMethods?: string[];
  isLocked: boolean | null;
  searchQuery: string;
  sortField: string;
  sortDirection: "ASC" | "DESC";
  page: number;
  pageSize: number;
  exportAll?: boolean;
  defaults?: Partial<{
    date: string;
    dateFrom: string;
    dateTo: string;
    categories: string[];
    paidById: string;
    paidByIds: string[];
    splitMethod: string;
    splitMethods: string[];
    isLocked: boolean | null;
    searchQuery: string;
  }>;
}): string {
  const qs = new URLSearchParams();
  if (params.activeGroupId && params.activeGroupId !== ALL_GROUPS_VALUE) {
    qs.set("groupId", params.activeGroupId);
  }
  if (params.cycle) qs.set("cycleSlug", params.cycle);
  const trimmedDate = params.date?.trim() ?? "";
  if (trimmedDate) qs.set("date", trimmedDate);
  else if (params.defaults?.date?.trim()) qs.set("date", "");
  const trimmedDateFrom = params.dateFrom?.trim() ?? "";
  if (trimmedDateFrom) qs.set("dateFrom", trimmedDateFrom);
  else if (params.defaults?.dateFrom?.trim()) qs.set("dateFrom", "");
  const trimmedDateTo = params.dateTo?.trim() ?? "";
  if (trimmedDateTo) qs.set("dateTo", trimmedDateTo);
  else if (params.defaults?.dateTo?.trim()) qs.set("dateTo", "");
  if (params.categories.length > 0) {
    qs.set("categories", params.categories.join(","));
  } else if (params.defaults?.categories && params.defaults.categories.length > 0) {
    qs.set("categories", "");
  }
  const paidByList = params.paidByIds ?? (params.paidById ? [params.paidById] : []);
  const defaultPaidByList = params.defaults?.paidByIds ?? (params.defaults?.paidById ? [params.defaults.paidById] : []);
  if (paidByList.length > 0) qs.set("paidById", paidByList.join(","));
  else if (defaultPaidByList.length > 0) qs.set("paidById", "");
  const splitList = params.splitMethods ?? (params.splitMethod ? [params.splitMethod] : []);
  const defaultSplitList = params.defaults?.splitMethods ?? (params.defaults?.splitMethod ? [params.defaults.splitMethod] : []);
  if (splitList.length > 0) qs.set("splitMethod", splitList.join(","));
  else if (defaultSplitList.length > 0) qs.set("splitMethod", "");
  if (params.isLocked === true) {
    qs.set("isLocked", "true");
  } else if (params.isLocked === false) {
    qs.set("isLocked", "false");
  } else if (params.defaults?.isLocked !== null && params.defaults?.isLocked !== undefined) {
    qs.set("isLocked", "all");
  }
  const trimmedSearch = params.searchQuery.trim();
  if (trimmedSearch) qs.set("search", trimmedSearch);
  else if (params.defaults?.searchQuery?.trim()) qs.set("search", "");
  qs.set("sortField", params.sortField);
  qs.set("sortDirection", params.sortDirection);
  qs.set("page", String(params.page));
  qs.set("pageSize", String(params.pageSize));
  if (params.exportAll) qs.set("export", "true");
  return qs.toString();
}
