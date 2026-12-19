// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";
import type { ReportTemplateResource } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";

const mockBuildNavHref = vi.fn(
  (pathname: string) =>
    `${pathname}?group=${mockShellState.activeGroupId}&cycle=${mockShellState.cycle}`,
);

let mockShellState = {
  activeGroupId: "all",
  activeGroup: null as { id: string; name: string } | null,
  cycle: "2026-11",
  buildNavHref: mockBuildNavHref,
};

vi.mock("@/components/shell/active-group-context", () => ({
  useActiveGroup: () => mockShellState,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { ReportKpiStrip } from "@/app/(app)/reports/components/report-kpi-strip";
import { ReportViewerClient } from "@/app/(app)/reports/components/report-viewer-client";

const TEMPLATE_ID = "11111111-1111-4111-8111-111111111111";

const SAMPLE_TEMPLATE: ReportTemplateResource = {
  id: TEMPLATE_ID,
  userId: "user-1",
  name: "Monthly Food Spend by Member",
  description: "Groceries and dining by payer",
  dataset: "EXPENSE_REPORTS",
  schemaVersion: 1,
  spec: {
    schemaVersion: 1,
    dataset: "EXPENSE_REPORTS",
    timeWindow: "SINGLE_CYCLE",
    groupBy: ["paid_by", "category"],
    metrics: ["SUM_AMOUNT", "COUNT", "MAX_EXPENSE_DATE"],
    filterCategories: ["Groceries"],
    filterPaidByIds: [],
    filterSplitMethods: [],
    filterIsLocked: null,
    filterSearch: null,
    sortField: "SUM_AMOUNT",
    sortDirection: "DESC",
    kpis: ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE"],
  },
  isPinned: true,
  lastRunAt: "2026-11-26T12:00:00.000Z",
  lastRunRowCount: 24,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-26T12:00:00.000Z",
};

const SAMPLE_EXECUTION: ReportExecutionResponse = {
  data: {
    dataset: "EXPENSE_REPORTS",
    columns: [
      {
        key: "paidById",
        label: "Paid By",
        type: "STRING",
        sortable: true,
        entityType: "USER",
      },
      {
        key: "groupId",
        label: "Group",
        type: "STRING",
        sortable: false,
        entityType: "GROUP",
      },
      {
        key: "category",
        label: "Category",
        type: "BADGE",
        sortable: true,
      },
      {
        key: "count",
        label: "Transactions",
        type: "NUMBER",
        align: "RIGHT",
        sortable: true,
      },
      {
        key: "sumAmountCents",
        label: "Total Amount",
        type: "MONEY",
        currencyKey: "currency",
        align: "RIGHT",
        sortable: true,
      },
      {
        key: "maxExpenseDate",
        label: "Last Expense",
        type: "DATE",
        sortable: true,
      },
      {
        key: "isLocked",
        label: "Flag",
        type: "BOOLEAN",
        align: "CENTER",
        sortable: false,
      },
      {
        key: "lockState",
        label: "Locked",
        type: "BADGE",
        align: "CENTER",
        sortable: true,
      },
    ],
    rows: [
      {
        rowKey: "row-1",
        paidById: "user-budi",
        groupId: "grp-apt-4b",
        category: "Groceries",
        count: 14,
        sumAmountCents: 64280,
        currency: "USD",
        maxExpenseDate: "2026-11-26T00:00:00.000Z",
        isLocked: true,
        lockState: "ALL_LOCKED",
      },
      {
        rowKey: "row-2",
        paidById: "user-sarah",
        groupId: "grp-cabin",
        category: "Dining",
        count: 6,
        sumAmountCents: 29850,
        currency: "EUR",
        maxExpenseDate: "2026-11-24T00:00:00.000Z",
        isLocked: false,
        lockState: "PARTIAL",
      },
      {
        rowKey: "row-3",
        paidById: "user-deleted",
        groupId: "grp-deleted",
        category: "Utilities",
        count: 4,
        sumAmountCents: 12000,
        currency: "USD",
        maxExpenseDate: "2026-11-20T00:00:00.000Z",
        isLocked: false,
        lockState: "OPEN",
      },
    ],
    filters: [],
    summary: [
      {
        kpiKey: "TOTAL_SPEND",
        label: "Total Food Spend",
        currency: "USD",
        amountCents: 149240,
        count: 20,
      },
      {
        kpiKey: "TOTAL_SPEND",
        label: "Total Food Spend",
        currency: "EUR",
        amountCents: 29850,
        count: 4,
      },
      {
        kpiKey: "TOP_SPENDER",
        label: "Top Spender",
        currency: "USD",
        amountCents: 64280,
        count: 14,
        entityId: "user-budi",
        entityType: "USER",
        otherCurrencyCount: 1,
      },
      {
        kpiKey: "LOCK_COVERAGE",
        label: "Cycle Lock Coverage",
        percentage: 75,
        count: 18,
      },
    ],
    entities: [
      {
        entityType: "USER",
        id: "user-budi",
        label: "Budi Santoso",
        secondaryLabel: "budi@example.com",
        avatarUrl: null,
      },
      {
        entityType: "USER",
        id: "user-sarah",
        label: "Sarah Connor",
        secondaryLabel: "sarah@example.com",
        avatarUrl: "https://example.com/sarah.png",
      },
      {
        entityType: "GROUP",
        id: "grp-apt-4b",
        label: "Apartment 4B",
        secondaryLabel: null,
        avatarUrl: null,
      },
      {
        entityType: "GROUP",
        id: "grp-cabin",
        label: "Weekend Cabin Crew",
        secondaryLabel: null,
        avatarUrl: null,
      },
    ],
  },
  meta: {
    pagination: {
      page: 1,
      pageSize: 25,
      totalItems: 24,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    },
    isMock: false,
    truncated: false,
    totalCount: 24,
    limit: 25,
    cycleSlug: "2026-11",
    lastSyncedAt: "2026-11-26T14:30:00.000Z",
  },
};

function getExecutePayloads(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls
    .filter(
      ([url, init]) =>
        String(url) === "/api/reports/execute" &&
        (init as RequestInit | undefined)?.method === "POST",
    )
    .map(([, init]) =>
      JSON.parse(String((init as RequestInit | undefined)?.body ?? "{}")),
    );
}

describe("Saved Report Viewer UI (#242 & #244)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.history.replaceState(
      null,
      "",
      `/reports/${TEMPLATE_ID}?group=all&cycle=2026-11`,
    );
    mockShellState = {
      activeGroupId: "all",
      activeGroup: null,
      cycle: "2026-11",
      buildNavHref: mockBuildNavHref,
    };
    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/api/groups")) {
        return {
          ok: true,
          json: async () => ({ data: [] }),
          text: async () => JSON.stringify({ data: [] }),
        };
      }
      if (
        url.startsWith(`/api/report-templates/${TEMPLATE_ID}`) &&
        init?.method === "PATCH"
      ) {
        return {
          ok: true,
          json: async () => ({ data: SAMPLE_TEMPLATE }),
          text: async () => JSON.stringify({ data: SAMPLE_TEMPLATE }),
        };
      }
      return {
        ok: true,
        json: async () => SAMPLE_EXECUTION,
        text: async () => JSON.stringify(SAMPLE_EXECUTION),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("hydrates SSR execution with breadcrumb scope preservation, lastSyncedAt, polite live status, and native multi-currency KPIs", () => {
    render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    expect(getExecutePayloads(fetchMock)).toHaveLength(0);

    const liveStatus = screen.getByTestId("report-viewer-status");
    expect(liveStatus).toHaveAttribute("role", "status");
    expect(liveStatus).toHaveAttribute("aria-live", "polite");
    expect(liveStatus).toHaveTextContent("Showing 3 of 24 rows.");

    const breadcrumb = screen.getByTestId("report-viewer-breadcrumb-reports");
    expect(breadcrumb).toHaveAttribute(
      "href",
      "/reports?group=all&cycle=2026-11",
    );

    expect(screen.getByTestId("report-viewer-last-synced")).toHaveTextContent(
      /Last synced Nov 26/i,
    );

    const totalCard = screen.getByTestId("report-kpi-total-spend");
    expect(totalCard).toHaveTextContent("$1,492.40");
    expect(
      screen.getByTestId("report-kpi-secondary-currency-EUR"),
    ).toHaveTextContent("+ €298.50 EUR");

    const topSpenderCard = screen.getByTestId("report-kpi-top-spender");
    expect(topSpenderCard).toHaveTextContent("Budi Santoso");
    expect(topSpenderCard).toHaveTextContent("$642.80");
    expect(screen.getByTestId("report-kpi-other-currencies")).toHaveTextContent(
      "+ 1 other currency",
    );

    const lockCard = screen.getByTestId("report-kpi-lock-coverage");
    expect(lockCard).toHaveTextContent("75%");
    expect(screen.getByTestId("report-kpi-lock-badge")).toHaveTextContent(
      "18 of 24 locked",
    );
  });

  it("renders zero KPI cards when summary is empty", () => {
    const { container } = render(
      <ReportKpiStrip summary={[]} entities={[]} totalCount={0} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders all 6 column types, 3-state lock badges, hydrated avatars, and unified safe fallbacks", () => {
    render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    const table = screen.getByTestId("report-data-table");
    const tbody = table.querySelector("tbody");
    expect(tbody).not.toBeNull();

    expect(within(tbody!).getByText("Budi Santoso")).toBeInTheDocument();
    expect(within(tbody!).getByText("Apartment 4B")).toBeInTheDocument();
    expect(within(tbody!).getByAltText("Sarah Connor")).toBeInTheDocument();

    expect(within(tbody!).getByText("Former Member")).toBeInTheDocument();
    expect(within(tbody!).getByText("Group")).toBeInTheDocument();

    expect(within(tbody!).getByText("$642.80")).toBeInTheDocument();
    expect(within(tbody!).getByText("€298.50")).toBeInTheDocument();

    expect(within(tbody!).getByText("14")).toBeInTheDocument();
    expect(within(tbody!).getByText("Nov 26, 2026")).toBeInTheDocument();

    expect(within(tbody!).getByText("Yes")).toBeInTheDocument();
    expect(within(tbody!).getAllByText("No").length).toBeGreaterThanOrEqual(1);

    expect(within(tbody!).getByText("Locked")).toBeInTheDocument();
    expect(within(tbody!).getByText("Partial")).toBeInTheDocument();
    expect(within(tbody!).getByText("Open")).toBeInTheDocument();
  });

  it("renders tri-state lock filter and allowlisted inline filters, triggers debounced read-only GET + Reset, and updates live status", async () => {
    const user = userEvent.setup();
    render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    const filterBar = screen.getByTestId("report-filter-bar");
    expect(
      within(filterBar).getByTestId("report-filter-categories"),
    ).toBeInTheDocument();
    expect(
      within(filterBar).getByTestId("report-filter-paid-by"),
    ).toBeInTheDocument();
    expect(
      within(filterBar).getByTestId("report-filter-split-method"),
    ).toBeInTheDocument();
    expect(
      within(filterBar).getByTestId("report-filter-locked"),
    ).toBeInTheDocument();
    expect(
      within(filterBar).getByTestId("report-filter-description"),
    ).toBeInTheDocument();
    expect(within(filterBar).getByTestId("report-filter-reset")).toBeDisabled();

    expect(
      within(filterBar).queryByLabelText(/group/i),
    ).not.toBeInTheDocument();
    expect(
      within(filterBar).queryByLabelText(/cycle/i),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("report-filter-locked"));
    await user.click(screen.getByRole("option", { name: "Locked Only" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/reports/execute",
        expect.objectContaining({
          method: "POST",
          signal: expect.any(AbortSignal),
        }),
      );
      const payloads = getExecutePayloads(fetchMock);
      expect(payloads[payloads.length - 1]?.spec?.filters?.isLocked).toBe(true);
    });
    expect(screen.getByTestId("report-viewer-status")).toHaveTextContent(
      "Showing 3 of 24 rows with active filters.",
    );

    await user.click(screen.getByTestId("report-filter-locked"));
    await user.click(screen.getByRole("option", { name: "Unlocked Only" }));
    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      expect(payloads[payloads.length - 1]?.spec?.filters?.isLocked).toBe(
        false,
      );
    });

    const searchInput = screen.getByTestId("report-filter-description");
    fireEvent.change(searchInput, { target: { value: "coffee" } });
    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      expect(payloads[payloads.length - 1]?.spec?.filters?.search).toBe(
        "coffee",
      );
    });

    const resetBtn = screen.getByTestId("report-filter-reset");
    expect(resetBtn).not.toBeDisabled();
    await user.click(resetBtn);

    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      const lastFilters = payloads[payloads.length - 1]?.spec?.filters;
      expect(lastFilters?.categories).toEqual(["Groceries"]);
      expect(lastFilters?.isLocked).toBeNull();
      expect(lastFilters?.search).toBeUndefined();
    });
  });

  it("persists active inline filters in URL while preserving group/cycle and hydrates from window.location.search", async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      null,
      "",
      `/reports/${TEMPLATE_ID}?group=grp-apt-4b&cycle=2026-11`,
    );

    const { unmount } = render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    await user.click(screen.getByTestId("report-filter-locked"));
    await user.click(screen.getByRole("option", { name: "Unlocked Only" }));

    await waitFor(() => {
      const params = new URLSearchParams(window.location.search);
      expect(params.get("group")).toBe("grp-apt-4b");
      expect(params.get("cycle")).toBe("2026-11");
      expect(params.get("isLocked")).toBe("false");
    });

    unmount();
    fetchMock.mockClear();

    window.history.replaceState(
      null,
      "",
      `/reports/${TEMPLATE_ID}?group=grp-apt-4b&cycle=2026-11&isLocked=false&search=milk`,
    );

    render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    expect(screen.getByTestId("report-filter-locked")).toHaveTextContent(
      "Unlocked Only",
    );
    expect(screen.getByTestId("report-filter-description")).toHaveValue("milk");

    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      const lastFilters = payloads[payloads.length - 1]?.spec?.filters;
      expect(lastFilters?.isLocked).toBe(false);
      expect(lastFilters?.search).toBe("milk");
    });
  });

  it("supports templates saved with filterIsLocked: false and emits isLocked=all when cleared to All Statuses", async () => {
    const user = userEvent.setup();
    const unlockedTemplate: ReportTemplateResource = {
      ...SAMPLE_TEMPLATE,
      spec: {
        ...SAMPLE_TEMPLATE.spec,
        filterIsLocked: false,
      },
    };

    render(
      <ReportViewerClient
        template={unlockedTemplate}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    expect(screen.getByTestId("report-filter-locked")).toHaveTextContent(
      "Unlocked Only",
    );

    await user.click(screen.getByTestId("report-filter-locked"));
    await user.click(screen.getByRole("option", { name: "All Statuses" }));

    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      expect(payloads.length).toBeGreaterThanOrEqual(1);
      expect(payloads[payloads.length - 1]?.spec?.filters?.isLocked).toBeNull();
    });
  });

  it("re-fetches via read-only GET when global Active Group or Cycle changes", async () => {
    const { rerender } = render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    mockShellState = {
      activeGroupId: "grp-apt-4b",
      activeGroup: { id: "grp-apt-4b", name: "Apartment 4B" },
      cycle: "2026-10",
      buildNavHref: mockBuildNavHref,
    };

    rerender(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      const last = payloads[payloads.length - 1];
      expect(last?.groupId).toBe("grp-apt-4b");
      expect(last?.cycleSlug).toBe("2026-10");
    });
    expect(screen.getByTestId("report-viewer-subtitle")).toHaveTextContent(
      /Apartment 4B.*October 2026/,
    );
  });

  it("branches Refresh between POST (saved defaults) and read-only GET (active ephemeral overrides)", async () => {
    const user = userEvent.setup();
    render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    await user.click(screen.getByTestId("report-viewer-refresh-btn"));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/reports/execute",
        expect.objectContaining({ method: "POST" }),
      );
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/report-templates/${TEMPLATE_ID}`,
        expect.objectContaining({ method: "PATCH" }),
      );
    });

    await user.click(screen.getByTestId("report-filter-locked"));
    await user.click(screen.getByRole("option", { name: "Locked Only" }));
    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      expect(payloads[payloads.length - 1]?.spec?.filters?.isLocked).toBe(true);
    });

    fetchMock.mockClear();
    await user.click(screen.getByTestId("report-viewer-refresh-btn"));
    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      expect(payloads[payloads.length - 1]?.spec?.filters?.isLocked).toBe(true);
    });
    expect(fetchMock).not.toHaveBeenCalledWith(
      `/api/report-templates/${TEMPLATE_ID}`,
      expect.objectContaining({ method: "PATCH" }),
    );
  });

  it("exports live CSV via export=true beyond page 1, downloads blob, disables on isMock, and surfaces truncation banner", async () => {
    const user = userEvent.setup();
    const createObjectUrlMock = vi.fn(() => "blob:report-csv");
    const revokeObjectUrlMock = vi.fn();
    const OriginalURL = globalThis.URL;
    class MockURL extends OriginalURL {
      static override createObjectURL = createObjectUrlMock;
      static override revokeObjectURL = revokeObjectUrlMock;
    }
    vi.stubGlobal("URL", MockURL);

    render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Page 2" }));
    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      expect(payloads[payloads.length - 1]?.page).toBe(2);
    });

    const truncatedExecution = {
      ...SAMPLE_EXECUTION,
      meta: { ...SAMPLE_EXECUTION.meta!, truncated: true },
    };
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => truncatedExecution,
      text: async () => JSON.stringify(truncatedExecution),
    });

    await user.click(screen.getByTestId("report-viewer-export-csv-btn"));
    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      const last = payloads[payloads.length - 1];
      expect(last?.page).toBe(1);
      expect(last?.export).toBe(true);
    });

    expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
    await waitFor(
      () => expect(revokeObjectUrlMock).toHaveBeenCalledWith("blob:report-csv"),
      { timeout: 2000 },
    );
    expect(screen.getByText("Results truncated")).toBeInTheDocument();

    cleanup();
    render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={{
          ...SAMPLE_EXECUTION,
          meta: { ...SAMPLE_EXECUTION.meta!, isMock: true },
        }}
      />,
    );
    expect(screen.getByTestId("report-viewer-export-csv-btn")).toBeDisabled();
  });

  it("supports aria-sort toggling, ApiErrorResponse surfacing, and Edit with AI callback", async () => {
    const user = userEvent.setup();
    const onEditWithAi = vi.fn();

    render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
        onEditWithAi={onEditWithAi}
      />,
    );

    const totalAmountHeader = screen
      .getByRole("button", { name: /Total Amount/i })
      .closest("th");
    expect(totalAmountHeader).toHaveAttribute("aria-sort", "descending");

    await user.click(screen.getByRole("button", { name: /Total Amount/i }));
    await waitFor(() => {
      expect(totalAmountHeader).toHaveAttribute("aria-sort", "ascending");
      const payloads = getExecutePayloads(fetchMock);
      const lastSort = payloads[payloads.length - 1]?.spec?.sort;
      expect(lastSort).toEqual({ field: "SUM_AMOUNT", direction: "ASC" });
    });

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: async () =>
        JSON.stringify({ error: "Report query rate limit exceeded." }),
    });
    await user.click(screen.getByTestId("report-viewer-refresh-btn"));
    await waitFor(() => {
      expect(
        screen.getByText("Report query rate limit exceeded."),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByTestId("report-viewer-edit-ai-btn"));
    expect(onEditWithAi).toHaveBeenCalledWith(SAMPLE_TEMPLATE);
  });

  it("uses LOCK_COVERAGE primary.totalCount denominator for grouped reports instead of bucket count", () => {
    const groupedSummary = [
      {
        kpiKey: "LOCK_COVERAGE" as const,
        label: "Cycle Lock Coverage",
        percentage: 60,
        count: 30,
        totalCount: 50,
      },
    ];

    render(
      <ReportKpiStrip
        summary={
          groupedSummary as unknown as ReportExecutionResponse["data"]["summary"]
        }
        entities={[]}
        totalCount={3}
      />,
    );

    const lockCard = screen.getByTestId("report-kpi-lock-coverage");
    expect(lockCard).toHaveTextContent("60%");
    expect(screen.getByTestId("report-kpi-lock-badge")).toHaveTextContent(
      "30 of 50 locked",
    );
    expect(lockCard).toHaveTextContent("20 open entries pending cycle close");
  });

  it("shows canonical expense categories and emits explicit clear query param when clearing saved default categories", async () => {
    const user = userEvent.setup();
    render(
      <ReportViewerClient
        template={SAMPLE_TEMPLATE}
        initialExecution={SAMPLE_EXECUTION}
      />,
    );

    await user.click(screen.getByTestId("report-filter-categories"));

    for (const canonicalCategory of [
      "Groceries",
      "Housing & Utilities",
      "Dining & Social",
      "Travel & Fuel",
      "Supplies & Misc",
      "Entertainment",
      "General",
    ]) {
      expect(
        screen.getByRole("option", { name: canonicalCategory }),
      ).toBeInTheDocument();
    }

    await user.click(screen.getByRole("button", { name: "Clear" }));

    await waitFor(() => {
      const payloads = getExecutePayloads(fetchMock);
      expect(payloads.length).toBeGreaterThanOrEqual(1);
      expect(
        payloads[payloads.length - 1]?.spec?.filters?.categories,
      ).toBeUndefined();
    });
  });
});
