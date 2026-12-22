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
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Friday Lunch Club",
        status: "ACTIVE",
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Iceland Roadtrip",
        status: "ACTIVE",
      },
    ],
    expenses: [
      {
        id: "exp-1",
        description: "Blue Lagoon & Geothermal",
        amountCents: 27000,
      },
    ],
    settlements: [],
    settlementHandles: [],
    ...overrides,
  };
}

function assertCleanCopy(text: string): void {
  expect(text).toMatch(ALLOWED_THIS_PREFIX_RE);
  expect(text).not.toContain("•");
  expect(text).not.toContain("·");
  expect(text).not.toContain("undefined");
  expect(text).not.toContain("()");
  expect(text).not.toContain("  ");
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
    const expOpen = explainInspectedElement(
      expRowMatch!,
      makeSnapshot({ isCycleLocked: false }),
    );
    expect(expOpen.body).toContain("Groceries");
    expect(expOpen.body).toContain("open");
    assertCleanCopy(expOpen.body);
    const expLocked = explainInspectedElement(
      expRowMatch!,
      makeSnapshot({ isCycleLocked: true }),
    );
    expect(expLocked.body).toContain("locked");
    expect(expLocked.body).toContain("can't be edited directly");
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
    expect(repExplain.body).toBe(
      "This row shows Line item included in this report's totals.",
    );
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
    expect(sgExplain.body).toContain("Apt 4B Roommates");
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
    expect(expKpiExplain.body).toContain("$420.00");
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
    const repCardExplain = explainInspectedElement(
      repCardMatch!,
      makeSnapshot(),
    );
    expect(repCardExplain.body).toContain("Monthly Summary");
    assertCleanCopy(repCardExplain.body);
    expect(resolveInspectTarget(repGrid)?.registryId).toBe(
      "reports-templates-grid",
    );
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

  it("resolves all Wave 7 split-groups, settings, dashboard, and topbar targets BEFORE parent containers", () => {
    const spotlight = document.createElement("section");
    spotlight.setAttribute("data-testid", "spotlight-partition");
    spotlight.setAttribute("data-tour", "split-groups-spotlight");
    const inviteCol = document.createElement("div");
    inviteCol.setAttribute("data-tour", "split-rules-invite");
    spotlight.appendChild(inviteCol);

    const idsInSpotlight = [
      "member-balance-card",
      "settlement-transfer-row",
      "group-details-card",
      "group-invite-card",
      "group-split-rules-card",
      "group-members-card",
      "group-maintenance-card",
      "group-policies-card",
    ] as const;

    for (const id of idsInSpotlight) {
      const card = document.createElement("div");
      card.setAttribute("data-helper-inspect", id);
      const child = document.createElement("span");
      child.textContent = id;
      card.appendChild(child);
      inviteCol.appendChild(card);
      document.body.appendChild(spotlight);

      const resolved = resolveInspectTarget(child);
      expect(resolved?.registryId).toBe(id);
      expect(resolved?.targetEl).toBe(card);
      spotlight.remove();
      inviteCol.innerHTML = "";
    }

    // Settings Data & Account card keeps child export buttons higher priority
    const dataCard = document.createElement("div");
    dataCard.setAttribute("data-helper-inspect", "settings-data-account-card");
    const csvBtn = document.createElement("button");
    csvBtn.id = "settings-export-csv-button";
    const jsonBtn = document.createElement("button");
    jsonBtn.id = "settings-export-json-button";
    dataCard.append(csvBtn, jsonBtn);
    document.body.appendChild(dataCard);
    expect(resolveInspectTarget(csvBtn)?.registryId).toBe(
      "settings-export-csv-button",
    );
    expect(resolveInspectTarget(jsonBtn)?.registryId).toBe(
      "settings-export-json-button",
    );
    expect(resolveInspectTarget(dataCard)?.registryId).toBe(
      "settings-data-account-card",
    );

    // Recent transactions row resolves BEFORE card
    const recentCard = document.createElement("div");
    recentCard.setAttribute(
      "data-helper-inspect",
      "dashboard-recent-transactions",
    );
    recentCard.innerHTML = `<table><tbody><tr data-helper-inspect="dashboard-recent-transaction-row"><td>Groceries</td></tr></tbody></table>`;
    document.body.appendChild(recentCard);
    const td = recentCard.querySelector("td")!;
    expect(resolveInspectTarget(td)?.registryId).toBe(
      "dashboard-recent-transaction-row",
    );
    expect(resolveInspectTarget(recentCard)?.registryId).toBe(
      "dashboard-recent-transactions",
    );

    // Topbar bell, Export CSV, Refresh, Profile, Security
    const singleTargets = [
      "topbar-notifications-button",
      "export-csv-button",
      "refresh-data-button",
      "settings-profile-card",
      "settings-security-card",
    ] as const;
    for (const id of singleTargets) {
      const el = document.createElement("div");
      el.setAttribute("data-helper-inspect", id);
      document.body.appendChild(el);
      expect(resolveInspectTarget(el)?.registryId).toBe(id);
    }
  });
});

describe("explainInspectedElement live-data explanations", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("explains a Locked expense row with exact live figures and states it cannot be edited", () => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>Nov 11, 2026</td>
      <td><div>Blue Lagoon &amp; Geothermal</div><div>Iceland Roadtrip</div></td>
      <td>Entertainment</td>
      <td>Alex Lee</td>
      <td>3-Way Equal</td>
      <td><div>-$90.00</div><div>Total $270.00</div></td>
      <td><span>Locked</span></td>
    `;

    const result = explainInspectedElement(
      {
        registryId: "expense-row",
        label: "Expense Row",
        kind: "row",
        targetEl: row,
      },
      makeSnapshot({ isCycleLocked: false }),
    );
    expect(result.body).toContain("$270.00");
    expect(result.body).toContain("Entertainment");
    expect(result.body).toContain("Blue Lagoon & Geothermal");
    expect(result.body).toContain("Alex Lee");
    expect(result.body).toContain("Nov 11, 2026");
    expect(result.body).toContain("-$90.00");
    expect(result.body).toContain("locked");
    expect(result.body).toContain("can't be edited directly");
    expect(result.body).not.toContain("Since it's open");
    assertCleanCopy(result.body);
  });

  it("explains an Open expense row with exact live figures and says it can be edited", () => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>Dec 18, 2026</td>
      <td><div>Trader Joe's</div><div>Apt 4B Roommates</div></td>
      <td>Groceries</td>
      <td>You</td>
      <td>2-Way Equal</td>
      <td><div>+$24.25</div><div>Total $48.50</div></td>
      <td><span>Open</span></td>
    `;

    const result = explainInspectedElement(
      {
        registryId: "expense-row",
        label: "Expense Row",
        kind: "row",
        targetEl: row,
      },
      makeSnapshot({ isCycleLocked: true }),
    );
    expect(result.body).toContain("$48.50");
    expect(result.body).toContain("Groceries");
    expect(result.body).toContain("Trader Joe's");
    expect(result.body).toContain("You");
    expect(result.body).toContain("Dec 18, 2026");
    expect(result.body).toContain("+$24.25");
    expect(result.body).toContain("open");
    expect(result.body).toContain("edit it or add an adjustment");
    assertCleanCopy(result.body);
  });

  it("explains active and settled Split Group cards with live balances and cycle spend", () => {
    const activeCard = document.createElement("article");
    activeCard.innerHTML = `
      <h3>Friday Lunch Club</h3>
      <span>Dining</span>
      <span>3-Way Equal split</span>
      <div><span>Cycle spend</span><span>$20,000.00</span></div>
      <span>+$13,357.33</span>
    `;
    const activeResult = explainInspectedElement(
      {
        registryId: "split-group-card",
        label: "Split Group Card",
        kind: "card",
        targetEl: activeCard,
      },
      makeSnapshot(),
    );
    expect(activeResult.body).toContain("Friday Lunch Club");
    expect(activeResult.body).toContain("Dining");
    expect(activeResult.body).toContain("3-Way Equal split");
    expect(activeResult.body).toContain("$20,000.00");
    expect(activeResult.body).toContain("+$13,357.33");
    assertCleanCopy(activeResult.body);

    const settledCard = document.createElement("article");
    settledCard.innerHTML = `
      <h3>Iceland Roadtrip</h3>
      <span>Trip</span>
      <span>Shares Split</span>
      <div><span>Cycle spend</span><span>$0.00</span></div>
      <span>Settled</span>
    `;
    const settledResult = explainInspectedElement(
      {
        registryId: "split-group-card",
        label: "Split Group Card",
        kind: "card",
        targetEl: settledCard,
      },
      makeSnapshot(),
    );
    expect(settledResult.body).toContain("Iceland Roadtrip");
    expect(settledResult.body).toContain("Trip");
    expect(settledResult.body).toContain("Shares Split");
    expect(settledResult.body).toContain("$0.00");
    expect(settledResult.body).toContain("settled");
    assertCleanCopy(settledResult.body);
  });

  it("explains KPI card, Report card, and Report row using live DOM values", () => {
    const kpiCard = document.createElement("article");
    kpiCard.innerHTML = `<span>Net Balance</span><strong>+$13,357.33</strong>`;
    const kpiResult = explainInspectedElement(
      {
        registryId: "kpi-net-settlement-balance",
        label: "Net Settlement Balance",
        kind: "card",
        targetEl: kpiCard,
      },
      makeSnapshot(),
    );
    expect(kpiResult.body).toContain("Net Balance");
    expect(kpiResult.body).toContain("+$13,357.33");
    expect(kpiResult.body).toContain("December 2026");
    assertCleanCopy(kpiResult.body);

    const reportCard = document.createElement("article");
    reportCard.innerHTML = `<h3>Monthly Split Summary</h3><p>Breakdown of all cycle expenses</p>`;
    const reportCardResult = explainInspectedElement(
      {
        registryId: "report-template-card",
        label: "Report Card",
        kind: "card",
        targetEl: reportCard,
      },
      makeSnapshot(),
    );
    expect(reportCardResult.body).toContain("Monthly Split Summary");
    assertCleanCopy(reportCardResult.body);

    const reportRow = document.createElement("tr");
    reportRow.innerHTML = `<td>Blue Lagoon &amp; Geothermal</td><td>Entertainment</td><td>$270.00</td>`;
    const reportRowResult = explainInspectedElement(
      {
        registryId: "report-row",
        label: "Report Row",
        kind: "row",
        targetEl: reportRow,
      },
      makeSnapshot(),
    );
    expect(reportRowResult.body).toContain("Blue Lagoon & Geothermal");
    expect(reportRowResult.body).toContain("$270.00");
    expect(reportRowResult.body).toContain("Entertainment");
    assertCleanCopy(reportRowResult.body);
  });

  it("explains Wave 7 Split Groups and Settings cards/rows with accurate live DOM values", () => {
    const snapshot = makeSnapshot();

    const memberCard = document.createElement("div");
    memberCard.innerHTML = `<h3>Jordan Doe (You)</h3><p>Owner</p><span>Settled</span><div><span>Paid:</span><span>$0.00</span></div><div><span>Share:</span><span>$0.00</span></div><div><span>Net Position</span><span>$0.00</span></div>`;
    const memberRes = explainInspectedElement(
      {
        registryId: "member-balance-card",
        label: "Member Balance Card",
        kind: "card",
        targetEl: memberCard,
      },
      snapshot,
    );
    expect(memberRes.body).toBe(
      "This card shows Jordan Doe's balance (Owner): paid $0.00, share $0.00, with a net position of $0.00 (Settled).",
    );
    assertCleanCopy(memberRes.body);

    const transferRow = document.createElement("div");
    transferRow.innerHTML = `<span>Alex Lee</span><span>Sarah Chen</span><span>$170.00</span><button>Mark Settled</button>`;
    const transferRes = explainInspectedElement(
      {
        registryId: "settlement-transfer-row",
        label: "Settlement Transfer",
        kind: "row",
        targetEl: transferRow,
      },
      snapshot,
    );
    expect(transferRes.body).toBe(
      "This row shows a $170.00 settlement from Alex Lee to Sarah Chen. Click Mark Settled once the payment is confirmed.",
    );
    assertCleanCopy(transferRes.body);

    const detailsCard = document.createElement("div");
    detailsCard.innerHTML = `<input value="Iceland Roadtrip" /><button aria-pressed="true">Dining</button>`;
    const detailsRes = explainInspectedElement(
      {
        registryId: "group-details-card",
        label: "Group Details",
        kind: "card",
        targetEl: detailsCard,
      },
      snapshot,
    );
    expect(detailsRes.body).toBe(
      "This card lets you rename Iceland Roadtrip or change its category (currently Dining).",
    );
    assertCleanCopy(detailsRes.body);

    const rulesCard = document.createElement("div");
    rulesCard.innerHTML = `<div role="radiogroup"><button role="radio" aria-checked="true">Shares</button></div>`;
    const rulesRes = explainInspectedElement(
      {
        registryId: "group-split-rules-card",
        label: "Default Split Rules",
        kind: "card",
        targetEl: rulesCard,
      },
      snapshot,
    );
    expect(rulesRes.body).toBe(
      "This card sets how new expenses split in this group (currently Shares), along with the group currency and cycle reset day.",
    );
    assertCleanCopy(rulesRes.body);

    const membersCard = document.createElement("div");
    membersCard.innerHTML = `<h3>Group Members</h3><span>3 members</span>`;
    const membersRes = explainInspectedElement(
      {
        registryId: "group-members-card",
        label: "Group Members",
        kind: "card",
        targetEl: membersCard,
      },
      snapshot,
    );
    expect(membersRes.body).toBe(
      "This card lists the 3 active members in this group and their roles, and lets owners remove members.",
    );
    assertCleanCopy(membersRes.body);

    const profileCard = document.createElement("div");
    profileCard.innerHTML = `<div class="text-base font-semibold">Jordan Doe</div><span>Currency: USD</span>`;
    const profileRes = explainInspectedElement(
      {
        registryId: "settings-profile-card",
        label: "Profile & Identity",
        kind: "card",
        targetEl: profileCard,
      },
      snapshot,
    );
    expect(profileRes.body).toBe(
      "This card shows your verified account profile (Jordan Doe, USD) and your locked primary email.",
    );
    assertCleanCopy(profileRes.body);

    const recentRes = explainInspectedElement(
      {
        registryId: "dashboard-recent-transactions",
        label: "Recent Shared Transactions",
        kind: "table",
      },
      snapshot,
    );
    expect(recentRes.body).toBe(
      "This table shows the latest 5 shared expenses for December 2026. Click any row for split details or open the full Expenses page.",
    );
    assertCleanCopy(recentRes.body);
  });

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
      makeSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
        isCycleLocked: false,
      }),
    );
    assertCleanCopy(openResult.body);
    expect(openResult.body.toLowerCase()).not.toContain("adjustment");

    const lockedResult = explainInspectedElement(
      { registryId: "expenses-table", label: "Expenses Table", kind: "table" },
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

  it("explains multi-currency expense rows, split group cards, KPI cards, report rows, member balances, and settlement transfers (EUR, GBP, S$, Rp)", () => {
    // EUR expense row (European decimal comma + thousands dot)
    const eurRow = document.createElement("tr");
    eurRow.innerHTML = `
      <td>Dec 10, 2026</td>
      <td><div>Bistro Paris</div><div>Euro Trip</div></td>
      <td>Dining</td>
      <td>Marie</td>
      <td>2-Way Equal</td>
      <td><div>-€42,50</div><div>Total €85,00</div></td>
      <td><span>Open</span></td>
    `;
    const eurRowRes = explainInspectedElement(
      {
        registryId: "expense-row",
        label: "Expense Row",
        kind: "row",
        targetEl: eurRow,
      },
      makeSnapshot({ currency: "EUR", isCycleLocked: false }),
    );
    expect(eurRowRes.body).toContain("€85,00");
    expect(eurRowRes.body).toContain("-€42,50");
    expect(eurRowRes.body).toContain("Bistro Paris");
    assertCleanCopy(eurRowRes.body);

    // GBP split group card
    const gbpCard = document.createElement("article");
    gbpCard.innerHTML = `
      <h3>London Flat</h3>
      <span>Rent</span>
      <span>2-Way Equal split</span>
      <div><span>Cycle spend</span><span>£1,250.00</span></div>
      <span>+£625.00</span>
    `;
    const gbpCardRes = explainInspectedElement(
      {
        registryId: "split-group-card",
        label: "Split Group Card",
        kind: "card",
        targetEl: gbpCard,
      },
      makeSnapshot({ currency: "GBP" }),
    );
    expect(gbpCardRes.body).toContain("London Flat");
    expect(gbpCardRes.body).toContain("£1,250.00");
    expect(gbpCardRes.body).toContain("+£625.00");
    assertCleanCopy(gbpCardRes.body);

    // S$ (SGD) KPI cards (non-zero and zero-balance settled state)
    const sgdKpiCard = document.createElement("article");
    sgdKpiCard.innerHTML = `<span>Net Balance</span><strong>S$0.00</strong>`;
    const sgdKpiRes = explainInspectedElement(
      {
        registryId: "kpi-net-settlement-balance",
        label: "Net Settlement Balance",
        kind: "card",
        targetEl: sgdKpiCard,
      },
      makeSnapshot({ currency: "SGD" }),
    );
    expect(sgdKpiRes.body).toContain("S$0.00");
    expect(sgdKpiRes.body).toContain("settled right now");
    assertCleanCopy(sgdKpiRes.body);

    const eurZeroKpiCard = document.createElement("article");
    eurZeroKpiCard.innerHTML = `<span>Net Balance</span><strong>+€0,00</strong>`;
    const eurZeroKpiRes = explainInspectedElement(
      {
        registryId: "kpi-net-settlement-balance",
        label: "Net Settlement Balance",
        kind: "card",
        targetEl: eurZeroKpiCard,
      },
      makeSnapshot({ currency: "EUR" }),
    );
    expect(eurZeroKpiRes.body).toContain("+€0,00");
    expect(eurZeroKpiRes.body).toContain("settled right now");
    assertCleanCopy(eurZeroKpiRes.body);

    // Rp (IDR) member balance card and settlement transfer row
    const idrMemberCard = document.createElement("div");
    idrMemberCard.innerHTML = `<h3>Putu Bali (You)</h3><p>Owner</p><span>Owed by group</span><div><span>Paid:</span><span>Rp 500.000</span></div><div><span>Share:</span><span>Rp 250.000</span></div><div><span>Net Position</span><span>+Rp 250.000</span></div>`;
    const idrMemberRes = explainInspectedElement(
      {
        registryId: "member-balance-card",
        label: "Member Balance Card",
        kind: "card",
        targetEl: idrMemberCard,
      },
      makeSnapshot({ currency: "IDR" }),
    );
    expect(idrMemberRes.body).toContain("paid Rp 500.000");
    expect(idrMemberRes.body).toContain("share Rp 250.000");
    expect(idrMemberRes.body).toContain("a net position of +Rp 250.000");
    assertCleanCopy(idrMemberRes.body);

    const idrTransferRow = document.createElement("div");
    idrTransferRow.innerHTML = `<span>Budi</span><span>Putu</span><span>Rp 250.000</span><button>Mark Settled</button>`;
    const idrTransferRes = explainInspectedElement(
      {
        registryId: "settlement-transfer-row",
        label: "Settlement Transfer",
        kind: "row",
        targetEl: idrTransferRow,
      },
      makeSnapshot({ currency: "IDR" }),
    );
    expect(idrTransferRes.body).toBe(
      "This row shows a Rp 250.000 settlement from Budi to Putu. Click Mark Settled once the payment is confirmed.",
    );
    assertCleanCopy(idrTransferRes.body);

    // GBP report row (also exercises looksLikeAmount for non-USD cells)
    const gbpReportRow = document.createElement("tr");
    gbpReportRow.innerHTML = `<td>£45.00</td><td>Tube Pass</td><td>Transport</td>`;
    const gbpReportRes = explainInspectedElement(
      {
        registryId: "report-row",
        label: "Report Row",
        kind: "row",
        targetEl: gbpReportRow,
      },
      makeSnapshot({ currency: "GBP" }),
    );
    expect(gbpReportRes.body).toContain("Tube Pass");
    expect(gbpReportRes.body).toContain("£45.00");
    expect(gbpReportRes.body).toContain("Transport");
    assertCleanCopy(gbpReportRes.body);

    // Rp zero-balance KPI card
    const idrZeroKpi = document.createElement("article");
    idrZeroKpi.innerHTML = `<span>Net Balance</span><strong>Rp 0</strong>`;
    const idrZeroRes = explainInspectedElement(
      {
        registryId: "kpi-net-settlement-balance",
        label: "Net Settlement Balance",
        kind: "card",
        targetEl: idrZeroKpi,
      },
      makeSnapshot({ currency: "IDR" }),
    );
    expect(idrZeroRes.body).toContain("Rp 0");
    expect(idrZeroRes.body).toContain("settled right now");
    assertCleanCopy(idrZeroRes.body);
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

  it("returns PNG data URL from html-to-image toPng with skipFonts and empty fontEmbedCSS", async () => {
    toPngMock.mockResolvedValueOnce("data:image/png;base64,WAVE6TEST");
    const el = document.createElement("div");
    el.textContent = "Captured card";
    el.getBoundingClientRect = () =>
      ({
        width: 240,
        height: 120,
        top: 0,
        left: 0,
        right: 240,
        bottom: 120,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(el);

    const url = await captureElementPreview(el);
    expect(url).toBe("data:image/png;base64,WAVE6TEST");
    expect(toPngMock).toHaveBeenCalledWith(
      el,
      expect.objectContaining({
        pixelRatio: 2,
        cacheBust: true,
        skipFonts: true,
        fontEmbedCSS: "",
      }),
    );
  });

  it("falls back to null when html-to-image toPng rejects", async () => {
    toPngMock.mockRejectedValueOnce(new Error("CORS tainted canvas"));
    const el = document.createElement("div");
    el.getBoundingClientRect = () =>
      ({
        width: 120,
        height: 60,
        top: 0,
        left: 0,
        right: 120,
        bottom: 60,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(el);

    await expect(captureElementPreview(el)).resolves.toBeNull();
  });
});
