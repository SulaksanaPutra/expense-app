"use client";

import * as React from "react";
import { Download, RefreshCw } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";

export interface DashboardHeaderSectionProps {
  loadError: string | null;
  isPeriodClosed: boolean;
  activeGroupName: string | null;
  cycleLabel: string;
  isRefreshing: boolean;
  isSpinning: boolean;
  onRetry: () => void;
  onExportCsv: () => void;
  onRefresh: () => void;
}

export function DashboardHeaderSection({
  loadError,
  isPeriodClosed,
  activeGroupName,
  cycleLabel,
  isRefreshing,
  isSpinning,
  onRetry,
  onExportCsv,
  onRefresh,
}: DashboardHeaderSectionProps) {
  return (
    <>
      {loadError && (
        <AlertBanner
          id="dashboard-load-error-banner"
          aria-label="Could not load all dashboard metrics"
          tone="error"
          title="Could not load all dashboard metrics"
          description={loadError}
          action={
            <Button
              id="dashboard-load-error-retry-btn"
              type="button"
              variant="secondary"
              size="sm"
              aria-label="Retry loading dashboard metrics"
              onClick={onRetry}
            >
              Retry
            </Button>
          }
        />
      )}

      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-headline-lg leading-tight font-semibold tracking-tight text-ink lg:text-3xl">
              Dashboard Overview
            </h1>
            {isPeriodClosed && (
              <Badge
                tone="warning"
                size="sm"
                data-testid="settled-closed-period-badge"
              >
                Settled / Closed Period
              </Badge>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge
              tone="info"
              size="sm"
              data-testid="dashboard-active-group-badge"
            >
              {activeGroupName ?? "All active groups"}
            </Badge>
            <Badge
              tone="neutral"
              size="sm"
              data-testid="dashboard-active-cycle-badge"
            >
              {cycleLabel}
            </Badge>
          </div>
        </div>

        <div className="hidden shrink-0 items-center gap-2.5 lg:flex">
          <Button
            id="dashboard-export-csv-btn"
            type="button"
            variant="secondary"
            size="md"
            aria-label="Export CSV"
            leftIcon={
              <Download
                className="h-3.5 w-3.5 text-ink-muted-48"
                aria-hidden="true"
              />
            }
            onClick={onExportCsv}
            className="whitespace-nowrap text-xs font-medium"
          >
            Export CSV
          </Button>
          <Button
            id="dashboard-refresh-btn"
            type="button"
            variant="icon-circle"
            size="sm"
            aria-label="Refresh dashboard"
            title="Refresh balances"
            onClick={onRefresh}
            className="h-9 w-9 border border-hairline bg-canvas p-0 text-ink-muted-80 hover:bg-surface-pearl"
          >
            <RefreshCw
              className={cn(
                "h-4 w-4 shrink-0",
                isRefreshing
                  ? "animate-spin"
                  : isSpinning && "motion-refresh-spin",
              )}
              aria-hidden="true"
            />
          </Button>
        </div>
      </section>
    </>
  );
}

export function DashboardMobileActionBar({
  onSettleNow,
  onExportCsv,
}: {
  onSettleNow: () => void;
  onExportCsv: () => void;
}) {
  return (
    <div className="flex items-center gap-2 lg:hidden">
      <Button
        id="dashboard-mobile-settle-now-btn"
        type="button"
        variant="primary"
        size="md"
        aria-label="Settle Now"
        data-testid="mobile-settle-now-btn"
        onClick={onSettleNow}
        className="flex-1 text-xs font-semibold"
      >
        Settle Now
      </Button>
      <Button
        id="dashboard-mobile-export-csv-btn"
        type="button"
        variant="secondary"
        size="md"
        aria-label="Export CSV"
        data-testid="mobile-export-csv-btn"
        leftIcon={
          <Download
            className="h-3.5 w-3.5 text-ink-muted-48"
            aria-hidden="true"
          />
        }
        onClick={onExportCsv}
        className="px-4 text-xs font-medium whitespace-nowrap text-ink-muted-80"
      >
        Export CSV
      </Button>
    </div>
  );
}
