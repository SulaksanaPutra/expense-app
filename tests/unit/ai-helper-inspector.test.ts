// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import {
  GROUP_STATUS,
  HELPER_PAGE_ID,
  MEMBER_ROLE,
} from "@/types";
import {
  INSPECT_TARGET_REGISTRY,
  captureElementPreview,
  explainInspectedElement,
  formatCycleLabel,
  resolveInspectTarget,
} from "@/components/shell/utils/ai-helper-inspector";

const ALLOWED_THIS_PREFIX_RE =
  /^This (menu|filter|form|card|table|button|tab|section|badge|list)\b/;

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
      { label: "Net Settlement Balance", value: "+$42.50" },
      { label: "Total Spent", value: "$310.00" },
      { label: "You Owe", value: "$15.00" },
      { label: "MoM Delta", value: "+4.2%" },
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

function assertCleanCopy(text: string): void {
  expect(text).toMatch(ALLOWED_THIS_PREFIX_RE);
  expect(text).not.toContain("•");
  expect(text).not.toContain("·");
  expect(text).not.toContain("Loaded context");
  expect(text).not.toContain("Role ADMIN");
  expect(text).not.toContain("(ACTIVE)");
  expect(text).not.toContain("Triggers the");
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

describe("INSPECT_TARGET_REGISTRY copy invariants", () => {
  it("produces clean 'This <kind>' explanations with zero bullets, jargon, or 'Triggers the' for every entry", () => {
    expect(INSPECT_TARGET_REGISTRY.length).toBeGreaterThan(0);
    const openSnapshot = makeSnapshot({ isCycleLocked: false });
    const lockedSnapshot = makeSnapshot({ isCycleLocked: true });
    const dummyEl = document.createElement("div");

    for (const entry of INSPECT_TARGET_REGISTRY) {
      const openExplanation = entry.explain(openSnapshot, dummyEl);
      assertCleanCopy(openExplanation);

      const lockedExplanation = entry.explain(lockedSnapshot, dummyEl);
      assertCleanCopy(lockedExplanation);
    }
  });
});

describe("resolveInspectTarget", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("returns null for null, body, unregistered noise, helper root, and inspect overlay descendants", () => {
    expect(resolveInspectTarget(null)).toBeNull();
    expect(resolveInspectTarget(document.body)).toBeNull();

    const noise = document.createElement("div");
    const noiseChild = document.createElement("span");
    noiseChild.textContent = "Unregistered wrapper text";
    noise.appendChild(noiseChild);
    document.body.appendChild(noise);
    expect(resolveInspectTarget(noise)).toBeNull();
    expect(resolveInspectTarget(noiseChild)).toBeNull();

    const helperRoot = document.createElement("div");
    helperRoot.setAttribute("data-ai-helper-root", "true");
    const helperChild = document.createElement("button");
    helperChild.textContent = "Ask Helper";
    helperRoot.appendChild(helperChild);
    document.body.appendChild(helperRoot);
    expect(resolveInspectTarget(helperChild)).toBeNull();

    const overlay = document.createElement("div");
    overlay.setAttribute("data-ai-inspect-overlay", "true");
    const overlayBtn = document.createElement("button");
    overlayBtn.textContent = "Cancel";
    overlay.appendChild(overlayBtn);
    document.body.appendChild(overlay);
    expect(resolveInspectTarget(overlayBtn)).toBeNull();
  });

  it("matches registered selectors respecting child-before-parent specificity", () => {
    const kpiRow = document.createElement("section");
    kpiRow.setAttribute("data-tour", "dashboard-kpis");
    const kpiCard = document.createElement("article");
    kpiCard.setAttribute("data-testid", "kpi-net-settlement-balance");
    const valueSpan = document.createElement("span");
    valueSpan.textContent = "+$42.50";
    kpiCard.appendChild(valueSpan);
    kpiRow.appendChild(kpiCard);
    document.body.appendChild(kpiRow);

    const cardMatch = resolveInspectTarget(valueSpan);
    expect(cardMatch).not.toBeNull();
    expect(cardMatch?.registryId).toBe("kpi-net-settlement-balance");
    expect(cardMatch?.targetEl).toBe(kpiCard);
    expect(cardMatch?.label).toBe("Net Settlement Balance");
    expect(cardMatch?.kind).toBe("card");

    const rowMatch = resolveInspectTarget(kpiRow);
    expect(rowMatch).not.toBeNull();
    expect(rowMatch?.registryId).toBe("dashboard-kpis");
    expect(rowMatch?.kind).toBe("section");
  });

  it("matches specific sidebar links before the desktop sidebar wrapper", () => {
    const sidebar = document.createElement("aside");
    sidebar.setAttribute("data-testid", "desktop-sidebar");
    const navLink = document.createElement("a");
    navLink.id = "sidebar-nav-dashboard-link";
    navLink.textContent = "Dashboard";
    sidebar.appendChild(navLink);
    document.body.appendChild(sidebar);

    const linkMatch = resolveInspectTarget(navLink);
    expect(linkMatch?.registryId).toBe("sidebar-nav-dashboard");
    expect(linkMatch?.kind).toBe("menu");

    const sidebarMatch = resolveInspectTarget(sidebar);
    expect(sidebarMatch?.registryId).toBe("desktop-sidebar");
  });

  it("prefers explicit data-helper-explain attribute over registry selectors", () => {
    const el = document.createElement("article");
    el.setAttribute("data-helper-explain", "Monthly Summary Card");
    document.body.appendChild(el);

    const resolved = resolveInspectTarget(el);
    expect(resolved).not.toBeNull();
    expect(resolved?.label).toBe("Monthly Summary Card");
    expect(resolved?.kind).toBe("card");
  });
});

describe("explainInspectedElement", () => {
  it("explains registered KPI card using live snapshot values and cycle lock context", () => {
    const result = explainInspectedElement(
      {
        registryId: "kpi-net-settlement-balance",
        label: "Net Settlement Balance",
        kind: "card",
        testId: "kpi-net-settlement-balance",
      },
      makeSnapshot(),
    );
    expect(result.title).toBe("Net Settlement Balance");
    expect(result.body).toContain("December 2026");
    expect(result.body).toContain("+$42.50");
    assertCleanCopy(result.body);
  });

  it("explains expenses table differently when cycle is locked", () => {
    const openResult = explainInspectedElement(
      {
        registryId: "expenses-table",
        label: "Expenses Table",
        kind: "table",
      },
      makeSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
        isCycleLocked: false,
      }),
    );
    assertCleanCopy(openResult.body);
    expect(openResult.body.toLowerCase()).not.toContain("adjustment");

    const lockedResult = explainInspectedElement(
      {
        registryId: "expenses-table",
        label: "Expenses Table",
        kind: "table",
      },
      makeSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
        isCycleLocked: true,
      }),
    );
    assertCleanCopy(lockedResult.body);
    expect(lockedResult.body.toLowerCase()).toContain("locked");
    expect(lockedResult.body.toLowerCase()).toContain("adjustment");
  });

  it("falls back cleanly for unregistered opt-in elements", () => {
    const fallbackResult = explainInspectedElement(
      { label: "", kind: "section" },
      makeSnapshot(),
    );
    expect(fallbackResult.title).toBe("Page Section");
    assertCleanCopy(fallbackResult.body);
  });
});

describe("captureElementPreview", () => {
  it("returns null gracefully in jsdom without throwing", async () => {
    const el = document.createElement("div");
    el.textContent = "Card preview";
    document.body.appendChild(el);

    await expect(captureElementPreview(el)).resolves.toBeNull();
  });
});
