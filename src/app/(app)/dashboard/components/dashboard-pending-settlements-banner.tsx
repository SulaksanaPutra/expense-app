"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SettlementResource } from "@/dto/settlements";
import { formatMinorUnits } from "@/utils/money";

export interface DashboardPendingSettlementsBannerProps {
  variant: "desktop" | "mobile";
  currentUserId: string;
  scopedGroups: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupMemberResource["role"] | null;
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      status: GroupMemberResource["status"];
    }>;
  }[];
  pendingSettlements: SettlementResource[];
  pendingActionIds: Record<string, boolean>;
  onAction: (
    settlement: SettlementResource,
    action: "confirm" | "dismiss",
  ) => Promise<void>;
}

export function DashboardPendingSettlementsBanner({
  variant,
  currentUserId,
  scopedGroups,
  pendingSettlements,
  pendingActionIds,
  onAction,
}: DashboardPendingSettlementsBannerProps) {
  if (pendingSettlements.length === 0) return null;

  const isDesktop = variant === "desktop";

  return (
    <div
      data-testid={isDesktop ? "pending-settlements-section" : undefined}
      className="flex flex-col gap-2 rounded-panel border border-amber-200 bg-amber-50/70 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold tracking-wide text-amber-900 tabular-nums">
          Pending Confirmation ({pendingSettlements.length})
        </span>
      </div>
      {pendingSettlements.map((settlement) => {
        const group = scopedGroups.find((g) => g.id === settlement.groupId);
        const payerLabel =
          settlement.payerId === currentUserId
            ? "You"
            : settlement.payer.fullName;
        const recipientLabel =
          settlement.recipientId === currentUserId
            ? "You"
            : settlement.recipient.fullName;
        const isRecipient = settlement.recipientId === currentUserId;
        const isPayer = settlement.payerId === currentUserId;
        const currentMember = group?.members.find(
          (m) => m.userId === currentUserId,
        );
        const isActiveAdmin =
          (group?.currentUserStatus ?? currentMember?.status) === "ACTIVE" &&
          group?.currentUserRole === "ADMIN";
        const canConfirm = isRecipient || isActiveAdmin;
        const canDismiss = canConfirm || isPayer;
        const isBusy = Boolean(pendingActionIds[settlement.id]);
        const formattedSettlement = formatMinorUnits(
          settlement.amountCents,
          settlement.currency,
        );

        return (
          <div
            key={settlement.id}
            data-testid={
              isDesktop
                ? `pending-settlement-row-${settlement.id}`
                : `mobile-pending-settlement-row-${settlement.id}`
            }
            className={
              isDesktop
                ? "flex flex-col gap-2 rounded-panel border border-amber-200/80 bg-canvas p-2.5 sm:flex-row sm:items-center sm:justify-between"
                : "flex flex-col gap-2 rounded-panel border border-amber-200/80 bg-canvas p-2.5"
            }
          >
            <div className="min-w-0 flex-1">
              <div
                className={
                  isDesktop
                    ? "truncate text-body-sm font-semibold text-ink"
                    : "truncate text-xs font-semibold text-ink"
                }
              >
                {payerLabel} → {recipientLabel}
              </div>
              <div
                className={
                  isDesktop
                    ? "flex min-w-0 items-center gap-1 text-xs text-ink-muted-48"
                    : "mt-0.5 flex min-w-0 items-center gap-1 text-label-sm text-ink-muted-48"
                }
              >
                <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-ink">
                  {formattedSettlement}
                </span>
                <span aria-hidden="true">·</span>
                <span className="min-w-0 truncate">
                  {group?.name ?? "Split Group"}
                </span>
              </div>
            </div>
            <div
              className={
                isDesktop
                  ? "flex shrink-0 flex-wrap items-center justify-end gap-1.5"
                  : "flex flex-wrap items-center gap-2"
              }
            >
              {!canConfirm && (
                <Badge tone="warning" size="sm">
                  Awaiting confirmation
                </Badge>
              )}
              {canConfirm && (
                <Button
                  id={
                    isDesktop
                      ? undefined
                      : `mobile-pending-confirm-btn-${settlement.id}`
                  }
                  type="button"
                  variant="primary"
                  size="sm"
                  loading={isBusy}
                  disabled={isBusy}
                  data-testid={
                    isDesktop
                      ? `confirm-settlement-btn-${settlement.id}`
                      : undefined
                  }
                  aria-label={`Confirm ${formattedSettlement} settlement from ${payerLabel} to ${recipientLabel}`}
                  onClick={() => void onAction(settlement, "confirm")}
                  className={
                    isDesktop
                      ? "h-7 px-2.5 text-xs"
                      : "h-11 px-3 text-label-sm font-semibold whitespace-nowrap sm:h-9"
                  }
                >
                  Confirm
                </Button>
              )}
              {canDismiss && (
                <Button
                  id={
                    isDesktop
                      ? undefined
                      : `mobile-pending-dismiss-btn-${settlement.id}`
                  }
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isBusy}
                  data-testid={
                    isDesktop
                      ? `dismiss-settlement-btn-${settlement.id}`
                      : undefined
                  }
                  aria-label={`${canConfirm ? "Dismiss" : "Cancel"} ${formattedSettlement} settlement from ${payerLabel} to ${recipientLabel}`}
                  onClick={() => void onAction(settlement, "dismiss")}
                  className={
                    isDesktop
                      ? "h-7 px-2 text-xs text-ink-muted-48 hover:text-ink"
                      : "h-11 px-3 text-label-sm font-medium whitespace-nowrap text-ink-muted-48 sm:h-9"
                  }
                >
                  {canConfirm ? "Dismiss" : "Cancel"}
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
