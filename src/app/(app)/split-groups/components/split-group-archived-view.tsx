"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Archive } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { AvatarStack } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableLoading,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatMinorUnits } from "@/utils/money";
import {
  ArchivedGroupCard,
  formatArchivedDate,
} from "@/app/(app)/split-groups/components/archived-group-card";
import { formatSplitRuleLabel } from "@/app/(app)/split-groups/components/split-group-card";

export interface SplitGroupArchivedViewProps {
  isLoading?: boolean;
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
  onOpenAuditLog: (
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

export function SplitGroupArchivedView({
  isLoading = false,
  archivedGroups,
  restoringGroupId,
  onViewFinalLedger,
  onOpenAuditLog,
  onRestoreGroup,
  onDeleteGroup,
}: SplitGroupArchivedViewProps) {
  return (
    <section aria-label="Archived ledgers" className="flex flex-col gap-5">
      <AlertBanner
        tone="info"
        description="Archived groups are read-only. Restore any group to resume adding expenses or editing split rules."
      />
      {!isLoading && archivedGroups.length === 0 ? (
        <Card
          variant="section"
          padding="lg"
          className="flex flex-col items-center justify-center gap-2 py-12 text-center"
        >
          <Archive className="h-6 w-6 text-outline" aria-hidden="true" />
          <p className="text-sm font-medium text-on-surface">
            No archived groups
          </p>
          <p className="text-body-sm text-outline">
            Groups you archive from the active view will appear here.
          </p>
        </Card>
      ) : (
        <>
          {!isLoading && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 tabular-nums">
              {archivedGroups.map((archived) => (
                <ArchivedGroupCard
                  key={archived.id}
                  group={archived}
                  isRestoring={restoringGroupId === archived.id}
                  disableRestore={
                    restoringGroupId !== null && restoringGroupId !== archived.id
                  }
                  onViewFinalLedger={onViewFinalLedger}
                  onOpenAuditLog={onOpenAuditLog}
                  onRestoreGroup={onRestoreGroup}
                  onDeleteGroup={onDeleteGroup}
                />
              ))}
            </div>
          )}

          <Card
            variant="section"
            padding="lg"
            data-testid="final-settlement-history"
            className="flex flex-col gap-4 tabular-nums"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-headline-md font-semibold text-on-surface">
                  Final Settlement History
                </h3>
                <p className="text-xs text-outline">
                  Historical ledger closures and reconciled group totals.
                </p>
              </div>
              {!isLoading && (
                <span className="text-xs font-medium text-outline">
                  {archivedGroups.length}{" "}
                  {archivedGroups.length === 1 ? "record" : "records"}
                </span>
              )}
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>GROUP</TableHead>
                  <TableHead>ARCHIVED ON</TableHead>
                  <TableHead>MEMBERS</TableHead>
                  <TableHead>TOTAL SETTLED</TableHead>
                  <TableHead>FINAL STATUS</TableHead>
                  <TableHead className="text-right">ACTION</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableLoading
                    colSpan={6}
                    rows={4}
                    label="Loading archived groups..."
                    columns={[
                      { widthClass: "w-36" },
                      { widthClass: "w-24" },
                      { widthClass: "w-20" },
                      { widthClass: "w-20" },
                      { widthClass: "w-20" },
                      { align: "right", widthClass: "w-20" },
                    ]}
                  />
                ) : archivedGroups.length === 0 ? (
                  <TableEmpty
                    colSpan={6}
                    title="No archived groups"
                    description="Archived groups will appear here once closed."
                  />
                ) : (
                  archivedGroups.map((archived) => {
                  const archivedDateLabel = formatArchivedDate(
                    archived.archivedAt,
                  );
                  const isArchivedAdmin = archived.currentUserRole === "ADMIN";
                  const totalSettledCents = archived.totalSettledCents ?? 0;
                  const unsettledMembersCount = archived.members.filter(
                    (m) => m.balanceCents !== 0,
                  ).length;
                  const isSettled =
                    archived.isFullySettled && unsettledMembersCount === 0;

                  return (
                    <TableRow key={archived.id}>
                      <TableCell className="max-w-64">
                        <div className="flex min-w-0 max-w-64 items-center gap-2.5">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-hairline bg-surface-container-low text-outline">
                            <Archive
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div
                              title={archived.name}
                              className="truncate font-semibold text-on-surface"
                            >
                              {archived.name}
                            </div>
                            <div className="truncate text-label-sm text-outline">
                              {formatSplitRuleLabel(archived)} ·{" "}
                              {isSettled ? "Event Locked" : "Open Balances"}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-body-sm text-outline">
                        {archivedDateLabel ?? "—"}
                      </TableCell>
                      <TableCell>
                        <AvatarStack
                          members={archived.members.map((m) => ({
                            id: m.userId,
                            name: m.user.fullName,
                            src: m.user.avatarUrl,
                          }))}
                          max={4}
                          size="sm"
                        />
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-semibold text-on-surface">
                        {formatMinorUnits(
                          totalSettledCents,
                          archived.baseCurrency,
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          tone={isSettled ? "success" : "warning"}
                          size="sm"
                        >
                          {isSettled ? "Settled" : "Unsettled"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            id={`archived-table-ledger-${archived.id}`}
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => onViewFinalLedger(archived)}
                          >
                            View Ledger
                          </Button>
                          {isArchivedAdmin && (
                            <Button
                              id={`archived-table-restore-${archived.id}`}
                              type="button"
                              variant="primary"
                              size="sm"
                              loading={restoringGroupId === archived.id}
                              disabled={
                                restoringGroupId !== null &&
                                restoringGroupId !== archived.id
                              }
                              onClick={() => onRestoreGroup(archived)}
                            >
                              Restore
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
                )}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
    </section>
  );
}
