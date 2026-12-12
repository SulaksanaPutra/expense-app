export { REPORT_TEMPLATE_LIMITS } from "@/types/report-templates";

export const REPORT_TIME_WINDOW_LABELS: Record<string, string> = {
  SINGLE_CYCLE: "Single Cycle",
  TRAILING_3_CYCLES: "Trailing 3 Cycles",
  TRAILING_6_CYCLES: "Trailing 6 Cycles",
  YEAR_TO_DATE: "Year to Date",
};

export const REPORT_GROUP_BY_LABELS: Record<string, string> = {
  category: "Category",
  paidBy: "Payer",
  groupId: "Group",
  cycleSlug: "Cycle",
  splitMethod: "Split Method",
  isLocked: "Lock Status",
  group_id: "Group",
  paid_by: "Payer",
  cycle_slug: "Cycle",
  split_method: "Split Method",
  is_locked: "Lock Status",
};

export const REPORT_SPLIT_METHOD_LABELS: Record<string, string> = {
  EQUAL: "Equal",
  PERCENTAGE: "Percentage",
  EXACT: "Exact",
  SHARES: "Shares",
};
