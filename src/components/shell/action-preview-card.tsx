"use client";

import * as React from "react";
import { CheckCircle2, RotateCcw, Slash } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { HelperActionProposalResource } from "@/dto/ai-helper";
import type { ActionPreviewStatus } from "@/utils/ai-helper-ui-types";
import { dispatchHelperMutatedEvent } from "./utils/ai-helper-events";

export type { ActionPreviewStatus };

export interface ActionPreviewCardProps {
  proposal: HelperActionProposalResource;
  onEditDetails?: (proposal: HelperActionProposalResource) => void;
  onExecuted?: (proposal: HelperActionProposalResource) => void;
  executeRequest?: (endpoint: string, init: RequestInit) => Promise<Response>;
  hideActions?: boolean;
  status?: ActionPreviewStatus;
  errorMessage?: string | null;
  id?: string;
  testId?: string;
}

export async function executeHelperActionProposal(
  proposal: HelperActionProposalResource,
  executeRequest?: (endpoint: string, init: RequestInit) => Promise<Response>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const trimmedPayload = proposal.payloadJson.trim();
  const requestInit: RequestInit = {
    method: proposal.targetMethod,
    headers: { "Content-Type": "application/json" },
    ...(trimmedPayload ? { body: trimmedPayload } : {}),
  };

  try {
    const executor = executeRequest ?? fetch;
    const response = await executor(proposal.targetEndpoint, requestInit);
    if (response.ok) {
      dispatchHelperMutatedEvent({
        actionType: proposal.actionType,
        targetEndpoint: proposal.targetEndpoint,
        targetMethod: proposal.targetMethod,
      });
      return { ok: true };
    }

    let nextError = `Request failed with status ${response.status}.`;
    try {
      const rawText = await response.text();
      if (rawText.trim()) {
        const body = JSON.parse(rawText) as {
          error?: string;
        };
        if (typeof body?.error === "string" && body.error.trim()) {
          nextError = body.error;
        }
      }
    } catch (parseErr) {
      console.warn("Failed to parse action preview error response", parseErr);
    }
    return { ok: false, error: nextError };
  } catch (err) {
    const nextError =
      err instanceof Error && err.message.trim()
        ? err.message
        : "Network error while executing action.";
    return { ok: false, error: nextError };
  }
}

const STATUS_BADGE: Partial<
  Record<
    ActionPreviewStatus,
    { tone: NonNullable<BadgeProps["tone"]>; label: string }
  >
> = {
  EXECUTING: { tone: "info", label: "Running..." },
  COMPLETED: { tone: "success", label: "Saved" },
  FAILED: { tone: "danger", label: "Failed" },
  CANCELLED: { tone: "neutral", label: "Cancelled" },
};

export function ActionPreviewCard({
  proposal,
  onEditDetails,
  onExecuted,
  executeRequest,
  hideActions = false,
  status: controlledStatus,
  errorMessage: controlledError,
  id,
  testId,
}: ActionPreviewCardProps) {
  const [internalStatus, setInternalStatus] =
    React.useState<ActionPreviewStatus>("READY");
  const [internalError, setInternalError] = React.useState<string | null>(null);

  const status = controlledStatus ?? internalStatus;
  const errorMessage = controlledError ?? internalError;
  const resolvedTestId = testId ?? "action-preview-card";

  const runAction = React.useCallback(async () => {
    if (status !== "READY" && status !== "FAILED") return;
    setInternalStatus("EXECUTING");
    setInternalError(null);

    const result = await executeHelperActionProposal(proposal, executeRequest);
    if (result.ok) {
      setInternalStatus("COMPLETED");
      onExecuted?.(proposal);
      return;
    }
    setInternalError(result.error);
    setInternalStatus("FAILED");
  }, [executeRequest, onExecuted, proposal, status]);

  const badgeMeta = STATUS_BADGE[status] ?? null;
  const confirmButtonLabel = proposal.confirmLabel.trim() || "Confirm & Run";
  const previewFields = Array.isArray(proposal.previewFields)
    ? proposal.previewFields
    : [];

  return (
    <section
      id={id}
      data-testid={resolvedTestId}
      aria-label={`Action preview: ${proposal.title}`}
      aria-busy={status === "EXECUTING"}
      className="space-y-2.5 rounded-panel border border-hairline bg-canvas p-3.5 shadow-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
          {proposal.title}
        </p>
        {badgeMeta ? (
          <Badge
            data-testid={`${resolvedTestId}-status`}
            tone={badgeMeta.tone}
            size="sm"
          >
            {badgeMeta.label}
          </Badge>
        ) : null}
      </div>

      {previewFields.length > 0 ? (
        <dl
          data-testid={`${resolvedTestId}-fields`}
          className="divide-y divide-divider-soft border-t border-divider-soft pt-1"
        >
          {previewFields.map((field) => (
            <div
              key={`${field.label}-${field.value}`}
              className="flex items-baseline justify-between gap-3 py-1.5 text-xs"
            >
              <dt className="text-on-surface-variant">{field.label}</dt>
              <dd className="text-right font-medium text-on-surface tabular-nums">
                {field.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {!hideActions && status === "READY" ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button
            id={id ? `${id}-confirm` : "action-preview-confirm"}
            data-testid={`${resolvedTestId}-confirm`}
            aria-label={confirmButtonLabel}
            variant="primary"
            size="sm"
            onClick={() => void runAction()}
          >
            {confirmButtonLabel}
          </Button>
          <Button
            id={id ? `${id}-edit` : "action-preview-edit"}
            data-testid={`${resolvedTestId}-edit`}
            aria-label="Edit Details"
            variant="secondary"
            size="sm"
            onClick={() => onEditDetails?.(proposal)}
          >
            Edit Details
          </Button>
          <Button
            id={id ? `${id}-cancel` : "action-preview-cancel"}
            data-testid={`${resolvedTestId}-cancel`}
            aria-label="Cancel"
            variant="ghost"
            size="sm"
            onClick={() => setInternalStatus("CANCELLED")}
          >
            Cancel
          </Button>
        </div>
      ) : null}

      {!hideActions && status === "EXECUTING" ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button
            id={id ? `${id}-confirm` : "action-preview-confirm"}
            data-testid={`${resolvedTestId}-confirm`}
            aria-label="Running action"
            variant="primary"
            size="sm"
            loading
            disabled
          >
            Running...
          </Button>
          <Button
            id={id ? `${id}-edit` : "action-preview-edit"}
            data-testid={`${resolvedTestId}-edit`}
            aria-label="Edit Details"
            variant="secondary"
            size="sm"
            disabled
          >
            Edit Details
          </Button>
          <Button
            id={id ? `${id}-cancel` : "action-preview-cancel"}
            data-testid={`${resolvedTestId}-cancel`}
            aria-label="Cancel"
            variant="ghost"
            size="sm"
            disabled
          >
            Cancel
          </Button>
        </div>
      ) : null}

      {status === "COMPLETED" ? (
        <div
          data-testid={`${resolvedTestId}-completed`}
          role="status"
          className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Action completed.</span>
        </div>
      ) : null}

      {status === "CANCELLED" ? (
        <div
          data-testid={`${resolvedTestId}-cancelled`}
          role="status"
          className="flex items-center gap-2 rounded-md border border-hairline bg-surface-container-low px-3 py-2 text-xs text-on-surface-variant"
        >
          <Slash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Action cancelled. No changes were made.</span>
        </div>
      ) : null}

      {status === "FAILED" ? (
        <div className="space-y-2.5">
          <AlertBanner
            id={id ? `${id}-error` : "action-preview-error"}
            data-testid={`${resolvedTestId}-error`}
            tone="error"
            title="Action failed"
            description={errorMessage ?? "Unable to complete this action."}
          />
          {!hideActions ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                id={id ? `${id}-retry` : "action-preview-retry"}
                data-testid={`${resolvedTestId}-retry`}
                aria-label="Retry"
                variant="primary"
                size="sm"
                leftIcon={
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                }
                onClick={() => void runAction()}
              >
                Retry
              </Button>
              <Button
                id={id ? `${id}-revise` : "action-preview-revise"}
                data-testid={`${resolvedTestId}-revise`}
                aria-label="Revise in Chat"
                variant="secondary"
                size="sm"
                onClick={() => onEditDetails?.(proposal)}
              >
                Revise in Chat
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
