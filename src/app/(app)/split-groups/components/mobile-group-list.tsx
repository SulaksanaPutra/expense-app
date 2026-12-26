"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Users } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";

export function formatMobileSplitMode(
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  },
): string {
  const activeCount = group.members.filter((m) => m.status === "ACTIVE").length;
  if (group.splitMode === "EQUAL") {
    return activeCount > 0 ? `Equal (${activeCount})` : "Equal";
  }
  if (group.splitMode === "PERCENTAGE") {
    return "Custom %";
  }
  if (group.splitMode === "SHARES") {
    return "Shares";
  }
  return "Custom";
}

export function getNetAmountColorClass(amountCents: number): string {
  if (amountCents > 0) return "text-emerald-700";
  if (amountCents < 0) return "text-danger";
  return "text-outline";
}

export interface MobileGroupListProps {
  activeGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  loadError?: string | null;
  onSelectGroup: (groupId: string) => void;
}

export function MobileGroupList({
  activeGroups,
  loadError,
  onSelectGroup,
}: MobileGroupListProps) {
  if (!loadError && activeGroups.length === 0) {
    return (
      <section
        aria-label="Active split groups list"
        className="overflow-hidden rounded-panel border border-hairline bg-surface-container-lowest py-10"
      >
        <EmptyState
          title="No active split groups yet"
          description="Create a group to track shared expenses and member balances."
        />
      </section>
    );
  }

  return (
    <section
      aria-label="Active split groups list"
      className="overflow-hidden rounded-panel border border-hairline bg-surface-container-lowest"
    >
      <div className="divide-y divide-divider-soft md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-3">
        {activeGroups.map((group) => {
          const activeCount = group.members.filter(
            (m) => m.status === "ACTIVE",
          ).length;
          const memberLabel =
            activeCount === 1 ? "1 member" : `${activeCount} members`;
          const splitModeLabel = formatMobileSplitMode(group);
          const turnoverLabel = formatMinorUnits(
            group.cycleTurnoverCents,
            group.baseCurrency,
          );
          const netFormatted = formatMinorUnits(
            group.userNetLedgerCents,
            group.baseCurrency,
            { showPlus: group.userNetLedgerCents !== 0 },
          );
          const needsRatioReview = group.status === "NEEDS_RATIO_UPDATE";
          const isSettled = group.userNetLedgerCents === 0;
          const isOwing = group.userNetLedgerCents < 0;

          return (
            <article
              key={group.id}
              data-testid={`mobile-group-card-${group.id}`}
              className="p-3.5 md:rounded-card md:border md:border-hairline"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={group.name} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-ink">
                      {group.name}
                    </p>
                    <p className="truncate text-label-sm font-normal text-on-surface-variant">
                      {memberLabel} · {splitModeLabel}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p
                    className={cn(
                      "text-xs font-semibold",
                      getNetAmountColorClass(group.userNetLedgerCents),
                    )}
                  >
                    {netFormatted}
                  </p>
                  <p className="text-label-sm font-normal text-on-surface-variant">
                    Total {turnoverLabel}
                  </p>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    tone="neutral"
                    size="sm"
                    className="bg-surface-pearl text-on-surface-variant"
                  >
                    <Users
                      className="h-3 w-3 shrink-0 text-primary"
                      aria-hidden={true}
                    />
                    <span>{splitModeLabel}</span>
                  </Badge>
                  {needsRatioReview ? (
                    <Badge tone="warning" size="sm">
                      Review Ratios
                    </Badge>
                  ) : isSettled ? (
                    <Badge tone="success" size="sm">
                      Settled
                    </Badge>
                  ) : isOwing ? (
                    <Badge tone="danger" size="sm">
                      You Owe
                    </Badge>
                  ) : (
                    <Badge tone="warning" size="sm">
                      Pending
                    </Badge>
                  )}
                </div>

                <Button
                  id={`mobile-group-card-select-${group.id}`}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Details for ${group.name}`}
                  onClick={() => onSelectGroup(group.id)}
                  className="min-h-11 shrink-0 px-2.5 py-2 text-label-sm font-semibold text-primary hover:bg-transparent hover:text-primary-focus"
                >
                  Details <span aria-hidden="true">›</span>
                </Button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
