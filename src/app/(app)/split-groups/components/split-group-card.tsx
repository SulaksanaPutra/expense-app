"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import {
  Archive,
  Clock,
  Home,
  MoreHorizontal,
  Pencil,
  Send,
  SlidersHorizontal,
  Utensils,
  Zap,
} from "lucide-react";
import { AvatarStack } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dropdown } from "@/components/ui/select";
import type { DropdownItemProps } from "@/components/ui/select";
import { cn } from "@/utils/cn";
import {
  formatMinorUnits,
  getCurrencyMinorDigits,
  isValidCurrencyCode,
} from "@/utils/money";
import { resolveGroupCategory } from "@/app/(app)/split-groups/utils/group-ui-helpers";

function formatCompactMinorUnits(
  minorUnits: number,
  currency = "USD",
  options: { showPlus?: boolean; absolute?: boolean } = {},
): string {
  const normalizedCurrency = isValidCurrencyCode(currency.toUpperCase())
    ? currency.toUpperCase()
    : "USD";
  const digits = getCurrencyMinorDigits(normalizedCurrency);
  const safeUnits = Number.isFinite(minorUnits) ? Math.trunc(minorUnits) : 0;
  const isNegative = safeUnits < 0 && !options.absolute;
  const majorAbs = Math.abs(safeUnits) / 10 ** digits;

  let formatted: string;
  try {
    formatted = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: normalizedCurrency,
      notation: "compact",
      compactDisplay: "short",
      maximumFractionDigits: 1,
    }).format(majorAbs);
  } catch (err) {
    console.warn(
      "(split-group-card:formatCompactMinorUnits) Failed to format compact currency:",
      err,
    );
    formatted = `$${majorAbs.toFixed(1)}`;
  }

  if (isNegative) {
    return `-${formatted}`;
  }
  if (options.showPlus && safeUnits > 0) {
    return `+${formatted}`;
  }
  return formatted;
}

export const GROUP_CATEGORY_LABELS: Record<
  NonNullable<GroupResource["category"]>,
  string
> = {
  HOME: "Home",
  TRIP: "Trip",
  DINING: "Dining",
  UTILITIES: "Utilities",
  OTHER: "Other",
};

const GROUP_CATEGORY_ICONS: Record<
  NonNullable<GroupResource["category"]>,
  React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>
> = {
  HOME: Home,
  TRIP: Send,
  DINING: Utensils,
  UTILITIES: Zap,
  OTHER: MoreHorizontal,
};

export function formatSplitRuleLabel(
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  },
): string {
  const activeCount = group.members.filter((m) => m.status === "ACTIVE").length;

  if (group.splitMode === "EQUAL") {
    if (activeCount === 2) {
      return "2-Way (50/50)";
    }
    if (activeCount > 0) {
      const pct = 100 / activeCount;
      const pctLabel = Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
      return `${activeCount}-Way Equal (${pctLabel})`;
    }
    return "Equal Split";
  }

  if (group.splitMode === "PERCENTAGE") {
    return "Percentage Split";
  }

  if (group.splitMode === "SHARES") {
    return "Shares Split";
  }

  return "Itemized Custom";
}

export interface SplitGroupCardProps {
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  isSelected: boolean;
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

export function SplitGroupCard({
  group,
  isSelected,
  onSelectGroup,
  onEditGroup,
  onOpenSplitRules,
  onOpenAuditLog,
  onArchiveGroup,
}: SplitGroupCardProps) {
  const category = resolveGroupCategory(group);
  const categoryLabel = GROUP_CATEGORY_LABELS[category];
  const CategoryIcon = GROUP_CATEGORY_ICONS[category];
  const isArchived = group.status === "ARCHIVED";
  const isAdmin = group.currentUserRole === "ADMIN";

  const activeMembers = React.useMemo(
    () => group.members.filter((m) => m.status === "ACTIVE"),
    [group.members],
  );

  const splitRuleLabel = React.useMemo(
    () => formatSplitRuleLabel(group),
    [group],
  );

  const formatCardAmount = React.useCallback(
    (minorUnits: number, options?: { showPlus?: boolean }) => {
      const full = formatMinorUnits(minorUnits, group.baseCurrency, options);
      const digits = getCurrencyMinorDigits(group.baseCurrency);
      const majorAbs = Math.abs(minorUnits) / 10 ** digits;
      if (majorAbs < 1_000_000) {
        return { display: full, full, isCompact: false };
      }
      return {
        display: formatCompactMinorUnits(
          minorUnits,
          group.baseCurrency,
          options,
        ),
        full,
        isCompact: true,
      };
    },
    [group.baseCurrency],
  );

  const netLedger = group.userNetLedgerCents;
  const turnoverAmount = formatCardAmount(group.cycleTurnoverCents);
  const netLedgerAmount = formatCardAmount(netLedger, { showPlus: true });

  const menuItems = React.useMemo<DropdownItemProps[]>(() => {
    const items: DropdownItemProps[] = [];

    if (isAdmin) {
      items.push({
        id: "edit-group",
        label: "Edit Group",
        icon: <Pencil className="h-3.5 w-3.5" aria-hidden="true" />,
        disabled: isArchived,
        onSelect: () => onEditGroup(group),
      });
    }

    items.push(
      {
        id: "split-rules-invite",
        label: "Split Rules & Invite",
        icon: <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />,
        onSelect: () => onOpenSplitRules(group),
      },
      {
        id: "audit-log",
        label: "Audit Log",
        icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
        onSelect: () => onOpenAuditLog(group),
      },
    );

    if (isAdmin && !isArchived) {
      items.push(
        { id: "divider", separator: true },
        {
          id: "archive-group",
          label: "Archive Group",
          danger: true,
          icon: <Archive className="h-3.5 w-3.5" aria-hidden="true" />,
          onSelect: () => onArchiveGroup(group),
        },
      );
    }

    return items;
  }, [
    group,
    isAdmin,
    isArchived,
    onArchiveGroup,
    onEditGroup,
    onOpenAuditLog,
    onOpenSplitRules,
  ]);

  return (
    <Card
      variant="section"
      padding="md"
      data-testid={`group-card-${group.id}`}
      data-selected={isSelected ? "true" : "false"}
      onClick={() => onSelectGroup(group.id)}
      className={cn(
        "relative flex cursor-pointer flex-col justify-between motion-transition-interactive motion-hover-lift active:translate-y-0",
        isSelected
          ? "border-primary ring-2 ring-primary/15"
          : "border-outline-variant/60 hover:border-outline",
      )}
    >
      <Button
        id={`split-group-card-select-${group.id}`}
        type="button"
        variant="ghost"
        aria-pressed={isSelected}
        aria-label={`Select group ${group.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onSelectGroup(group.id);
        }}
        className="absolute inset-0 z-0 h-auto w-full rounded-xl p-0 hover:bg-transparent"
      />
      <div>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              tone="neutral"
              size="sm"
              data-group-category={category}
              className="border-outline-variant/60 bg-surface-container-low text-on-surface-variant"
            >
              <CategoryIcon
                className="h-3 w-3 shrink-0 text-outline"
                aria-hidden={true}
              />
              <span>{categoryLabel}</span>
            </Badge>
            {group.status === "NEEDS_RATIO_UPDATE" && (
              <Badge tone="warning" size="sm">
                Ratio Update Needed
              </Badge>
            )}
          </div>
          <div
            id={`split-group-card-menu-container-${group.id}`}
            aria-label={`Actions menu for ${group.name}`}
            className="relative z-10"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Dropdown
              id={`split-group-card-menu-${group.id}`}
              variant="action-menu"
              triggerAriaLabel={`Actions for ${group.name}`}
              items={menuItems}
            />
          </div>
        </div>

        <h3 className="truncate font-display text-headline-md font-semibold tracking-tight text-on-surface">
          {group.name}
        </h3>
        <p className="mt-0.5 truncate text-body-sm text-outline">
          {splitRuleLabel}
        </p>

        <div className="mt-4 mb-5">
          <AvatarStack
            members={activeMembers.map((m) => ({
              id: m.userId,
              name: m.user.fullName,
              src: m.user.avatarUrl,
            }))}
            max={4}
            size="sm"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5 border-t border-outline-variant/40 pt-3 tabular-nums">
        <div>
          <span className="block text-label-sm text-outline">Cycle Spend</span>
          <span
            title={turnoverAmount.isCompact ? turnoverAmount.full : undefined}
            className="mt-0.5 block whitespace-nowrap text-sm font-semibold text-on-surface"
          >
            {turnoverAmount.display}
          </span>
        </div>
        <div className="text-right">
          <span className="block text-label-sm text-outline">Your Net</span>
          {netLedger === 0 ? (
            <Badge
              tone="neutral"
              size="sm"
              className="mt-0.5 border-outline-variant/60 bg-surface-container-low text-on-surface-variant"
            >
              Settled
            </Badge>
          ) : (
            <span
              title={
                netLedgerAmount.isCompact ? netLedgerAmount.full : undefined
              }
              className={cn(
                "mt-0.5 block whitespace-nowrap text-sm font-semibold",
                netLedger > 0 ? "text-emerald-700" : "text-danger",
              )}
            >
              {netLedgerAmount.display}
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}
