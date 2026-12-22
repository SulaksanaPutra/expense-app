export const PAGE_TOURS: Record<
  | "dashboard"
  | "expenses"
  | "split-groups"
  | "split-rules"
  | "reports"
  | "report-viewer"
  | "settings",
  readonly {
    id: string;
    target: string | null;
    eyebrow: string;
    title: string;
    description: string;
    icon:
      | "sparkles"
      | "layers"
      | "calendar"
      | "search"
      | "plus-circle"
      | "scale"
      | "users"
      | "pie-chart"
      | "filter"
      | "receipt"
      | "sliders"
      | "wallet"
      | "shield"
      | "trending-up";
    tone: "primary" | "success" | "warning" | "neutral";
    preferredPlacement?: "top" | "bottom" | "left" | "right";
  }[]
> = {
  dashboard: [
    {
      id: "dashboard-kpis",
      target: '[data-tour="dashboard-kpis"]',
      eyebrow: "DASHBOARD · 1 OF 3",
      title: "Your Live Balance Snapshot",
      description:
        "See your Net Settlement Balance, Total Spent, and You Owe at a glance for the selected group and billing cycle.",
      icon: "trending-up",
      tone: "primary",
      preferredPlacement: "bottom",
    },
    {
      id: "category-breakdown",
      target: '[data-tour="category-breakdown"]',
      eyebrow: "DASHBOARD · 2 OF 3",
      title: "Monthly Category Breakdown",
      description:
        "Track cycle spend across categories against your group budget and spot where shared costs are trending.",
      icon: "pie-chart",
      tone: "warning",
      preferredPlacement: "right",
    },
    {
      id: "peer-balances",
      target: '[data-tour="peer-balances"]',
      eyebrow: "DASHBOARD · 3 OF 3",
      title: "Simplified Peer Balances",
      description:
        "See who owes whom in the fewest transfers and settle up in one tap with instant payout links.",
      icon: "scale",
      tone: "success",
      preferredPlacement: "left",
    },
  ],
  expenses: [
    {
      id: "expenses-kpis",
      target: '[data-tour="expenses-kpis"]',
      eyebrow: "EXPENSES · 1 OF 3",
      title: "Group Spend & Monthly Cap",
      description:
        "Monitor total group expenses alongside your personal monthly share cap before bills add up.",
      icon: "trending-up",
      tone: "primary",
      preferredPlacement: "bottom",
    },
    {
      id: "expenses-filters",
      target: '[data-tour="expenses-filters"]',
      eyebrow: "EXPENSES · 2 OF 3",
      title: "Filter & Sort Ledger",
      description:
        "Narrow the ledger by category, ownership, or settlement status to find any shared charge fast.",
      icon: "filter",
      tone: "primary",
      preferredPlacement: "bottom",
    },
    {
      id: "expenses-table",
      target: '[data-tour="expenses-table"]',
      eyebrow: "EXPENSES · 3 OF 3",
      title: "Itemized Expenses",
      description:
        "Review split breakdowns, edit unlocked entries, or log adjustments without leaving the table.",
      icon: "receipt",
      tone: "success",
      preferredPlacement: "top",
    },
  ],
  "split-groups": [
    {
      id: "split-groups-grid",
      target: '[data-tour="split-groups-grid"]',
      eyebrow: "SPLIT GROUPS · 1 OF 3",
      title: "Your Split Groups",
      description:
        "Switch between active or archived groups at a glance to inspect each household, trip, or project.",
      icon: "layers",
      tone: "primary",
      preferredPlacement: "bottom",
    },
    {
      id: "split-groups-spotlight",
      target: '[data-tour="split-groups-spotlight"]',
      eyebrow: "SPLIT GROUPS · 2 OF 3",
      title: "Members & Balances",
      description:
        "Inspect each member's net position and simplified transfers for the selected group.",
      icon: "users",
      tone: "success",
      preferredPlacement: "top",
    },
    {
      id: "split-groups-rules-tab",
      target: '[data-tour="split-groups-rules-tab"]',
      eyebrow: "SPLIT GROUPS · 3 OF 3",
      title: "Split Rules & Invites",
      description:
        "Set default split ratios, share invite links, and review every group change in the Audit Log.",
      icon: "sliders",
      tone: "warning",
      preferredPlacement: "bottom",
    },
  ],
  "split-rules": [
    {
      id: "split-rules-method",
      target: '[data-tour="split-rules-method"]',
      eyebrow: "SPLIT RULES · 1 OF 3",
      title: "Default Split & Allocation",
      description:
        "Choose Equal, Percentage, Exact, or Shares and set default member splits applied automatically to future expenses.",
      icon: "sliders",
      tone: "primary",
      preferredPlacement: "bottom",
    },
    {
      id: "split-rules-cycle",
      target: '[data-tour="split-rules-cycle"]',
      eyebrow: "SPLIT RULES · 2 OF 3",
      title: "Currency & Cycle Reset",
      description:
        "Configure the group's base currency and monthly billing cycle reset schedule.",
      icon: "calendar",
      tone: "warning",
      preferredPlacement: "top",
    },
    {
      id: "split-rules-invite",
      target: '[data-tour="split-rules-invite"]',
      eyebrow: "SPLIT RULES · 3 OF 3",
      title: "Invite Links & Member Access",
      description:
        "Share a signed invite link, invite teammates by email, and manage group permissions or maintenance.",
      icon: "users",
      tone: "success",
      preferredPlacement: "left",
    },
  ],
  settings: [
    {
      id: "settings-currency-cap",
      target: '[data-tour="settings-currency-cap"]',
      eyebrow: "SETTINGS · 1 OF 3",
      title: "Display Currency & Share Cap",
      description:
        "Choose your rollup display currency and set a monthly personal share cap alert threshold.",
      icon: "sliders",
      tone: "primary",
      preferredPlacement: "bottom",
    },
    {
      id: "settings-handles",
      target: '[data-tour="settings-handles"]',
      eyebrow: "SETTINGS · 2 OF 3",
      title: "Settlement Handles",
      description:
        "Add Venmo, Zelle, or Cash App handles so group peers can pay you back in one tap.",
      icon: "wallet",
      tone: "success",
      preferredPlacement: "bottom",
    },
    {
      id: "settings-notifications",
      target: '[data-tour="settings-notifications"]',
      eyebrow: "SETTINGS · 3 OF 3",
      title: "Notification Preferences",
      description:
        "Choose which activity alerts appear in your feed—new expenses, recorded settlements, cycle close reminders, and monthly digests.",
      icon: "shield",
      tone: "warning",
      preferredPlacement: "top",
    },
  ],
  reports: [
    {
      id: "reports-actions",
      target: '[data-tour="reports-actions"]',
      eyebrow: "REPORTS · 1 OF 3",
      title: "Quick Chat & AI Report Builder",
      description:
        "Use Quick Chat for instant one-off expense answers, or click Create New to design a reusable AI report template.",
      icon: "sparkles",
      tone: "primary",
      preferredPlacement: "bottom",
    },
    {
      id: "reports-toolbar",
      target: '[data-tour="reports-toolbar"]',
      eyebrow: "REPORTS · 2 OF 3",
      title: "Search, Pin & Sort Templates",
      description:
        "Filter between all or pinned templates, search by name, or sort by most recently run.",
      icon: "filter",
      tone: "warning",
      preferredPlacement: "bottom",
    },
    {
      id: "reports-templates-grid",
      target: '[data-tour="reports-templates-grid"]',
      eyebrow: "REPORTS · 3 OF 3",
      title: "Saved Report Templates",
      description:
        "Open any saved template to run live numbers, or use the card menu to rename, pin, duplicate, or delete it.",
      icon: "layers",
      tone: "success",
      preferredPlacement: "top",
    },
  ],
  "report-viewer": [
    {
      id: "report-viewer-actions",
      target: '[data-tour="report-viewer-actions"]',
      eyebrow: "REPORT VIEWER · 1 OF 3",
      title: "Edit with AI, Export & Refresh",
      description:
        "Adjust columns, grouping, or filters with AI, export the current results to CSV, or refresh live data.",
      icon: "sparkles",
      tone: "primary",
      preferredPlacement: "bottom",
    },
    {
      id: "report-viewer-filters",
      target: '[data-tour="report-viewer-filters"]',
      eyebrow: "REPORT VIEWER · 2 OF 3",
      title: "Inline Report Filters",
      description:
        "Narrow results by category, payer, split method, lock status, or description without editing the saved template.",
      icon: "filter",
      tone: "warning",
      preferredPlacement: "bottom",
    },
    {
      id: "report-viewer-table",
      target: '[data-tour="report-viewer-table"]',
      eyebrow: "REPORT VIEWER · 3 OF 3",
      title: "Live Results Table",
      description:
        "Sort any column and page through live expense totals grouped by currency.",
      icon: "receipt",
      tone: "success",
      preferredPlacement: "top",
    },
  ],
} as const;

export const MODAL_GUIDES: Record<
  "add-expense" | "create-group",
  readonly {
    id: string;
    sectionId: string;
    eyebrow: string;
    title: string;
    description: string;
  }[]
> = {
  "add-expense": [
    {
      id: "add-expense-basics",
      sectionId: "basics",
      eyebrow: "QUICK GUIDE · 1 OF 3",
      title: "Merchant, Amount & Group",
      description:
        "Enter what you paid for, the total amount, and which group it belongs to.",
    },
    {
      id: "add-expense-split-method",
      sectionId: "split-method",
      eyebrow: "QUICK GUIDE · 2 OF 3",
      title: "Choose How to Split",
      description:
        "Pick Equal, Percentage, Exact amounts, or Shares — penny rounding is automatic.",
    },
    {
      id: "add-expense-allocation",
      sectionId: "allocation",
      eyebrow: "QUICK GUIDE · 3 OF 3",
      title: "Review Shares & Receipt",
      description:
        "Adjust individual shares or attach a receipt before saving.",
    },
  ],
  "create-group": [
    {
      id: "create-group-basics",
      sectionId: "basics",
      eyebrow: "QUICK GUIDE · 1 OF 3",
      title: "Name & Category",
      description:
        "Give your group a clear name and pick Home, Trip, Dining, Utilities, or Other.",
    },
    {
      id: "create-group-rules",
      sectionId: "rules",
      eyebrow: "QUICK GUIDE · 2 OF 3",
      title: "Default Split & Currency",
      description:
        "Choose the group's base currency and default split rule for new expenses.",
    },
    {
      id: "create-group-members",
      sectionId: "members",
      eyebrow: "QUICK GUIDE · 3 OF 3",
      title: "Invite Members",
      description:
        "Add teammates by email now, or share an invite link later from Split Rules.",
    },
  ],
} as const;

export function getRouteTourScope(
  pathname: string,
):
  | "dashboard"
  | "expenses"
  | "split-groups"
  | "split-rules"
  | "reports"
  | "report-viewer"
  | "settings"
  | null {
  const clean = pathname.split("?")[0]?.replace(/\/+$/, "") || "/";
  if (
    clean === "/" ||
    clean === "/dashboard" ||
    clean.startsWith("/dashboard/")
  ) {
    return "dashboard";
  }
  if (clean === "/expenses" || clean.startsWith("/expenses/")) {
    return "expenses";
  }
  if (clean === "/split-groups" || clean.startsWith("/split-groups/")) {
    return "split-groups";
  }
  if (clean === "/reports") {
    return "reports";
  }
  if (clean.startsWith("/reports/")) {
    return "report-viewer";
  }
  if (clean === "/settings" || clean.startsWith("/settings/")) {
    return "settings";
  }
  return null;
}
