"use client";

import * as React from "react";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import {
  SegmentedControl,
  type SegmentedOptionProps,
} from "@/components/ui/segmented-control";
import type {
  ReportSpecRequest,
  ReportTemplateResource,
} from "@/dto/report-templates";
import {
  AI_REPORT_INSPECT_TARGET_ID,
  AI_REPORT_PENDING_ACTION,
} from "@/utils/ai-report-ui-types";
import { useAiReportBuilder } from "@/app/(app)/reports/hooks/use-ai-report-builder";
import { AiBuilderChatPane } from "@/app/(app)/reports/components/ai-builder-chat-pane";
import { AiBuilderPreviewPane } from "@/app/(app)/reports/components/ai-builder-preview-pane";
import { AiReportInspectOverlay } from "./ai-report-inspect-overlay";

export interface AiReportBuilderModalProps {
  open: boolean;
  mode: "create" | "edit" | "handoff";
  initialTemplate?: ReportTemplateResource | null;
  initialSpec?: ReportSpecRequest | null;
  initialName?: string | null;
  onClose: () => void;
  onSaved?: (template: ReportTemplateResource) => void;
}

const MOBILE_PANE_OPTIONS: Array<SegmentedOptionProps<"chat" | "preview">> = [
  { value: "preview", label: "Preview" },
  { value: "chat", label: "AI Chat" },
];

function AiReportBuilderModalBody({
  open,
  mode,
  initialTemplate = null,
  initialSpec = null,
  initialName = null,
  onClose,
  onSaved,
}: AiReportBuilderModalProps) {
  const { activeGroupId, groups, cycle, buildNavHref } = useActiveGroup();
  const activeGroupIds = React.useMemo(
    () => groups.map((group) => group.id),
    [groups],
  );
  const clientGroups = React.useMemo(
    () =>
      groups.map((group) => ({
        id: group.id,
        name: group.name,
        status: group.status,
        baseCurrency: group.baseCurrency,
      })),
    [groups],
  );
  const [confirmingDiscard, setConfirmingDiscard] = React.useState(false);

  const navHrefForReport = React.useCallback(
    (templateId: string) => buildNavHref(`/reports/${templateId}`),
    [buildNavHref],
  );

  const builder = useAiReportBuilder({
    open,
    mode,
    initialTemplate,
    initialSpec,
    initialName,
    activeGroupId,
    groupIds: activeGroupIds,
    groups: clientGroups,
    cycle,
    navHrefForReport,
    onClose,
    onSaved,
  });

  const handleRequestClose = React.useCallback(() => {
    if (builder.messages.length > 0 && !builder.saving) {
      setConfirmingDiscard(true);
      return;
    }
    onClose();
  }, [builder.messages.length, builder.saving, onClose]);

  const dialogTitle =
    mode === "edit" ? "Edit Report Template" : "New Report Template";
  const isLiveData = Boolean(builder.preview && !builder.preview.meta?.isMock);

  return (
    <>
      <Dialog
        open={open}
        onClose={handleRequestClose}
        title={dialogTitle}
        aria-label={dialogTitle}
        size="wide"
        bare
        id="ai-report-builder-modal"
        data-testid="ai-report-builder-modal"
      >
      <AiReportInspectOverlay
        active={builder.isInspecting}
        allowedTargetIds={
          builder.pendingAction === AI_REPORT_PENDING_ACTION.ADD_FILTER ||
          builder.pendingAction === AI_REPORT_PENDING_ACTION.REMOVE_COLUMN
            ? [AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT]
            : builder.pendingAction === AI_REPORT_PENDING_ACTION.REMOVE_FILTER
              ? [AI_REPORT_INSPECT_TARGET_ID.FILTER_BAR]
              : undefined
        }
        onSelect={builder.handleSelectInspectTarget}
        onCancel={builder.handleCancelInspect}
      />
      <div
        data-dialog-backdrop="true"
        className="dialog-panel-split-h flex w-full flex-col gap-3 lg:flex-row lg:gap-6"
      >
        <div className="flex shrink-0 justify-center rounded-card border border-hairline bg-canvas px-4 py-1.5 shadow-sm lg:hidden">
          <SegmentedControl
            id="ai-builder-mobile-tabs"
            idPrefix="ai-builder-pane"
            data-testid="ai-builder-mobile-tabs"
            variant="pill-tabs"
            ariaLabel="Builder view"
            options={MOBILE_PANE_OPTIONS}
            value={builder.mobilePane}
            onChange={builder.setMobilePane}
            fullWidth
          />
        </div>

        <AiBuilderPreviewPane
          dialogTitle={dialogTitle}
          spec={builder.spec}
          preview={builder.preview}
          isLiveData={isLiveData}
          previewLoading={builder.previewLoading}
          previewError={builder.previewError}
          saving={builder.saving}
          saveError={builder.saveError}
          page={builder.page}
          visibleOnMobile={builder.mobilePane === "preview"}
          allowedSortFields={builder.enabledSortFields}
          onToggleLiveData={() => void builder.handleToggleLiveData()}
          onCancel={handleRequestClose}
          onSave={() => {
            setConfirmingDiscard(false);
            void builder.handleSave();
          }}
          onDismissSaveError={() => builder.setSaveError(null)}
          onDismissPreviewError={() => builder.setPreviewError(null)}
          onUpdateFilters={builder.updateFilters}
          onResetFilters={builder.handleResetFilters}
          onSortChange={builder.handleSortChange}
          onReorderColumns={builder.handleReorderColumns}
          onPageChange={(nextPage) => {
            builder.setPage(nextPage);
            if (isLiveData) {
              void builder.handleTestLiveData(nextPage);
            }
          }}
        />

        <AiBuilderChatPane
          title={builder.title}
          messages={builder.messages}
          chatInput={builder.chatInput}
          chatLoading={builder.chatLoading}
          aiError={builder.aiError}
          fallbackReason={builder.fallbackReason}
          isReconnecting={builder.isReconnecting}
          reconnectFeedback={builder.reconnectFeedback}
          isInspecting={builder.isInspecting}
          selectedTarget={builder.selectedTarget}
          pendingAction={builder.pendingAction}
          contextualChips={builder.contextualChips}
          defaultBehaviorMode={builder.defaultBehaviorMode}
          onCancelSubflow={builder.handleCancelSubflow}
          defaultBehaviorColumns={builder.preview?.data.columns ?? []}
          enabledSortFields={builder.enabledSortFields}
          defaultFilterCategories={builder.spec.filters.categories ?? []}
          visibleOnMobile={builder.mobilePane === "chat"}
          onClose={handleRequestClose}
          onTitleChange={(nextTitle) => {
            builder.setTitle(nextTitle);
            if (builder.saveError) builder.setSaveError(null);
          }}
          onChatInputChange={builder.setChatInput}
          onSendMessage={(prompt) => void builder.handleSendMessage(prompt)}
          onCancelRequest={builder.handleCancelRequest}
          onRevertMessage={builder.handleRevertMessage}
          onDismissAiError={() => builder.setAiError(null)}
          onStartInspect={builder.handleStartInspect}
          onCancelDefaultBehavior={builder.handleCancelDefaultBehavior}
          onSubmitDefaultSort={builder.handleSubmitDefaultSort}
          onSubmitDefaultFilters={builder.handleSubmitDefaultFilters}
          onReconnect={() => void builder.handleReconnect()}
        />
      </div>
      </Dialog>

      <ConfirmDialog
        id="ai-builder-discard-guard"
        open={confirmingDiscard && builder.messages.length > 0}
        onClose={() => setConfirmingDiscard(false)}
        onConfirm={() => {
          setConfirmingDiscard(false);
          onClose();
        }}
        title="Discard unsaved AI draft?"
        description="Closing now will lose your current AI conversation and unsaved report draft."
        confirmLabel="Discard Draft"
        cancelLabel="Keep Editing"
        variant="danger"
      />
    </>
  );
}

export function AiReportBuilderModal(props: AiReportBuilderModalProps) {
  if (!props.open) return null;
  const resetKey = `${props.mode}:${props.initialTemplate?.id ?? "new"}:${props.initialName ?? ""}`;
  return <AiReportBuilderModalBody key={resetKey} {...props} />;
}
