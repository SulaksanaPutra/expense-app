"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import { formatMinorUnits } from "@/utils/money";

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
  rulesFormId: string;
  isSavingRules: boolean;
}

export function SplitGroupSpotlightHeader({
  group,
  perMemberCents,
  spotlightTab,
  spotlightTabOptions,
  onSpotlightTabChange,
  onOpenAuditLog,
  rulesFormId,
  isSavingRules,
}: SplitGroupSpotlightHeaderProps) {
  const canEdit =
    group.status !== "ARCHIVED" && group.currentUserRole === "ADMIN";

  return (
    <Card
      variant="section"
      padding="sm"
      className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center"
    >
      <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-2.5 pl-1">
        <h2 className="truncate font-display text-lg font-semibold tracking-tight text-on-surface">
          {group.name}
        </h2>
        {group.currentUserRole !== "ADMIN" && (
          <Badge tone="neutral" size="sm" className="shrink-0">
            View-only
          </Badge>
        )}
        <span
          aria-hidden="true"
          className="hidden h-4 w-px shrink-0 bg-outline-variant/50 sm:inline-block"
        />
        <p className="hidden truncate text-body-sm text-outline tabular-nums sm:block">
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
        {spotlightTab === "rules" && canEdit && (
          <Button
            id={`spotlight-save-rules-${group.id}`}
            type="submit"
            form={rulesFormId}
            variant="primary"
            size="md"
            loading={isSavingRules}
            disabled={!canEdit || isSavingRules}
            leftIcon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
            className="shrink-0 whitespace-nowrap"
          >
            Save Rules
          </Button>
        )}
      </div>
    </Card>
  );
}
