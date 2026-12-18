"use client";

import * as React from "react";
import { Award, DollarSign, Lock } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { ReportExecutionDataResource } from "@/dto/reports";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import {
  FALLBACK_GROUP_LABEL,
  FALLBACK_MEMBER_LABEL,
  indexReportEntities,
} from "@/app/(app)/reports/utils/report-viewer-helpers";

export interface ReportKpiStripProps {
  summary: ReportExecutionDataResource["summary"];
  entities: ReportExecutionDataResource["entities"];
  totalCount?: number;
  className?: string;
}

function resolveEntity(
  entityMap: Map<string, ReportExecutionDataResource["entities"][number]>,
  entityId: string | undefined,
  entityType: ReportExecutionDataResource["summary"][number]["entityType"],
): { label: string; avatarUrl: string | null; isUser: boolean } {
  const fallback =
    entityType === "GROUP" ? FALLBACK_GROUP_LABEL : FALLBACK_MEMBER_LABEL;
  if (!entityId) {
    return { label: fallback, avatarUrl: null, isUser: entityType !== "GROUP" };
  }
  const found =
    (entityType ? entityMap.get(`${entityType}:${entityId}`) : undefined) ??
    entityMap.get(entityId);
  if (!found) {
    return { label: fallback, avatarUrl: null, isUser: entityType !== "GROUP" };
  }
  return {
    label: found.label || fallback,
    avatarUrl: found.avatarUrl ?? null,
    isUser: found.entityType === "USER",
  };
}

function groupKpisByKey(
  summary: ReportExecutionDataResource["summary"],
): Array<{
  key: ReportExecutionDataResource["summary"][number]["kpiKey"];
  items: ReportExecutionDataResource["summary"];
}> {
  const grouped = new Map<
    ReportExecutionDataResource["summary"][number]["kpiKey"],
    ReportExecutionDataResource["summary"]
  >();
  for (const item of summary) {
    const existing = grouped.get(item.kpiKey);
    if (existing) {
      existing.push(item);
    } else if (grouped.size < 3) {
      grouped.set(item.kpiKey, [item]);
    }
  }
  return Array.from(grouped.entries()).map(([key, items]) => ({ key, items }));
}

export function ReportKpiStrip({
  summary,
  entities,
  totalCount,
  className,
}: ReportKpiStripProps) {
  const entityMap = React.useMemo(
    () => indexReportEntities(entities),
    [entities],
  );
  const cards = React.useMemo(() => groupKpisByKey(summary), [summary]);

  if (cards.length === 0) {
    return null;
  }

  const gridColsClass =
    cards.length === 1
      ? "grid-cols-1"
      : cards.length === 2
        ? "grid-cols-1 md:grid-cols-2"
        : "grid-cols-1 md:grid-cols-3";

  return (
    <section
      aria-label="Report summary metrics"
      data-testid="report-kpi-strip"
      className={cn("grid gap-4", gridColsClass, className)}
    >
      {cards.map(({ key, items }) => {
        const primary = items[0];

        if (key === "TOTAL_SPEND") {
          const primaryCurrency = primary.currency ?? "USD";
          const secondaryCurrencies = items.slice(1);
          const totalEntries = items.reduce(
            (acc, item) => acc + (item.count ?? 0),
            0,
          );
          const displayCount =
            totalEntries > 0 ? totalEntries : (totalCount ?? 0);

          return (
            <Card
              key={key}
              variant="kpi"
              padding="md"
              data-testid="report-kpi-total-spend"
              className="flex min-w-0 flex-col justify-between gap-2 tabular-nums"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
                  {primary.label || "Total Spend"}
                </span>
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-pearl text-outline">
                  <DollarSign className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold tracking-tight text-ink">
                  {formatMinorUnits(primary.amountCents ?? 0, primaryCurrency)}
                </span>
                {secondaryCurrencies.length > 0 && (
                  <div className="flex flex-wrap items-baseline gap-2">
                    {secondaryCurrencies.map((item, idx) => {
                      const code = item.currency ?? "USD";
                      return (
                        <span
                          key={`${code}-${idx}`}
                          data-testid={`report-kpi-secondary-currency-${code}`}
                          className="text-xs font-medium text-outline"
                        >
                          + {formatMinorUnits(item.amountCents ?? 0, code)}{" "}
                          {code}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
              <span className="text-xs text-outline">
                Across {displayCount}{" "}
                {displayCount === 1 ? "transaction" : "transactions"}
              </span>
            </Card>
          );
        }

        if (key === "TOP_SPENDER") {
          const primaryCurrency = primary.currency ?? "USD";
          const leader = resolveEntity(
            entityMap,
            primary.entityId,
            primary.entityType ?? "USER",
          );
          const otherCount =
            typeof primary.otherCurrencyCount === "number" &&
            primary.otherCurrencyCount > 0
              ? primary.otherCurrencyCount
              : Math.max(0, items.length - 1);

          return (
            <Card
              key={key}
              variant="kpi"
              padding="md"
              data-testid="report-kpi-top-spender"
              className="flex min-w-0 flex-col justify-between gap-2 tabular-nums"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
                  {primary.label || "Top Spender"}
                </span>
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-pearl text-outline">
                  <Award className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {leader.isUser && (
                    <Avatar
                      name={leader.label}
                      userId={primary.entityId}
                      src={leader.avatarUrl}
                      size="sm"
                    />
                  )}
                  <span className="truncate text-2xl font-semibold tracking-tight text-ink">
                    {leader.label}
                  </span>
                </div>
                <span className="shrink-0 text-sm font-semibold text-primary">
                  {formatMinorUnits(primary.amountCents ?? 0, primaryCurrency)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-outline">
                  {typeof primary.count === "number"
                    ? `${primary.count} ${primary.count === 1 ? "entry" : "entries"} · ${primaryCurrency}`
                    : primaryCurrency}
                </span>
                {otherCount > 0 && (
                  <Badge
                    tone="neutral"
                    size="sm"
                    data-testid="report-kpi-other-currencies"
                  >
                    + {otherCount} other{" "}
                    {otherCount === 1 ? "currency" : "currencies"}
                  </Badge>
                )}
              </div>
            </Card>
          );
        }

        const pct = Math.min(
          Math.max(Math.round(primary.percentage ?? 0), 0),
          100,
        );
        const lockedCount = primary.count ?? 0;
        const kpiTotalCount = (primary as { totalCount?: unknown }).totalCount;
        const denominator =
          typeof kpiTotalCount === "number"
            ? kpiTotalCount
            : typeof totalCount === "number" && totalCount >= lockedCount
              ? totalCount
              : lockedCount;
        const openCount = Math.max(0, denominator - lockedCount);
        const badgeTone =
          pct >= 100 ? "success" : pct > 0 ? "info" : "neutral";

        return (
          <Card
            key={key}
            variant="kpi"
            padding="md"
            data-testid="report-kpi-lock-coverage"
            className="flex min-w-0 flex-col justify-between gap-2 tabular-nums"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
                {primary.label || "Cycle Lock Coverage"}
              </span>
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-pearl text-outline">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tracking-tight text-ink">
                {pct}%
              </span>
              <Badge
                tone={badgeTone}
                size="sm"
                data-testid="report-kpi-lock-badge"
              >
                {denominator > 0
                  ? `${lockedCount} of ${denominator} locked`
                  : `${lockedCount} locked`}
              </Badge>
            </div>
            <span className="text-xs text-outline">
              {openCount > 0
                ? `${openCount} open ${openCount === 1 ? "entry" : "entries"} pending cycle close`
                : "All matching entries locked"}
            </span>
          </Card>
        );
      })}
    </section>
  );
}
