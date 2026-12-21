"use client";

import * as React from "react";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { Dialog } from "@/components/ui/dialog";
import {
  SegmentedControl,
  type SegmentedOptionProps,
} from "@/components/ui/segmented-control";
import type {
  ReportSpecRequest,
  ReportTemplateResource,
} from "@/dto/report-templates";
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
    <Dialog
      open={open}
      onClose={handleRequestClose}
      title={dialogTitle}
      aria-label="Report Template Builder"
      size="wide"
      bare
      id="ai-report-builder-modal"
      data-testid="ai-report-builder-modal"
    >
      <AiReportInspectOverlay
        active={builder.isInspecting}
        onSelect={builder.handleSelectInspectTarget}
        onCancel={builder.handleCancelInspect}
      />
      <div
        data-dialog-backdrop="true"
        className="dialog-panel-split-h flex w-full flex-col gap-3 lg:flex-row lg:gap-6"
      >
        <div className="flex shrink-0 justify-center rounded-card border border-hairline bg-canvas px-4 py-2.5 shadow-sm lg:hidden">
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
          confirmingDiscard={confirmingDiscard && builder.messages.length > 0}
          page={builder.page}
          visibleOnMobile={builder.mobilePane === "preview"}
          onToggleLiveData={() => void builder.handleToggleLiveData()}
          onCancel={handleRequestClose}
          onSave={() => {
            setConfirmingDiscard(false);
            void builder.handleSave();
          }}
          onKeepEditing={() => setConfirmingDiscard(false)}
          onDiscardDraft={() => {
            setConfirmingDiscard(false);
            onClose();
          }}
          onDismissSaveError={() => builder.setSaveError(null)}
          onDismissPreviewError={() => builder.setPreviewError(null)}
          onUpdateFilters={builder.updateFilters}
          onResetFilters={builder.handleResetFilters}
          onSortChange={builder.handleSortChange}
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
          optionCatalog={builder.optionCatalog}
          fallbackReason={builder.fallbackReason}
          isReconnecting={builder.isReconnecting}
          reconnectFeedback={builder.reconnectFeedback}
          isInspecting={builder.isInspecting}
          selectedTarget={builder.selectedTarget}
          visibleOnMobile={builder.mobilePane === "chat"}
          onClose={handleRequestClose}
          onTitleChange={(nextTitle) => {
            builder.setTitle(nextTitle);
            if (builder.saveError) builder.setSaveError(null);
          }}
          onChatInputChange={builder.setChatInput}
          onSendMessage={(prompt) => void builder.handleSendMessage(prompt)}
          onDismissAiError={() => builder.setAiError(null)}
          onSelectDeterministicOption={builder.handleDeterministicOptionSelect}
          onStartInspect={builder.handleStartInspect}
          onClearSelectedTarget={builder.handleClearSelectedTarget}
          onReconnect={() => void builder.handleReconnect()}
        />
      </div>
    </Dialog>
  );
}

export function AiReportBuilderModal(props: AiReportBuilderModalProps) {
  if (!props.open) return null;
  const resetKey = `${props.mode}:${props.initialTemplate?.id ?? "new"}:${props.initialName ?? ""}`;
  return <AiReportBuilderModalBody key={resetKey} {...props} />;
}
