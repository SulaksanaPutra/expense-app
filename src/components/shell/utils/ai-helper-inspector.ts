import { toPng } from "html-to-image";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";

export type InspectTargetKind =
  | "menu" | "filter" | "form" | "card" | "table" | "row" | "button" | "tab" | "section" | "badge" | "list";

export interface InspectedTargetInfo {
  targetEl: HTMLElement;
  registryId?: string;
  label: string;
  kind: InspectTargetKind;
  testId?: string;
  textSnippet?: string;
  sectionTitle?: string;
  previewImageDataUrl?: string | null;
}

export interface InspectedExplanation { title: string; body: string; }

export interface InspectTargetEntry {
  id: string;
  selector: string;
  label: string;
  kind: InspectTargetKind;
  explain: (snapshot: HelperPageSnapshotRequest, el: HTMLElement) => string;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

export function formatCycleLabel(cycleSlug: string | null | undefined): string {
  if (!cycleSlug) return "the current billing cycle";
  const match = /^(\d{4})-(\d{2})$/.exec(cycleSlug.trim());
  if (!match) return cycleSlug;
  const monthName = MONTH_NAMES[Number(match[2]) - 1];
  return monthName ? `${monthName} ${match[1]}` : cycleSlug;
}

function getGroupName(snapshot: HelperPageSnapshotRequest): string {
  return snapshot.activeGroupName?.trim() || "your selected group";
}

function findKpiValue(snapshot: HelperPageSnapshotRequest, keywords: readonly string[]): string | null {
  const match = snapshot.visibleKpis.find((kpi) => {
    const label = kpi.label.toLowerCase();
    return keywords.some((kw) => label.includes(kw));
  });
  return match?.value ?? null;
}

function lockSentence(snapshot: HelperPageSnapshotRequest, cycleLabel: string): string {
  return snapshot.isCycleLocked
    ? `Because ${cycleLabel} is locked, changes require an adjustment instead of direct edits.`
    : "";
}

function joinSentences(first: string, second?: string): string {
  return second && second.trim() ? `${first} ${second.trim()}` : first;
}

/**
 * Explicit hardcoded registry of inspectable UI targets across LedgerSplit.
 * More specific child selectors are intentionally ordered BEFORE parent wrappers.
 */
export const INSPECT_TARGET_REGISTRY: readonly InspectTargetEntry[] = [
  // Shell / Navigation (specific links before desktop-sidebar wrapper)
  {
    id: "sidebar-nav-dashboard",
    selector: "#sidebar-nav-dashboard-link",
    label: "Dashboard Navigation",
    kind: "menu",
    explain: (s) =>
      `This menu link opens the Dashboard overview for ${getGroupName(s)} in ${formatCycleLabel(s.cycleSlug)}. Use it to check headline balances and recent spending trends.`,
  },
  {
    id: "sidebar-nav-expenses",
    selector: "#sidebar-nav-expenses-link",
    label: "Expenses Navigation",
    kind: "menu",
    explain: (s) =>
      `This menu link opens the full Expenses ledger for ${getGroupName(s)} in ${formatCycleLabel(s.cycleSlug)}. Use it to search, filter, review, and export shared bills.`,
  },
  {
    id: "sidebar-nav-split-groups",
    selector: "#sidebar-nav-split-groups-link",
    label: "Split Groups Navigation",
    kind: "menu",
    explain: () =>
      "This menu link opens Split Groups where you manage shared households, trips, or teams. Use it to create groups, invite members, and configure split rules.",
  },
  {
    id: "sidebar-nav-reports",
    selector: "#sidebar-nav-reports-link",
    label: "Reports Navigation",
    kind: "menu",
    explain: (s) =>
      `This menu link opens Reports so you can generate spending summaries for ${getGroupName(s)}. Use it to preview templates and export formatted statements.`,
  },
  {
    id: "sidebar-nav-settings",
    selector: "#sidebar-nav-settings-link",
    label: "Settings Navigation",
    kind: "menu",
    explain: () =>
      "This menu link opens Settings where you manage display preferences, payment handles, and notifications. Use it to keep your account details up to date.",
  },
  {
    id: "desktop-sidebar",
    selector: '[data-testid="desktop-sidebar"]',
    label: "Sidebar Navigation",
    kind: "menu",
    explain: () =>
      "This menu lets you move between Dashboard, Expenses, Split Groups, Reports, and Settings. Your active group and billing cycle stay selected as you switch pages.",
  },
  {
    id: "billing-cycle-picker",
    selector: '[data-tour="billing-cycle-picker"]',
    label: "Billing Cycle Picker",
    kind: "filter",
    explain: (s) =>
      `This filter switches the monthly period you are viewing, currently set to ${formatCycleLabel(s.cycleSlug)}. All cards, lists, and totals update to match the selected month.`,
  },
  {
    id: "quick-search",
    selector: '[data-tour="quick-search"]',
    label: "Quick Search",
    kind: "filter",
    explain: () =>
      "This filter helps you jump straight to an expense, group, or page by typing a keyword. Use it whenever you want to find a record quickly without scrolling.",
  },
  {
    id: "add-expense-btn",
    selector: '[data-tour="add-expense-btn"]',
    label: "Add Expense Button",
    kind: "button",
    explain: (s) => {
      const cycleLabel = formatCycleLabel(s.cycleSlug);
      return joinSentences(
        `This button opens the form to log a new shared expense in ${getGroupName(s)} for ${cycleLabel}.`,
        lockSentence(s, cycleLabel),
      );
    },
  },
  {
    id: "topbar-guide-replay",
    selector: '[data-testid="topbar-guide-replay"]',
    label: "Replay Page Guide",
    kind: "button",
    explain: () =>
      "This button replays the step-by-step walkthrough for the current page. Use it anytime you want a quick refresher on how sections fit together.",
  },

  // Dashboard (individual KPI cards before dashboard-kpis wrapper)
  {
    id: "kpi-net-settlement-balance",
    selector: '[data-testid="kpi-net-settlement-balance"]',
    label: "Net Settlement Balance",
    kind: "card",
    explain: (s) => {
      const val = findKpiValue(s, ["net", "settlement balance"]);
      return `This card shows whether ${getGroupName(s)} owes you money or you owe others for ${formatCycleLabel(s.cycleSlug)}.${val ? ` It currently shows ${val}.` : ""}`;
    },
  },
  {
    id: "kpi-total-spent",
    selector: '[data-testid="kpi-total-spent"]',
    label: "Total Spent",
    kind: "card",
    explain: (s) => {
      const val = findKpiValue(s, ["total spent", "total spend"]);
      return `This card tracks the combined shared spending logged in ${getGroupName(s)} during ${formatCycleLabel(s.cycleSlug)}.${val ? ` It currently totals ${val}.` : ""}`;
    },
  },
  {
    id: "kpi-you-owe",
    selector: '[data-testid="kpi-you-owe"]',
    label: "You Owe",
    kind: "card",
    explain: (s) => {
      const val = findKpiValue(s, ["you owe"]);
      return `This card summarizes the total amount you still need to repay to other members in ${getGroupName(s)} for ${formatCycleLabel(s.cycleSlug)}.${val ? ` It currently shows ${val}.` : ""}`;
    },
  },
  {
    id: "kpi-mom-delta",
    selector: '[data-testid="kpi-mom-delta"]',
    label: "Month-over-Month Change",
    kind: "card",
    explain: (s) => {
      const val = findKpiValue(s, ["mom", "month-over-month", "delta", "change"]);
      return `This card compares ${formatCycleLabel(s.cycleSlug)} spending against the previous month for ${getGroupName(s)}.${val ? ` It currently reflects ${val}.` : ""}`;
    },
  },
  {
    id: "dashboard-kpis",
    selector: '[data-tour="dashboard-kpis"]',
    label: "Dashboard Summary Cards",
    kind: "section",
    explain: (s) =>
      `This section brings together your headline spending and balance figures for ${getGroupName(s)} in ${formatCycleLabel(s.cycleSlug)}. Click any individual card for a focused explanation.`,
  },
  {
    id: "category-breakdown",
    selector: '[data-tour="category-breakdown"]',
    label: "Category Breakdown",
    kind: "card",
    explain: (s) =>
      `This card breaks down ${getGroupName(s)} spending by category for ${formatCycleLabel(s.cycleSlug)}. Use it to spot which areas drive most of your shared costs.`,
  },
  {
    id: "peer-balances",
    selector: '[data-tour="peer-balances"]',
    label: "Peer Balances",
    kind: "list",
    explain: (s) =>
      `This list shows how much each person owes you or is owed by you in ${getGroupName(s)} for ${formatCycleLabel(s.cycleSlug)}. Confirming a settlement updates these balances.`,
  },

  // Expenses (individual cards and rows before parent containers)
  {
    id: "expenses-kpi-card",
    selector: '[data-tour="expenses-kpis"] > *',
    label: "Expense Summary Card",
    kind: "card",
    explain: (s) =>
      `This card summarizes a key spending metric for ${getGroupName(s)} in ${formatCycleLabel(s.cycleSlug)}.`,
  },
  {
    id: "expenses-kpis",
    selector: '[data-tour="expenses-kpis"]',
    label: "Expenses Summary Cards",
    kind: "section",
    explain: (s) =>
      `This section highlights key totals for the expenses currently shown in ${getGroupName(s)} during ${formatCycleLabel(s.cycleSlug)}. Figures update as you adjust filters.`,
  },
  {
    id: "expenses-filters",
    selector: '[data-tour="expenses-filters"]',
    label: "Expenses Filters",
    kind: "filter",
    explain: (s) =>
      `This filter bar narrows the expenses list for ${getGroupName(s)} by search terms, category, payer, or status. Active filters affect the visible rows and totals on this page.`,
  },
  {
    id: "expense-row",
    selector: '[data-tour="expenses-table"] tbody tr',
    label: "Expense Row",
    kind: "row",
    explain: (s) => {
      const cycleLabel = formatCycleLabel(s.cycleSlug);
      const base = `This row shows a logged expense in ${getGroupName(s)} with who paid, the category, and the total.`;
      return s.isCycleLocked
        ? joinSentences(base, lockSentence(s, cycleLabel))
        : `${base} You can edit it or add an adjustment while ${cycleLabel} is open.`;
    },
  },
  {
    id: "expenses-table",
    selector: '[data-tour="expenses-table"]',
    label: "Expenses Table",
    kind: "table",
    explain: (s) => {
      const cycleLabel = formatCycleLabel(s.cycleSlug);
      return joinSentences(
        `This table lists every shared expense recorded for ${getGroupName(s)} in ${cycleLabel}, including who paid and how it was split.`,
        lockSentence(s, cycleLabel),
      );
    },
  },
  {
    id: "expenses-close-lock-cycle-btn",
    selector: "#expenses-close-lock-cycle-btn",
    label: "Close & Lock Cycle",
    kind: "button",
    explain: (s) => {
      const cycleLabel = formatCycleLabel(s.cycleSlug);
      return s.isCycleLocked
        ? `This button shows the cycle lock status for ${cycleLabel} in ${getGroupName(s)}. Because this cycle is already locked, direct edits are disabled.`
        : `This button closes and locks ${cycleLabel} for ${getGroupName(s)} once all bills are reviewed. After locking, corrections are recorded as adjustments.`;
    },
  },
  {
    id: "expenses-export-csv-btn",
    selector: "#expenses-export-csv-btn",
    label: "Export Expenses CSV",
    kind: "button",
    explain: (s) =>
      `This button downloads the visible ${getGroupName(s)} expenses for ${formatCycleLabel(s.cycleSlug)} as a CSV file. Use it for spreadsheets or external archiving.`,
  },

  // Split Groups (specific cards/children before parent wrappers)
  {
    id: "split-groups-view-tabs",
    selector: "#split-groups-view-tabs",
    label: "Split Groups View Tabs",
    kind: "tab",
    explain: () =>
      "This tab bar switches between active and archived split groups. Use it to review ongoing shared spaces or inspect past closed groups.",
  },
  {
    id: "split-groups-create-btn",
    selector: "#split-groups-create-btn",
    label: "Create Split Group",
    kind: "button",
    explain: () =>
      "This button opens the form to start a new split group with its own name, currency, and members. Use it to separate shared costs by household, trip, or project.",
  },
  {
    id: "split-group-card",
    selector: '[data-tour="split-groups-grid"] > *',
    label: "Split Group Card",
    kind: "card",
    explain: () =>
      "This card shows a split group's split rule, members, cycle spend, and your net balance. Click it to view or manage that group.",
  },
  {
    id: "split-groups-grid",
    selector: '[data-tour="split-groups-grid"]',
    label: "Split Groups Grid",
    kind: "list",
    explain: () =>
      "This list displays your split groups so you can compare balances, members, and status at a glance. Select a group to inspect its details and rules.",
  },
  {
    id: "spotlight-partition",
    selector: '[data-testid="spotlight-partition"]',
    label: "Spotlight Split Partition",
    kind: "card",
    explain: (s) =>
      `This card visualizes how shared costs are divided across members of ${getGroupName(s)} in ${formatCycleLabel(s.cycleSlug)}. It helps you verify each person's share quickly.`,
  },
  {
    id: "split-groups-spotlight",
    selector: '[data-tour="split-groups-spotlight"]',
    label: "Active Group Spotlight",
    kind: "section",
    explain: (s) =>
      `This section highlights key activity, balances, and split details for ${getGroupName(s)} during ${formatCycleLabel(s.cycleSlug)}.`,
  },
  {
    id: "split-rules-method",
    selector: '[data-tour="split-rules-method"]',
    label: "Default Split Method",
    kind: "form",
    explain: (s) =>
      `This form sets the default way new expenses are divided in ${getGroupName(s)}, such as equal or custom shares. You can still override it on individual bills.`,
  },
  {
    id: "split-rules-cycle",
    selector: '[data-tour="split-rules-cycle"]',
    label: "Billing Cycle Rule",
    kind: "form",
    explain: (s) =>
      `This form configures when each monthly billing cycle starts and closes for ${getGroupName(s)}. Changing it affects how future periods are grouped.`,
  },
  {
    id: "split-rules-invite",
    selector: '[data-tour="split-rules-invite"]',
    label: "Invite Members",
    kind: "form",
    explain: (s) =>
      `This form lets you invite others to join ${getGroupName(s)} so they can view shared expenses and settle balances together.`,
  },
  {
    id: "split-groups-rules-tab",
    selector: '[data-tour="split-groups-rules-tab"]',
    label: "Group Rules Tab",
    kind: "tab",
    explain: (s) =>
      `This section groups the default split method, billing cycle rules, and member invitations for ${getGroupName(s)}. Review changes here before saving.`,
  },

  // Reports (individual cards and rows before parent containers)
  {
    id: "reports-quota-badge",
    selector: '[data-testid="reports-quota-badge"]',
    label: "Reports Quota Badge",
    kind: "badge",
    explain: () =>
      "This badge shows your remaining report generation allowance for the current period. Keep an eye on it before creating additional exports.",
  },
  {
    id: "reports-actions",
    selector: '[data-tour="reports-actions"]',
    label: "Reports Actions",
    kind: "section",
    explain: (s) =>
      `This section provides quick actions for creating and managing reports for ${getGroupName(s)} in ${formatCycleLabel(s.cycleSlug)}.`,
  },
  {
    id: "reports-toolbar",
    selector: '[data-tour="reports-toolbar"]',
    label: "Reports Toolbar",
    kind: "filter",
    explain: () =>
      "This filter bar lets you search, sort, and narrow your available report templates and saved statements.",
  },
  {
    id: "report-template-card",
    selector: '[data-tour="reports-templates-grid"] > *',
    label: "Report Card",
    kind: "card",
    explain: () =>
      "This card opens a saved report or template so you can inspect and export its breakdown.",
  },
  {
    id: "reports-templates-grid",
    selector: '[data-tour="reports-templates-grid"]',
    label: "Report Templates",
    kind: "list",
    explain: (s) =>
      `This list shows ready-to-use report templates you can open for ${getGroupName(s)} during ${formatCycleLabel(s.cycleSlug)}. Pick one to inspect totals or export it.`,
  },
  {
    id: "report-viewer-actions",
    selector: '[data-tour="report-viewer-actions"]',
    label: "Report Viewer Actions",
    kind: "section",
    explain: () =>
      "This section holds download, print, and navigation controls for the report you are currently viewing.",
  },
  {
    id: "report-viewer-filters",
    selector: '[data-tour="report-viewer-filters"]',
    label: "Report Viewer Filters",
    kind: "filter",
    explain: (s) =>
      `This filter bar adjusts which ${getGroupName(s)} records appear inside the open report without changing your original ledger.`,
  },
  {
    id: "report-row",
    selector: '[data-tour="report-viewer-table"] tbody tr',
    label: "Report Row",
    kind: "row",
    explain: (s) =>
      `This row shows an individual line item in the report for ${formatCycleLabel(s.cycleSlug)}.`,
  },
  {
    id: "report-viewer-table",
    selector: '[data-tour="report-viewer-table"]',
    label: "Report Viewer Table",
    kind: "table",
    explain: (s) =>
      `This table displays the itemized figures included in your report for ${getGroupName(s)} during ${formatCycleLabel(s.cycleSlug)}.`,
  },

  // Settings
  {
    id: "settings-currency-cap",
    selector: '[data-tour="settings-currency-cap"]',
    label: "Currency & Spending Cap",
    kind: "form",
    explain: () =>
      "This form sets your preferred display currency and optional monthly spending cap. Changes take effect after you save them.",
  },
  {
    id: "settings-handles",
    selector: '[data-tour="settings-handles"]',
    label: "Payment Handles",
    kind: "form",
    explain: () =>
      "This form stores your payout handles such as bank details or wallet IDs so group members know where to send settlements.",
  },
  {
    id: "settings-notifications",
    selector: '[data-tour="settings-notifications"]',
    label: "Notification Preferences",
    kind: "form",
    explain: () =>
      "This form controls which alerts and reminders you receive for new expenses, cycle locks, and settlement requests.",
  },
  {
    id: "settings-export-csv-button",
    selector: "#settings-export-csv-button",
    label: "Export Account CSV",
    kind: "button",
    explain: () =>
      "This button downloads a CSV copy of your records so you can open them in a spreadsheet or keep an offline backup.",
  },
  {
    id: "settings-export-json-button",
    selector: "#settings-export-json-button",
    label: "Export Account JSON",
    kind: "button",
    explain: () =>
      "This button downloads a structured JSON backup of your account data for archiving or portability.",
  },
  {
    id: "settings-save-changes-button",
    selector: "#settings-save-changes-button",
    label: "Save Changes",
    kind: "button",
    explain: () =>
      "This button saves any edits you have made in Settings. It stays inactive until you change a preference or detail.",
  },
  {
    id: "settings-discard-changes-button",
    selector: "#settings-discard-changes-button",
    label: "Discard Changes",
    kind: "button",
    explain: () =>
      "This button reverts any unsaved edits on the Settings page back to your last saved values.",
  },
];

const REGISTRY_BY_ID = new Map<string, InspectTargetEntry>(
  INSPECT_TARGET_REGISTRY.map((entry) => [entry.id, entry]),
);

export async function captureElementPreview(el: HTMLElement): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const computed =
      typeof window.getComputedStyle === "function" ? window.getComputedStyle(el) : null;
    const rawBg = computed?.backgroundColor?.trim() || "";
    const backgroundColor =
      !rawBg || rawBg === "transparent" || rawBg === "rgba(0, 0, 0, 0)" ? "#ffffff" : rawBg;
    return await toPng(el, {
      pixelRatio: 2,
      cacheBust: true,
      backgroundColor,
      skipFonts: false,
    });
  } catch {
    return null;
  }
}

function cleanSnippet(el: HTMLElement): string | undefined {
  const text = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
  return text ? text.slice(0, 140) : undefined;
}

function isIgnoredElement(el: Element): boolean {
  return Boolean(
    el.closest("[data-ai-helper-root]") ||
      el.closest("[data-ai-inspect-overlay]") ||
      el.tagName === "HTML" ||
      el.tagName === "BODY",
  );
}

function inferKindFromElement(el: HTMLElement): InspectTargetKind {
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute("role")?.toLowerCase() ?? "";
  if (role === "tab") return "tab";
  if (tag === "nav") return "menu";
  if (tag === "table") return "table";
  if (tag === "tr") return "row";
  if (tag === "ul" || tag === "ol") return "list";
  if (tag === "button" || role === "button") return "button";
  if (tag === "select" || tag === "input" || role === "combobox") return "filter";
  if (tag === "form") return "form";
  if (tag === "article") return "card";
  return "section";
}

export function resolveInspectTarget(el: Element | null): InspectedTargetInfo | null {
  if (!el || isIgnoredElement(el)) return null;
  const optInEl = el.closest("[data-helper-explain]");
  if (optInEl instanceof HTMLElement && !isIgnoredElement(optInEl)) {
    const label = optInEl.getAttribute("data-helper-explain")?.trim() || "Page Section";
    return {
      targetEl: optInEl,
      label,
      kind: inferKindFromElement(optInEl),
      testId: optInEl.getAttribute("data-testid") ?? undefined,
      textSnippet: cleanSnippet(optInEl),
    };
  }
  for (const entry of INSPECT_TARGET_REGISTRY) {
    const match = el.closest(entry.selector);
    if (match instanceof HTMLElement && !isIgnoredElement(match)) {
      return {
        targetEl: match,
        registryId: entry.id,
        label: entry.label,
        kind: entry.kind,
        testId: match.getAttribute("data-testid") ?? undefined,
        textSnippet: cleanSnippet(match),
      };
    }
  }
  return null;
}

export function explainInspectedElement(
  info: Pick<InspectedTargetInfo, "label" | "kind" | "registryId" | "testId" | "textSnippet"> & {
    targetEl?: HTMLElement;
  },
  snapshot: HelperPageSnapshotRequest,
): InspectedExplanation {
  const title = info.label.trim() || "Page Section";
  const entry = info.registryId ? REGISTRY_BY_ID.get(info.registryId) : undefined;
  if (entry) {
    const fallbackEl =
      info.targetEl ?? (typeof document !== "undefined" ? document.body : ({} as HTMLElement));
    return { title: entry.label, body: entry.explain(snapshot, fallbackEl) };
  }
  const kindWord = info.kind || "section";
  return {
    title,
    body: `This ${kindWord} shows ${title} for ${getGroupName(snapshot)} in ${formatCycleLabel(snapshot.cycleSlug)}.`,
  };
}
