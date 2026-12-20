// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { GROUP_STATUS, HELPER_PAGE_ID, MEMBER_ROLE } from "@/types";

const toPngMock = vi.fn();

vi.mock("html-to-image", () => ({
  toPng: (...args: unknown[]) => toPngMock(...args),
}));

import {
  INSPECT_TARGET_REGISTRY,
  captureElementPreview,
  explainInspectedElement,
  formatCycleLabel,
  resolveInspectTarget,
} from "@/components/shell/utils/ai-helper-inspector";

const ALLOWED_THIS_PREFIX_RE =
  /^This (menu|filter|form|card|table|row|button|tab|section|badge|list)\b/;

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
      assertCleanCopy(entry.explain(openSnapshot, dummyEl));
      assertCleanCopy(entry.explain(lockedSnapshot, dummyEl));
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
    expect(cardMatch?.registryId).toBe("kpi-net-settlement-balance");
    expect(cardMatch?.targetEl).toBe(kpiCard);
    expect(cardMatch?.label).toBe("Net Settlement Balance");
    expect(cardMatch?.kind).toBe("card");

    const rowMatch = resolveInspectTarget(kpiRow);
    expect(rowMatch?.registryId).toBe("dashboard-kpis");
    expect(rowMatch?.kind).toBe("section");
  });

  it("matches individual expense rows, report rows, split group cards, expense KPI cards, and report cards BEFORE parent containers", () => {
    // Expense row
    const expWrap = document.createElement("div");
    expWrap.setAttribute("data-tour", "expenses-table");
    const expTable = document.createElement("table");
    const expTbody = document.createElement("tbody");
    const expRow = document.createElement("tr");
    const expCell = document.createElement("td");
    expCell.textContent = "Groceries";
    expRow.appendChild(expCell);
    expTbody.appendChild(expRow);
    expTable.appendChild(expTbody);
    expWrap.appendChild(expTable);
    document.body.appendChild(expWrap);

    const expRowMatch = resolveInspectTarget(expCell);
    expect(expRowMatch?.registryId).toBe("expense-row");
    expect(expRowMatch?.label).toBe("Expense Row");
    expect(expRowMatch?.kind).toBe("row");
    const expOpen = explainInspectedElement(expRowMatch!, makeSnapshot({ isCycleLocked: false }));
    expect(expOpen.body).toMatch(/^This row shows a logged expense in Apt 4B Roommates/);
    expect(expOpen.body).toContain("while December 2026 is open");
    assertCleanCopy(expOpen.body);
    const expLocked = explainInspectedElement(expRowMatch!, makeSnapshot({ isCycleLocked: true }));
    expect(expLocked.body).toContain("December 2026 is locked");
    assertCleanCopy(expLocked.body);

    // Report row
    const repWrap = document.createElement("div");
    repWrap.setAttribute("data-tour", "report-viewer-table");
    const repTable = document.createElement("table");
    const repTbody = document.createElement("tbody");
    const repRow = document.createElement("tr");
    const repCell = document.createElement("td");
    repCell.textContent = "Line item";
    repRow.appendChild(repCell);
    repTbody.appendChild(repRow);
    repTable.appendChild(repTbody);
    repWrap.appendChild(repTable);
    document.body.appendChild(repWrap);

    const repRowMatch = resolveInspectTarget(repCell);
    expect(repRowMatch?.registryId).toBe("report-row");
    expect(repRowMatch?.label).toBe("Report Row");
    expect(repRowMatch?.kind).toBe("row");
    const repExplain = explainInspectedElement(repRowMatch!, makeSnapshot());
    expect(repExplain.body).toBe("This row shows an individual line item in the report for December 2026.");
    assertCleanCopy(repExplain.body);

    // Split group card
    const sgGrid = document.createElement("div");
    sgGrid.setAttribute("data-tour", "split-groups-grid");
    const sgCard = document.createElement("article");
    sgCard.textContent = "Apt 4B Roommates";
    sgGrid.appendChild(sgCard);
    document.body.appendChild(sgGrid);

    const sgCardMatch = resolveInspectTarget(sgCard);
    expect(sgCardMatch?.registryId).toBe("split-group-card");
    expect(sgCardMatch?.label).toBe("Split Group Card");
    expect(sgCardMatch?.kind).toBe("card");
    const sgExplain = explainInspectedElement(sgCardMatch!, makeSnapshot());
    expect(sgExplain.body).toMatch(/^This card shows a split group's split rule/);
    assertCleanCopy(sgExplain.body);
    expect(resolveInspectTarget(sgGrid)?.registryId).toBe("split-groups-grid");

    // Expense KPI card
    const expKpis = document.createElement("section");
    expKpis.setAttribute("data-tour", "expenses-kpis");
    const expKpiCard = document.createElement("article");
    expKpiCard.textContent = "$420.00";
    expKpis.appendChild(expKpiCard);
    document.body.appendChild(expKpis);

    const expKpiMatch = resolveInspectTarget(expKpiCard);
    expect(expKpiMatch?.registryId).toBe("expenses-kpi-card");
    expect(expKpiMatch?.label).toBe("Expense Summary Card");
    expect(expKpiMatch?.kind).toBe("card");
    const expKpiExplain = explainInspectedElement(expKpiMatch!, makeSnapshot());
    expect(expKpiExplain.body).toBe("This card summarizes a key spending metric for Apt 4B Roommates in December 2026.");
    assertCleanCopy(expKpiExplain.body);
    expect(resolveInspectTarget(expKpis)?.registryId).toBe("expenses-kpis");

    // Report template card
    const repGrid = document.createElement("div");
    repGrid.setAttribute("data-tour", "reports-templates-grid");
    const repCard = document.createElement("article");
    repCard.textContent = "Monthly Summary";
    repGrid.appendChild(repCard);
    document.body.appendChild(repGrid);

    const repCardMatch = resolveInspectTarget(repCard);
    expect(repCardMatch?.registryId).toBe("report-template-card");
    expect(repCardMatch?.label).toBe("Report Card");
    expect(repCardMatch?.kind).toBe("card");
    const repCardExplain = explainInspectedElement(repCardMatch!, makeSnapshot());
    expect(repCardExplain.body).toBe("This card opens a saved report or template so you can inspect and export its breakdown.");
    assertCleanCopy(repCardExplain.body);
    expect(resolveInspectTarget(repGrid)?.registryId).toBe("reports-templates-grid");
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
      { registryId: "expenses-table", label: "Expenses Table", kind: "table" },
      makeSnapshot({ pageId: HELPER_PAGE_ID.EXPENSES, pathname: "/expenses", isCycleLocked: false }),
    );
    assertCleanCopy(openResult.body);
    expect(openResult.body.toLowerCase()).not.toContain("adjustment");

    const lockedResult = explainInspectedElement(
      { registryId: "expenses-table", label: "Expenses Table", kind: "table" },
      makeSnapshot({ pageId: HELPER_PAGE_ID.EXPENSES, pathname: "/expenses", isCycleLocked: true }),
    );
    assertCleanCopy(lockedResult.body);
    expect(lockedResult.body.toLowerCase()).toContain("locked");
    expect(lockedResult.body.toLowerCase()).toContain("adjustment");
  });

  it("falls back cleanly for unregistered opt-in elements", () => {
    const fallbackResult = explainInspectedElement({ label: "", kind: "section" }, makeSnapshot());
    expect(fallbackResult.title).toBe("Page Section");
    assertCleanCopy(fallbackResult.body);
  });
});

describe("captureElementPreview", () => {
  afterEach(() => {
    toPngMock.mockReset();
    document.body.innerHTML = "";
  });

  it("returns null gracefully when element has zero dimensions in jsdom", async () => {
    const el = document.createElement("div");
    el.textContent = "Card preview";
    document.body.appendChild(el);

    await expect(captureElementPreview(el)).resolves.toBeNull();
    expect(toPngMock).not.toHaveBeenCalled();
  });

  it("returns PNG data URL from html-to-image toPng", async () => {
    toPngMock.mockResolvedValueOnce("data:image/png;base64,WAVE5TEST");
    const el = document.createElement("div");
    el.textContent = "Captured card";
    el.getBoundingClientRect = () =>
      ({ width: 240, height: 120, top: 0, left: 0, right: 240, bottom: 120, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(el);

    const url = await captureElementPreview(el);
    expect(url).toBe("data:image/png;base64,WAVE5TEST");
    expect(toPngMock).toHaveBeenCalledWith(el, expect.objectContaining({
      pixelRatio: 2,
      cacheBust: true,
      skipFonts: false,
    }));
  });

  it("falls back to null when html-to-image toPng rejects", async () => {
    toPngMock.mockRejectedValueOnce(new Error("CORS tainted canvas"));
    const el = document.createElement("div");
    el.getBoundingClientRect = () =>
      ({ width: 120, height: 60, top: 0, left: 0, right: 120, bottom: 60, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(el);

    await expect(captureElementPreview(el)).resolves.toBeNull();
  });
});
