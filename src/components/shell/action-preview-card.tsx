"use client";

import * as React from "react";
import { CheckCircle2, RotateCcw, Slash } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { HelperActionProposalResource } from "@/dto/ai-helper";

export interface ActionPreviewCardProps {
  proposal: HelperActionProposalResource;
  onEditDetails: (proposal: HelperActionProposalResource) => void;
  onExecuted?: (proposal: HelperActionProposalResource) => void;
  executeRequest?: (endpoint: string, init: RequestInit) => Promise<Response>;
  id?: string;
  testId?: string;
}

const STATUS_BADGE: Record<
  "READY" | "EXECUTING" | "COMPLETED" | "FAILED" | "CANCELLED",
  { tone: NonNullable<BadgeProps["tone"]>; label: string }
> = {
  READY: { tone: "info", label: "Ready" },
  EXECUTING: { tone: "info", label: "Running…" },
  COMPLETED: { tone: "success", label: "Done" },
  FAILED: { tone: "danger", label: "Failed" },
  CANCELLED: { tone: "neutral", label: "Cancelled" },
};

export function ActionPreviewCard({
  proposal,
  onEditDetails,
  onExecuted,
  executeRequest,
  id,
  testId,
}: ActionPreviewCardProps) {
  const [status, setStatus] = React.useState<
    "READY" | "EXECUTING" | "COMPLETED" | "FAILED" | "CANCELLED"
  >("READY");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const resolvedTestId = testId ?? "action-preview-card";

  const runAction = React.useCallback(async () => {
    if (status !== "READY" && status !== "FAILED") return;

    setStatus("EXECUTING");
    setErrorMessage(null);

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
        setStatus("COMPLETED");
        onExecuted?.(proposal);
        return;
      }

      let nextError = `Request failed with status ${response.status}.`;
      try {
        const rawText = await response.text();
        if (rawText.trim()) {
          const body = JSON.parse(rawText) as {
            error?: string | { message?: string };
            message?: string;
          };
          if (typeof body?.error === "string" && body.error.trim()) {
            nextError = body.error;
          } else if (
            body?.error &&
            typeof body.error === "object" &&
            typeof body.error.message === "string" &&
            body.error.message.trim()
          ) {
            nextError = body.error.message;
          } else if (typeof body?.message === "string" && body.message.trim()) {
            nextError = body.message;
          }
        }
      } catch (parseError) {
        console.warn(
          "[ActionPreviewCard] Unable to parse error response:",
          parseError,
        );
      }
      setErrorMessage(nextError);
      setStatus("FAILED");
    } catch (err) {
      const nextError =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Network error while executing action.";
      setErrorMessage(nextError);
      setStatus("FAILED");
    }
  }, [executeRequest, onExecuted, proposal, status]);

  const badgeMeta = STATUS_BADGE[status];
  const confirmButtonLabel = proposal.confirmLabel.trim() || "Confirm & Run";

  return (
    <section
      id={id}
      data-testid={resolvedTestId}
      aria-label={`Action preview: ${proposal.title}`}
      aria-busy={status === "EXECUTING"}
      className="space-y-3 rounded-panel border border-hairline bg-canvas p-3.5 shadow-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
          ACTION · {proposal.title}
        </p>
        <Badge
          data-testid={`${resolvedTestId}-status`}
          tone={badgeMeta.tone}
          size="sm"
        >
          {badgeMeta.label}
        </Badge>
      </div>

      {proposal.previewFields.length > 0 ? (
        <dl
          data-testid={`${resolvedTestId}-fields`}
          className="divide-y divide-divider-soft rounded-md border border-hairline bg-surface-container-low px-3 py-1"
        >
          {proposal.previewFields.map((field) => (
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

      {status === "READY" ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button
            id={id ? `${id}-confirm` : undefined}
            data-testid={`${resolvedTestId}-confirm`}
            aria-label={confirmButtonLabel}
            variant="primary"
            size="sm"
            onClick={() => void runAction()}
          >
            {confirmButtonLabel}
          </Button>
          <Button
            id={id ? `${id}-edit` : undefined}
            data-testid={`${resolvedTestId}-edit`}
            variant="secondary"
            size="sm"
            onClick={() => onEditDetails(proposal)}
          >
            Edit Details
          </Button>
          <Button
            id={id ? `${id}-cancel` : undefined}
            data-testid={`${resolvedTestId}-cancel`}
            variant="ghost"
            size="sm"
            onClick={() => setStatus("CANCELLED")}
          >
            Cancel
          </Button>
        </div>
      ) : null}

      {status === "EXECUTING" ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button
            id={id ? `${id}-confirm` : undefined}
            data-testid={`${resolvedTestId}-confirm`}
            variant="primary"
            size="sm"
            loading
            disabled
          >
            Running…
          </Button>
          <Button
            id={id ? `${id}-edit` : undefined}
            data-testid={`${resolvedTestId}-edit`}
            variant="secondary"
            size="sm"
            disabled
          >
            Edit Details
          </Button>
          <Button
            id={id ? `${id}-cancel` : undefined}
            data-testid={`${resolvedTestId}-cancel`}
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
          <span>Action completed. This preview card cannot be re-run.</span>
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
            id={id ? `${id}-error` : undefined}
            data-testid={`${resolvedTestId}-error`}
            tone="error"
            title="Action failed"
            description={errorMessage ?? "Unable to complete this action."}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id={id ? `${id}-retry` : undefined}
              data-testid={`${resolvedTestId}-retry`}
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
              id={id ? `${id}-revise` : undefined}
              data-testid={`${resolvedTestId}-revise`}
              variant="secondary"
              size="sm"
              onClick={() => onEditDetails(proposal)}
            >
              Revise in Chat
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
