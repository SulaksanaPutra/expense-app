"use client";

import { formatUtcDate } from "@/utils/date";
import * as React from "react";
import { CheckCircle2, PlusSquare, Settings, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { BadgeProps } from "@/components/ui/badge";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

function getEntryBadgeMeta(entry: GroupAuditLogResource): {
  label: string;
  tone: NonNullable<BadgeProps["tone"]>;
} {
  switch (entry.eventType) {
    case "EXPENSE_ADDED":
      return { label: "Expense Added", tone: "neutral" };
    case "EXPENSE_REVISION":
      return { label: "Expense Edited", tone: "warning" };
    case "SETTLEMENT_RECORDED":
      return { label: "Settled", tone: "success" };
    case "RATIOS_UPDATED":
    case "SPLIT_MODE_CHANGED":
    case "NEEDS_RATIO_UPDATE_CLEARED":
    case "NEEDS_RATIO_UPDATE_FLAGGED":
      return { label: "Rule Updated", tone: "info" };
    case "MEMBER_JOINED":
      return { label: "Member Joined", tone: "neutral" };
    case "MEMBER_REMOVED":
    case "MEMBER_LEFT":
      return { label: "Member Removed", tone: "warning" };
    case "INVITE_LINK_REGENERATED":
      return { label: "Invite Updated", tone: "info" };
    case "GROUP_CREATED":
      return { label: "Group Created", tone: "info" };
    case "GROUP_ARCHIVED":
      return { label: "Archived", tone: "warning" };
    default:
      return { label: "Event", tone: "neutral" };
  }
}

function renderEntryIcon(entry: GroupAuditLogResource) {
  if (
    entry.eventType === "EXPENSE_ADDED" ||
    entry.eventType === "EXPENSE_REVISION"
  ) {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <PlusSquare className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  if (entry.eventType === "SETTLEMENT_RECORDED") {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  if (
    entry.eventType === "MEMBER_JOINED" ||
    entry.eventType === "MEMBER_REMOVED" ||
    entry.eventType === "MEMBER_LEFT"
  ) {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant">
        <UserPlus className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
      <Settings className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

function formatAuditTimestamp(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return isoString;
  return formatUtcDate(
    parsed,
    {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    },
    isoString,
  );
}

export interface AuditLogEntryRowProps {
  entry: GroupAuditLogResource;
}

export function AuditLogEntryRow({ entry }: AuditLogEntryRowProps) {
  const badgeMeta = getEntryBadgeMeta(entry);
  const primaryDetail = entry.details[0];
  const actorLabel = entry.actor?.fullName;

  return (
    <li className="flex flex-col justify-between gap-2.5 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-center">
      <div className="flex min-w-0 items-start gap-3">
        {renderEntryIcon(entry)}
        <div className="min-w-0 flex-1">
          <p className="text-body-sm font-medium leading-snug text-on-surface">
            {entry.summary}
          </p>
          <p className="mt-0.5 text-xs text-outline tabular-nums">
            {actorLabel ? `${actorLabel} · ` : ""}
            {primaryDetail ? `${primaryDetail} · ` : ""}
            <time dateTime={entry.createdAt}>
              {formatAuditTimestamp(entry.createdAt)}
            </time>
          </p>
          {entry.details.length > 1 && (
            <ul className="mt-1 space-y-0.5 text-label-sm text-on-surface-variant">
              {entry.details.slice(1).map((detail, idx) => (
                <li key={`${entry.id}-detail-${idx}`}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="shrink-0 self-start sm:self-center">
        <Badge tone={badgeMeta.tone} size="sm">
          {badgeMeta.label}
        </Badge>
      </div>
    </li>
  );
}
