"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOptionalGroupState } from "@/components/shared/group-state-provider";
import {
  GROUP_QUERY_GC_TIME_MS,
  GROUP_QUERY_STALE_TIME_MS,
} from "@/components/shared/hooks/use-group-queries";
import type { ListGroupsResponse } from "@/dto/groups";
import type { ReportTemplateResource } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import { groupKeys, reportKeys } from "@/utils/query-keys";
import { downloadDynamicReportCsv } from "@/utils/export";
import { fetchJsonOrEmptyList } from "@/utils/http";
import {
  areReportInlineFiltersEqual,
  buildReportFilterUrl,
  createReportRunQueryString,
  DEFAULT_REPORT_CATEGORIES,
  executeReportSpec,
  mergeGroupEntities,
  mergeReportSpecWithOverrides,
  parseReportUrlFilters,
  recordTemplateRunMetadata,
} from "@/app/(app)/reports/utils/report-viewer-helpers";

const SEARCH_DEBOUNCE_MS = 300;
const getNoopSnapshot = () => 0;
const getEmptySearchSnapshot = () => "";
const getLocationSearchSnapshot = () =>
  typeof window !== "undefined" ? window.location.search : "";
const subscribeNoop = () => () => {};

export function useReportViewerState(params: {
  template: ReportTemplateResource;
  initialExecution: ReportExecutionResponse | null;
  initialSearch?: string;
  activeGroupId: string;
  groups?: ReadonlyArray<{ id: string; name: string; baseCurrency?: string | null }>;
  userId?: string;
  cycle: string;
  onExportCsv?: (args: { template: ReportTemplateResource; queryString: string }) => Promise<void> | void;
  onRefresh?: () => Promise<void> | void;
}) {
  const { template, initialExecution, initialSearch, activeGroupId, groups, userId = "anonymous", cycle, onExportCsv, onRefresh } = params;
  const queryClient = useQueryClient();
  const groupState = useOptionalGroupState();

  const defaultDate = template.spec.filterDate ?? "";
  const defaultDateFrom = template.spec.filterDateFrom ?? "";
  const defaultDateTo = template.spec.filterDateTo ?? "";
  const defaultCategories = template.spec.filterCategories;
  const defaultPaidByIds = template.spec.filterPaidByIds;
  const defaultPaidById = defaultPaidByIds[0] ?? "";
  const defaultSplitMethods = template.spec.filterSplitMethods;
  const defaultSplitMethod = defaultSplitMethods[0] ?? "";
  const defaultIsLocked: boolean | null = template.spec.filterIsLocked ?? null;
  const defaultSearch = template.spec.filterSearch ?? "";

  const filterDefaults = React.useMemo(
    () => ({
      date: defaultDate,
      dateFrom: defaultDateFrom,
      dateTo: defaultDateTo,
      categories: defaultCategories,
      paidById: defaultPaidById,
      paidByIds: defaultPaidByIds,
      splitMethod: defaultSplitMethod,
      splitMethods: defaultSplitMethods,
      isLocked: defaultIsLocked,
      searchQuery: defaultSearch,
    }),
    [defaultCategories, defaultDate, defaultDateFrom, defaultDateTo, defaultIsLocked, defaultPaidById, defaultPaidByIds, defaultSearch, defaultSplitMethod, defaultSplitMethods],
  );

  const clientSearch = React.useSyncExternalStore(
    subscribeNoop,
    getLocationSearchSnapshot,
    getEmptySearchSnapshot,
  );
  const [didHydrateClientSearch, setDidHydrateClientSearch] = React.useState(
    initialSearch !== undefined,
  );

  const [initialUrlState] = React.useState(() =>
    parseReportUrlFilters(initialSearch ?? "", {
      date: defaultDate,
      dateFrom: defaultDateFrom,
      dateTo: defaultDateTo,
      categories: defaultCategories,
      paidById: defaultPaidById,
      paidByIds: defaultPaidByIds,
      splitMethod: defaultSplitMethod,
      splitMethods: defaultSplitMethods,
      isLocked: defaultIsLocked,
      searchQuery: defaultSearch,
    }),
  );

  const [date, setDate] = React.useState<string>(initialUrlState.filters.date);
  const [dateFrom, setDateFrom] = React.useState<string>(initialUrlState.filters.dateFrom);
  const [dateTo, setDateTo] = React.useState<string>(initialUrlState.filters.dateTo);
  const [categories, setCategories] = React.useState<string[]>(initialUrlState.filters.categories);
  const [paidByIds, setPaidByIds] = React.useState<string[]>(initialUrlState.filters.paidByIds);
  const paidById = paidByIds[0] ?? "";
  const [splitMethods, setSplitMethods] = React.useState<string[]>(initialUrlState.filters.splitMethods);
  const splitMethod = splitMethods[0] ?? "";
  const [isLocked, setIsLocked] = React.useState<boolean | null>(initialUrlState.filters.isLocked);
  const [searchQuery, setSearchQuery] = React.useState<string>(initialUrlState.filters.searchQuery);
  const [debouncedSearchQuery, setDebouncedSearchQuery] = React.useState<string>(initialUrlState.filters.searchQuery);
  const [sortField, setSortField] = React.useState<string>(template.spec.sortField);
  const [sortDirection, setSortDirection] = React.useState<"ASC" | "DESC">(template.spec.sortDirection);
  const [page, setPage] = React.useState<number>(initialExecution?.meta?.pagination?.page ?? 1);
  const [refreshing, setRefreshing] = React.useState<boolean>(false);
  const [exporting, setExporting] = React.useState<boolean>(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [exportTruncated, setExportTruncated] = React.useState<boolean>(false);
  const [resetVersion, setResetVersion] = React.useState<number>(0);

  if (
    !didHydrateClientSearch &&
    initialSearch === undefined &&
    clientSearch !== ""
  ) {
    const hydrated = parseReportUrlFilters(clientSearch, filterDefaults);
    setDidHydrateClientSearch(true);
    if (hydrated.hasUrlOverrides) {
      setDate(hydrated.filters.date);
      setDateFrom(hydrated.filters.dateFrom);
      setDateTo(hydrated.filters.dateTo);
      setCategories(hydrated.filters.categories);
      setPaidByIds(hydrated.filters.paidByIds);
      setSplitMethods(hydrated.filters.splitMethods);
      setIsLocked(hydrated.filters.isLocked);
      setSearchQuery(hydrated.filters.searchQuery);
      setDebouncedSearchQuery(hydrated.filters.searchQuery);
    }
  }

  const searchDebounceTimerRef = React.useRef<number | null>(null);
  const clearSearchDebounceTimer = React.useCallback(() => {
    if (searchDebounceTimerRef.current !== null) {
      window.clearTimeout(searchDebounceTimerRef.current);
      searchDebounceTimerRef.current = null;
    }
  }, []);

  const subscribeSearchCleanup = React.useCallback(
    () => () => {
      clearSearchDebounceTimer();
    },
    [clearSearchDebounceTimer],
  );
  React.useSyncExternalStore(subscribeSearchCleanup, getNoopSnapshot, getNoopSnapshot);

  const templateVersionKey = `${template.id}:${template.updatedAt}`;
  const [prevTemplateVersion, setPrevTemplateVersion] = React.useState<string>(templateVersionKey);
  if (prevTemplateVersion !== templateVersionKey) {
    setPrevTemplateVersion(templateVersionKey);
    setDate(defaultDate);
    setDateFrom(defaultDateFrom);
    setDateTo(defaultDateTo);
    setCategories(defaultCategories);
    setPaidByIds(defaultPaidByIds);
    setSplitMethods(defaultSplitMethods);
    setIsLocked(defaultIsLocked);
    setSearchQuery(defaultSearch);
    setDebouncedSearchQuery(defaultSearch);
    setSortField(template.spec.sortField);
    setSortDirection(template.spec.sortDirection);
    setPage(1);
    setErrorMessage(null);
  }

  const scopeKey = `${activeGroupId}:${cycle}`;
  const [prevScopeKey, setPrevScopeKey] = React.useState<string>(scopeKey);
  if (prevScopeKey !== scopeKey) {
    setPrevScopeKey(scopeKey);
    if (page !== 1) setPage(1);
  }

  const payerScopeKey = `${template.id}:${activeGroupId}`;
  const [seenPayersState, setSeenPayersState] = React.useState<{
    scopeKey: string;
    payers: Map<string, ReportExecutionResponse["data"]["entities"][number]>;
  }>(() => {
    const map = new Map<string, ReportExecutionResponse["data"]["entities"][number]>();
    for (const entity of initialExecution?.data.entities ?? []) {
      if (entity.entityType === "USER") map.set(entity.id, entity);
    }
    return { scopeKey: payerScopeKey, payers: map };
  });

  const pageSize = initialExecution?.meta?.pagination?.pageSize ?? 25;
  const activeControllerRef = React.useRef<AbortController | null>(null);
  const requestIdRef = React.useRef<number>(0);
  const refreshIdRef = React.useRef<number>(0);
  const refreshingRef = React.useRef<boolean>(false);

  const activeGroupIds = React.useMemo(
    () => (groups && groups.length > 0 ? groups.map((g) => g.id) : undefined),
    [groups],
  );

  const recordSeenPayers = React.useCallback(
    (res: ReportExecutionResponse) => {
      const userEntities = res.data.entities.filter((e) => e.entityType === "USER");
      if (userEntities.length === 0) return;
      setSeenPayersState((prev) => {
        const base =
          prev.scopeKey === payerScopeKey
            ? new Map(prev.payers)
            : new Map<string, ReportExecutionResponse["data"]["entities"][number]>();
        let changed = prev.scopeKey !== payerScopeKey;
        for (const entity of userEntities) {
          const existing = base.get(entity.id);
          if (!existing || existing.label !== entity.label || existing.avatarUrl !== entity.avatarUrl) {
            base.set(entity.id, entity);
            changed = true;
          }
        }
        return changed ? { scopeKey: payerScopeKey, payers: base } : prev;
      });
    },
    [payerScopeKey],
  );

  const createQueryString = React.useCallback(
    (overrides?: { exportAll?: boolean; targetPage?: number; searchOverride?: string }) =>
      createReportRunQueryString({
        activeGroupId,
        cycle,
        date,
        dateFrom,
        dateTo,
        categories,
        paidById,
        paidByIds,
        splitMethod,
        splitMethods,
        isLocked,
        searchQuery: overrides?.searchOverride ?? debouncedSearchQuery,
        sortField,
        sortDirection,
        page: overrides?.targetPage ?? page,
        pageSize,
        exportAll: overrides?.exportAll,
        defaults: filterDefaults,
      }),
    [
      activeGroupId,
      categories,
      cycle,
      date,
      dateFrom,
      dateTo,
      debouncedSearchQuery,
      filterDefaults,
      isLocked,
      page,
      pageSize,
      paidById,
      paidByIds,
      sortDirection,
      sortField,
      splitMethod,
      splitMethods,
    ],
  );

  const createMergedSpec = React.useCallback(
    (searchOverride?: string) =>
      mergeReportSpecWithOverrides({
        templateSpec: template.spec,
        date,
        dateFrom,
        dateTo,
        categories,
        paidById,
        paidByIds,
        splitMethod,
        splitMethods,
        isLocked,
        searchQuery: searchOverride ?? debouncedSearchQuery,
        sortField,
        sortDirection,
      }),
    [categories, date, dateFrom, dateTo, debouncedSearchQuery, isLocked, paidById, paidByIds, sortDirection, sortField, splitMethod, splitMethods, template.spec],
  );

  const currentSpecKey = React.useMemo(
    () =>
      JSON.stringify({
        templateId: template.id,
        updatedAt: template.updatedAt,
        activeGroupId,
        activeGroupIds,
        cycle,
        date,
        dateFrom,
        dateTo,
        categories,
        paidById,
        paidByIds,
        splitMethod,
        splitMethods,
        isLocked,
        searchQuery: debouncedSearchQuery,
        sortField,
        sortDirection,
        page,
        pageSize,
      }),
    [
      activeGroupId,
      activeGroupIds,
      categories,
      cycle,
      date,
      dateFrom,
      dateTo,
      debouncedSearchQuery,
      isLocked,
      page,
      pageSize,
      paidById,
      paidByIds,
      sortDirection,
      sortField,
      splitMethod,
      splitMethods,
      template.id,
      template.updatedAt,
    ],
  );

  const [initialSpecKey] = React.useState(() =>
    JSON.stringify({
      templateId: template.id,
      updatedAt: template.updatedAt,
      activeGroupId,
      activeGroupIds,
      cycle,
      date: initialUrlState.filters.date,
      dateFrom: initialUrlState.filters.dateFrom,
      dateTo: initialUrlState.filters.dateTo,
      categories: initialUrlState.filters.categories,
      paidById: initialUrlState.filters.paidById,
      paidByIds: initialUrlState.filters.paidByIds,
      splitMethod: initialUrlState.filters.splitMethod,
      splitMethods: initialUrlState.filters.splitMethods,
      isLocked: initialUrlState.filters.isLocked,
      searchQuery: initialUrlState.filters.searchQuery,
      sortField: template.spec.sortField,
      sortDirection: template.spec.sortDirection,
      page: initialExecution?.meta?.pagination?.page ?? 1,
      pageSize,
    }),
  );

  const reportQueryKey = React.useMemo(
    () => reportKeys.execution(currentSpecKey, resetVersion),
    [currentSpecKey, resetVersion],
  );

  const isInitialQuery =
    currentSpecKey === initialSpecKey &&
    resetVersion === 0 &&
    Boolean(initialExecution) &&
    !initialUrlState.hasUrlOverrides;

  const reportQuery = useQuery<ReportExecutionResponse>({
    queryKey: reportQueryKey,
    initialData: isInitialQuery ? (initialExecution ?? undefined) : undefined,
    placeholderData: (previousData) => previousData,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const spec = createMergedSpec();
      return executeReportSpec(
        {
          spec,
          activeGroupId,
          groupIds: activeGroupIds,
          cycleSlug: cycle || undefined,
          page,
          pageSize,
        },
        signal,
      );
    },
  });

  const execution = reportQuery.data ?? (isInitialQuery ? initialExecution : null);
  const [prevExecutionRef, setPrevExecutionRef] = React.useState<ReportExecutionResponse | null>(initialExecution);
  if (execution && execution !== prevExecutionRef) {
    setPrevExecutionRef(execution);
    const userEntities = execution.data.entities.filter((e) => e.entityType === "USER");
    if (userEntities.length > 0) {
      const base =
        seenPayersState.scopeKey === payerScopeKey
          ? new Map(seenPayersState.payers)
          : new Map<string, ReportExecutionResponse["data"]["entities"][number]>();
      let changed = seenPayersState.scopeKey !== payerScopeKey;
      for (const entity of userEntities) {
        const existing = base.get(entity.id);
        if (!existing || existing.label !== entity.label || existing.avatarUrl !== entity.avatarUrl) {
          base.set(entity.id, entity);
          changed = true;
        }
      }
      if (changed) {
        setSeenPayersState({ scopeKey: payerScopeKey, payers: base });
      }
    }
  }

  const cachedGroupList = groupState?.groups;

  const hasMissingGroup = React.useMemo(() => {
    const rowsList = execution?.data.rows ?? [];
    if (rowsList.length === 0) return false;
    const coveredGroupIds = new Set<string>([
      ...(groups ?? []).map((g) => g.id),
      ...(cachedGroupList ?? []).map((g) => g.id),
      ...(execution?.data.entities ?? [])
        .filter((e) => e.entityType === "GROUP")
        .map((e) => e.id),
    ]);
    return rowsList.some((row) => Boolean(row.groupId) && !coveredGroupIds.has(row.groupId!));
  }, [cachedGroupList, execution?.data.entities, execution?.data.rows, groups]);

  const groupsHydrationQuery = useQuery({
    queryKey: groupKeys.list(userId),
    enabled: hasMissingGroup,
    staleTime: GROUP_QUERY_STALE_TIME_MS,
    gcTime: GROUP_QUERY_GC_TIME_MS,
    queryFn: async ({ signal }) => {
      const res = await fetchJsonOrEmptyList<ListGroupsResponse>("/api/groups", {
        method: "GET",
        signal,
      });
      return Array.isArray(res?.data) ? res.data : [];
    },
  });

  const knownGroups = React.useMemo(() => {
    const byId = new Map<string, { id: string; name: string; baseCurrency?: string | null }>();
    for (const g of groups ?? []) {
      byId.set(g.id, { id: g.id, name: g.name, baseCurrency: g.baseCurrency });
    }
    for (const g of cachedGroupList ?? []) {
      if (!byId.has(g.id)) {
        byId.set(g.id, { id: g.id, name: g.name, baseCurrency: g.baseCurrency });
      }
    }
    for (const g of groupsHydrationQuery.data ?? []) {
      if (!byId.has(g.id)) {
        byId.set(g.id, { id: g.id, name: g.name, baseCurrency: g.baseCurrency });
      }
    }
    return Array.from(byId.values());
  }, [cachedGroupList, groups, groupsHydrationQuery.data]);

  const shouldSyncUrl =
    initialSearch !== undefined ||
    didHydrateClientSearch ||
    clientSearch === "";

  const filterUrl = React.useMemo(() => {
    if (typeof window === "undefined" || !shouldSyncUrl) return null;
    return buildReportFilterUrl(
      window.location.href,
      { date, dateFrom, dateTo, categories, paidById, paidByIds, splitMethod, splitMethods, isLocked, searchQuery: debouncedSearchQuery },
      filterDefaults,
    );
  }, [categories, date, dateFrom, dateTo, debouncedSearchQuery, filterDefaults, isLocked, paidById, paidByIds, shouldSyncUrl, splitMethod, splitMethods]);

  const subscribeFilterUrl = React.useCallback(() => {
    if (typeof window === "undefined" || filterUrl === null) {
      return () => {};
    }
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (filterUrl !== currentUrl) {
      window.history.replaceState(window.history.state, "", filterUrl);
    }
    return () => {};
  }, [filterUrl]);

  React.useSyncExternalStore(subscribeFilterUrl, getNoopSnapshot, getNoopSnapshot);

  const loading = reportQuery.isFetching && !refreshing;
  const effectiveErrorMessage =
    errorMessage ??
    (reportQuery.error instanceof Error
      ? reportQuery.error.message
      : reportQuery.isError
        ? "Failed to load report data."
        : null);

  const hasActiveOverrides = React.useMemo(
    () => !areReportInlineFiltersEqual({ date, dateFrom, dateTo, categories, paidById, paidByIds, splitMethod, splitMethods, isLocked, searchQuery }, filterDefaults),
    [categories, date, dateFrom, dateTo, filterDefaults, isLocked, paidById, paidByIds, searchQuery, splitMethod, splitMethods],
  );

  const handleReset = React.useCallback(() => {
    clearSearchDebounceTimer();
    setDate(defaultDate);
    setDateFrom(defaultDateFrom);
    setDateTo(defaultDateTo);
    setCategories(defaultCategories);
    setPaidByIds(defaultPaidByIds);
    setSplitMethods(defaultSplitMethods);
    setIsLocked(defaultIsLocked);
    setSearchQuery(defaultSearch);
    setDebouncedSearchQuery(defaultSearch);
    setErrorMessage(null);
    setPage(1);
    setResetVersion((v) => v + 1);
  }, [clearSearchDebounceTimer, defaultCategories, defaultDate, defaultDateFrom, defaultDateTo, defaultIsLocked, defaultPaidByIds, defaultSearch, defaultSplitMethods]);

  const handleSortChange = React.useCallback(
    (field: string) => {
      if (field.toLowerCase() === sortField.toLowerCase()) {
        setSortDirection((prev) => (prev === "ASC" ? "DESC" : "ASC"));
      } else {
        setSortField(field);
        setSortDirection("DESC");
      }
      setPage(1);
    },
    [sortField],
  );

  const handleSearchQueryChange = React.useCallback(
    (next: string) => {
      setSearchQuery(next);
      setPage(1);
      clearSearchDebounceTimer();
      if (next === debouncedSearchQuery) return;
      if (typeof window !== "undefined") {
        searchDebounceTimerRef.current = window.setTimeout(() => {
          searchDebounceTimerRef.current = null;
          setDebouncedSearchQuery(next);
        }, SEARCH_DEBOUNCE_MS);
      } else {
        setDebouncedSearchQuery(next);
      }
    },
    [clearSearchDebounceTimer, debouncedSearchQuery],
  );

  const handleRefresh = React.useCallback(async () => {
    if (refreshing || refreshingRef.current) return;
    if (onRefresh) {
      refreshingRef.current = true;
      setRefreshing(true);
      try {
        await onRefresh();
      } finally {
        refreshingRef.current = false;
        setRefreshing(false);
      }
      return;
    }

    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    const requestId = ++requestIdRef.current;
    const refreshId = ++refreshIdRef.current;

    refreshingRef.current = true;
    setRefreshing(true);
    setErrorMessage(null);
    const spec = createMergedSpec();
    try {
      const res = await executeReportSpec(
        {
          spec,
          activeGroupId,
          groupIds: activeGroupIds,
          cycleSlug: cycle || undefined,
          page,
          pageSize,
        },
        controller.signal,
      );
      if (!controller.signal.aborted && requestId === requestIdRef.current) {
        queryClient.setQueryData(reportQueryKey, res);
        recordSeenPayers(res);
        if (!hasActiveOverrides) {
          try {
            await recordTemplateRunMetadata(
              template.id,
              {
                lastRunAt: new Date().toISOString(),
                lastRunRowCount: res.meta?.totalCount ?? res.data.rows.length,
              },
              controller.signal,
            );
          } catch (err: unknown) {
            if (!(err instanceof DOMException && err.name === "AbortError")) {
              console.error("[use-report-viewer-state] Failed to record template run metadata:", err);
            }
          }
        }
      }
    } catch (err: unknown) {
      const aborted = (err instanceof DOMException || err instanceof Error) && err.name === "AbortError";
      if (controller.signal.aborted || requestId !== requestIdRef.current || aborted) return;
      setErrorMessage(err instanceof Error ? err.message : "Failed to refresh report.");
    } finally {
      if (refreshId === refreshIdRef.current) {
        refreshingRef.current = false;
        setRefreshing(false);
      }
    }
  }, [
    activeGroupId,
    activeGroupIds,
    createMergedSpec,
    cycle,
    hasActiveOverrides,
    onRefresh,
    page,
    pageSize,
    queryClient,
    recordSeenPayers,
    refreshing,
    reportQueryKey,
    template.id,
  ]);

  const handleExportCsv = React.useCallback(async () => {
    if (exporting || execution?.meta?.isMock) return;
    const qs = createQueryString({ exportAll: true, targetPage: 1 });
    if (onExportCsv) {
      await onExportCsv({ template, queryString: qs });
      return;
    }
    setExporting(true);
    setExportTruncated(false);
    setErrorMessage(null);
    try {
      const res = await executeReportSpec({
        spec: createMergedSpec(),
        activeGroupId,
        groupIds: activeGroupIds,
        cycleSlug: cycle || undefined,
        page: 1,
        pageSize,
        exportAll: true,
      });
      if (res.meta?.isMock) return;
      if (res.meta?.truncated) setExportTruncated(true);
      downloadDynamicReportCsv({
        templateName: template.name,
        cycleSlug: cycle,
        columns: res.data.columns,
        rows: res.data.rows,
        entities: mergeGroupEntities(res.data.entities, knownGroups),
      });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to export CSV.");
    } finally {
      setExporting(false);
    }
  }, [
    activeGroupId,
    activeGroupIds,
    createMergedSpec,
    createQueryString,
    cycle,
    execution?.meta?.isMock,
    exporting,
    knownGroups,
    onExportCsv,
    pageSize,
    template,
  ]);

  const rows = React.useMemo(() => execution?.data.rows ?? [], [execution?.data.rows]);

  const entities = React.useMemo(
    () => mergeGroupEntities(execution?.data.entities ?? [], knownGroups),
    [execution?.data.entities, knownGroups],
  );

  const availableCategories = React.useMemo(() => {
    const set = new Set<string>([...DEFAULT_REPORT_CATEGORIES, ...defaultCategories]);
    for (const row of rows) {
      if (row.category) set.add(row.category);
    }
    return Array.from(set);
  }, [defaultCategories, rows]);

  const availablePayers = React.useMemo(() => {
    const merged = new Map<string, ReportExecutionResponse["data"]["entities"][number]>(
      seenPayersState.scopeKey === payerScopeKey ? seenPayersState.payers : undefined,
    );
    for (const entity of execution?.data.entities ?? []) {
      if (entity.entityType === "USER") merged.set(entity.id, entity);
    }
    return Array.from(merged.values());
  }, [execution?.data.entities, payerScopeKey, seenPayersState]);

  return {
    execution,
    entities,
    date,
    dateFrom,
    dateTo,
    categories,
    paidById,
    paidByIds,
    splitMethod,
    splitMethods,
    isLocked,
    searchQuery,
    sortField,
    sortDirection,
    page,
    pageSize,
    loading,
    refreshing,
    exporting,
    errorMessage: effectiveErrorMessage,
    exportTruncated,
    hasActiveOverrides,
    availableCategories,
    availablePayers,
    setDate: (next: string) => {
      setDate(next);
      setPage(1);
    },
    setDateFrom: (next: string) => {
      setDateFrom(next);
      setPage(1);
    },
    setDateTo: (next: string) => {
      setDateTo(next);
      setPage(1);
    },
    setCategories: (next: string[]) => {
      setCategories(next);
      setPage(1);
    },
    setPaidById: (next: string) => {
      setPaidByIds(next ? [next] : []);
      setPage(1);
    },
    setPaidByIds: (next: string[]) => {
      setPaidByIds(next);
      setPage(1);
    },
    setSplitMethod: (next: string) => {
      setSplitMethods(next ? [next] : []);
      setPage(1);
    },
    setSplitMethods: (next: string[]) => {
      setSplitMethods(next);
      setPage(1);
    },
    setIsLocked: (next: boolean | null) => {
      setIsLocked(next);
      setPage(1);
    },
    setSearchQuery: handleSearchQueryChange,
    setPage,
    setErrorMessage,
    handleReset,
    handleSortChange,
    handleRefresh,
    handleExportCsv,
  };
}
