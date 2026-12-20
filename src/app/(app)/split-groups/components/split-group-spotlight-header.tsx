"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import { formatMinorUnits } from "@/utils/money";
import { formatSplitRuleLabel } from "@/app/(app)/split-groups/components/split-group-card";

export interface SplitGroupSpotlightHeaderProps {
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  perMemberCents: number;
  spotlightTab: "members" | "rules";
  spotlightTabOptions: Array<SegmentedOptionProps<"members" | "rules">>;
  onSpotlightTabChange: (tab: "members" | "rules") => void;
  onOpenAuditLog: () => void;
  onEditGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
}

export function SplitGroupSpotlightHeader({
  group,
  perMemberCents,
  spotlightTab,
  spotlightTabOptions,
  onSpotlightTabChange,
  onOpenAuditLog,
  onEditGroup,
}: SplitGroupSpotlightHeaderProps) {
  return (
    <div className="flex flex-col justify-between gap-4 border-b border-outline-variant/40 pb-4 lg:flex-row lg:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-nowrap items-center gap-2">
          <h2 className="truncate font-display text-xl font-semibold tracking-tight text-on-surface">
            {group.name}
          </h2>
          <Badge
            tone="neutral"
            size="sm"
            className="shrink-0 whitespace-nowrap border-outline-variant/60 bg-surface-container-low text-on-surface-variant"
          >
            {formatSplitRuleLabel(group)}
          </Badge>
          {group.currentUserRole !== "ADMIN" && (
            <Badge tone="neutral" size="sm">
              View-only
            </Badge>
          )}
        </div>
        <p className="mt-1 text-body-sm text-outline tabular-nums">
          {formatMinorUnits(group.cycleTurnoverCents, group.baseCurrency)} total
          · {formatMinorUnits(perMemberCents, group.baseCurrency)} per member
        </p>
      </div>

      <div className="flex shrink-0 flex-nowrap items-center gap-2">
        <div data-tour="split-groups-rules-tab" className="shrink-0">
          <SegmentedControl
            id="spotlight-detail-tabs"
            variant="pill-tabs"
            ariaLabel="Group detail tabs"
            options={spotlightTabOptions}
            value={spotlightTab}
            onChange={onSpotlightTabChange}
            className="shrink-0 whitespace-nowrap"
          />
        </div>
        <Button
          id="spotlight-audit-log-btn"
          type="button"
          variant="secondary"
          size="md"
          onClick={onOpenAuditLog}
          className="shrink-0 whitespace-nowrap"
        >
          Audit Log
        </Button>
        {group.status !== "ARCHIVED" && (
          <Button
            id="spotlight-edit-group-btn"
            type="button"
            variant="secondary"
            size="md"
            disabled={group.currentUserRole !== "ADMIN"}
            onClick={() => onEditGroup(group)}
            className="shrink-0 whitespace-nowrap"
          >
            Edit Group
          </Button>
        )}
      </div>
    </div>
  );
}
