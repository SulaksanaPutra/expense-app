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
  REPORT_KPI_KEY,
  REPORT_KPI_LABEL,
  REPORT_TEMPLATE_LIMITS,
  type GroupMember,
  type GroupStatus,
  type ReportGroupBy,
  type ReportKpiKey,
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
    groupBy?: ReportGroupBy[];
    metrics?: ReportMetric[];
    sortField?: ReportSortField;
    sortDirection?: ReportSortDirection;
    kpis?: ReportKpiKey[];
    page?: number;
    pageSize?: number;
    exportAll?: boolean;
  }) => Promise<{
    rows: Array<Record<string, string | number | boolean | null>>;
    totalCount: number;
    truncated: boolean;
    lastSyncedAt: string | null;
    summary: Array<{
      kpiKey: ReportKpiKey;
      currency: string | null;
      amountCents: number | null;
      count: number | null;
      lockedCount: number | null;
      totalCount: number | null;
      percentage: number | null;
      entityId: string | null;
      otherCurrencyCount: number | null;
    }>;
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
  },
  deps: LiveReportQueryDeps,
): Promise<ReportExecutionResponse> {
  const cycleSlug = options.cycleSlug ?? getDefaultAnchorCycleSlug();
  const cycleSlugs = resolveTimeWindowCycles(cycleSlug, spec.timeWindow);
  const columns = deriveReportColumns(spec);
  const filters = deriveReportFilters(spec);
  const page = options.exportAll ? 1 : (options.page ?? 1);
  const pageSize =
    options.pageSize ?? REPORT_TEMPLATE_LIMITS.DEFAULT_RUN_PAGE_SIZE;
  const effectiveLimit = options.exportAll
    ? spec.groupBy.length > 0
      ? REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS
      : REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS
    : pageSize;

  let scopedGroupIds: string[];
  let scopedGroupMap: Map<string, LiveReportGroupMeta> | null = null;

  if (options.groupId) {
    try {
      await deps.getByGroupAndUser(options.groupId, userId);
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({
          code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
        });
      }
      throw err;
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
      const allowedGroupIds = new Set(memberships.map((m) => m.group_id));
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
        summary: [],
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
    groupBy: spec.groupBy,
    metrics: spec.metrics,
    sortField: spec.sort.field,
    sortDirection: spec.sort.direction,
    kpis: spec.kpis,
    page,
    pageSize,
    exportAll: options.exportAll,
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

  const summary: ReportExecutionDataResource["summary"] = rpcResult.summary.map(
    (item) => {
      const count =
        item.kpiKey === REPORT_KPI_KEY.LOCK_COVERAGE
          ? (item.lockedCount ?? item.count)
          : item.count;
      const rawItem = item as typeof item & { total_count?: number | null };
      const totalCount = item.totalCount ?? rawItem.total_count ?? null;
      return {
        kpiKey: item.kpiKey,
        label: REPORT_KPI_LABEL[item.kpiKey],
        ...(item.currency !== null ? { currency: item.currency } : {}),
        ...(item.amountCents !== null ? { amountCents: item.amountCents } : {}),
        ...(count !== null ? { count } : {}),
        ...(item.kpiKey === REPORT_KPI_KEY.LOCK_COVERAGE &&
        typeof totalCount === "number"
          ? { totalCount }
          : {}),
        ...(item.percentage !== null ? { percentage: item.percentage } : {}),
        ...(item.entityId !== null
          ? { entityId: item.entityId, entityType: REPORT_ENTITY_TYPE.USER }
          : {}),
        ...(item.otherCurrencyCount !== null
          ? { otherCurrencyCount: item.otherCurrencyCount }
          : {}),
      };
    },
  );

  const uniqueGroupIds = Array.from(
    new Set(
      rows.map((r) => r.groupId).filter((id): id is string => Boolean(id)),
    ),
  ).sort((a, b) => a.localeCompare(b));
  const uniqueUserIds = Array.from(
    new Set([
      ...rows.map((r) => r.paidById).filter((id): id is string => Boolean(id)),
      ...summary
        .map((s) => s.entityId)
        .filter((id): id is string => Boolean(id)),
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

  const effectiveTotal =
    rpcResult.truncated && spec.groupBy.length > 0
      ? Math.min(
          rpcResult.totalCount,
          REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS,
        )
      : rpcResult.totalCount;

  return {
    data: { dataset: spec.dataset, columns, rows, filters, summary, entities },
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
