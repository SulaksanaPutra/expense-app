"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import { formatArchivedDate } from "@/app/(app)/split-groups/components/archived-group-card";
import {
  formatMobileSplitMode,
  getNetAmountColorClass,
} from "@/app/(app)/split-groups/components/mobile-group-list";

export interface MobileArchivedListProps {
  archivedGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  restoringGroupId: string | null;
  onViewFinalLedger: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onRestoreGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
}

export function MobileArchivedList({
  archivedGroups,
  restoringGroupId,
  onViewFinalLedger,
  onRestoreGroup,
}: MobileArchivedListProps) {
  if (archivedGroups.length === 0) {
    return (
      <section
        aria-label="Archived split groups"
        className="overflow-hidden rounded-panel border border-hairline bg-surface-container-lowest py-10"
      >
        <EmptyState
          title="No archived groups"
          description="Archived groups will appear here as read-only history."
        />
      </section>
    );
  }

  return (
    <section
      aria-label="Archived split groups"
      className="overflow-hidden rounded-panel border border-hairline bg-surface-container-lowest"
    >
      <div className="divide-y divide-divider-soft md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-3">
        {archivedGroups.map((archived) => {
          const isAdmin = archived.currentUserRole === "ADMIN";
          const isRestoring = restoringGroupId === archived.id;
          const disableRestore =
            restoringGroupId !== null && restoringGroupId !== archived.id;
          const totalSettledCents = archived.totalSettledCents ?? 0;
          const unsettledCount = archived.members.filter(
            (m) => m.balanceCents !== 0,
          ).length;
          const isSettled = archived.isFullySettled && unsettledCount === 0;
          const archivedDateLabel = formatArchivedDate(archived.archivedAt);

          return (
            <article
              key={archived.id}
              data-testid={`mobile-archived-group-card-${archived.id}`}
              className="p-3.5 md:rounded-card md:border md:border-hairline"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={archived.name} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-ink">
                      {archived.name}
                    </p>
                    <p className="truncate text-label-sm font-normal text-on-surface-variant">
                      {archivedDateLabel
                        ? `Archived ${archivedDateLabel}`
                        : "Archived"}{" "}
                      · {formatMobileSplitMode(archived)}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p
                    className={cn(
                      "text-xs font-semibold",
                      getNetAmountColorClass(archived.userNetLedgerCents),
                    )}
                  >
                    {formatMinorUnits(
                      archived.userNetLedgerCents,
                      archived.baseCurrency,
                      { showPlus: archived.userNetLedgerCents !== 0 },
                    )}
                  </p>
                  <p className="text-label-sm font-normal text-on-surface-variant">
                    Settled{" "}
                    {formatMinorUnits(totalSettledCents, archived.baseCurrency)}
                  </p>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={isSettled ? "success" : "warning"} size="sm">
                    {isSettled ? "Settled" : "Unsettled"}
                  </Badge>
                  {isAdmin && (
                    <Button
                      id={`mobile-archived-restore-btn-${archived.id}`}
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={isRestoring}
                      disabled={disableRestore}
                      aria-label={`Restore ${archived.name}`}
                      leftIcon={
                        <RotateCcw
                          className="h-3 w-3 text-primary"
                          aria-hidden="true"
                        />
                      }
                      onClick={() => onRestoreGroup(archived)}
                      className="h-8 px-2.5 text-label-sm font-semibold"
                    >
                      Restore
                    </Button>
                  )}
                </div>

                <Button
                  id={`mobile-archived-view-ledger-btn-${archived.id}`}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Details for ${archived.name}`}
                  onClick={() => onViewFinalLedger(archived)}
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
