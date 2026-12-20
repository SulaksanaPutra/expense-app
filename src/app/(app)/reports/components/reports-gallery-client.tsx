"use client";

import * as React from "react";
import { FileBarChart2, MessageSquareText, Plus, RotateCcw } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { SegmentedControl, type SegmentedOptionProps } from "@/components/ui/segmented-control";
import { Select, type SelectOptionProps } from "@/components/ui/select";
import type { PaginationResponse } from "@/dto/common";
import type {
  ListReportTemplatesRequest,
  ReportSpecRequest,
  ReportSpecResource,
  ReportTemplateResource,
} from "@/dto/report-templates";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { AiReportBuilderModal } from "@/app/(app)/reports/components/ai-report-builder-modal";
import { QuickReportChatDrawer } from "@/app/(app)/reports/components/quick-report-chat-drawer";
import { ReportTemplateCard } from "@/app/(app)/reports/components/report-template-card";
import { ReportsGalleryModals } from "@/app/(app)/reports/components/reports-gallery-modals";
import { toReportSpecRequest } from "@/app/(app)/reports/utils/ai-report-builder-helpers";
import { REPORT_TEMPLATE_LIMITS } from "@/app/(app)/reports/utils/report-labels";
import { useReportsGallery } from "../hooks/use-reports-gallery";

export interface ReportsGalleryClientProps {
  initialTemplates: ReportTemplateResource[];
  initialPagination: PaginationResponse;
  initialTotalCount?: number;
  initialGroupId?: string | null;
  initialCycleSlug?: string | null;
  onOpenQuickChat?: () => void;
  onOpenBuilder?: (template?: ReportTemplateResource) => void;
}

const TAB_OPTIONS: Array<SegmentedOptionProps<"all" | "pinned">> = [
  { value: "all", label: "All Templates" },
  { value: "pinned", label: "Pinned" },
];

const SORT_OPTIONS: SelectOptionProps[] = [
  { value: "recent", label: "Sort: Recently Run" },
  { value: "name", label: "Sort: Name (A–Z)" },
  { value: "rows", label: "Sort: Most Rows" },
];

const QUOTA_BADGE_THRESHOLD = 40;

export function ReportsGalleryClient({
  initialTemplates,
  initialPagination,
  initialTotalCount,
  initialCycleSlug = null,
  onOpenQuickChat,
  onOpenBuilder,
}: ReportsGalleryClientProps) {
  const { activeGroupId, groups, cycle, buildNavHref } = useActiveGroup();
  const effectiveGroupId =
    activeGroupId && activeGroupId !== "all" ? activeGroupId : undefined;
  const activeGroupIds = React.useMemo(
    () => groups.map((group) => group.id),
    [groups],
  );
  const effectiveCycleSlug = cycle || initialCycleSlug || undefined;
  const gallery = useReportsGallery({
    initialTemplates,
    initialPagination,
    initialTotalCount,
    initialGroupId: effectiveGroupId,
    groupIds: activeGroupIds,
    initialCycleSlug: effectiveCycleSlug,
  });

  const [quickChatOpen, setQuickChatOpen] = React.useState(false);
  const [builderState, setBuilderState] = React.useState<{
    open: boolean;
    mode: "create" | "edit" | "handoff";
    template: ReportTemplateResource | null;
    spec: ReportSpecRequest | null;
    name: string | null;
    instanceKey: number;
  }>({ open: false, mode: "create", template: null, spec: null, name: null, instanceKey: 0 });

  const handleOpenQuickChat = React.useCallback(() => {
    if (onOpenQuickChat) {
      onOpenQuickChat();
      return;
    }
    setQuickChatOpen(true);
  }, [onOpenQuickChat]);

  const handleOpenBuilder = React.useCallback(
    (template?: ReportTemplateResource) => {
      if (onOpenBuilder) {
        onOpenBuilder(template);
        return;
      }
      setBuilderState((prev) => ({
        open: true,
        mode: template ? "edit" : "create",
        template: template ?? null,
        spec: null,
        name: null,
        instanceKey: prev.instanceKey + 1,
      }));
    },
    [onOpenBuilder],
  );

  const handleOpenBuilderFromQuickChat = React.useCallback(
    (spec: ReportSpecResource, suggestedTitle?: string) => {
      setQuickChatOpen(false);
      setBuilderState((prev) => ({
        open: true,
        mode: "handoff",
        template: null,
        spec: toReportSpecRequest(spec),
        name: suggestedTitle ?? null,
        instanceKey: prev.instanceKey + 1,
      }));
    },
    [],
  );

  const getReportHref = React.useCallback(
    (templateId: string) => buildNavHref(`/reports/${templateId}`),
    [buildNavHref],
  );

  const hasActiveFilters =
    gallery.debouncedSearch.length > 0 || gallery.tab === "pinned";
  const isEmptyPinnedTab =
    gallery.tab === "pinned" && gallery.debouncedSearch.length === 0;
  const maxTemplates = REPORT_TEMPLATE_LIMITS.MAX_TEMPLATES_PER_USER;
  const showQuotaBadge = gallery.totalCount >= QUOTA_BADGE_THRESHOLD;
  const isAtQuotaLimit = gallery.totalCount >= maxTemplates;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-on-surface">
              Reports
            </h1>
            {showQuotaBadge && (
              <Badge
                data-testid="reports-quota-badge"
                tone={isAtQuotaLimit ? "warning" : "neutral"}
                size="sm"
                className="tabular-nums"
              >
                {gallery.totalCount} / {maxTemplates} templates
              </Badge>
            )}
          </div>
          <p className="text-sm text-outline">
            AI-generated custom reports and saved personal templates.
          </p>
        </div>

        <div data-tour="reports-actions" className="flex flex-wrap items-center gap-3">
          <Button id="reports-quick-chat-btn" data-testid="reports-quick-chat-btn" type="button" variant="secondary" size="md" leftIcon={<MessageSquareText className="h-4 w-4" aria-hidden="true" />} onClick={handleOpenQuickChat}>
            Quick Chat
          </Button>
          <Button id="reports-create-new-btn" data-testid="reports-create-new-btn" type="button" variant="primary" size="md" leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />} onClick={() => handleOpenBuilder()}>
            Create New
          </Button>
        </div>
      </section>

      {gallery.banner && (
        <AlertBanner
          id="reports-gallery-banner"
          data-testid="reports-gallery-banner"
          tone={gallery.banner.tone}
          title={gallery.banner.title}
          description={gallery.banner.description}
          onDismiss={() => gallery.setBanner(null)}
        />
      )}

      <Card variant="section" padding="sm" data-tour="reports-toolbar">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
            <SearchInput
              id="reports-search-input"
              data-testid="reports-search-input"
              size="sm"
              value={gallery.searchInput}
              onChange={(e) => { gallery.setSearchInput(e.target.value); }}
              onClear={() => { gallery.setSearchInput(""); }}
              placeholder="Search saved templates..."
              aria-label="Search saved templates"
              containerClassName="w-full sm:max-w-xs"
            />
            <SegmentedControl
              id="reports-filter-tabs"
              idPrefix="reports-filter-tab"
              data-testid="reports-filter-tabs"
              variant="pill-tabs"
              ariaLabel="Filter templates"
              options={TAB_OPTIONS}
              value={gallery.tab}
              onChange={(nextTab) => { gallery.setTab(nextTab); gallery.setPage(1); }}
            />
          </div>
          <div className="shrink-0">
            <Select
              id="reports-sort-select"
              data-testid="reports-sort-select"
              variant="pill-select"
              aria-label="Sort templates"
              options={SORT_OPTIONS}
              value={gallery.sort}
              onChange={(nextSort) => {
                gallery.setSort(nextSort as NonNullable<ListReportTemplatesRequest["sort"]>);
                gallery.setPage(1);
              }}
            />
          </div>
        </div>
      </Card>

      {gallery.isLoading ? (
        <div
          id="reports-gallery-loading"
          data-testid="reports-gallery-loading"
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label="Loading report templates"
          className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <span className="sr-only">Loading report templates...</span>
          {[0, 1, 2].map((index) => (
            <Card
              key={index}
              variant="section"
              padding="md"
              className="flex animate-pulse flex-col gap-3"
            >
              <div className="h-5 w-2/3 rounded bg-surface-container-low" />
              <div className="h-4 w-full rounded bg-surface-container-low" />
              <div className="mt-2 flex gap-2">
                <div className="h-5 w-20 rounded-full bg-surface-container-low" />
                <div className="h-5 w-24 rounded-full bg-surface-container-low" />
              </div>
              <div className="mt-4 h-8 w-full rounded bg-surface-container-low" />
            </Card>
          ))}
        </div>
      ) : gallery.templates.length > 0 ? (
        <section
          aria-label="Saved report templates"
          aria-busy={gallery.isLoading || gallery.isFetching}
          data-testid="reports-templates-grid"
          data-tour="reports-templates-grid"
          className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {gallery.templates.map((template) => (
            <ReportTemplateCard
              key={template.id}
              template={template}
              reportHref={getReportHref(template.id)}
              isRunning={gallery.runningTemplateIds.has(template.id)}
              isMutating={gallery.mutatingTemplateIds.has(template.id)}
              onRun={(item) => void gallery.handleRunTemplate(item)}
              onRename={gallery.handleOpenRename}
              onTogglePin={(item) => void gallery.handleTogglePin(item)}
              onDuplicate={(item) => void gallery.handleDuplicate(item)}
              onDelete={(item) => gallery.setDeleteTarget(item)}
            />
          ))}
        </section>
      ) : hasActiveFilters ? (
        <Card variant="section" padding="lg" data-testid="reports-empty-search-state" data-tour="reports-templates-grid" className="flex flex-col items-center justify-center gap-3 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-container-low text-outline">
            <FileBarChart2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold text-on-surface">
              {isEmptyPinnedTab ? "No pinned templates yet" : "No matching templates"}
            </h2>
            <p className="max-w-md text-sm text-outline">
              {isEmptyPinnedTab
                ? "Pin your most-used report templates to keep them handy here."
                : "No saved report templates match your current search or filter."}
            </p>
          </div>
          <Button
            id="reports-reset-filters-btn"
            data-testid="reports-reset-filters-btn"
            type="button"
            variant="secondary"
            size="sm"
            aria-label={isEmptyPinnedTab ? "View all templates" : "Reset filters"}
            leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
            onClick={gallery.handleResetFilters}
          >
            {isEmptyPinnedTab ? "View all templates" : "Reset filters"}
          </Button>
        </Card>
      ) : (
        <Card variant="section" padding="lg" data-testid="reports-empty-state" data-tour="reports-templates-grid" className="flex flex-col items-center justify-center gap-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <FileBarChart2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold text-on-surface">No saved report templates yet</h2>
            <p className="max-w-md text-sm text-outline">Create your first custom expense report with AI or start a Quick Chat to explore your spending.</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button id="reports-empty-quick-chat-btn" data-testid="reports-empty-quick-chat-btn" type="button" variant="secondary" size="md" leftIcon={<MessageSquareText className="h-4 w-4" aria-hidden="true" />} onClick={handleOpenQuickChat}>
              Quick Chat
            </Button>
            <Button id="reports-empty-create-btn" data-testid="reports-empty-create-btn" type="button" variant="primary" size="md" leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />} onClick={() => handleOpenBuilder()}>
              Create New
            </Button>
          </div>
        </Card>
      )}

      {gallery.pagination.totalPages > 1 && (
        <Pagination
          currentPage={gallery.pagination.page}
          totalPages={gallery.pagination.totalPages}
          totalItems={gallery.totalCount}
          pageSize={gallery.pagination.pageSize}
          itemLabel="saved templates"
          onPageChange={(nextPage) => gallery.setPage(nextPage)}
        />
      )}

      <ReportsGalleryModals
        renameTarget={gallery.renameTarget}
        renameValue={gallery.renameValue}
        renameError={gallery.renameError}
        isRenaming={gallery.isRenaming}
        onRenameValueChange={(value) => { gallery.setRenameValue(value); if (gallery.renameError) gallery.setRenameError(null); }}
        onCloseRename={() => { if (!gallery.isRenaming) { gallery.setRenameTarget(null); gallery.setRenameError(null); } }}
        onConfirmRename={() => void gallery.handleConfirmRename()}
        deleteTarget={gallery.deleteTarget}
        isDeleting={gallery.isDeleting}
        onCloseDelete={() => { if (!gallery.isDeleting) gallery.setDeleteTarget(null); }}
        onConfirmDelete={() => void gallery.handleConfirmDelete()}
      />

      <QuickReportChatDrawer
        open={quickChatOpen}
        onClose={() => setQuickChatOpen(false)}
        groupId={effectiveGroupId}
        cycleSlug={effectiveCycleSlug}
        onSavedTemplate={gallery.refresh}
        onOpenInBuilder={handleOpenBuilderFromQuickChat}
      />

      {builderState.open && (
        <AiReportBuilderModal
          key={builderState.instanceKey}
          open={builderState.open}
          mode={builderState.mode}
          initialTemplate={builderState.template}
          initialSpec={builderState.spec}
          initialName={builderState.name}
          onClose={() => setBuilderState((prev) => ({ ...prev, open: false }))}
          onSaved={gallery.refresh}
        />
      )}
    </div>
  );
}
