// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import {
  GROUP_STATUS,
  HELPER_PAGE_ID,
  MEMBER_ROLE,
} from "@/types";
import {
  explainInspectedElement,
  formatCycleLabel,
  resolveInspectTarget,
} from "@/components/shell/utils/ai-helper-inspector";

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: HELPER_PAGE_ID.DASHBOARD,
    pathname: "/dashboard",
    activeGroupId: "11111111-1111-4111-8111-111111111111",
    activeGroupName: "Apt 4B Roommates",
    activeGroupStatus: GROUP_STATUS.ACTIVE,
    currentUserRole: MEMBER_ROLE.ADMIN,
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [
      { label: "Net Balance", value: "+$42.50" },
      { label: "Total Spend", value: "$310.00" },
    ],
    activeFilterSummary: "Status: Active",
    groups: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Apt 4B Roommates",
        status: "ACTIVE",
      },
    ],
    expenses: [],
    settlements: [],
    settlementHandles: [],
    ...overrides,
  };
}

function mockBox(el: HTMLElement, width = 120, height = 40): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      top: 10,
      left: 10,
      right: 10 + width,
      bottom: 10 + height,
      width,
      height,
      x: 10,
      y: 10,
      toJSON: () => ({}),
    }),
  });
}

function assertCleanCopy(text: string): void {
  expect(text).not.toContain("•");
  expect(text).not.toContain("·");
  expect(text).not.toContain("Loaded context");
  expect(text).not.toContain("Role ADMIN");
  expect(text).not.toContain("(ACTIVE)");
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  expect(sentences.length).toBeGreaterThanOrEqual(1);
  expect(sentences.length).toBeLessThanOrEqual(2);
}

describe("formatCycleLabel", () => {
  it("formats YYYY-MM cycle slugs into full month and year", () => {
    expect(formatCycleLabel("2026-12")).toBe("December 2026");
    expect(formatCycleLabel("2026-01")).toBe("January 2026");
    expect(formatCycleLabel(" 2025-07 ")).toBe("July 2025");
  });

  it("handles null, undefined, and malformed values gracefully", () => {
    expect(formatCycleLabel(null)).toBe("the current billing cycle");
    expect(formatCycleLabel(undefined)).toBe("the current billing cycle");
    expect(formatCycleLabel("2026-13")).toBe("2026-13");
    expect(formatCycleLabel("custom-cycle")).toBe("custom-cycle");
  });
});

describe("resolveInspectTarget", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("returns null for null, body, helper root, and inspect overlay descendants", () => {
    expect(resolveInspectTarget(null)).toBeNull();
    expect(resolveInspectTarget(document.body)).toBeNull();

    const helperRoot = document.createElement("div");
    helperRoot.setAttribute("data-ai-helper-root", "true");
    const helperChild = document.createElement("button");
    helperChild.textContent = "Ask Helper";
    helperRoot.appendChild(helperChild);
    document.body.appendChild(helperRoot);
    mockBox(helperChild);
    expect(resolveInspectTarget(helperChild)).toBeNull();

    const overlay = document.createElement("div");
    overlay.setAttribute("data-ai-inspect-overlay", "true");
    const overlayBtn = document.createElement("button");
    overlayBtn.textContent = "Cancel";
    overlay.appendChild(overlayBtn);
    document.body.appendChild(overlay);
    mockBox(overlayBtn);
    expect(resolveInspectTarget(overlayBtn)).toBeNull();
  });

  it("walks up DOM to semantic parent and extracts clean label from testId map", () => {
    const card = document.createElement("section");
    card.setAttribute("data-testid", "kpi-net-balance");
    mockBox(card, 200, 90);
    const span = document.createElement("span");
    span.textContent = "+$42.50";
    card.appendChild(span);
    document.body.appendChild(card);

    const resolved = resolveInspectTarget(span);
    expect(resolved).not.toBeNull();
    expect(resolved?.targetEl).toBe(card);
    expect(resolved?.label).toBe("Your Net Balance");
    expect(resolved?.kind).toBe("metric");
    expect(resolved?.testId).toBe("kpi-net-balance");
  });

  it("prefers explicit data-helper-explain label even when element size is small", () => {
    const el = document.createElement("div");
    el.setAttribute("data-helper-explain", "Monthly Summary Card");
    mockBox(el, 0, 0);
    document.body.appendChild(el);

    const resolved = resolveInspectTarget(el);
    expect(resolved).not.toBeNull();
    expect(resolved?.label).toBe("Monthly Summary Card");
  });

  it("extracts label from button text and tab role", () => {
    const tab = document.createElement("button");
    tab.setAttribute("role", "tab");
    tab.textContent = "Members & Balances";
    mockBox(tab, 150, 36);
    document.body.appendChild(tab);

    const resolved = resolveInspectTarget(tab);
    expect(resolved).not.toBeNull();
    expect(resolved?.kind).toBe("tab");
    expect(resolved?.label).toBe("Members & Balances");
  });
});

describe("explainInspectedElement", () => {
  it("explains KPI card with crisp 1-2 sentence copy and zero jargon/bullets", () => {
    const result = explainInspectedElement(
      { label: "Your Net Balance", kind: "metric", testId: "kpi-net-balance" },
      makeSnapshot(),
    );
    expect(result.title).toBe("Your Net Balance");
    expect(result.body).toContain("December 2026");
    expect(result.body).toContain("+$42.50");
    assertCleanCopy(result.body);
  });

  it("explains expense row for open and locked billing cycles", () => {
    const openResult = explainInspectedElement(
      { label: "Shared Expense", kind: "row", testId: "expense-row" },
      makeSnapshot({ pageId: HELPER_PAGE_ID.EXPENSES, pathname: "/expenses", isCycleLocked: false }),
    );
    expect(openResult.title).toBe("Shared Expense");
    expect(openResult.body.toLowerCase()).toContain("open");
    assertCleanCopy(openResult.body);

    const lockedResult = explainInspectedElement(
      { label: "Shared Expense", kind: "row", testId: "expense-row" },
      makeSnapshot({ pageId: HELPER_PAGE_ID.EXPENSES, pathname: "/expenses", isCycleLocked: true }),
    );
    expect(lockedResult.body.toLowerCase()).toContain("locked");
    expect(lockedResult.body.toLowerCase()).toContain("adjustment");
    assertCleanCopy(lockedResult.body);
  });

  it("explains tab, filter, button, and generic fallback cleanly", () => {
    const tabResult = explainInspectedElement(
      { label: "Members & Balances", kind: "tab" },
      makeSnapshot(),
    );
    expect(tabResult.title).toBe("Members & Balances");
    expect(tabResult.body).toContain("December 2026");
    assertCleanCopy(tabResult.body);

    const filterResult = explainInspectedElement(
      { label: "Billing Cycle Filter", kind: "filter", testId: "cycle-selector" },
      makeSnapshot(),
    );
    expect(filterResult.body).toContain("billing month");
    assertCleanCopy(filterResult.body);

    const buttonResult = explainInspectedElement(
      { label: "Add Expense", kind: "button" },
      makeSnapshot(),
    );
    expect(buttonResult.body).toContain("Add Expense");
    assertCleanCopy(buttonResult.body);

    const fallbackResult = explainInspectedElement(
      { label: "", kind: "unknown" },
      makeSnapshot(),
    );
    expect(fallbackResult.title).toBe("Page Overview");
    assertCleanCopy(fallbackResult.body);
  });
});
