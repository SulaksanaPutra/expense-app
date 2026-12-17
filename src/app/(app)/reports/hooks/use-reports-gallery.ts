"use client";

import * as React from "react";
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
  const [templates, setTemplates] =
    React.useState<ReportTemplateResource[]>(initialTemplates);
  const [pagination, setPagination] =
    React.useState<PaginationResponse>(initialPagination);
  const [totalCount, setTotalCount] = React.useState<number>(
    initialTotalCount ?? initialPagination.totalItems,
  );
  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [tab, setTab] = React.useState<"all" | "pinned">("all");
  const [sort, setSort] =
    React.useState<NonNullable<ListReportTemplatesRequest["sort"]>>("recent");
  const [page, setPage] = React.useState<number>(initialPagination.page || 1);
  const [isLoading, setIsLoading] = React.useState(false);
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

  const hasMountedRef = React.useRef(false);
  const requestIdRef = React.useRef(0);
  const activeControllerRef = React.useRef<AbortController | null>(null);
  const runningIdsRef = React.useRef<Set<string>>(new Set());
  const mutatingIdsRef = React.useRef<Set<string>>(new Set());
  const isRenamingRef = React.useRef(false);
  const isDeletingRef = React.useRef(false);
  const pageSize = initialPagination.pageSize || 12;

  const showError = React.useCallback((title: string, description: string) => {
    setBanner({ tone: "error", title, description });
  }, []);

  React.useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [debouncedSearch, searchInput]);

  const fetchTemplates = React.useCallback(
    async (params: {
      search: string;
      tab: "all" | "pinned";
      sort: NonNullable<ListReportTemplatesRequest["sort"]>;
      page: number;
    }) => {
      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;
      const requestId = ++requestIdRef.current;

      setIsLoading(true);
      try {
        const result = await listReportTemplatesApi(
          {
            page: params.page,
            pageSize,
            sort: params.sort,
            search: params.search,
            pinnedOnly: params.tab === "pinned",
          },
          controller.signal,
        );
        if (controller.signal.aborted || requestId !== requestIdRef.current) {
          return;
        }
        if (!result.ok || !result.data) {
          showError(
            "Unable to load templates",
            result.errorMessage ?? "Please try again in a moment.",
          );
          return;
        }
        setTemplates(result.data.templates);
        setPagination(result.data.pagination);
        setTotalCount(result.data.totalCount);
      } catch (err) {
        if (
          controller.signal.aborted ||
          requestId !== requestIdRef.current ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        showError("Network error", "Could not reach the server to load report templates.");
      } finally {
        if (requestId === requestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [pageSize, showError],
  );

  React.useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    void fetchTemplates({ search: debouncedSearch, tab, sort, page });
    return () => {
      activeControllerRef.current?.abort();
    };
  }, [debouncedSearch, fetchTemplates, page, sort, tab]);

  const refresh = React.useCallback(() => {
    void fetchTemplates({ search: debouncedSearch, tab, sort, page });
  }, [debouncedSearch, fetchTemplates, page, sort, tab]);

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
        setTemplates((prev) =>
          prev.map((item) =>
            item.id === template.id
              ? { ...item, lastRunAt: result.data?.executedAt ?? item.lastRunAt, lastRunRowCount: nextRowCount }
              : item,
          ),
        );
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
    [groupIds, initialCycleSlug, initialGroupId, showError],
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
        setTemplates((prev) =>
          tab === "pinned" && !updated.isPinned
            ? prev.filter((item) => item.id !== template.id)
            : prev.map((item) => (item.id === template.id ? updated : item)),
        );
        if (tab === "pinned" && !updated.isPinned) {
          setTotalCount((prev) => Math.max(0, prev - 1));
        }
      } catch {
        showError("Unable to update pin status", "Network error while saving changes.");
      } finally {
        mutatingIdsRef.current.delete(template.id);
        setMutatingTemplateIds(new Set(mutatingIdsRef.current));
      }
    },
    [showError, tab],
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
        await fetchTemplates({ search: debouncedSearch, tab, sort, page });
        setBanner({ tone: "success", title: `Duplicated "${template.name}"` });
      } catch {
        showError("Unable to duplicate template", "Network error while duplicating template.");
      } finally {
        mutatingIdsRef.current.delete(template.id);
        setMutatingTemplateIds(new Set(mutatingIdsRef.current));
      }
    },
    [debouncedSearch, fetchTemplates, page, showError, sort, tab],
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
      setTemplates((prev) =>
        prev.map((item) => (item.id === renameTarget.id ? updated : item)),
      );
      setRenameTarget(null);
      setBanner({ tone: "success", title: `Renamed template to "${updated.name}"` });
    } catch {
      setRenameError("Network error while renaming template.");
    } finally {
      isRenamingRef.current = false;
      setIsRenaming(false);
    }
  }, [isRenaming, renameTarget, renameValue]);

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
        await fetchTemplates({ search: debouncedSearch, tab, sort, page: nextPage });
      }
      setBanner({ tone: "success", title: `Deleted "${deletedName}"` });
    } catch {
      showError("Unable to delete template", "Network error while deleting template.");
    } finally {
      isDeletingRef.current = false;
      setIsDeleting(false);
    }
  }, [debouncedSearch, deleteTarget, fetchTemplates, isDeleting, page, showError, sort, tab, templates.length]);

  const handleResetFilters = React.useCallback(() => {
    setSearchInput("");
    setDebouncedSearch("");
    setTab("all");
    setSort("recent");
    setPage(1);
  }, []);

  const runningTemplateId = Array.from(runningTemplateIds)[0] ?? null;
  const mutatingTemplateId = Array.from(mutatingTemplateIds)[0] ?? null;

  return {
    templates, pagination, totalCount, searchInput, setSearchInput,
    debouncedSearch, tab, setTab, sort, setSort, page, setPage, isLoading,
    runningTemplateId, mutatingTemplateId, runningTemplateIds, mutatingTemplateIds,
    banner, setBanner,
    renameTarget, setRenameTarget, renameValue, setRenameValue,
    renameError, setRenameError, isRenaming, deleteTarget, setDeleteTarget,
    isDeleting, refresh, handleRunTemplate, handleTogglePin, handleDuplicate,
    handleOpenRename, handleConfirmRename, handleConfirmDelete, handleResetFilters,
  };
}
