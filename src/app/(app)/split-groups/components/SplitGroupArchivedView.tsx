"use client";

import * as React from "react";
import { Archive } from "lucide-react";
import {
  AlertBanner,
  AvatarStack,
  Badge,
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui";
import type { GroupResource } from "@/dto/groups";
type SplitGroupDetail = GroupResource;
import { formatMinorUnits } from "@/utils/money";
import { ArchivedGroupCard, formatArchivedDate } from "./ArchivedGroupCard";
import { formatSplitRuleLabel } from "./SplitGroupCard";

export interface SplitGroupArchivedViewProps {
  archivedGroups: SplitGroupDetail[];
  restoringGroupId: string | null;
  onViewFinalLedger: (group: SplitGroupDetail) => void;
  onOpenAuditLog: (group: SplitGroupDetail) => void;
  onRestoreGroup: (group: SplitGroupDetail) => void;
  onDeleteGroup: (group: SplitGroupDetail) => void;
}

export function SplitGroupArchivedView({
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
      {archivedGroups.length === 0 ? (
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

          {/* Final Settlement History Table */}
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
              <span className="text-xs font-medium text-outline">
                {archivedGroups.length}{" "}
                {archivedGroups.length === 1 ? "record" : "records"}
              </span>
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
                {archivedGroups.map((archived) => {
                  const archivedDateLabel = formatArchivedDate(
                    archived.archivedAt,
                  );
                  const isArchivedAdmin = archived.currentUserRole === "ADMIN";
                  const totalSettledCents = archived.totalSettledCents ?? 0;
                  const unsettledMembersCount = archived.members.filter(
                    (m) => m.netBalanceCents !== 0,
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
                            name: m.name,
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
                })}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
    </section>
  );
}
