"use client";

import { reportKeys } from "@/utils/query-keys";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PaginationResponse } from "@/dto/common";
import type {
  ListReportTemplatesRequest,
  ReportTemplateResource,
} from "@/dto/report-templates";
import {
  deleteReportTemplateApi,
  duplicateReportTemplateApi,
  listReportTemplatesApi,
  patchReportTemplateApi,
  runReportTemplateApi,
} from "@/app/(app)/reports/utils/reports-gallery-api";

const SEARCH_DEBOUNCE_MS = 300;
const getNoopSnapshot = () => 0;

export function useReportsGallery({
  initialTemplates,
  initialPagination,
  initialTotalCount,
  initialGroupId = null,
  groupIds,
  initialCycleSlug = null,
}: {
  initialTemplates: ReportTemplateResource[];
  initialPagination: PaginationResponse;
  initialTotalCount?: number;
  initialGroupId?: string | null;
  groupIds?: string[];
  initialCycleSlug?: string | null;
}) {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInputState] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [tab, setTab] = React.useState<"all" | "pinned">("all");
  const [sort, setSort] =
    React.useState<NonNullable<ListReportTemplatesRequest["sort"]>>("recent");
  const [page, setPage] = React.useState<number>(initialPagination.page || 1);
  const [runningTemplateIds, setRunningTemplateIds] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [mutatingTemplateIds, setMutatingTemplateIds] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [banner, setBanner] = React.useState<{
    tone: "error" | "warning" | "success" | "info";
    title: string;
    description?: string;
  } | null>(null);
  const [renameTarget, setRenameTarget] = React.useState<ReportTemplateResource | null>(null);
  const [renameValue, setRenameValue] = React.useState("");
  const [renameError, setRenameError] = React.useState<string | null>(null);
  const [isRenaming, setIsRenaming] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<ReportTemplateResource | null>(null);
  const [isDeleting, setIsDeleting] = React.useState(false);

  const runningIdsRef = React.useRef<Set<string>>(new Set());
  const mutatingIdsRef = React.useRef<Set<string>>(new Set());
  const isRenamingRef = React.useRef(false);
  const isDeletingRef = React.useRef(false);
  const searchTimerRef = React.useRef<number | null>(null);
  const pageSize = initialPagination.pageSize || 12;

  const clearSearchTimer = React.useCallback(() => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
  }, []);

  const subscribeSearchCleanup = React.useCallback(
    () => () => {
      clearSearchTimer();
    },
    [clearSearchTimer],
  );
  React.useSyncExternalStore(subscribeSearchCleanup, getNoopSnapshot, getNoopSnapshot);

  const showError = React.useCallback((title: string, description: string) => {
    setBanner({ tone: "error", title, description });
  }, []);

  const initialQueryParams = React.useMemo(
    () => ({
      templates: initialTemplates,
      pagination: initialPagination,
      totalCount: initialTotalCount ?? initialPagination.totalItems,
    }),
    [initialPagination, initialTemplates, initialTotalCount],
  );

  const [initialKeyString] = React.useState(() =>
    JSON.stringify({
      page: initialPagination.page || 1,
      pageSize,
      sort: "recent",
      search: "",
      pinnedOnly: false,
    }),
  );

  const currentKeyString = React.useMemo(
    () =>
      JSON.stringify({
        page,
        pageSize,
        sort,
        search: debouncedSearch,
        pinnedOnly: tab === "pinned",
      }),
    [debouncedSearch, page, pageSize, sort, tab],
  );

  const galleryQueryKey = React.useMemo(
    () =>
      reportKeys.templatesList({
        page,
        pageSize,
        sort,
        search: debouncedSearch,
        pinnedOnly: tab === "pinned",
      }),
    [debouncedSearch, page, pageSize, sort, tab],
  );

  const isInitialQuery = currentKeyString === initialKeyString;

  const templatesQuery = useQuery<{ templates: ReportTemplateResource[]; pagination: PaginationResponse; totalCount: number }>({
    queryKey: galleryQueryKey,
    initialData: isInitialQuery ? initialQueryParams : undefined,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const result = await listReportTemplatesApi(
        {
          page,
          pageSize,
          sort,
          search: debouncedSearch,
          pinnedOnly: tab === "pinned",
        },
        signal,
      );
      if (!result.ok || !result.data) {
        throw new Error(result.errorMessage ?? "Please try again in a moment.");
      }
      return {
        templates: result.data.templates,
        pagination: result.data.pagination,
        totalCount: result.data.totalCount,
      };
    },
  });

  const emptyQueryData = React.useMemo(
    () => ({
      templates: [] as ReportTemplateResource[],
      pagination: {
        page,
        pageSize,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: page > 1,
      },
      totalCount: 0,
    }),
    [page, pageSize],
  );

  const fallbackData = isInitialQuery ? initialQueryParams : emptyQueryData;
  const data = templatesQuery.data ?? fallbackData;
  const templates = data.templates;
  const pagination = data.pagination;
  const totalCount = data.totalCount;
  const isFetching = templatesQuery.isFetching;
  const isLoading =
    (templatesQuery.isPending && !isInitialQuery) ||
    (templatesQuery.isFetching && !templatesQuery.data);

  const effectiveBanner =
    banner ??
    (templatesQuery.isError
      ? {
          tone: "error" as const,
          title: "Unable to load templates",
          description:
            templatesQuery.error instanceof Error
              ? templatesQuery.error.message
              : "Please try again in a moment.",
        }
      : null);

  const updateCurrentCache = React.useCallback(
    (updater: (prev: { templates: ReportTemplateResource[]; pagination: PaginationResponse; totalCount: number }) => { templates: ReportTemplateResource[]; pagination: PaginationResponse; totalCount: number }) => {
      queryClient.setQueryData<{ templates: ReportTemplateResource[]; pagination: PaginationResponse; totalCount: number }>(galleryQueryKey, (prev) =>
        updater(prev ?? fallbackData),
      );
    },
    [fallbackData, galleryQueryKey, queryClient],
  );

  const setSearchInput = React.useCallback(
    (next: string) => {
      setSearchInputState(next);
      const trimmed = next.trim();
      clearSearchTimer();
      if (trimmed === debouncedSearch) return;
      if (typeof window !== "undefined") {
        searchTimerRef.current = window.setTimeout(() => {
          searchTimerRef.current = null;
          setDebouncedSearch(trimmed);
          setPage(1);
        }, SEARCH_DEBOUNCE_MS);
      } else {
        setDebouncedSearch(trimmed);
        setPage(1);
      }
    },
    [clearSearchTimer, debouncedSearch],
  );

  const refresh = React.useCallback(() => {
    setBanner(null);
    void queryClient.invalidateQueries({ queryKey: reportKeys.templatesAll });
  }, [queryClient]);

  const handleRunTemplate = React.useCallback(
    async (template: ReportTemplateResource) => {
      if (runningIdsRef.current.has(template.id)) return;
      runningIdsRef.current.add(template.id);
      setRunningTemplateIds(new Set(runningIdsRef.current));
      setBanner(null);
      try {
        const result = await runReportTemplateApi(template.id, {
          groupId: initialGroupId ?? undefined,
          groupIds: !initialGroupId && groupIds && groupIds.length > 0 ? groupIds : undefined,
          cycleSlug: initialCycleSlug ?? undefined,
        });
        if (!result.ok || !result.data) {
          showError("Unable to run report", result.errorMessage ?? `Could not run "${template.name}".`);
          return;
        }
        const nextRowCount = result.data.rowCount ?? template.lastRunRowCount;
        updateCurrentCache((prev) => ({
          ...prev,
          templates: prev.templates.map((item) =>
            item.id === template.id
              ? { ...item, lastRunAt: result.data?.executedAt ?? item.lastRunAt, lastRunRowCount: nextRowCount }
              : item,
          ),
        }));
        setBanner({
          tone: "success",
          title: `Ran "${template.name}"`,
          description:
            nextRowCount !== null
              ? `Returned ${nextRowCount} ${nextRowCount === 1 ? "row" : "rows"}.`
              : "Report run completed.",
        });
      } catch {
        showError("Unable to run report", "Network error while executing the report.");
      } finally {
        runningIdsRef.current.delete(template.id);
        setRunningTemplateIds(new Set(runningIdsRef.current));
      }
    },
    [groupIds, initialCycleSlug, initialGroupId, showError, updateCurrentCache],
  );

  const handleTogglePin = React.useCallback(
    async (template: ReportTemplateResource) => {
      if (mutatingIdsRef.current.has(template.id)) return;
      mutatingIdsRef.current.add(template.id);
      setMutatingTemplateIds(new Set(mutatingIdsRef.current));
      setBanner(null);
      const nextPinned = !template.isPinned;
      try {
        const result = await patchReportTemplateApi(template.id, { isPinned: nextPinned });
        if (!result.ok) {
          showError("Unable to update pin status", result.errorMessage ?? `Could not update "${template.name}".`);
          return;
        }
        const updated = result.data ?? { ...template, isPinned: nextPinned };
        const removedFromPinned = tab === "pinned" && !updated.isPinned;
        const shouldDecrementPage = removedFromPinned && templates.length === 1 && page > 1;
        updateCurrentCache((prev) => {
          const nextTemplates = removedFromPinned
            ? prev.templates.filter((item) => item.id !== template.id)
            : prev.templates.map((item) => (item.id === template.id ? updated : item));
          const nextTotalItems = removedFromPinned
            ? Math.max(0, prev.totalCount - 1)
            : prev.totalCount;
          const nextTotalPages = Math.max(1, Math.ceil(nextTotalItems / prev.pagination.pageSize));
          return {
            ...prev,
            templates: nextTemplates,
            totalCount: nextTotalItems,
            pagination: {
              ...prev.pagination,
              totalItems: nextTotalItems,
              totalPages: nextTotalPages,
              hasNextPage: prev.pagination.page < nextTotalPages,
              hasPreviousPage: prev.pagination.page > 1,
            },
          };
        });
        if (shouldDecrementPage) {
          setPage(page - 1);
        }
        await queryClient.invalidateQueries({ queryKey: reportKeys.templatesAll });
      } catch {
        showError("Unable to update pin status", "Network error while saving changes.");
      } finally {
        mutatingIdsRef.current.delete(template.id);
        setMutatingTemplateIds(new Set(mutatingIdsRef.current));
      }
    },
    [page, queryClient, showError, tab, templates.length, updateCurrentCache],
  );

  const handleDuplicate = React.useCallback(
    async (template: ReportTemplateResource) => {
      if (mutatingIdsRef.current.has(template.id)) return;
      mutatingIdsRef.current.add(template.id);
      setMutatingTemplateIds(new Set(mutatingIdsRef.current));
      setBanner(null);
      try {
        const result = await duplicateReportTemplateApi(template.id);
        if (result.status === 409) {
          setBanner({
            tone: "warning",
            title: "Template limit reached (50/50)",
            description: result.errorMessage ?? undefined,
          });
          return;
        }
        if (!result.ok) {
          showError("Unable to duplicate template", result.errorMessage ?? `Could not duplicate "${template.name}".`);
          return;
        }
        await queryClient.invalidateQueries({ queryKey: reportKeys.templatesAll });
        setBanner({ tone: "success", title: `Duplicated "${template.name}"` });
      } catch {
        showError("Unable to duplicate template", "Network error while duplicating template.");
      } finally {
        mutatingIdsRef.current.delete(template.id);
        setMutatingTemplateIds(new Set(mutatingIdsRef.current));
      }
    },
    [queryClient, showError],
  );

  const handleOpenRename = React.useCallback((template: ReportTemplateResource) => {
    setRenameTarget(template);
    setRenameValue(template.name);
    setRenameError(null);
  }, []);

  const handleConfirmRename = React.useCallback(async () => {
    if (isRenaming || isRenamingRef.current || !renameTarget) return;
    const trimmed = renameValue.trim();
    if (trimmed.length === 0) {
      setRenameError("Template name is required.");
      return;
    }
    isRenamingRef.current = true;
    setIsRenaming(true);
    setRenameError(null);
    try {
      const result = await patchReportTemplateApi(renameTarget.id, { name: trimmed });
      if (!result.ok) {
        setRenameError(result.errorMessage ?? "Unable to rename template.");
        return;
      }
      const updated = result.data ?? { ...renameTarget, name: trimmed };
      updateCurrentCache((prev) => ({
        ...prev,
        templates: prev.templates.map((item) => (item.id === renameTarget.id ? updated : item)),
      }));
      setRenameTarget(null);
      setBanner({ tone: "success", title: `Renamed template to "${updated.name}"` });
    } catch {
      setRenameError("Network error while renaming template.");
    } finally {
      isRenamingRef.current = false;
      setIsRenaming(false);
    }
  }, [isRenaming, renameTarget, renameValue, updateCurrentCache]);

  const handleConfirmDelete = React.useCallback(async () => {
    if (isDeleting || isDeletingRef.current || !deleteTarget) return;
    isDeletingRef.current = true;
    setIsDeleting(true);
    setBanner(null);
    try {
      const result = await deleteReportTemplateApi(deleteTarget.id);
      if (!result.ok) {
        showError("Unable to delete template", result.errorMessage ?? `Could not delete "${deleteTarget.name}".`);
        return;
      }
      const deletedName = deleteTarget.name;
      const nextPage = templates.length === 1 && page > 1 ? page - 1 : page;
      setDeleteTarget(null);
      if (nextPage !== page) {
        setPage(nextPage);
      } else {
        await queryClient.invalidateQueries({ queryKey: reportKeys.templatesAll });
      }
      setBanner({ tone: "success", title: `Deleted "${deletedName}"` });
    } catch {
      showError("Unable to delete template", "Network error while deleting template.");
    } finally {
      isDeletingRef.current = false;
      setIsDeleting(false);
    }
  }, [deleteTarget, isDeleting, page, queryClient, showError, templates.length]);

  const handleResetFilters = React.useCallback(() => {
    clearSearchTimer();
    setSearchInputState("");
    setDebouncedSearch("");
    setTab("all");
    setSort("recent");
    setPage(1);
    setBanner(null);
  }, [clearSearchTimer]);

  const runningTemplateId = Array.from(runningTemplateIds)[0] ?? null;
  const mutatingTemplateId = Array.from(mutatingTemplateIds)[0] ?? null;

  return {
    templates,
    pagination,
    totalCount,
    searchInput,
    setSearchInput,
    debouncedSearch,
    tab,
    setTab,
    sort,
    setSort,
    page,
    setPage,
    isLoading,
    isFetching,
    runningTemplateId,
    mutatingTemplateId,
    runningTemplateIds,
    mutatingTemplateIds,
    banner: effectiveBanner,
    setBanner,
    renameTarget,
    setRenameTarget,
    renameValue,
    setRenameValue,
    renameError,
    setRenameError,
    isRenaming,
    deleteTarget,
    setDeleteTarget,
    isDeleting,
    refresh,
    handleRunTemplate,
    handleTogglePin,
    handleDuplicate,
    handleOpenRename,
    handleConfirmRename,
    handleConfirmDelete,
    handleResetFilters,
  };
}
