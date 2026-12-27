import type {
  ReportExecutionDataResource,
  ReportExecutionResponse,
} from "@/dto/reports";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { hydrateMapById } from "@/lib/transform/hydration";
import { buildPaginationMeta } from "@/lib/api/pagination";
import {
  deriveReportColumns,
  deriveReportFilters,
  type ReportSpec,
} from "@/lib/transform/report-dataset-registry";
import { sortReportRowsByRules } from "@/lib/transform/report-sample-preview";
import {
  getDefaultAnchorCycleSlug,
  resolveTimeWindowCycles,
} from "@/lib/transform/report-time-window";
import {
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  MEMBER_STATUS,
  REPORT_ENTITY_FALLBACK,
  REPORT_ENTITY_TYPE,
  REPORT_GROUP_BY,
  REPORT_TEMPLATE_LIMITS,
  type GroupMember,
  type GroupStatus,
  type ReportGroupBy,
  type ReportLockAggregateState,
  type ReportMetric,
  type ReportSortDirection,
  type ReportSortField,
  type SplitMethod,
  type User,
} from "@/types";

export interface LiveReportGroupMeta {
  id: string;
  name: string;
  status: GroupStatus;
  base_currency?: string | null;
}

export interface LiveReportQueryDeps {
  getByGroupAndUser: (groupId: string, userId: string) => Promise<GroupMember>;
  listMembersByUser: (userId: string) => Promise<GroupMember[]>;
  listGroupsByIds?: (groupIds: string[]) => Promise<LiveReportGroupMeta[]>;
  listUsersByIds: (userIds: string[]) => Promise<User[]>;
  runExpenseReportQuery: (request: {
    groupIds?: string[] | null;
    cycleSlugs?: string[] | null;
    categories?: string[] | null;
    paidByIds?: string[] | null;
    splitMethods?: SplitMethod[] | null;
    isLocked?: boolean | null;
    description?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    searchFields?: string[] | null;
    groupBy?: ReportGroupBy[];
    metrics?: ReportMetric[];
    sortField?: ReportSortField;
    sortDirection?: ReportSortDirection;
    page?: number;
    pageSize?: number;
    exportAll?: boolean;
  }) => Promise<{
    rows: Array<Record<string, string | number | boolean | null>>;
    totalCount: number;
    truncated: boolean;
    lastSyncedAt: string | null;
  }>;
}

export async function executeLiveReportQuery(
  userId: string,
  spec: ReportSpec,
  options: {
    groupId?: string;
    groupIds?: string[];
    cycleSlug?: string;
    page?: number;
    pageSize?: number;
    exportAll: boolean;
    verifiedMembership?: GroupMember | null;
  },
  deps: LiveReportQueryDeps,
): Promise<ReportExecutionResponse> {
  const cycleSlug = options.cycleSlug ?? getDefaultAnchorCycleSlug();
  const cycleSlugs = resolveTimeWindowCycles(cycleSlug, spec.timeWindow);
  const columns = deriveReportColumns(spec);
  const filters = deriveReportFilters(spec);
  const isScalarAggregate =
    spec.groupBy.length === 0 && spec.metrics.length > 0;
  const page = options.exportAll || isScalarAggregate ? 1 : (options.page ?? 1);
  const pageSize =
    options.pageSize ?? REPORT_TEMPLATE_LIMITS.DEFAULT_RUN_PAGE_SIZE;
  const effectiveLimit = options.exportAll || isScalarAggregate
    ? spec.groupBy.length > 0
      ? REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS
      : REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS
    : pageSize;

  let scopedGroupIds: string[];
  let scopedGroupMap: Map<string, LiveReportGroupMeta> | null = null;

  if (options.groupId) {
    let membership: GroupMember;
    if (options.verifiedMembership && options.verifiedMembership.group_id === options.groupId) {
      membership = options.verifiedMembership;
    } else {
      try {
        membership = await deps.getByGroupAndUser(options.groupId, userId);
      } catch (err) {
        if (err instanceof RecordNotFoundError) {
          throw new AccessDeniedError({
            code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
          });
        }
        throw err;
      }
    }
    if (!membership || membership.status !== MEMBER_STATUS.ACTIVE) {
      throw new AccessDeniedError({
        code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
      });
    }
    scopedGroupIds = [options.groupId];
  } else if (options.groupIds !== undefined) {
    const requestedGroupIds = Array.from(
      new Set(options.groupIds.filter(Boolean)),
    );
    if (requestedGroupIds.length === 0) {
      scopedGroupIds = [];
    } else {
      let memberships: GroupMember[];
      try {
        memberships = await deps.listMembersByUser(userId);
      } catch (err) {
        if (err instanceof RecordNotFoundError) {
          memberships = [];
        } else {
          throw err;
        }
      }
      const allowedGroupIds = new Set(
        memberships
          .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
          .map((m) => m.group_id),
      );
      for (const requestedId of requestedGroupIds) {
        if (!allowedGroupIds.has(requestedId)) {
          throw new AccessDeniedError({
            code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
          });
        }
      }
      scopedGroupIds = requestedGroupIds;
    }
  } else {
    let memberships: GroupMember[];
    try {
      memberships = await deps.listMembersByUser(userId);
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        memberships = [];
      } else {
        throw err;
      }
    }
    const activeMemberGroupIds = memberships
      .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
      .map((m) => m.group_id);
    if (deps.listGroupsByIds) {
      scopedGroupMap = await hydrateMapById(
        activeMemberGroupIds,
        deps.listGroupsByIds,
      );
      scopedGroupIds = activeMemberGroupIds.filter((id) => {
        const group = scopedGroupMap?.get(id);
        return group !== undefined && group.status !== GROUP_STATUS.ARCHIVED;
      });
    } else {
      scopedGroupIds = activeMemberGroupIds;
    }
  }

  if (scopedGroupIds.length === 0) {
    const filterUserIds = Array.from(
      new Set(
        (spec.filters.paidByIds ?? []).filter((id): id is string =>
          Boolean(id),
        ),
      ),
    ).sort((a, b) => a.localeCompare(b));
    const filterUserById =
      filterUserIds.length > 0
        ? await hydrateMapById(filterUserIds, deps.listUsersByIds)
        : new Map<string, User>();
    const emptyEntities: ReportExecutionDataResource["entities"] =
      filterUserIds.map(
        (id): ReportExecutionDataResource["entities"][number] => {
          const user = filterUserById.get(id);
          return {
            entityType: REPORT_ENTITY_TYPE.USER,
            id,
            label: user?.full_name ?? REPORT_ENTITY_FALLBACK.USER_LABEL,
            secondaryLabel: user?.email ?? null,
            avatarUrl: null,
          };
        },
      );
    return {
      data: {
        dataset: spec.dataset,
        columns,
        rows: [],
        filters,
        entities: emptyEntities,
      },
      meta: {
        isMock: false,
        truncated: false,
        totalCount: 0,
        limit: effectiveLimit,
        cycleSlug,
        lastSyncedAt: null,
        pagination: buildPaginationMeta(0, page, effectiveLimit, {
          defaultPageSize: REPORT_TEMPLATE_LIMITS.DEFAULT_RUN_PAGE_SIZE,
          maxPageSize: REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS,
        }),
      },
    };
  }

  const searchControl = (spec.filterControls ?? []).find(
    (ctrl) => ctrl.key === "search",
  );
  const dateFrom =
    spec.filters.date?.trim() || spec.filters.dateFrom?.trim() || null;
  const dateTo =
    spec.filters.date?.trim() || spec.filters.dateTo?.trim() || null;

  const rpcResult = await deps.runExpenseReportQuery({
    groupIds: scopedGroupIds,
    cycleSlugs,
    categories: spec.filters.categories?.length
      ? spec.filters.categories
      : null,
    paidByIds: spec.filters.paidByIds?.length ? spec.filters.paidByIds : null,
    splitMethods: spec.filters.splitMethods?.length
      ? spec.filters.splitMethods
      : null,
    isLocked: spec.filters.isLocked ?? null,
    description: spec.filters.search?.trim()
      ? spec.filters.search.trim()
      : null,
    dateFrom,
    dateTo,
    searchFields:
      searchControl?.searchFields && searchControl.searchFields.length > 0
        ? [...searchControl.searchFields]
        : null,
    groupBy: spec.groupBy,
    metrics: spec.metrics,
    sortField: spec.sort.field,
    sortDirection: spec.sort.direction,
    page,
    pageSize,
    exportAll: options.exportAll || isScalarAggregate,
  });

  const rows: ReportExecutionDataResource["rows"] = rpcResult.rows.map(
    (raw, idx) => {
      const expenseId =
        typeof raw.expenseId === "string"
          ? raw.expenseId
          : typeof raw.expense_id === "string"
            ? raw.expense_id
            : undefined;
      const groupId =
        typeof raw.groupId === "string"
          ? raw.groupId
          : typeof raw.group_id === "string"
            ? raw.group_id
            : undefined;
      const paidById =
        typeof raw.paidById === "string"
          ? raw.paidById
          : typeof raw.paid_by_id === "string"
            ? raw.paid_by_id
            : typeof raw.paid_by === "string"
              ? raw.paid_by
              : undefined;
      const category =
        typeof raw.category === "string" ? raw.category : undefined;
      const cycleVal =
        typeof raw.cycleSlug === "string"
          ? raw.cycleSlug
          : typeof raw.cycle_slug === "string"
            ? raw.cycle_slug
            : undefined;
      const expenseDate =
        typeof raw.expenseDate === "string"
          ? raw.expenseDate
          : typeof raw.expense_date === "string"
            ? raw.expense_date
            : undefined;
      const splitMethod = (
        typeof raw.splitMethod === "string"
          ? raw.splitMethod
          : typeof raw.split_method === "string"
            ? raw.split_method
            : undefined
      ) as SplitMethod | undefined;
      const isLocked =
        typeof raw.isLocked === "boolean"
          ? raw.isLocked
          : typeof raw.is_locked === "boolean"
            ? raw.is_locked
            : undefined;
      const lockState = (
        typeof raw.lockState === "string"
          ? raw.lockState
          : typeof raw.lock_state === "string"
            ? raw.lock_state
            : undefined
      ) as ReportLockAggregateState | undefined;
      const currency =
        typeof raw.currency === "string" ? raw.currency : undefined;
      const amountCents =
        typeof raw.amountCents === "number"
          ? raw.amountCents
          : typeof raw.amount_cents === "number"
            ? raw.amount_cents
            : undefined;
      const sumAmountCents =
        typeof raw.sumAmountCents === "number"
          ? raw.sumAmountCents
          : typeof raw.sum_amount_cents === "number"
            ? raw.sum_amount_cents
            : undefined;
      const count =
        typeof raw.count === "number"
          ? raw.count
          : typeof raw.expense_count === "number"
            ? raw.expense_count
            : typeof raw.expenseCount === "number"
              ? raw.expenseCount
              : undefined;
      const avgAmountCents =
        typeof raw.avgAmountCents === "number"
          ? raw.avgAmountCents
          : typeof raw.avg_amount_cents === "number"
            ? raw.avg_amount_cents
            : undefined;
      const maxExpenseDate =
        typeof raw.maxExpenseDate === "string"
          ? raw.maxExpenseDate
          : typeof raw.max_expense_date === "string"
            ? raw.max_expense_date
            : undefined;
      const syntheticGroupedRowKey =
        spec.groupBy.length > 0
          ? [
              ...spec.groupBy.map((dim) => {
                if (dim === REPORT_GROUP_BY.GROUP_ID) return groupId ?? "";
                if (dim === REPORT_GROUP_BY.PAID_BY) return paidById ?? "";
                if (dim === REPORT_GROUP_BY.CATEGORY) return category ?? "";
                if (dim === REPORT_GROUP_BY.CYCLE_SLUG) return cycleVal ?? "";
                if (dim === REPORT_GROUP_BY.SPLIT_METHOD)
                  return splitMethod ?? "";
                return isLocked === undefined
                  ? ""
                  : isLocked
                    ? "true"
                    : "false";
              }),
              currency ?? "",
            ].join("|")
          : undefined;
      const rowKey =
        typeof raw.rowKey === "string"
          ? raw.rowKey
          : typeof raw.row_key === "string"
            ? raw.row_key
            : (expenseId ?? syntheticGroupedRowKey ?? String(idx));
      return {
        rowKey,
        ...(expenseId !== undefined ? { expenseId } : {}),
        ...(groupId !== undefined ? { groupId } : {}),
        ...(paidById !== undefined ? { paidById } : {}),
        ...(category !== undefined ? { category } : {}),
        ...(cycleVal !== undefined ? { cycleSlug: cycleVal } : {}),
        ...(expenseDate !== undefined ? { expenseDate } : {}),
        ...(typeof raw.description === "string"
          ? { description: raw.description }
          : {}),
        ...(splitMethod !== undefined ? { splitMethod } : {}),
        ...(isLocked !== undefined ? { isLocked } : {}),
        ...(lockState !== undefined ? { lockState } : {}),
        ...(currency !== undefined ? { currency } : {}),
        ...(amountCents !== undefined ? { amountCents } : {}),
        ...(sumAmountCents !== undefined ? { sumAmountCents } : {}),
        ...(count !== undefined ? { count } : {}),
        ...(avgAmountCents !== undefined ? { avgAmountCents } : {}),
        ...(maxExpenseDate !== undefined ? { maxExpenseDate } : {}),
      };
    },
  );

  if (isScalarAggregate) {
    const byCurrency = new Map<
      string,
      {
        sumAmountCents: number;
        count: number;
        hasAmount: boolean;
        maxExpenseDate: string | null;
        anyLocked: boolean;
        allLocked: boolean;
      }
    >();
    for (const row of rows) {
      const currency = (row.currency ?? "USD").trim().toUpperCase() || "USD";
      const current = byCurrency.get(currency) ?? {
        sumAmountCents: 0,
        count: 0,
        hasAmount: false,
        maxExpenseDate: null,
        anyLocked: false,
        allLocked: true,
      };
      const rowAmount =
        typeof row.sumAmountCents === "number"
          ? row.sumAmountCents
          : typeof row.amountCents === "number"
            ? row.amountCents
            : null;
      if (rowAmount !== null && Number.isFinite(rowAmount)) {
        current.sumAmountCents += rowAmount;
        current.hasAmount = true;
      }
      const rowCount =
        typeof row.count === "number" && Number.isFinite(row.count)
          ? row.count
          : 1;
      current.count += rowCount;
      const rowDate = row.maxExpenseDate ?? row.expenseDate ?? null;
      if (
        rowDate &&
        (current.maxExpenseDate === null || rowDate > current.maxExpenseDate)
      ) {
        current.maxExpenseDate = rowDate;
      }
      if (row.lockState === "ALL_LOCKED" || row.isLocked === true) {
        current.anyLocked = true;
      } else if (row.lockState === "PARTIAL") {
        current.anyLocked = true;
        current.allLocked = false;
      } else {
        current.allLocked = false;
      }
      byCurrency.set(currency, current);
    }

    const summaryRows: ReportExecutionDataResource["rows"] = Array.from(
      byCurrency.entries(),
    ).map(([currency, agg]) => ({
      rowKey: `summary:${currency}`,
      currency,
      ...(agg.hasAmount ? { sumAmountCents: agg.sumAmountCents } : {}),
      count: agg.count,
      ...(agg.hasAmount && agg.count > 0
        ? { avgAmountCents: Math.round(agg.sumAmountCents / agg.count) }
        : {}),
      ...(agg.maxExpenseDate ? { maxExpenseDate: agg.maxExpenseDate } : {}),
      lockState: (agg.allLocked && agg.anyLocked
        ? "ALL_LOCKED"
        : agg.anyLocked
          ? "PARTIAL"
          : "OPEN") as ReportLockAggregateState,
    }));

    return {
      data: { dataset: spec.dataset, columns, rows: summaryRows, filters, entities: [] },
      meta: {
        isMock: false,
        truncated: rpcResult.truncated,
        totalCount: summaryRows.length,
        limit: effectiveLimit,
        ...(options.groupId ? { groupId: options.groupId } : {}),
        cycleSlug,
        lastSyncedAt: rpcResult.lastSyncedAt,
        pagination: buildPaginationMeta(
          summaryRows.length,
          1,
          effectiveLimit,
          {
            defaultPageSize: REPORT_TEMPLATE_LIMITS.DEFAULT_RUN_PAGE_SIZE,
            maxPageSize: REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS,
          },
        ),
      },
    };
  }

  const uniqueGroupIds = Array.from(
    new Set(
      rows.map((r) => r.groupId).filter((id): id is string => Boolean(id)),
    ),
  ).sort((a, b) => a.localeCompare(b));
  const uniqueUserIds = Array.from(
    new Set([
      ...rows.map((r) => r.paidById).filter((id): id is string => Boolean(id)),
      ...(spec.filters.paidByIds ?? []).filter((id): id is string =>
        Boolean(id),
      ),
    ]),
  ).sort((a, b) => a.localeCompare(b));

  let groupEntities: ReportExecutionDataResource["entities"] = [];
  let userById: Map<string, User>;
  if (deps.listGroupsByIds) {
    let groupById: Map<string, LiveReportGroupMeta>;
    if (scopedGroupMap !== null) {
      groupById = scopedGroupMap;
      userById = await hydrateMapById(uniqueUserIds, deps.listUsersByIds);
    } else {
      [groupById, userById] = await Promise.all([
        hydrateMapById(uniqueGroupIds, deps.listGroupsByIds),
        hydrateMapById(uniqueUserIds, deps.listUsersByIds),
      ]);
    }
    groupEntities = uniqueGroupIds.map(
      (id): ReportExecutionDataResource["entities"][number] => {
        const group = groupById.get(id);
        return {
          entityType: REPORT_ENTITY_TYPE.GROUP,
          id,
          label: group?.name ?? REPORT_ENTITY_FALLBACK.GROUP_LABEL,
          secondaryLabel: group?.base_currency ?? null,
          avatarUrl: null,
        };
      },
    );
  } else {
    userById = await hydrateMapById(uniqueUserIds, deps.listUsersByIds);
  }

  const entities: ReportExecutionDataResource["entities"] = [
    ...groupEntities,
    ...uniqueUserIds.map(
      (id): ReportExecutionDataResource["entities"][number] => {
        const user = userById.get(id);
        return {
          entityType: REPORT_ENTITY_TYPE.USER,
          id,
          label: user?.full_name ?? REPORT_ENTITY_FALLBACK.USER_LABEL,
          secondaryLabel: user?.email ?? null,
          avatarUrl: null,
        };
      },
    ),
  ];

  if (spec.sorts && spec.sorts.length > 1) {
    sortReportRowsByRules(rows, spec.sorts);
  }

  const effectiveTotal =
    rpcResult.truncated && spec.groupBy.length > 0
      ? Math.min(
          rpcResult.totalCount,
          REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS,
        )
      : rpcResult.totalCount;

  return {
    data: { dataset: spec.dataset, columns, rows, filters, entities },
    meta: {
      isMock: false,
      truncated: rpcResult.truncated,
      totalCount: rpcResult.totalCount,
      limit: effectiveLimit,
      ...(options.groupId ? { groupId: options.groupId } : {}),
      cycleSlug,
      lastSyncedAt: rpcResult.lastSyncedAt,
      pagination: buildPaginationMeta(effectiveTotal, page, effectiveLimit, {
        defaultPageSize: REPORT_TEMPLATE_LIMITS.DEFAULT_RUN_PAGE_SIZE,
        maxPageSize: REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS,
      }),
    },
  };
}
