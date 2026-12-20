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
import {
  REPORT_ICON,
  REPORT_ICON_COLOR,
  type ReportIcon,
  type ReportIconColor,
} from "@/types";
import { cn } from "@/utils/cn";

export const REPORT_ICON_COMPONENTS: Record<ReportIcon, LucideIcon> = {
  [REPORT_ICON.BAR_CHART]: BarChart3,
  [REPORT_ICON.PIE_CHART]: PieChart,
  [REPORT_ICON.TRENDING_UP]: TrendingUp,
  [REPORT_ICON.RECEIPT]: Receipt,
  [REPORT_ICON.WALLET]: Wallet,
  [REPORT_ICON.HOME]: Home,
  [REPORT_ICON.PLANE]: Plane,
  [REPORT_ICON.UTENSILS]: Utensils,
  [REPORT_ICON.SHOPPING_BAG]: ShoppingBag,
  [REPORT_ICON.ZAP]: Zap,
  [REPORT_ICON.USERS]: Users,
  [REPORT_ICON.CALENDAR]: Calendar,
};

export const REPORT_ICON_COLOR_CLASSES: Record<ReportIconColor, string> = {
  [REPORT_ICON_COLOR.BLUE]: "bg-blue-50 text-blue-600",
  [REPORT_ICON_COLOR.EMERALD]: "bg-emerald-50 text-emerald-600",
  [REPORT_ICON_COLOR.AMBER]: "bg-amber-50 text-amber-600",
  [REPORT_ICON_COLOR.VIOLET]: "bg-violet-50 text-violet-600",
  [REPORT_ICON_COLOR.ROSE]: "bg-rose-50 text-rose-600",
  [REPORT_ICON_COLOR.TEAL]: "bg-teal-50 text-teal-600",
  [REPORT_ICON_COLOR.INDIGO]: "bg-indigo-50 text-indigo-600",
  [REPORT_ICON_COLOR.SLATE]: "bg-slate-100 text-slate-600",
};

export interface ReportIconBadgeProps {
  icon?: ReportIcon | null;
  color?: ReportIconColor | null;
  className?: string;
  testId?: string;
}

export function ReportIconBadge({
  icon,
  color,
  className,
  testId,
}: ReportIconBadgeProps) {
  const resolvedIcon =
    icon && icon in REPORT_ICON_COMPONENTS ? icon : REPORT_ICON.BAR_CHART;
  const resolvedColor =
    color && color in REPORT_ICON_COLOR_CLASSES
      ? color
      : REPORT_ICON_COLOR.BLUE;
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
