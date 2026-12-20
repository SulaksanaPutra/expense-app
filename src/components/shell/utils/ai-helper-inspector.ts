import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";

export interface InspectedTargetInfo {
  targetEl: HTMLElement;
  label: string;
  kind: "metric" | "row" | "tab" | "filter" | "button" | "form" | "section" | "card";
  testId?: string;
  textSnippet?: string;
}

export interface InspectedExplanation {
  title: string;
  body: string;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const TESTID_LABEL_MAP: Readonly<Record<string, { label: string; kind: InspectedTargetInfo["kind"] }>> = {
  "kpi-net-balance": { label: "Your Net Balance", kind: "metric" },
  "net-balance-card": { label: "Your Net Balance", kind: "metric" },
  "kpi-total-spend": { label: "Total Group Spend", kind: "metric" },
  "kpi-total-spent": { label: "Total Group Spend", kind: "metric" },
  "kpi-you-owe": { label: "What You Owe", kind: "metric" },
  "kpi-owed-to-you": { label: "Owed to You", kind: "metric" },
  "kpi-pending-settlements": { label: "Pending Settlements", kind: "metric" },
  "expenses-table": { label: "Shared Expenses List", kind: "section" },
  "expense-row": { label: "Shared Expense", kind: "row" },
  "settlement-row": { label: "Settlement Record", kind: "row" },
  "settlement-list": { label: "Settlements List", kind: "section" },
  "group-card": { label: "Split Group", kind: "card" },
  "groups-list": { label: "Split Groups List", kind: "section" },
  "cycle-selector": { label: "Billing Cycle Filter", kind: "filter" },
  "group-selector": { label: "Active Group Filter", kind: "filter" },
  "members-tab": { label: "Members & Balances", kind: "tab" },
  "settings-tab": { label: "Group Settings", kind: "tab" },
  "payout-handles": { label: "Settlement Handles", kind: "section" },
  "notification-settings": { label: "Notification Preferences", kind: "form" },
};

export function formatCycleLabel(cycleSlug: string | null | undefined): string {
  if (!cycleSlug) return "the current billing cycle";
  const match = /^(\d{4})-(\d{2})$/.exec(cycleSlug.trim());
  if (!match) return cycleSlug;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const monthName = MONTH_NAMES[monthIdx];
  if (!monthName) return cycleSlug;
  return `${monthName} ${year}`;
}

function humanizeToken(raw: string): string {
  const cleaned = raw
    .replace(/[-_]+/g, " ")
    .replace(/\b(kpi|btn|card|row|tab|section|container|wrapper|panel|list|table|id)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned
    .split(" ")
    .slice(0, 5)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function extractHeadingLabel(el: HTMLElement): string {
  const heading = el.querySelector("h1, h2, h3, h4, [data-card-title], th");
  const text = heading?.textContent?.replace(/\s+/g, " ").trim() ?? "";
  if (text.length >= 2 && text.length <= 60) return text;
  return "";
}

function cleanSnippet(el: HTMLElement): string | undefined {
  const text = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
  if (!text) return undefined;
  return text.slice(0, 140);
}

function inferKindFromElement(el: HTMLElement): InspectedTargetInfo["kind"] {
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute("role")?.toLowerCase() ?? "";
  if (role === "tab") return "tab";
  if (tag === "tr") return "row";
  if (tag === "button" || role === "button") return "button";
  if (tag === "select" || tag === "input" || role === "combobox") return "filter";
  if (tag === "form") return "form";
  if (tag === "article") return "card";
  if (tag === "section") return "section";
  return "card";
}

function resolveLabelForElement(
  el: HTMLElement,
  testId: string | undefined,
): { label: string; kind: InspectedTargetInfo["kind"] } {
  const explicit = el.getAttribute("data-helper-explain")?.trim();
  if (explicit) {
    return { label: explicit, kind: inferKindFromElement(el) };
  }

  if (testId) {
    const exact = TESTID_LABEL_MAP[testId];
    if (exact) return exact;
    const prefixEntry = Object.entries(TESTID_LABEL_MAP).find(([key]) => testId.startsWith(key));
    if (prefixEntry) return prefixEntry[1];
  }

  const ariaLabel = el.getAttribute("aria-label")?.trim();
  if (ariaLabel && ariaLabel.length >= 2 && ariaLabel.length <= 60) {
    return { label: ariaLabel, kind: inferKindFromElement(el) };
  }

  const heading = extractHeadingLabel(el);
  if (heading) {
    return { label: heading, kind: inferKindFromElement(el) };
  }

  if (el.tagName.toLowerCase() === "button" || el.getAttribute("role") === "tab") {
    const text = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
    if (text.length >= 2 && text.length <= 48) {
      return { label: text, kind: inferKindFromElement(el) };
    }
  }

  if (el.tagName.toLowerCase() === "tr") {
    return { label: "Table Row", kind: "row" };
  }

  if (testId) {
    const humanized = humanizeToken(testId);
    if (humanized) {
      return { label: humanized, kind: inferKindFromElement(el) };
    }
  }

  return { label: "Page Section", kind: inferKindFromElement(el) };
}

function isIgnoredElement(el: Element): boolean {
  return Boolean(
    el.closest("[data-ai-helper-root]") ||
      el.closest("[data-ai-inspect-overlay]") ||
      el.tagName === "HTML" ||
      el.tagName === "BODY",
  );
}

export function resolveInspectTarget(el: Element | null): InspectedTargetInfo | null {
  if (!el || isIgnoredElement(el)) return null;

  let current: Element | null = el;
  while (current && current !== document.body && current !== document.documentElement) {
    if (!(current instanceof HTMLElement)) {
      current = current.parentElement;
      continue;
    }
    if (current.hasAttribute("data-ai-helper-root") || current.hasAttribute("data-ai-inspect-overlay")) {
      return null;
    }

    const testId = current.getAttribute("data-testid") ?? undefined;
    const tag = current.tagName.toLowerCase();
    const role = current.getAttribute("role")?.toLowerCase() ?? "";
    const isSemanticMatch =
      current.hasAttribute("data-helper-explain") ||
      Boolean(testId) ||
      tag === "tr" ||
      tag === "button" ||
      role === "tab" ||
      tag === "section" ||
      tag === "article" ||
      tag === "form";

    if (isSemanticMatch) {
      const rect = current.getBoundingClientRect();
      const hasUsableSize = rect.width >= 20 && rect.height >= 16;
      if (hasUsableSize || current.hasAttribute("data-helper-explain")) {
        const { label, kind } = resolveLabelForElement(current, testId);
        return {
          targetEl: current,
          label,
          kind,
          testId,
          textSnippet: cleanSnippet(current),
        };
      }
    }

    current = current.parentElement;
  }

  return null;
}

function findMatchingKpi(
  label: string,
  snapshot: HelperPageSnapshotRequest,
): { label: string; value: string } | null {
  const targetLower = label.toLowerCase();
  const direct = snapshot.visibleKpis.find((kpi) => {
    const kpiLower = kpi.label.toLowerCase();
    return targetLower.includes(kpiLower) || kpiLower.includes(targetLower);
  });
  return direct ?? null;
}

export function explainInspectedElement(
  info: { label: string; kind: string; testId?: string; textSnippet?: string },
  snapshot: HelperPageSnapshotRequest,
): InspectedExplanation {
  const groupName = snapshot.activeGroupName?.trim() || "your selected group";
  const cycleLabel = formatCycleLabel(snapshot.cycleSlug);
  const labelLower = info.label.toLowerCase();
  const testIdLower = (info.testId ?? "").toLowerCase();
  const matchedKpi = findMatchingKpi(info.label, snapshot);

  if (labelLower.includes("net balance") || testIdLower.includes("net-balance")) {
    const balanceClause = matchedKpi
      ? `Your current value is ${matchedKpi.value} until a settlement is confirmed.`
      : `Confirm a settlement to update this balance for ${cycleLabel}.`;
    return {
      title: "Your Net Balance",
      body: `Shows whether the group owes you or you owe them for ${cycleLabel}. ${balanceClause}`,
    };
  }

  if (labelLower.includes("total") && (labelLower.includes("spend") || labelLower.includes("expense"))) {
    const metricClause = matchedKpi ? ` It currently shows ${matchedKpi.value}.` : "";
    return {
      title: info.label,
      body: `Tracks the combined spending logged in ${groupName} for ${cycleLabel}.${metricClause}`,
    };
  }

  if (info.kind === "row" || labelLower.includes("expense row") || labelLower === "shared expense") {
    const lockSentence = snapshot.isCycleLocked
      ? "Since this cycle is locked, add an adjustment instead of editing it directly."
      : "Since this cycle is open, you can still edit it or add an adjustment.";
    return {
      title: "Shared Expense",
      body: `A logged expense in ${groupName} showing who paid, the total, and category. ${lockSentence}`,
    };
  }

  if (labelLower.includes("member") && info.kind === "tab") {
    return {
      title: info.label,
      body: `Shows everyone in ${groupName}, what they paid, and their current balance for ${cycleLabel}.`,
    };
  }

  if (info.kind === "tab") {
    return {
      title: info.label,
      body: `Switches to the ${info.label} view for ${groupName} in ${cycleLabel}.`,
    };
  }

  if (info.kind === "filter" || labelLower.includes("filter") || labelLower.includes("cycle") || labelLower.includes("selector")) {
    return {
      title: info.label,
      body: `Filters what you see on this page by ${labelLower.includes("cycle") ? "billing month" : "active selection"}. Your current view shows ${cycleLabel}.`,
    };
  }

  if (info.kind === "metric") {
    const metricClause = matchedKpi ? ` Current value is ${matchedKpi.value}.` : "";
    return {
      title: info.label,
      body: `Summarizes key activity in ${groupName} for ${cycleLabel}.${metricClause}`,
    };
  }

  if (info.kind === "button") {
    return {
      title: info.label,
      body: `Triggers the ${info.label} action on this page.`,
    };
  }

  if (info.kind === "form") {
    return {
      title: info.label,
      body: `Lets you update preferences and settings saved to your account.`,
    };
  }

  if (info.kind === "card" || info.kind === "section") {
    return {
      title: info.label,
      body: `Displays details and actions for ${info.label} in ${groupName}. Click a specific card, table, filter, or button to see what it does.`,
    };
  }

  return {
    title: info.label || "Page Overview",
    body: "Click a specific card, table, filter, or button to see what it does.",
  };
}
