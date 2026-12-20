import * as React from "react";
import {
  BarChart3,
  Calendar,
  Home,
  PieChart,
  Plane,
  Receipt,
  ShoppingBag,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ReportSpecResource } from "@/dto/report-templates";
import { cn } from "@/utils/cn";

const REPORT_ICON_COMPONENTS: Record<
  NonNullable<ReportSpecResource["icon"]>,
  LucideIcon
> = {
  BAR_CHART: BarChart3,
  PIE_CHART: PieChart,
  TRENDING_UP: TrendingUp,
  RECEIPT: Receipt,
  WALLET: Wallet,
  HOME: Home,
  PLANE: Plane,
  UTENSILS: Utensils,
  SHOPPING_BAG: ShoppingBag,
  ZAP: Zap,
  USERS: Users,
  CALENDAR: Calendar,
};

const REPORT_ICON_COLOR_CLASSES: Record<
  NonNullable<ReportSpecResource["iconColor"]>,
  string
> = {
  BLUE: "bg-blue-50 text-blue-600",
  EMERALD: "bg-emerald-50 text-emerald-600",
  AMBER: "bg-amber-50 text-amber-600",
  VIOLET: "bg-violet-50 text-violet-600",
  ROSE: "bg-rose-50 text-rose-600",
  TEAL: "bg-teal-50 text-teal-600",
  INDIGO: "bg-indigo-50 text-indigo-600",
  SLATE: "bg-slate-100 text-slate-600",
};

export interface ReportIconBadgeProps {
  icon?: ReportSpecResource["icon"] | null;
  color?: ReportSpecResource["iconColor"] | null;
  className?: string;
  testId?: string;
}

export function ReportIconBadge({
  icon,
  color,
  className,
  testId,
}: ReportIconBadgeProps) {
  const resolvedIcon: NonNullable<ReportSpecResource["icon"]> =
    icon && icon in REPORT_ICON_COMPONENTS ? icon : "BAR_CHART";
  const resolvedColor: NonNullable<ReportSpecResource["iconColor"]> =
    color && color in REPORT_ICON_COLOR_CLASSES ? color : "BLUE";
  const IconComponent = REPORT_ICON_COMPONENTS[resolvedIcon];

  return (
    <span
      data-testid={testId}
      data-report-icon={resolvedIcon}
      data-report-icon-color={resolvedColor}
      aria-hidden="true"
      className={cn(
        "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
        REPORT_ICON_COLOR_CLASSES[resolvedColor],
        className,
      )}
    >
      <IconComponent className="h-4.5 w-4.5" aria-hidden="true" />
    </span>
  );
}
