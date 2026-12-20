"use client";

import * as React from "react";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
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
  { value: "chat", label: "AI Chat" },
  { value: "preview", label: "Preview" },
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
  const isMock = !builder.preview || Boolean(builder.preview.meta?.isMock);

  return (
    <Dialog
      open={open}
      onClose={handleRequestClose}
      title={dialogTitle}
      aria-label="Report Template Builder"
      size="wide"
      id="ai-report-builder-modal"
      data-testid="ai-report-builder-modal"
      className="dialog-panel-split-h"
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0 sm:p-0"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-outline">
            Read-only report preview · Totals grouped by currency
          </span>
          <div className="flex items-center gap-2.5">
            <Button
              id="ai-builder-cancel-btn"
              data-testid="ai-builder-cancel-btn"
              type="button"
              variant="secondary"
              size="md"
              aria-label="Cancel"
              disabled={builder.saving}
              onClick={handleRequestClose}
            >
              Cancel
            </Button>
            <Button
              id="ai-builder-save-btn"
              data-testid="ai-builder-save-btn"
              type="button"
              variant="primary"
              size="md"
              aria-label="Save & Build Report"
              loading={builder.saving}
              onClick={() => {
                setConfirmingDiscard(false);
                void builder.handleSave();
              }}
            >
              Save &amp; Build Report
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {(confirmingDiscard && builder.messages.length > 0) ||
        builder.saveError ? (
          <div className="shrink-0 space-y-2 border-b border-divider-soft bg-canvas px-4 py-3 sm:px-6">
            {confirmingDiscard && builder.messages.length > 0 && (
              <AlertBanner
                id="ai-builder-discard-guard"
                data-testid="ai-builder-discard-guard"
                tone="warning"
                title="Discard unsaved AI draft?"
                aria-label="Discard unsaved AI draft?"
                description="Closing now will lose your current AI conversation and unsaved report draft."
                action={
                  <div className="flex items-center gap-2">
                    <Button
                      id="ai-builder-keep-editing-btn"
                      data-testid="ai-builder-keep-editing-btn"
                      type="button"
                      variant="secondary"
                      size="sm"
                      aria-label="Keep Editing"
                      onClick={() => setConfirmingDiscard(false)}
                    >
                      Keep Editing
                    </Button>
                    <Button
                      id="ai-builder-discard-draft-btn"
                      data-testid="ai-builder-discard-draft-btn"
                      type="button"
                      variant="danger"
                      size="sm"
                      aria-label="Discard Draft"
                      onClick={() => {
                        setConfirmingDiscard(false);
                        onClose();
                      }}
                    >
                      Discard Draft
                    </Button>
                  </div>
                }
              />
            )}

            {builder.saveError && (
              <AlertBanner
                id="ai-builder-save-error"
                data-testid="ai-builder-save-error"
                tone="error"
                title="Unable to save template"
                aria-label="Unable to save template"
                description={builder.saveError}
                onDismiss={() => builder.setSaveError(null)}
              />
            )}
          </div>
        ) : null}

        <div className="flex shrink-0 justify-center border-b border-divider-soft bg-canvas px-4 py-2.5 lg:hidden">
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

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row lg:divide-x lg:divide-divider-soft">
          <AiBuilderChatPane
            title={builder.title}
            isMock={isMock}
            lastSyncedAt={builder.preview?.meta?.lastSyncedAt}
            messages={builder.messages}
            chatInput={builder.chatInput}
            chatLoading={builder.chatLoading}
            aiError={builder.aiError}
            visibleOnMobile={builder.mobilePane === "chat"}
            onTitleChange={(nextTitle) => {
              builder.setTitle(nextTitle);
              if (builder.saveError) builder.setSaveError(null);
            }}
            onChatInputChange={builder.setChatInput}
            onSendMessage={(prompt) => void builder.handleSendMessage(prompt)}
            onDismissAiError={() => builder.setAiError(null)}
          />

          <AiBuilderPreviewPane
            spec={builder.spec}
            preview={builder.preview}
            previewLoading={builder.previewLoading}
            previewError={builder.previewError}
            page={builder.page}
            visibleOnMobile={builder.mobilePane === "preview"}
            onTestLiveData={(targetPage) =>
              void builder.handleTestLiveData(targetPage)
            }
            onExportCsv={builder.handleExportCsv}
            onDismissPreviewError={() => builder.setPreviewError(null)}
            onUpdateFilters={builder.updateFilters}
            onResetFilters={builder.handleResetFilters}
            onSortChange={builder.handleSortChange}
            onPageChange={(nextPage) => {
              builder.setPage(nextPage);
              if (builder.preview && !builder.preview.meta?.isMock) {
                void builder.handleTestLiveData(nextPage);
              }
            }}
          />
        </div>
      </div>
    </Dialog>
  );
}

export function AiReportBuilderModal(props: AiReportBuilderModalProps) {
  if (!props.open) return null;
  const sessionKey = `${props.mode}:${props.initialTemplate?.id ?? ""}:${props.initialTemplate?.updatedAt ?? ""}:${props.initialName ?? ""}`;
  return <AiReportBuilderModalBody key={sessionKey} {...props} />;
}
