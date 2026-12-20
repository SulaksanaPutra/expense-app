"use client";

import { formatShortMonthDay } from "@/utils/date";
import * as React from "react";
import Link from "next/link";
import {
  Copy,
  Pencil,
  Pin,
  PinOff,
  Play,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dropdown, type DropdownItemProps } from "@/components/ui/dropdown";
import type {
  ReportSpecResource,
  ReportTemplateResource,
} from "@/dto/report-templates";
import {
  REPORT_GROUP_BY_LABELS,
  REPORT_SPLIT_METHOD_LABELS,
  REPORT_TIME_WINDOW_LABELS,
} from "@/app/(app)/reports/utils/report-labels";
import { ReportIconBadge } from "@/app/(app)/reports/components/report-icon";

export interface ReportTemplateCardProps {
  template: ReportTemplateResource;
  reportHref: string;
  isRunning?: boolean;
  isMutating?: boolean;
  onRun: (template: ReportTemplateResource) => void;
  onRename: (template: ReportTemplateResource) => void;
  onTogglePin: (template: ReportTemplateResource) => void;
  onDuplicate: (template: ReportTemplateResource) => void;
  onDelete: (template: ReportTemplateResource) => void;
}

function formatSpecPills(spec: ReportSpecResource): string[] {
  const pills: string[] = [];

  const windowLabel =
    REPORT_TIME_WINDOW_LABELS[spec.timeWindow] ?? spec.timeWindow;
  pills.push(`Window: ${windowLabel}`);

  if (spec.groupBy.length === 0) {
    pills.push("Group by: Itemized");
  } else {
    const dims = spec.groupBy
      .map((dim) => REPORT_GROUP_BY_LABELS[dim] ?? dim)
      .join(", ");
    pills.push(`Group by: ${dims}`);
  }

  if (spec.filterCategories.length === 1) {
    pills.push(`Category: ${spec.filterCategories[0]}`);
  } else if (spec.filterCategories.length > 1) {
    pills.push(`Categories: ${spec.filterCategories.length}`);
  }

  if (spec.filterPaidByIds.length > 0) {
    pills.push(
      spec.filterPaidByIds.length === 1
        ? "Payer filter: 1"
        : `Payers: ${spec.filterPaidByIds.length}`,
    );
  }

  if (spec.filterSplitMethods.length > 0) {
    const labels = spec.filterSplitMethods
      .map((method) => REPORT_SPLIT_METHOD_LABELS[method] ?? method)
      .join(", ");
    pills.push(`Split: ${labels}`);
  }

  if (spec.filterIsLocked !== null) {
    pills.push(spec.filterIsLocked ? "Locked only" : "Unlocked only");
  }

  if (spec.filterSearch && spec.filterSearch.trim().length > 0) {
    pills.push(`Search: ${spec.filterSearch.trim()}`);
  }

  return pills;
}

function formatLastRunMeta(
  lastRunAt: string | null,
  lastRunRowCount: number | null,
): string {
  if (!lastRunAt) {
    return "Not run yet";
  }

  const parsed = Date.parse(lastRunAt);
  let relative = "recently";

  if (!Number.isNaN(parsed)) {
    const diffMs = Math.max(0, Date.now() - parsed);
    const diffMinutes = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMinutes / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMinutes < 1) {
      relative = "just now";
    } else if (diffMinutes < 60) {
      relative = `${diffMinutes}m ago`;
    } else if (diffHours < 24) {
      relative = `${diffHours}h ago`;
    } else if (diffDays < 30) {
      relative = `${diffDays}d ago`;
    } else {
      relative = formatShortMonthDay(new Date(parsed));
    }
  }

  if (lastRunRowCount !== null) {
    const rowWord = lastRunRowCount === 1 ? "row" : "rows";
    return `Last run ${relative} · ${lastRunRowCount} ${rowWord}`;
  }

  return `Last run ${relative}`;
}

export function ReportTemplateCard({
  template,
  reportHref,
  isRunning = false,
  isMutating = false,
  onRun,
  onRename,
  onTogglePin,
  onDuplicate,
  onDelete,
}: ReportTemplateCardProps) {
  const specPills = React.useMemo(
    () => formatSpecPills(template.spec),
    [template.spec],
  );
  const lastRunText = React.useMemo(
    () => formatLastRunMeta(template.lastRunAt, template.lastRunRowCount),
    [template.lastRunAt, template.lastRunRowCount],
  );

  const menuItems = React.useMemo<DropdownItemProps[]>(
    () => [
      {
        id: `${template.id}-run`,
        label: isRunning ? "Running..." : "Run",
        icon: <Play className="h-4 w-4 text-outline" aria-hidden="true" />,
        disabled: isRunning || isMutating,
        onSelect: () => onRun(template),
      },
      {
        id: `${template.id}-rename`,
        label: "Rename",
        icon: <Pencil className="h-4 w-4 text-outline" aria-hidden="true" />,
        disabled: isMutating,
        onSelect: () => onRename(template),
      },
      {
        id: `${template.id}-pin`,
        label: template.isPinned ? "Unpin" : "Pin",
        icon: template.isPinned ? (
          <PinOff className="h-4 w-4 text-outline" aria-hidden="true" />
        ) : (
          <Pin className="h-4 w-4 text-outline" aria-hidden="true" />
        ),
        disabled: isMutating,
        onSelect: () => onTogglePin(template),
      },
      {
        id: `${template.id}-duplicate`,
        label: "Duplicate",
        icon: <Copy className="h-4 w-4 text-outline" aria-hidden="true" />,
        disabled: isMutating,
        onSelect: () => onDuplicate(template),
      },
      {
        id: `${template.id}-sep`,
        separator: true,
      },
      {
        id: `${template.id}-delete`,
        label: "Delete",
        icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
        danger: true,
        disabled: isMutating,
        onSelect: () => onDelete(template),
      },
    ],
    [
      isMutating,
      isRunning,
      onDelete,
      onDuplicate,
      onRename,
      onRun,
      onTogglePin,
      template,
    ],
  );

  return (
    <article
      data-testid={`report-template-card-${template.id}`}
      className="h-full"
    >
      <Card
        variant="section"
        padding="md"
        className="flex h-full flex-col justify-between gap-4 border-outline-variant/60 motion-transition-interactive motion-hover-lift hover:border-outline active:translate-y-0"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <ReportIconBadge
                  icon={template.spec.icon}
                  color={template.spec.iconColor}
                  testId={`report-card-icon-${template.id}`}
                />
                <h2
                  title={template.name}
                  className="pt-0.5 text-base font-semibold leading-snug tracking-tight text-on-surface line-clamp-2"
                >
                  {template.name}
                </h2>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {template.isPinned && (
                  <Badge
                    tone="info"
                    size="sm"
                    data-testid={`report-pinned-badge-${template.id}`}
                  >
                    <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Pinned</span>
                  </Badge>
                )}
                <Dropdown
                  id={`report-card-menu-${template.id}`}
                  data-testid={`report-card-menu-${template.id}`}
                  items={menuItems}
                  triggerAriaLabel={`Template options for ${template.name}`}
                  variant="action-menu"
                  align="right"
                  disabled={isMutating}
                />
              </div>
            </div>

            {template.description && (
              <p className="text-body-sm leading-normal text-on-surface/75 line-clamp-2">
                {template.description}
              </p>
            )}
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5 pt-0.5"
            data-testid={`report-spec-pills-${template.id}`}
          >
            {specPills.map((pill) => (
              <Badge key={pill} tone="neutral" size="sm">
                {pill}
              </Badge>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-divider-soft pt-3.5">
          <span
            data-testid={`report-last-run-${template.id}`}
            className="truncate text-xs tabular-nums text-outline"
            suppressHydrationWarning
          >
            {isRunning ? "Running report..." : lastRunText}
          </span>
          <Link
            id={`open-report-link-${template.id}`}
            data-testid={`open-report-link-${template.id}`}
            href={reportHref}
            className="inline-flex h-8 shrink-0 items-center justify-center rounded-pill border border-hairline bg-canvas px-3.5 text-xs font-medium whitespace-nowrap text-on-surface transition-colors hover:border-primary/40 hover:bg-surface-pearl hover:text-primary focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
          >
            Open Report
          </Link>
        </div>
      </Card>
    </article>
  );
}
