"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import {
  Archive,
  ChevronRight,
  Clock,
  Pencil,
  Plus,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dropdown } from "@/components/ui/select";
import type { DropdownItemProps } from "@/components/ui/select";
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
  selectedGroupId: string | null;
  isDetailDismissed: boolean;
  loadError?: string | null;
  onCreateGroup: () => void;
  onSelectGroup: (groupId: string) => void;
  onEditGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onOpenSplitRules: (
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
  onArchiveGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
}

export function MobileGroupList({
  activeGroups,
  selectedGroupId,
  isDetailDismissed,
  loadError,
  onCreateGroup,
  onSelectGroup,
  onEditGroup,
  onOpenSplitRules,
  onOpenAuditLog,
  onArchiveGroup,
}: MobileGroupListProps) {
  if (!loadError && activeGroups.length === 0) {
    return (
      <Card
        variant="section"
        padding="md"
        className="flex flex-col items-center justify-center gap-3 py-10 text-center"
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-full border border-outline-variant/60 bg-surface-container-low text-primary">
          <Users className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="text-headline-sm font-semibold text-on-surface">
            No active split groups yet
          </h2>
          <p className="text-xs leading-relaxed text-outline">
            Create a group to track shared expenses and member balances.
          </p>
        </div>
        <Button
          id="mobile-split-groups-empty-create-btn"
          type="button"
          variant="primary"
          size="sm"
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onCreateGroup}
        >
          New Group
        </Button>
      </Card>
    );
  }

  return (
    <section
      aria-label="Active split groups list"
      className="space-y-2.5 md:grid md:grid-cols-2 md:gap-3 md:space-y-0"
    >
      {activeGroups.map((group) => {
        const isSelected = !isDetailDismissed && selectedGroupId === group.id;
        const activeCount = group.members.filter(
          (m) => m.status === "ACTIVE",
        ).length;
        const memberLabel =
          activeCount === 1 ? "1 member" : `${activeCount} members`;
        const turnoverLabel = formatMinorUnits(
          group.cycleTurnoverCents,
          group.baseCurrency,
        );
        const netFormatted = formatMinorUnits(
          group.userNetLedgerCents,
          group.baseCurrency,
          { showPlus: group.userNetLedgerCents !== 0 },
        );

        const isGroupAdmin = group.currentUserRole === "ADMIN";
        const menuItems: DropdownItemProps[] = [
          ...(isGroupAdmin
            ? [
                {
                  id: "edit-group",
                  label: "Edit Group",
                  icon: <Pencil className="h-3.5 w-3.5" aria-hidden="true" />,
                  onSelect: () => onEditGroup(group),
                },
              ]
            : []),
          {
            id: "split-rules-invite",
            label: "Split Rules & Invite",
            icon: (
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            ),
            onSelect: () => onOpenSplitRules(group),
          },
          {
            id: "audit-log",
            label: "Audit Log",
            icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
            onSelect: () => onOpenAuditLog(group),
          },
          ...(isGroupAdmin
            ? [
                { id: "divider", separator: true },
                {
                  id: "archive-group",
                  label: "Archive Group",
                  danger: true,
                  icon: <Archive className="h-3.5 w-3.5" aria-hidden="true" />,
                  onSelect: () => onArchiveGroup(group),
                },
              ]
            : []),
        ];

        return (
          <div
            key={group.id}
            data-testid={`mobile-group-card-${group.id}`}
            className={cn(
              "flex w-full items-center justify-between gap-2 rounded-card border bg-surface-container-lowest p-4 motion-transition-interactive",
              isSelected
                ? "border-primary ring-2 ring-primary/15"
                : "border-hairline hover:border-outline",
            )}
          >
            <Button
              id={`mobile-group-card-select-${group.id}`}
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={isSelected}
              aria-label={`Select group ${group.name}`}
              onClick={() => onSelectGroup(group.id)}
              className="h-auto min-w-0 flex-1 justify-between gap-2 rounded-md p-0 text-left whitespace-normal hover:bg-transparent"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-headline-sm font-semibold text-on-surface">
                  {group.name}
                </p>
                <p className="mt-0.5 truncate text-xs text-outline tabular-nums">
                  {memberLabel} · {turnoverLabel} ·{" "}
                  {formatMobileSplitMode(group)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span
                  className={cn(
                    "text-xs font-semibold tabular-nums",
                    getNetAmountColorClass(group.userNetLedgerCents),
                  )}
                >
                  {netFormatted}
                </span>
                <ChevronRight
                  className="h-4 w-4 text-outline"
                  aria-hidden="true"
                />
              </div>
            </Button>
            <div className="shrink-0">
              <Dropdown
                id={`mobile-group-card-menu-${group.id}`}
                variant="action-menu"
                triggerAriaLabel={`Actions for ${group.name}`}
                items={menuItems}
              />
            </div>
          </div>
        );
      })}
    </section>
  );
}
