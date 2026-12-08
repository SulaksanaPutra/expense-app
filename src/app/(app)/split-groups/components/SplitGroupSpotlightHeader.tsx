"use client";

import * as React from "react";
import { Badge, Button, SegmentedControl } from "@/components/ui";
import type { SegmentedOption } from "@/components/ui";
import type { GroupResource } from "@/dto/groups";
type SplitGroupDetail = GroupResource;
import { formatMinorUnits } from "@/utils/money";
import { formatSplitRuleLabel } from "./SplitGroupCard";

export type SpotlightTab = "members" | "rules";

export interface SplitGroupSpotlightHeaderProps {
  group: SplitGroupDetail;
  perMemberCents: number;
  spotlightTab: SpotlightTab;
  spotlightTabOptions: Array<SegmentedOption<SpotlightTab>>;
  onSpotlightTabChange: (tab: SpotlightTab) => void;
  onOpenAuditLog: () => void;
  onEditGroup: (group: SplitGroupDetail) => void;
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
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="truncate font-display text-xl font-semibold tracking-tight text-on-surface">
            {group.name}
          </h2>
          <Badge
            tone="neutral"
            size="sm"
            className="border-outline-variant/60 bg-surface-container-low text-on-surface-variant"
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
          {formatMinorUnits(group.cycleTurnoverCents, group.baseCurrency)}{" "}
          total · {formatMinorUnits(perMemberCents, group.baseCurrency)} per
          member
        </p>
      </div>

      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <div data-tour="split-groups-rules-tab" className="w-full sm:w-auto">
          <SegmentedControl
            id="spotlight-detail-tabs"
            variant="pill-tabs"
            ariaLabel="Group detail tabs"
            options={spotlightTabOptions}
            value={spotlightTab}
            onChange={onSpotlightTabChange}
            className="w-full sm:w-auto [&>button]:flex-1 [&>button]:px-2.5 [&>button]:text-xs sm:[&>button]:flex-initial sm:[&>button]:px-4 sm:[&>button]:text-body-sm"
          />
        </div>
        <Button
          id="spotlight-audit-log-btn"
          type="button"
          variant="secondary"
          size="md"
          onClick={onOpenAuditLog}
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
          >
            Edit Group
          </Button>
        )}
      </div>
    </div>
  );
}
