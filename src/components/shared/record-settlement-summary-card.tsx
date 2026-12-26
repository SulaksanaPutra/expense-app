"use client";

import * as React from "react";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import { ArrowRight, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import { formatMinorUnits } from "@/utils/money";

export interface RecordSettlementSummaryCardProps {
  selectedDebt: GroupDebtResource & {
    groupName?: string;
    recipientSettlementHandles?: SettlementHandleResource[];
  };
  currentUserId: string;
  currency: string;
  parsedAmountCents: number | null;
  onUseFullBalance: () => void;
}

export function RecordSettlementSummaryCard({
  selectedDebt,
  currentUserId,
  currency,
  parsedAmountCents,
  onUseFullBalance,
}: RecordSettlementSummaryCardProps) {
  const payerLabel =
    selectedDebt.payerId === currentUserId
      ? "You"
      : selectedDebt.payer.fullName;
  const recipientLabel =
    selectedDebt.recipientId === currentUserId
      ? "You"
      : selectedDebt.recipient.fullName;

  return (
    <Card variant="sub-card" padding="sm" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 font-semibold text-ink">
          <span
            className={
              selectedDebt.payerId === currentUserId
                ? "shrink-0 whitespace-nowrap"
                : "min-w-0 max-w-1/2 truncate"
            }
            title={payerLabel}
          >
            {payerLabel}
          </span>
          <ArrowRight
            className="h-3.5 w-3.5 shrink-0 text-ink-muted-48"
            aria-hidden="true"
          />
          <span className="min-w-0 truncate" title={recipientLabel}>
            {recipientLabel}
          </span>
        </div>
        {selectedDebt.groupName && (
          <Badge
            tone="neutral"
            size="sm"
            title={selectedDebt.groupName}
            className="max-w-50 truncate shrink-0"
          >
            {selectedDebt.groupName}
          </Badge>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted-48">
        <p className="tabular-nums">
          Full unsettled balance:{" "}
          <strong className="text-ink">
            {formatMinorUnits(selectedDebt.amountCents, currency)}
          </strong>
        </p>
        {parsedAmountCents !== selectedDebt.amountCents && (
          <Button
            id="settlement-modal-use-full-balance-btn"
            type="button"
            variant="ghost"
            size="sm"
            onClick={onUseFullBalance}
            className="min-h-11 px-2 text-label-sm font-medium text-primary sm:min-h-7"
          >
            Use full balance
          </Button>
        )}
      </div>
    </Card>
  );
}

export interface SettlementLogAndLinkBoxProps {
  effectivePaymentRail: NonNullable<SettlementResource["paymentRail"]>;
  activeProviderLabel: string;
  activeHandle: SettlementHandleResource | null;
  recipientDisplayTag: string | null;
  selfPayerDisplayTag: string | null;
  paymentDeepLink: { href: string; label: string } | null;
}

export function SettlementLogAndLinkBox({
  effectivePaymentRail,
  activeProviderLabel,
  activeHandle,
  recipientDisplayTag,
  selfPayerDisplayTag,
  paymentDeepLink,
}: SettlementLogAndLinkBoxProps) {
  return (
    <div
      data-testid={
        effectivePaymentRail === "VENMO"
          ? "venmo-log-and-link"
          : "settlement-log-and-link"
      }
      className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-hairline bg-surface-pearl px-3.5 py-2.5 text-xs"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-ink">
            {activeProviderLabel} Log &amp; Link
          </span>
          {activeHandle?.isDefault && (
            <Badge tone="info" size="sm">
              Default
            </Badge>
          )}
        </div>
        <span
          data-testid="recipient-settlement-tag"
          className="block truncate text-ink-muted-48"
        >
          {recipientDisplayTag
            ? `Recipient handle: ${recipientDisplayTag}`
            : `No ${activeProviderLabel} handle saved — records ledger settlement only.`}
        </span>
        {activeHandle?.displayNote && (
          <span className="block truncate text-label-sm text-ink-muted-48">
            {activeHandle.displayNote}
          </span>
        )}
        {selfPayerDisplayTag && (
          <span
            data-testid="self-settlement-tag"
            className="block truncate text-ink-muted-48"
          >
            Your handle: {selfPayerDisplayTag}
          </span>
        )}
      </div>
      {paymentDeepLink && (
        <a
          id="settlement-modal-deep-link"
          href={paymentDeepLink.href}
          aria-label={paymentDeepLink.label}
          rel="noopener noreferrer"
          target={
            paymentDeepLink.href.startsWith("https://") ? "_blank" : undefined
          }
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-pill border border-hairline bg-canvas px-3 py-1.5 text-xs font-medium text-primary hover:bg-canvas-parchment focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 sm:min-h-7"
        >
          <span>{paymentDeepLink.label}</span>
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}
