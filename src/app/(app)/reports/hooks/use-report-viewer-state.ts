"use client";

import * as React from "react";
import type { ReportTemplateResource } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import { downloadDynamicReportCsv } from "@/utils/export";
import {
  areReportInlineFiltersEqual,
  buildReportFilterUrl,
  createReportRunQueryString,
  DEFAULT_REPORT_CATEGORIES,
  fetchReportTemplateRun,
  parseReportUrlFilters,
} from "@/app/(app)/reports/utils/report-viewer-helpers";

const SEARCH_DEBOUNCE_MS = 300;

export function useReportViewerState(params: {
  template: ReportTemplateResource;
  initialExecution: ReportExecutionResponse | null;
  initialSearch?: string;
  activeGroupId: string;
  cycle: string;
  onExportCsv?: (args: { template: ReportTemplateResource; queryString: string }) => Promise<void> | void;
  onRefresh?: () => Promise<void> | void;
}) {
  const { template, initialExecution, initialSearch, activeGroupId, cycle, onExportCsv, onRefresh } = params;

  const defaultCategories = template.spec.filterCategories;
  const defaultPaidById = template.spec.filterPaidByIds[0] ?? "";
  const defaultSplitMethod = template.spec.filterSplitMethods[0] ?? "";
  const defaultIsLocked: boolean | null = template.spec.filterIsLocked ?? null;
  const defaultSearch = template.spec.filterSearch ?? "";

  const filterDefaults = React.useMemo(
    () => ({
      categories: defaultCategories,
      paidById: defaultPaidById,
      splitMethod: defaultSplitMethod,
      isLocked: defaultIsLocked,
      searchQuery: defaultSearch,
    }),
    [defaultCategories, defaultIsLocked, defaultPaidById, defaultSearch, defaultSplitMethod],
  );

  const [initialUrlState] = React.useState(() =>
    parseReportUrlFilters(
      initialSearch ?? (typeof window !== "undefined" ? window.location.search : ""),
      { categories: defaultCategories, paidById: defaultPaidById, splitMethod: defaultSplitMethod, isLocked: defaultIsLocked, searchQuery: defaultSearch },
    ),
  );

  const [execution, setExecution] = React.useState<ReportExecutionResponse | null>(initialExecution);
  const [categories, setCategories] = React.useState<string[]>(initialUrlState.filters.categories);
  const [paidById, setPaidById] = React.useState<string>(initialUrlState.filters.paidById);
  const [splitMethod, setSplitMethod] = React.useState<string>(initialUrlState.filters.splitMethod);
  const [isLocked, setIsLocked] = React.useState<boolean | null>(initialUrlState.filters.isLocked);
  const [searchQuery, setSearchQuery] = React.useState<string>(initialUrlState.filters.searchQuery);
  const [debouncedSearchQuery, setDebouncedSearchQuery] = React.useState<string>(initialUrlState.filters.searchQuery);
  const [sortField, setSortField] = React.useState<string>(template.spec.sortField);
  const [sortDirection, setSortDirection] = React.useState<"ASC" | "DESC">(template.spec.sortDirection);
  const [page, setPage] = React.useState<number>(initialExecution?.meta?.pagination?.page ?? 1);
  const [loading, setLoading] = React.useState<boolean>(!initialExecution || initialUrlState.hasUrlOverrides);
  const [refreshing, setRefreshing] = React.useState<boolean>(false);
  const [exporting, setExporting] = React.useState<boolean>(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [exportTruncated, setExportTruncated] = React.useState<boolean>(false);

  const templateVersionKey = `${template.id}:${template.updatedAt}`;
  const [prevTemplateVersion, setPrevTemplateVersion] = React.useState<string>(templateVersionKey);
  if (prevTemplateVersion !== templateVersionKey) {
    setPrevTemplateVersion(templateVersionKey);
    setCategories(defaultCategories);
    setPaidById(defaultPaidById);
    setSplitMethod(defaultSplitMethod);
    setIsLocked(defaultIsLocked);
    setSearchQuery(defaultSearch);
    setDebouncedSearchQuery(defaultSearch);
    setSortField(template.spec.sortField);
    setSortDirection(template.spec.sortDirection);
    setPage(1);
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
  const isFirstEffectRef = React.useRef<boolean>(
    Boolean(initialExecution) && !initialUrlState.hasUrlOverrides,
  );
  const activeControllerRef = React.useRef<AbortController | null>(null);
  const requestIdRef = React.useRef<number>(0);
  const refreshIdRef = React.useRef<number>(0);
  const refreshingRef = React.useRef<boolean>(false);

  const recordSeenPayers = React.useCallback((res: ReportExecutionResponse) => {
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
  }, [payerScopeKey]);

  React.useEffect(() => {
    if (searchQuery === debouncedSearchQuery) return;
    const timerId = window.setTimeout(() => setDebouncedSearchQuery(searchQuery), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timerId);
  }, [debouncedSearchQuery, searchQuery]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const nextUrl = buildReportFilterUrl(
      window.location.href,
      { categories, paidById, splitMethod, isLocked, searchQuery: debouncedSearchQuery },
      filterDefaults,
    );
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [categories, debouncedSearchQuery, filterDefaults, isLocked, paidById, splitMethod]);

  const createQueryString = React.useCallback(
    (overrides?: { exportAll?: boolean; targetPage?: number; searchOverride?: string }) =>
      createReportRunQueryString({
        activeGroupId, cycle, categories, paidById, splitMethod, isLocked,
        searchQuery: overrides?.searchOverride ?? debouncedSearchQuery,
        sortField, sortDirection, page: overrides?.targetPage ?? page, pageSize,
        exportAll: overrides?.exportAll, defaults: filterDefaults,
      }),
    [activeGroupId, categories, cycle, debouncedSearchQuery, filterDefaults, isLocked, page, pageSize, paidById, sortDirection, sortField, splitMethod],
  );

  React.useEffect(() => {
    if (isFirstEffectRef.current) {
      isFirstEffectRef.current = false;
      return;
    }

    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    const requestId = ++requestIdRef.current;
    const queryString = createQueryString({ targetPage: page });

    const runQuery = async () => {
      await Promise.resolve();
      if (controller.signal.aborted || requestId !== requestIdRef.current) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await fetchReportTemplateRun(template.id, "GET", queryString, controller.signal);
        if (!controller.signal.aborted && requestId === requestIdRef.current) {
          setExecution(res);
          recordSeenPayers(res);
        }
      } catch (err: unknown) {
        const aborted = (err instanceof DOMException || err instanceof Error) && err.name === "AbortError";
        if (controller.signal.aborted || requestId !== requestIdRef.current || aborted) return;
        setErrorMessage(err instanceof Error ? err.message : "Failed to load report data.");
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    };

    void runQuery();
    return () => controller.abort();
  }, [createQueryString, page, recordSeenPayers, template.id]);

  const hasActiveOverrides = React.useMemo(
    () => !areReportInlineFiltersEqual({ categories, paidById, splitMethod, isLocked, searchQuery }, filterDefaults),
    [categories, filterDefaults, isLocked, paidById, searchQuery, splitMethod],
  );

  const handleReset = React.useCallback(() => {
    setCategories(defaultCategories);
    setPaidById(defaultPaidById);
    setSplitMethod(defaultSplitMethod);
    setIsLocked(defaultIsLocked);
    setSearchQuery(defaultSearch);
    setDebouncedSearchQuery(defaultSearch);
    setPage(1);
  }, [defaultCategories, defaultIsLocked, defaultPaidById, defaultSearch, defaultSplitMethod]);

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
    setLoading(false);
    setErrorMessage(null);
    const method: "GET" | "POST" = hasActiveOverrides ? "GET" : "POST";
    try {
      const res = await fetchReportTemplateRun(
        template.id,
        method,
        createQueryString({ searchOverride: searchQuery }),
        controller.signal,
      );
      if (!controller.signal.aborted && requestId === requestIdRef.current) {
        setExecution(res);
        recordSeenPayers(res);
      }
    } catch (err: unknown) {
      const aborted = (err instanceof DOMException || err instanceof Error) && err.name === "AbortError";
      if (controller.signal.aborted || requestId !== requestIdRef.current || aborted) return;
      setErrorMessage(err instanceof Error ? err.message : "Failed to refresh report.");
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
      if (refreshId === refreshIdRef.current) {
        refreshingRef.current = false;
        setRefreshing(false);
      }
    }
  }, [createQueryString, hasActiveOverrides, onRefresh, recordSeenPayers, refreshing, searchQuery, template.id]);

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
      const res = await fetchReportTemplateRun(template.id, "GET", qs);
      if (res.meta?.isMock) return;
      if (res.meta?.truncated) setExportTruncated(true);
      downloadDynamicReportCsv({
        templateName: template.name,
        cycleSlug: cycle,
        columns: res.data.columns,
        rows: res.data.rows,
        entities: res.data.entities,
      });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to export CSV.");
    } finally {
      setExporting(false);
    }
  }, [createQueryString, cycle, execution?.meta?.isMock, exporting, onExportCsv, template]);

  const rows = React.useMemo(() => execution?.data.rows ?? [], [execution?.data.rows]);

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
    execution, categories, paidById, splitMethod, isLocked, searchQuery,
    sortField, sortDirection, page, pageSize, loading, refreshing, exporting,
    errorMessage, exportTruncated, hasActiveOverrides, availableCategories, availablePayers,
    setCategories: (next: string[]) => { setCategories(next); setPage(1); },
    setPaidById: (next: string) => { setPaidById(next); setPage(1); },
    setSplitMethod: (next: string) => { setSplitMethod(next); setPage(1); },
    setIsLocked: (next: boolean | null) => { setIsLocked(next); setPage(1); },
    setSearchQuery: (next: string) => { setSearchQuery(next); setPage(1); },
    setPage, setErrorMessage, handleReset, handleSortChange, handleRefresh, handleExportCsv,
  };
}
