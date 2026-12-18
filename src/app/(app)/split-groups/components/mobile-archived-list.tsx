"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Archive, Eye, RotateCcw, Trash2 } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
  onDeleteGroup: (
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
  onDeleteGroup,
}: MobileArchivedListProps) {
  return (
    <section aria-label="Archived split groups" className="space-y-3">
      <AlertBanner
        tone="info"
        description="Archived groups are read-only. Restore any group to resume adding expenses or editing split rules."
      />

      {archivedGroups.length === 0 ? (
        <Card
          variant="section"
          padding="md"
          className="flex flex-col items-center justify-center gap-2 py-10 text-center"
        >
          <Archive className="h-6 w-6 text-outline" aria-hidden="true" />
          <p className="text-sm font-medium text-on-surface">
            No archived groups
          </p>
          <p className="text-xs text-outline">
            Groups you archive from the active view will appear here.
          </p>
        </Card>
      ) : (
        <div className="space-y-2.5 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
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
              <div
                key={archived.id}
                data-testid={`mobile-archived-group-card-${archived.id}`}
                className="space-y-3 rounded-card border border-hairline bg-surface-container-lowest p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-headline-sm font-semibold text-on-surface">
                        {archived.name}
                      </h3>
                      <Badge tone={isSettled ? "success" : "warning"} size="sm">
                        {isSettled ? "Settled" : "Unsettled"}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-outline">
                      {archivedDateLabel
                        ? `Archived ${archivedDateLabel}`
                        : "Archived"}{" "}
                      · {formatMobileSplitMode(archived)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 border-t border-divider-soft pt-3">
                  <div>
                    <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                      TOTAL SETTLED
                    </span>
                    <span className="mt-0.5 block text-sm font-semibold text-on-surface tabular-nums">
                      {formatMinorUnits(
                        totalSettledCents,
                        archived.baseCurrency,
                      )}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                      FINAL BALANCE
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 block text-sm font-semibold tabular-nums",
                        getNetAmountColorClass(archived.userNetLedgerCents),
                      )}
                    >
                      {formatMinorUnits(
                        archived.userNetLedgerCents,
                        archived.baseCurrency,
                        { showPlus: archived.userNetLedgerCents !== 0 },
                      )}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2 border-t border-divider-soft pt-3">
                  {isAdmin && (
                    <Button
                      id={`mobile-archived-restore-btn-${archived.id}`}
                      type="button"
                      variant="secondary"
                      size="sm"
                      fullWidth
                      loading={isRestoring}
                      disabled={disableRestore}
                      aria-label={`Restore ${archived.name}`}
                      leftIcon={
                        <RotateCcw
                          className="h-3.5 w-3.5 text-outline"
                          aria-hidden="true"
                        />
                      }
                      onClick={() => onRestoreGroup(archived)}
                    >
                      Restore Group
                    </Button>
                  )}
                  <Button
                    id={`mobile-archived-view-ledger-btn-${archived.id}`}
                    type="button"
                    variant="secondary"
                    size="sm"
                    fullWidth
                    aria-label={`View final ledger for ${archived.name}`}
                    leftIcon={
                      <Eye
                        className="h-3.5 w-3.5 text-outline"
                        aria-hidden="true"
                      />
                    }
                    onClick={() => onViewFinalLedger(archived)}
                  >
                    View Final Ledger
                  </Button>
                  {isAdmin && (
                    <Button
                      id={`mobile-archived-delete-btn-${archived.id}`}
                      type="button"
                      variant="danger-soft"
                      size="sm"
                      fullWidth
                      aria-label={`Delete ${archived.name}`}
                      leftIcon={
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      }
                      onClick={() => onDeleteGroup(archived)}
                    >
                      Delete
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
