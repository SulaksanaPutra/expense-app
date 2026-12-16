"use client";

import * as React from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import type { ReportExecutionDataResource } from "@/dto/reports";
import { formatMinorUnits } from "@/utils/money";
import {
  FALLBACK_GROUP_LABEL,
  FALLBACK_MEMBER_LABEL,
  formatReportDateCell,
  formatReportNumberCell,
  getReportRowValue,
} from "@/app/(app)/reports/utils/report-viewer-helpers";

export interface ReportCellRendererProps {
  column: ReportExecutionDataResource["columns"][number];
  row: ReportExecutionDataResource["rows"][number];
  entityMap: ReadonlyMap<string, ReportExecutionDataResource["entities"][number]>;
}

export function ReportCellRenderer({
  column,
  row,
  entityMap,
}: ReportCellRendererProps): React.ReactElement {
  const raw = getReportRowValue(row, column.key);

  if (column.type === "MONEY") {
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      return <span className="text-outline">—</span>;
    }
    const currencyRaw = column.currencyKey
      ? getReportRowValue(row, column.currencyKey)
      : row.currency;
    const currency =
      typeof currencyRaw === "string" && currencyRaw.trim()
        ? currencyRaw.trim().toUpperCase()
        : "USD";
    return (
      <span className="font-semibold text-ink tabular-nums">
        {formatMinorUnits(raw, currency)}
      </span>
    );
  }

  if (column.type === "NUMBER") {
    return (
      <span className="font-medium text-ink tabular-nums">
        {formatReportNumberCell(raw)}
      </span>
    );
  }

  if (column.type === "DATE") {
    return (
      <span className="text-outline tabular-nums">
        {formatReportDateCell(raw)}
      </span>
    );
  }

  if (column.type === "BOOLEAN") {
    if (typeof raw !== "boolean") {
      return <span className="text-outline">—</span>;
    }
    return raw ? (
      <Badge tone="success" size="sm">
        Yes
      </Badge>
    ) : (
      <Badge tone="neutral" size="sm">
        No
      </Badge>
    );
  }

  if (column.type === "BADGE") {
    if (raw === null || raw === undefined || raw === "") {
      return <span className="text-outline">—</span>;
    }
    const str = String(raw);
    if (str === "ALL_LOCKED") {
      return (
        <Badge tone="success" size="sm">
          Locked
        </Badge>
      );
    }
    if (str === "PARTIAL") {
      return (
        <Badge tone="warning" size="sm">
          Partial
        </Badge>
      );
    }
    if (str === "OPEN") {
      return (
        <Badge tone="neutral" size="sm">
          Open
        </Badge>
      );
    }
    if (column.key === "category") {
      return (
        <Badge tone="category" size="sm">
          {str}
        </Badge>
      );
    }
    return (
      <Badge tone="neutral" size="sm">
        {str}
      </Badge>
    );
  }

  if (column.entityType === "USER") {
    const id = typeof raw === "string" ? raw : "";
    const found = id
      ? (entityMap.get(`USER:${id}`) ?? entityMap.get(id))
      : undefined;
    const label = found?.label || FALLBACK_MEMBER_LABEL;
    return (
      <div className="inline-flex items-center gap-2.5">
        <Avatar
          name={label}
          userId={id || undefined}
          src={found?.avatarUrl ?? null}
          size="sm"
        />
        <span className="font-medium text-ink">{label}</span>
      </div>
    );
  }

  if (column.entityType === "GROUP") {
    const id = typeof raw === "string" ? raw : "";
    const found = id
      ? (entityMap.get(`GROUP:${id}`) ?? entityMap.get(id))
      : undefined;
    const label = found?.label || FALLBACK_GROUP_LABEL;
    return <span className="text-on-surface-variant">{label}</span>;
  }

  if (raw === null || raw === undefined || raw === "") {
    return <span className="text-outline">—</span>;
  }

  return <span className="text-on-surface">{String(raw)}</span>;
}
