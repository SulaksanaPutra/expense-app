import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";

export type InspectTargetKind =
  | "menu"
  | "filter"
  | "form"
  | "card"
  | "table"
  | "button"
  | "tab"
  | "section"
  | "badge"
  | "list";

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

export interface InspectedExplanation {
  title: string;
  body: string;
}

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

const INLINED_STYLE_PROPS = [
  "backgroundColor", "color", "fontFamily", "fontSize", "fontWeight",
  "border", "borderRadius", "padding", "display", "alignItems",
  "justifyContent", "gap",
] as const;

const MAX_CAPTURE_WIDTH = 320;
const MAX_CAPTURE_HEIGHT = 140;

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

function findKpiValue(
  snapshot: HelperPageSnapshotRequest,
  keywords: readonly string[],
): string | null {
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
    explain: (snapshot) =>
      `This menu link opens the Dashboard overview for ${getGroupName(snapshot)} in ${formatCycleLabel(snapshot.cycleSlug)}. Use it to check headline balances and recent spending trends.`,
  },
  {
    id: "sidebar-nav-expenses",
    selector: "#sidebar-nav-expenses-link",
    label: "Expenses Navigation",
    kind: "menu",
    explain: (snapshot) =>
      `This menu link opens the full Expenses ledger for ${getGroupName(snapshot)} in ${formatCycleLabel(snapshot.cycleSlug)}. Use it to search, filter, review, and export shared bills.`,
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
    explain: (snapshot) =>
      `This menu link opens Reports so you can generate spending summaries for ${getGroupName(snapshot)}. Use it to preview templates and export formatted statements.`,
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
    explain: (snapshot) =>
      `This filter switches the monthly period you are viewing, currently set to ${formatCycleLabel(snapshot.cycleSlug)}. All cards, lists, and totals update to match the selected month.`,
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
    explain: (snapshot) => {
      const cycleLabel = formatCycleLabel(snapshot.cycleSlug);
      return joinSentences(
        `This button opens the form to log a new shared expense in ${getGroupName(snapshot)} for ${cycleLabel}.`,
        lockSentence(snapshot, cycleLabel),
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
    explain: (snapshot) => {
      const val = findKpiValue(snapshot, ["net", "settlement balance"]);
      const current = val ? ` It currently shows ${val}.` : "";
      return `This card shows whether ${getGroupName(snapshot)} owes you money or you owe others for ${formatCycleLabel(snapshot.cycleSlug)}.${current}`;
    },
  },
  {
    id: "kpi-total-spent",
    selector: '[data-testid="kpi-total-spent"]',
    label: "Total Spent",
    kind: "card",
    explain: (snapshot) => {
      const val = findKpiValue(snapshot, ["total spent", "total spend"]);
      const current = val ? ` It currently totals ${val}.` : "";
      return `This card tracks the combined shared spending logged in ${getGroupName(snapshot)} during ${formatCycleLabel(snapshot.cycleSlug)}.${current}`;
    },
  },
  {
    id: "kpi-you-owe",
    selector: '[data-testid="kpi-you-owe"]',
    label: "You Owe",
    kind: "card",
    explain: (snapshot) => {
      const val = findKpiValue(snapshot, ["you owe"]);
      const current = val ? ` It currently shows ${val}.` : "";
      return `This card summarizes the total amount you still need to repay to other members in ${getGroupName(snapshot)} for ${formatCycleLabel(snapshot.cycleSlug)}.${current}`;
    },
  },
  {
    id: "kpi-mom-delta",
    selector: '[data-testid="kpi-mom-delta"]',
    label: "Month-over-Month Change",
    kind: "card",
    explain: (snapshot) => {
      const val = findKpiValue(snapshot, ["mom", "month-over-month", "delta", "change"]);
      const current = val ? ` It currently reflects ${val}.` : "";
      return `This card compares ${formatCycleLabel(snapshot.cycleSlug)} spending against the previous month for ${getGroupName(snapshot)}.${current}`;
    },
  },
  {
    id: "dashboard-kpis",
    selector: '[data-tour="dashboard-kpis"]',
    label: "Dashboard Summary Cards",
    kind: "section",
    explain: (snapshot) =>
      `This section brings together your headline spending and balance figures for ${getGroupName(snapshot)} in ${formatCycleLabel(snapshot.cycleSlug)}. Click any individual card for a focused explanation.`,
  },
  {
    id: "category-breakdown",
    selector: '[data-tour="category-breakdown"]',
    label: "Category Breakdown",
    kind: "card",
    explain: (snapshot) =>
      `This card breaks down ${getGroupName(snapshot)} spending by category for ${formatCycleLabel(snapshot.cycleSlug)}. Use it to spot which areas drive most of your shared costs.`,
  },
  {
    id: "peer-balances",
    selector: '[data-tour="peer-balances"]',
    label: "Peer Balances",
    kind: "list",
    explain: (snapshot) =>
      `This list shows how much each person owes you or is owed by you in ${getGroupName(snapshot)} for ${formatCycleLabel(snapshot.cycleSlug)}. Confirming a settlement updates these balances.`,
  },

  // Expenses
  {
    id: "expenses-kpis",
    selector: '[data-tour="expenses-kpis"]',
    label: "Expenses Summary Cards",
    kind: "section",
    explain: (snapshot) =>
      `This section highlights key totals for the expenses currently shown in ${getGroupName(snapshot)} during ${formatCycleLabel(snapshot.cycleSlug)}. Figures update as you adjust filters.`,
  },
  {
    id: "expenses-filters",
    selector: '[data-tour="expenses-filters"]',
    label: "Expenses Filters",
    kind: "filter",
    explain: (snapshot) =>
      `This filter bar narrows the expenses list for ${getGroupName(snapshot)} by search terms, category, payer, or status. Active filters affect the visible rows and totals on this page.`,
  },
  {
    id: "expenses-table",
    selector: '[data-tour="expenses-table"]',
    label: "Expenses Table",
    kind: "table",
    explain: (snapshot) => {
      const cycleLabel = formatCycleLabel(snapshot.cycleSlug);
      return joinSentences(
        `This table lists every shared expense recorded for ${getGroupName(snapshot)} in ${cycleLabel}, including who paid and how it was split.`,
        lockSentence(snapshot, cycleLabel),
      );
    },
  },
  {
    id: "expenses-close-lock-cycle-btn",
    selector: "#expenses-close-lock-cycle-btn",
    label: "Close & Lock Cycle",
    kind: "button",
    explain: (snapshot) => {
      const cycleLabel = formatCycleLabel(snapshot.cycleSlug);
      return snapshot.isCycleLocked
        ? `This button shows the cycle lock status for ${cycleLabel} in ${getGroupName(snapshot)}. Because this cycle is already locked, direct edits are disabled.`
        : `This button closes and locks ${cycleLabel} for ${getGroupName(snapshot)} once all bills are reviewed. After locking, corrections are recorded as adjustments.`;
    },
  },
  {
    id: "expenses-export-csv-btn",
    selector: "#expenses-export-csv-btn",
    label: "Export Expenses CSV",
    kind: "button",
    explain: (snapshot) =>
      `This button downloads the visible ${getGroupName(snapshot)} expenses for ${formatCycleLabel(snapshot.cycleSlug)} as a CSV file. Use it for spreadsheets or external archiving.`,
  },

  // Split Groups (specific children before parent tabs/spotlight wrappers)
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
    explain: (snapshot) =>
      `This card visualizes how shared costs are divided across members of ${getGroupName(snapshot)} in ${formatCycleLabel(snapshot.cycleSlug)}. It helps you verify each person's share quickly.`,
  },
  {
    id: "split-groups-spotlight",
    selector: '[data-tour="split-groups-spotlight"]',
    label: "Active Group Spotlight",
    kind: "section",
    explain: (snapshot) =>
      `This section highlights key activity, balances, and split details for ${getGroupName(snapshot)} during ${formatCycleLabel(snapshot.cycleSlug)}.`,
  },
  {
    id: "split-rules-method",
    selector: '[data-tour="split-rules-method"]',
    label: "Default Split Method",
    kind: "form",
    explain: (snapshot) =>
      `This form sets the default way new expenses are divided in ${getGroupName(snapshot)}, such as equal or custom shares. You can still override it on individual bills.`,
  },
  {
    id: "split-rules-cycle",
    selector: '[data-tour="split-rules-cycle"]',
    label: "Billing Cycle Rule",
    kind: "form",
    explain: (snapshot) =>
      `This form configures when each monthly billing cycle starts and closes for ${getGroupName(snapshot)}. Changing it affects how future periods are grouped.`,
  },
  {
    id: "split-rules-invite",
    selector: '[data-tour="split-rules-invite"]',
    label: "Invite Members",
    kind: "form",
    explain: (snapshot) =>
      `This form lets you invite others to join ${getGroupName(snapshot)} so they can view shared expenses and settle balances together.`,
  },
  {
    id: "split-groups-rules-tab",
    selector: '[data-tour="split-groups-rules-tab"]',
    label: "Group Rules Tab",
    kind: "tab",
    explain: (snapshot) =>
      `This section groups the default split method, billing cycle rules, and member invitations for ${getGroupName(snapshot)}. Review changes here before saving.`,
  },

  // Reports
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
    explain: (snapshot) =>
      `This section provides quick actions for creating and managing reports for ${getGroupName(snapshot)} in ${formatCycleLabel(snapshot.cycleSlug)}.`,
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
    id: "reports-templates-grid",
    selector: '[data-tour="reports-templates-grid"]',
    label: "Report Templates",
    kind: "list",
    explain: (snapshot) =>
      `This list shows ready-to-use report templates you can open for ${getGroupName(snapshot)} during ${formatCycleLabel(snapshot.cycleSlug)}. Pick one to inspect totals or export it.`,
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
    explain: (snapshot) =>
      `This filter bar adjusts which ${getGroupName(snapshot)} records appear inside the open report without changing your original ledger.`,
  },
  {
    id: "report-viewer-table",
    selector: '[data-tour="report-viewer-table"]',
    label: "Report Viewer Table",
    kind: "table",
    explain: (snapshot) =>
      `This table displays the itemized figures included in your report for ${getGroupName(snapshot)} during ${formatCycleLabel(snapshot.cycleSlug)}.`,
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

function inlineVisualStyles(source: HTMLElement, target: HTMLElement): void {
  if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") return;
  const computed = window.getComputedStyle(source);
  for (const prop of INLINED_STYLE_PROPS) {
    const val = computed[prop];
    if (val) target.style[prop] = val;
  }
}

export async function captureElementPreview(el: HTMLElement): Promise<string | null> {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof XMLSerializer === "undefined" ||
    typeof Image === "undefined"
  ) {
    return null;
  }
  try {
    const rect = el.getBoundingClientRect();
    const rawW = rect.width || el.offsetWidth || 0;
    const rawH = rect.height || el.offsetHeight || 0;
    if (rawW <= 0 || rawH <= 0) return null;

    const width = Math.max(24, Math.min(MAX_CAPTURE_WIDTH, Math.round(rawW)));
    const height = Math.max(16, Math.min(MAX_CAPTURE_HEIGHT, Math.round(rawH)));
    const clone = el.cloneNode(true) as HTMLElement;
    clone.removeAttribute("id");
    inlineVisualStyles(el, clone);
    clone.style.margin = "0";
    clone.style.boxSizing = "border-box";
    clone.style.width = `${width}px`;
    clone.style.height = `${height}px`;
    clone.style.overflow = "hidden";

    const srcChildren = Array.from(el.children);
    const cloneChildren = Array.from(clone.children);
    for (let i = 0; i < Math.min(srcChildren.length, cloneChildren.length); i++) {
      const srcChild = srcChildren[i];
      const dstChild = cloneChildren[i];
      if (srcChild instanceof HTMLElement && dstChild instanceof HTMLElement) {
        dstChild.removeAttribute("id");
        inlineVisualStyles(srcChild, dstChild);
      }
    }

    const serialized = new XMLSerializer().serializeToString(clone);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${serialized}</div></foreignObject></svg>`;
    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

    const canvas = document.createElement("canvas");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.scale(dpr, dpr);

    return await new Promise<string | null>((resolve) => {
      const img = new Image();
      const timeout = window.setTimeout(() => resolve(null), 400);
      img.onload = () => {
        window.clearTimeout(timeout);
        try {
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/png"));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timeout);
        resolve(null);
      };
      img.src = svgDataUrl;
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
    return {
      title: entry.label,
      body: entry.explain(snapshot, fallbackEl),
    };
  }

  const groupName = getGroupName(snapshot);
  const cycleLabel = formatCycleLabel(snapshot.cycleSlug);
  const kindWord = info.kind || "section";
  return {
    title,
    body: `This ${kindWord} shows ${title} for ${groupName} in ${cycleLabel}.`,
  };
}
