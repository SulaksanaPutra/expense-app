// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";
import { emptyCollectionResponse } from "../helpers/mock-api-response";
import { AiReportBuilderModal } from "@/app/(app)/reports/components/ai-report-builder-modal";
import {
  buildContextHandshakeMessages,
  builderCooldownState,
  isReportLiveCooldownActive,
  quickChatCooldownState,
  REPORT_FALLBACK_REASON,
  resetReportLiveCooldown,
  toSpecRequestFromDataSpec,
} from "@/app/(app)/reports/utils/ai-report-client";
import type { AiBuilderChatResponse } from "@/dto/ai-reports";
import type {
  ReportSpecRequest,
  ReportTemplateResource,
} from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import { AI_REPORT_STATUS_REASON } from "@/types/report-templates";
import {
  AI_REPORT_CLIENT_MESSAGES,
  AI_REPORT_LIMITS,
} from "@/utils/ai-report-ui-types";

const pushMock = vi.fn();
const refreshMock = vi.fn();
const downloadCsvMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
}));

vi.mock("@/components/shell/active-group-context", () => ({
  useActiveGroup: () => ({
    activeGroupId: "grp-1",
    activeGroup: {
      id: "grp-1",
      name: "Bali Villa",
      baseCurrency: "USD",
      status: "ACTIVE",
    },
    groups: [
      {
        id: "grp-1",
        name: "Bali Villa",
        baseCurrency: "USD",
        status: "ACTIVE",
      },
    ],
    cycle: "2026-08",
    buildNavHref: (path: string) => `${path}?group=grp-1&cycle=2026-08`,
  }),
}));

vi.mock("@/utils/export", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/utils/export")>();
  return {
    ...actual,
    downloadDynamicReportCsv: (args: unknown) => downloadCsvMock(args),
  };
});

const MOCK_TEMPLATE: ReportTemplateResource = {
  id: "tpl-existing",
  userId: "user-1",
  name: "Food Spend by Member",
  description: "Monthly food breakdown",
  dataset: "EXPENSE_REPORTS",
  schemaVersion: 1,
  isPinned: true,
  lastRunAt: "2026-08-10T10:00:00Z",
  lastRunRowCount: 4,
  createdAt: "2026-08-01T00:00:00Z",
  updatedAt: "2026-08-10T10:00:00Z",
  spec: {
    schemaVersion: 1,
    dataset: "EXPENSE_REPORTS",
    timeWindow: "SINGLE_CYCLE",
    groupBy: ["paid_by", "category"],
    metrics: ["SUM_AMOUNT", "COUNT"],
    columns: [],
    filterDate: null,
    filterDateFrom: null,
    filterDateTo: null,
    filterCategories: ["Food"],
    filterPaidByIds: ["usr-alice"],
    filterSplitMethods: [],
    filterIsLocked: null,
    filterSearch: null,
    filterControlTypes: {
      categories: "CATEGORY_MULTI_SELECT",
      paidByIds: "MEMBER_SELECT",
      splitMethods: "SPLIT_METHOD_SELECT",
      isLocked: "BOOLEAN",
      search: "SEARCH",
    },
    filterSearchFields: ["description"],
    sortField: "SUM_AMOUNT",
    sortDirection: "DESC",
  },
};

const MOCK_AI_CHAT_RESPONSE: AiBuilderChatResponse = {
  data: {
    status: "READY",
    assistantMessage: "Built a Food spend report grouped by payer.",
    suggestedName: "Alice Food Breakdown",
    suggestedDescription: "Food expenses paid by Alice",
    spec: {
      ...MOCK_TEMPLATE.spec,
      filterIsLocked: false,
      filterSplitMethods: ["EQUAL", "EXACT"],
      filterSearch: "market",
    },
    resolvedEntities: [
      {
        entityType: "USER",
        id: "usr-alice",
        label: "Alice",
      },
    ],
    clarificationCandidates: [
      { entityType: "USER", id: "usr-bob", label: "Bob" },
    ],
    previewColumns: [
      {
        key: "paidById",
        label: "Paid By",
        type: "STRING",
        entityType: "USER",
        sortable: true,
      },
      { key: "sumAmountCents", label: "Total", type: "MONEY", sortable: true },
    ],
    previewRows: [
      {
        rowKey: "row-1",
        paidById: "usr-alice",
        currency: "USD",
        sumAmountCents: 12500,
      },
    ],
    previewFilters: [],
    previewEntities: [
      {
        entityType: "USER",
        id: "usr-alice",
        label: "Alice",
        secondaryLabel: null,
        avatarUrl: null,
      },
    ],
  },
  meta: {
    isMock: true,
    truncated: false,
    totalCount: 1,
    limit: 25,
    lastSyncedAt: null,
  },
};

const MOCK_LIVE_PREVIEW_RESPONSE: ReportExecutionResponse = {
  data: {
    dataset: "EXPENSE_REPORTS",
    columns: MOCK_AI_CHAT_RESPONSE.data.previewColumns,
    rows: [
      {
        rowKey: "row-1",
        paidById: "usr-alice",
        currency: "USD",
        sumAmountCents: 42000,
      },
    ],
    filters: [],
    entities: [
      {
        entityType: "USER",
        id: "usr-alice",
        label: "Alice",
        secondaryLabel: null,
        avatarUrl: null,
      },
    ],
  },
  meta: {
    isMock: false,
    truncated: false,
    totalCount: 1,
    limit: 25,
    cycleSlug: "2026-08",
    lastSyncedAt: "2026-08-12T15:30:00Z",
    pagination: {
      page: 1,
      pageSize: 25,
      totalItems: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  },
};

describe("AiReportBuilderModal", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    pushMock.mockReset();
    refreshMock.mockReset();
    downloadCsvMock.mockReset();
    resetReportLiveCooldown();
    vi.stubGlobal("fetch", vi.fn());
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    cleanup();
    resetReportLiveCooldown();
    vi.unstubAllGlobals();
  });

  it("supports dual floating panels, create mode chat, interpreted spec pills, and Sample <-> Live Data switch toggle", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify(MOCK_AI_CHAT_RESPONSE), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(MOCK_LIVE_PREVIEW_RESPONSE), {
          status: 200,
        }),
      );

    render(<AiReportBuilderModal open mode="create" onClose={vi.fn()} />);

    const previewPane = screen.getByTestId("ai-builder-preview-pane");
    const chatPane = screen.getByTestId("ai-builder-chat-pane");
    expect(previewPane.className).toContain("rounded-card");
    expect(chatPane.className).toContain("rounded-card");

    expect(screen.getByText("New Report Template")).toBeTruthy();
    expect(screen.queryByText(/REPORT PREVIEW/i)).toBeNull();
    expect(screen.queryByTestId("ai-builder-export-csv-btn")).toBeNull();
    expect(screen.queryByTestId("report-kpi-total-spend")).toBeNull();
    expect(screen.queryByText("No preview rows yet")).toBeNull();

    const liveSwitch = screen.getByTestId("ai-builder-test-live-btn");
    expect(liveSwitch.getAttribute("role")).toBe("switch");
    expect(liveSwitch.getAttribute("aria-checked")).toBe("false");
    expect(
      document.getElementById(liveSwitch.getAttribute("aria-labelledby") ?? "")
        ?.textContent,
    ).toContain("Use Live Data");

    expect(screen.getByTestId("ai-builder-preview-pane").textContent).toContain(
      "Single Cycle",
    );
    expect(screen.queryByText("Itemized expenses")).toBeNull();
    expect(screen.getByLabelText(/^Split Method$/i)).toBeTruthy();
    expect(screen.getByLabelText(/^Amount$/i)).toBeTruthy();
    expect(screen.getAllByLabelText(/^Expense Date$/i).length).toBeGreaterThan(
      0,
    );

    // Use an interpretive prompt so it routes through live AI (/api/ai/reports/builder)
    // rather than being intercepted by the deterministic-first INTERNAL engine.
    fireEvent.change(screen.getByTestId("ai-builder-chat-input"), {
      target: { value: "Explain why our spending shifted and build a view" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      expect(
        (screen.getByTestId("ai-builder-title-input") as HTMLInputElement)
          .value,
      ).toBe("Alice Food Breakdown");
    });

    expect(screen.queryByTestId("ai-builder-interpreted-spec")).toBeNull();
    expect(
      screen.getByLabelText("AI report chat messages").textContent,
    ).toContain("Built a Food spend report grouped by payer.");
    expect(screen.getByTestId("ai-builder-preview-pane").textContent).toContain(
      "Grouped by Payer & Category",
    );
    expect(screen.getByTestId("ai-builder-preview-pane").textContent).toContain(
      "Alice",
    );

    // Toggle Sample -> Live Data
    fireEvent.click(liveSwitch);

    await waitFor(() => {
      expect(liveSwitch.getAttribute("aria-checked")).toBe("true");
      expect(
        document.getElementById(
          liveSwitch.getAttribute("aria-labelledby") ?? "",
        )?.textContent,
      ).toContain("Live Data");
    });

    const previewCallBody = JSON.parse(
      String(fetchMock.mock.calls[1]?.[1]?.body ?? "{}"),
    );
    expect(previewCallBody.groupId).toBe("grp-1");
    expect(previewCallBody.cycleSlug).toBe("2026-08");

    // Toggle Live Data -> Sample Data
    fireEvent.click(liveSwitch);

    await waitFor(() => {
      expect(liveSwitch.getAttribute("aria-checked")).toBe("false");
      expect(
        document.getElementById(
          liveSwitch.getAttribute("aria-labelledby") ?? "",
        )?.textContent,
      ).toContain("Use Live Data");
    });
  });

  it("handles deterministic starter prompts locally via the INTERNAL engine without calling Gemini", async () => {
    const fetchMock = vi.mocked(fetch);

    render(<AiReportBuilderModal open mode="create" onClose={vi.fn()} />);

    expect(screen.getByTestId("ai-builder-starter-0").textContent).toBe(
      "Add filter",
    );
    expect(screen.getByTestId("ai-builder-starter-1").textContent).toBe(
      "Remove filter",
    );
    expect(screen.getByTestId("ai-builder-starter-2").textContent).toBe(
      "Add column",
    );
    expect(screen.getByTestId("ai-builder-starter-3").textContent).toBe(
      "Remove column",
    );
    expect(screen.getByTestId("ai-builder-starter-4").textContent).toBe(
      "Cycle",
    );
    expect(screen.getByTestId("ai-builder-starter-5").textContent).toBe(
      "Default behavior",
    );

    const chatInput = screen.getByTestId("ai-builder-chat-input");
    fireEvent.change(chatInput, {
      target: { value: "Food spend by member this month" },
    });
    fireEvent.submit(screen.getByLabelText("AI report chat prompt"));

    await waitFor(() => {
      expect(
        screen.getByTestId("ai-builder-preview-pane").textContent,
      ).toContain("Dining & Social");
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.queryByText(AI_REPORT_CLIENT_MESSAGES.INTERNAL_MODE_BADGE),
    ).toBeNull();
    expect(screen.queryByTestId("ai-builder-interpreted-spec")).toBeNull();
  });

  it("sends selected component to chat with deterministic prompt and action quick chips", async () => {
    const fetchMock = vi.mocked(fetch);

    render(<AiReportBuilderModal open mode="create" onClose={vi.fn()} />);

    expect(screen.queryByTestId("deterministic-report-controls")).toBeNull();

    fireEvent.click(screen.getByTestId("ai-report-select-component-btn"));
    await new Promise((resolve) => setTimeout(resolve, 10));

    const columnTarget = document.querySelector(
      '[data-report-inspect="report-table-columns-sort"]',
    );
    expect(columnTarget).toBeTruthy();
    fireEvent.click(columnTarget as Element);

    await waitFor(() => {
      expect(
        screen.getByLabelText("AI report chat messages").textContent,
      ).toContain(
        "You selected Column: Expense Date, what do you want me to do with it?",
      );
    });

    expect(screen.queryByTestId("ai-report-selected-target-chip")).toBeNull();
    expect(screen.getByTestId("ai-builder-action-chip-0").textContent).toBe(
      "Allow sort",
    );
    expect(screen.getByTestId("ai-builder-action-chip-1").textContent).toBe(
      "Add filter by it",
    );
    expect(screen.getByTestId("ai-builder-action-chip-2").textContent).toBe(
      "Group by it",
    );

    fireEvent.click(screen.getByTestId("ai-builder-action-chip-0"));

    await waitFor(() => {
      expect(
        screen.getByLabelText("AI report chat messages").textContent,
      ).toContain("Enabled sorting on Column: Expense Date.");
    });
    expect(
      document
        .getElementById("report-table-col-expenseDate")
        ?.getAttribute("aria-sort"),
    ).toBe("descending");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("opens Default behavior menu, gates Default sort by on Allow sort, loops field/order, and supports checkable filter chips", async () => {
    const fetchMock = vi.mocked(fetch);

    render(<AiReportBuilderModal open mode="create" onClose={vi.fn()} />);

    // Open Default behavior menu when nothing is set yet
    fireEvent.click(screen.getByTestId("ai-builder-starter-5"));

    await waitFor(() => {
      expect(screen.getByTestId("ai-builder-default-menu-0").textContent).toBe(
        "Default sort by",
      );
      expect(screen.getByTestId("ai-builder-default-menu-1").textContent).toBe(
        "Always-active filter",
      );
    });
    expect(
      screen.getByLabelText("AI report chat messages").textContent,
    ).toContain("Nothing is set yet.");

    // Picking Default sort by before Allow sort explains to enable Allow sort first
    fireEvent.click(screen.getByTestId("ai-builder-default-menu-0"));
    expect(
      screen.getByLabelText("AI report chat messages").textContent,
    ).toContain("No columns have sorting enabled yet.");

    // Enable Allow sort on Date and Amount columns
    fireEvent.click(screen.getByTestId("ai-report-select-component-btn"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    const dateCol = document.getElementById("report-table-col-expenseDate");
    fireEvent.click(dateCol as Element);
    await waitFor(() => {
      expect(screen.getByTestId("ai-builder-action-chip-0")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("ai-builder-action-chip-0"));

    // Only the enabled column (expenseDate) has sorting; all other headers remain non-sortable
    expect(
      document
        .getElementById("report-table-col-expenseDate")
        ?.getAttribute("aria-sort"),
    ).not.toBeNull();
    expect(
      document.getElementById("report-table-col-expenseDate-sort"),
    ).not.toBeNull();
    expect(
      document
        .getElementById("report-table-col-amountCents")
        ?.getAttribute("aria-sort"),
    ).toBeNull();
    expect(
      document.getElementById("report-table-col-amountCents-sort"),
    ).toBeNull();
    expect(
      document
        .getElementById("report-table-col-description")
        ?.getAttribute("aria-sort"),
    ).toBeNull();
    expect(
      document.getElementById("report-table-col-description-sort"),
    ).toBeNull();

    fireEvent.click(screen.getByTestId("ai-report-select-component-btn"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    const amountCol = document.getElementById("report-table-col-amountCents");
    fireEvent.click(amountCol as Element);
    await waitFor(() => {
      expect(screen.getByTestId("ai-builder-action-chip-0")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("ai-builder-action-chip-0"));

    // Now open Default behavior -> Default sort by
    fireEvent.click(screen.getByTestId("ai-builder-starter-5"));
    fireEvent.click(screen.getByTestId("ai-builder-default-menu-0"));

    await waitFor(() => {
      expect(
        screen.getByTestId("ai-builder-default-behavior-form"),
      ).toBeTruthy();
    });

    // Pick first field -> pick order -> loops back to field with Done button
    fireEvent.click(screen.getByTestId("ai-builder-default-behavior-submit"));
    expect(screen.getByTestId("ai-builder-default-sort-order")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Ascending" }));
    fireEvent.click(screen.getByTestId("ai-builder-default-behavior-submit"));

    // Loop back: Done button is now available
    expect(screen.getByTestId("ai-builder-default-behavior-done")).toBeTruthy();
    fireEvent.click(screen.getByTestId("ai-builder-default-behavior-done"));

    await waitFor(() => {
      expect(
        screen.queryByTestId("ai-builder-default-behavior-form"),
      ).toBeNull();
    });
    expect(
      screen.getByLabelText("AI report chat messages").textContent,
    ).toContain(
      "Updated the default sort behavior to set expense date ascending.",
    );

    // Open Default behavior -> Always-active filter (checkable chips)
    fireEvent.click(screen.getByTestId("ai-builder-starter-5"));
    fireEvent.click(screen.getByTestId("ai-builder-default-menu-1"));

    const firstChip = screen.getByTestId("ai-builder-default-filter-chip-0");
    fireEvent.click(firstChip);
    expect(firstChip.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("ai-builder-default-behavior-submit"));

    await waitFor(() => {
      expect(
        screen.getByLabelText("AI report chat messages").textContent,
      ).toContain("Updated always-active filters: Groceries.");
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects Allow sort for columns whose key is not a permitted schema sort field", async () => {
    render(
      <AiReportBuilderModal
        open
        mode="edit"
        initialTemplate={MOCK_TEMPLATE}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("ai-report-select-component-btn"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    const paidByCol = document.getElementById("report-table-col-paidById");
    expect(paidByCol).toBeTruthy();
    fireEvent.click(paidByCol as Element);

    await waitFor(() => {
      expect(screen.getByTestId("ai-builder-action-chip-0")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("ai-builder-action-chip-0"));

    await waitFor(() => {
      expect(
        screen.getByLabelText("AI report chat messages").textContent,
      ).toContain("does not support sorting.");
    });
    expect(
      document
        .getElementById("report-table-col-paidById")
        ?.getAttribute("aria-sort"),
    ).toBeNull();
  });

  it("supports component inspector mode to select a preview target and attach it to chat", async () => {
    render(
      <AiReportBuilderModal
        open
        mode="edit"
        initialTemplate={MOCK_TEMPLATE}
        onClose={vi.fn()}
      />,
    );

    const inspectBtn = screen.getByTestId("ai-report-select-component-btn");
    fireEvent.click(inspectBtn);

    expect(screen.getByTestId("ai-report-inspect-banner")).toBeTruthy();
    expect(inspectBtn.getAttribute("aria-pressed")).toBe("true");

    // Wait for the overlay's deferred click listener (setTimeout(..., 0)) to attach.
    await new Promise((resolve) => setTimeout(resolve, 10));

    const filterTarget = document.querySelector(
      '[data-report-inspect="report-filter-bar"]',
    );
    expect(filterTarget).toBeTruthy();

    fireEvent.click(filterTarget as Element);

    await waitFor(
      () => {
        expect(
          screen.getByLabelText("AI report chat messages").textContent,
        ).toContain("Selected Report Filter Bar");
      },
      { timeout: 2000 },
    );

    expect(screen.queryByTestId("ai-report-inspect-banner")).toBeNull();
    expect(screen.queryByTestId("ai-report-selected-target-chip")).toBeNull();
  });

  it("selects individual table columns and individual filters in component inspector mode", async () => {
    render(
      <AiReportBuilderModal
        open
        mode="edit"
        initialTemplate={MOCK_TEMPLATE}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("ai-report-select-component-btn"));
    await new Promise((resolve) => setTimeout(resolve, 10));

    const columnTarget = document.querySelector(
      '[data-report-inspect="report-table-columns-sort"]',
    );
    expect(columnTarget).toBeTruthy();
    fireEvent.click(columnTarget as Element);

    await waitFor(() => {
      expect(
        screen.getByLabelText("AI report chat messages").textContent,
      ).toContain("Selected Column:");
    });
    expect(
      screen.getByLabelText("AI report chat messages").textContent,
    ).toContain("what do you want me to do with it?");
    expect(screen.getByTestId("ai-builder-action-chip-0")).toBeTruthy();

    fireEvent.click(screen.getByTestId("ai-report-select-component-btn"));
    await new Promise((resolve) => setTimeout(resolve, 10));

    const searchFilterTarget = document.querySelector(
      '[data-report-inspect-key="search"]',
    );
    expect(searchFilterTarget).toBeTruthy();
    fireEvent.click(searchFilterTarget as Element);

    await waitFor(() => {
      expect(
        screen.getByLabelText("AI report chat messages").textContent,
      ).toContain(
        "You selected Filter: Search, what do you want me to do with it?",
      );
    });
  });

  it("toggles mobile Preview and AI Chat panes via SegmentedControl", () => {
    render(<AiReportBuilderModal open mode="create" onClose={vi.fn()} />);

    const chatPane = screen.getByTestId("ai-builder-chat-pane");
    const previewPane = screen.getByTestId("ai-builder-preview-pane");
    const previewTab = screen.getByRole("tab", { name: "Preview" });
    const chatTab = screen.getByRole("tab", { name: "AI Chat" });

    fireEvent.click(previewTab);
    expect(previewPane.className).toContain("flex");
    expect(chatPane.className).toContain("hidden");

    fireEvent.click(chatTab);
    expect(chatPane.className).toContain("flex");
    expect(previewPane.className).toContain("hidden");
  });

  it("supports edit mode PATCH save, initial live run, and scope-preserving navigation", async () => {
    const onClose = vi.fn();
    const fetchMock = vi.mocked(fetch);
    const editTemplate: ReportTemplateResource = {
      ...MOCK_TEMPLATE,
      spec: { ...MOCK_TEMPLATE.spec, filterCategories: ["Groceries"] },
    };
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: editTemplate }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(MOCK_LIVE_PREVIEW_RESPONSE), {
          status: 200,
        }),
      );

    render(
      <AiReportBuilderModal
        open
        mode="edit"
        initialTemplate={editTemplate}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Edit Report Template")).toBeTruthy();
    expect(
      (screen.getByTestId("ai-builder-title-input") as HTMLInputElement).value,
    ).toBe("Food Spend by Member");
    expect(
      screen
        .getByTestId("ai-builder-test-live-btn")
        .getAttribute("aria-checked"),
    ).toBe("false");
    expect(screen.queryByText("No preview rows yet")).toBeNull();

    fireEvent.click(screen.getByTestId("ai-builder-save-btn"));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        "/reports/tpl-existing?group=grp-1&cycle=2026-08",
      );
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/report-templates/tpl-existing",
      expect.objectContaining({ method: "PATCH" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/reports/execute",
      expect.objectContaining({ method: "POST" }),
    );
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("warns via console.warn and still completes save when lastRunAt/lastRunRowCount PATCH returns non-ok", async () => {
    const onClose = vi.fn();
    const fetchMock = vi.mocked(fetch);
    const editTemplate: ReportTemplateResource = {
      ...MOCK_TEMPLATE,
      spec: { ...MOCK_TEMPLATE.spec, filterCategories: ["Groceries"] },
    };
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: editTemplate }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(MOCK_LIVE_PREVIEW_RESPONSE), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "metadata write failed" }), {
          status: 500,
        }),
      );

    render(
      <AiReportBuilderModal
        open
        mode="edit"
        initialTemplate={editTemplate}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByTestId("ai-builder-save-btn"));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        "/reports/tpl-existing?group=grp-1&cycle=2026-08",
      );
    });
    expect(warnSpy).toHaveBeenCalledWith(
      "[saveAndRunReportTemplate] Failed to update template run metadata",
      expect.objectContaining({
        templateId: "tpl-existing",
        status: 500,
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("warns via console.warn and still completes save when post-save metadata PATCH throws", async () => {
    const onClose = vi.fn();
    const fetchMock = vi.mocked(fetch);
    const editTemplate: ReportTemplateResource = {
      ...MOCK_TEMPLATE,
      spec: { ...MOCK_TEMPLATE.spec, filterCategories: ["Groceries"] },
    };
    const networkErr = new Error("Network failure during PATCH");
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: editTemplate }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(MOCK_LIVE_PREVIEW_RESPONSE), {
          status: 200,
        }),
      )
      .mockRejectedValueOnce(networkErr);

    render(
      <AiReportBuilderModal
        open
        mode="edit"
        initialTemplate={editTemplate}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByTestId("ai-builder-save-btn"));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        "/reports/tpl-existing?group=grp-1&cycle=2026-08",
      );
    });
    expect(warnSpy).toHaveBeenCalledWith(
      "[saveAndRunReportTemplate] Post-save run metadata update failed",
      expect.objectContaining({
        templateId: "tpl-existing",
        error: networkErr,
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("surfaces 409 quota AlertBanner on save without closing modal", async () => {
    const onClose = vi.fn();
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "Maximum of 50 saved report templates reached.",
        }),
        { status: 409 },
      ),
    );

    const handoffSpec: ReportSpecRequest = {
      schemaVersion: 1,
      dataset: "EXPENSE_REPORTS",
      timeWindow: "TRAILING_3_CYCLES",
      groupBy: ["category"],
      metrics: ["SUM_AMOUNT"],
      filters: {},
      filterControls: [],
      sort: { field: "SUM_AMOUNT", direction: "DESC" },
    };

    render(
      <AiReportBuilderModal
        open
        mode="handoff"
        initialSpec={handoffSpec}
        initialName="Quarterly Categories"
        onClose={onClose}
      />,
    );

    expect(screen.getByTestId("ai-builder-preview-pane").className).toContain(
      "flex",
    );

    fireEvent.click(screen.getByTestId("ai-builder-save-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("ai-builder-save-error").textContent).toContain(
        "Maximum of 50 saved report templates reached.",
      );
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("handles 503 degraded AI gracefully with offline fallback + Reconnect while keeping manual title edit, Live Data switch, and Save usable", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: "Gemini API temporarily unavailable." }),
          { status: 503 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(MOCK_LIVE_PREVIEW_RESPONSE), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: MOCK_TEMPLATE }), { status: 201 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(MOCK_LIVE_PREVIEW_RESPONSE), {
          status: 200,
        }),
      );

    render(<AiReportBuilderModal open mode="create" onClose={vi.fn()} />);

    fireEvent.change(screen.getByTestId("ai-builder-chat-input"), {
      target: { value: "Explain why our spending spiked last quarter" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      expect(
        screen.getByText(
          AI_REPORT_CLIENT_MESSAGES.OFFLINE_UNRECOGNIZED_MESSAGE,
        ),
      ).toBeTruthy();
      expect(screen.getByTestId("ai-report-builder-retry-live")).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId("ai-builder-title-input"), {
      target: { value: "Manual Dining Report" },
    });
    const liveSwitch = screen.getByTestId("ai-builder-test-live-btn");
    fireEvent.click(liveSwitch);

    await waitFor(() => {
      expect(liveSwitch.getAttribute("aria-checked")).toBe("true");
      expect(
        document.getElementById(
          liveSwitch.getAttribute("aria-labelledby") ?? "",
        )?.textContent,
      ).toContain("Live Data");
    });

    fireEvent.click(screen.getByTestId("ai-builder-save-btn"));
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        "/reports/tpl-existing?group=grp-1&cycle=2026-08",
      );
    });
  });

  it("distinguishes 429 rate limit rollback vs 503 offline rejection and supports Reconnect probe", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Slow down please." }), {
          status: 429,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Provider offline." }), {
          status: 503,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              liveAvailable: false,
              reason: AI_REPORT_STATUS_REASON.ALL_MODELS_COOLING_DOWN,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              liveAvailable: true,
              reason: AI_REPORT_STATUS_REASON.OK,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(<AiReportBuilderModal open mode="create" onClose={vi.fn()} />);

    fireEvent.change(screen.getByTestId("ai-builder-chat-input"), {
      target: { value: "Rate limited prompt" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      const errorBanner = screen.getByTestId("ai-builder-chat-error");
      expect(errorBanner.textContent).toContain("AI rate limit reached");
      expect(errorBanner.textContent).toContain("Slow down please.");
    });
    expect(screen.queryByText("Rate limited prompt")).toBeNull();

    fireEvent.change(screen.getByTestId("ai-builder-chat-input"), {
      target: { value: "Explain why totals shifted unusually" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      expect(
        screen.getByText(
          AI_REPORT_CLIENT_MESSAGES.OFFLINE_UNRECOGNIZED_MESSAGE,
        ),
      ).toBeTruthy();
      expect(screen.getByTestId("ai-report-builder-retry-live")).toBeTruthy();
    });

    // Failed reconnect shows feedback
    fireEvent.click(screen.getByTestId("ai-report-builder-retry-live"));
    await waitFor(() => {
      expect(
        screen.getByTestId("ai-report-builder-reconnect-feedback").textContent,
      ).toContain(AI_REPORT_CLIENT_MESSAGES.STILL_OFFLINE_LABEL);
    });

    // Successful reconnect clears offline state and hides Reconnect button
    fireEvent.click(screen.getByTestId("ai-report-builder-retry-live"));
    await waitFor(() => {
      expect(screen.queryByTestId("ai-report-builder-retry-live")).toBeNull();
    });

    // Reconnect probes must call GET /api/ai/reports/status, never POST /api/ai/reports/builder
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/ai/reports/status");
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe("GET");
    expect(fetchMock.mock.calls[3]?.[0]).toBe("/api/ai/reports/status");
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe("GET");
  });

  it("closes immediately when no AI messages exist, and guards unsaved AI drafts with Keep Editing vs Discard Draft", async () => {
    const onCloseEmpty = vi.fn();
    render(<AiReportBuilderModal open mode="create" onClose={onCloseEmpty} />);
    fireEvent.click(screen.getByTestId("ai-builder-cancel-btn"));
    expect(onCloseEmpty).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("ai-builder-discard-guard")).toBeNull();
    cleanup();

    const onCloseWithDraft = vi.fn();
    render(
      <AiReportBuilderModal open mode="create" onClose={onCloseWithDraft} />,
    );

    const chatInput = screen.getByTestId("ai-builder-chat-input");
    fireEvent.change(chatInput, {
      target: { value: "Food spend by member this month" },
    });
    fireEvent.submit(screen.getByLabelText("AI report chat prompt"));
    await waitFor(() => {
      expect(
        screen.getByTestId("ai-builder-preview-pane").textContent,
      ).toContain("Dining & Social");
    });

    fireEvent.click(screen.getByLabelText("Close dialog"));
    expect(onCloseWithDraft).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "Discard unsaved AI draft?" })
        .textContent,
    ).toContain("Discard unsaved AI draft?");

    fireEvent.click(screen.getByRole("button", { name: "Keep Editing" }));
    expect(
      screen.queryByRole("dialog", { name: "Discard unsaved AI draft?" }),
    ).toBeNull();
    expect(onCloseWithDraft).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByTestId("ai-report-builder-modal"), {
      key: "Escape",
    });
    expect(
      screen.getByRole("dialog", { name: "Discard unsaved AI draft?" }),
    ).toBeTruthy();
    expect(onCloseWithDraft).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Discard Draft" }));
    expect(onCloseWithDraft).toHaveBeenCalledTimes(1);
  });

  it("resets modal state cleanly across mode switches without stale title or messages", () => {
    const { rerender } = render(
      <AiReportBuilderModal open mode="create" onClose={vi.fn()} />,
    );

    const titleInput = screen.getByTestId(
      "ai-builder-title-input",
    ) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "Draft Title" } });
    expect(titleInput.value).toBe("Draft Title");

    rerender(
      <AiReportBuilderModal
        open
        mode="edit"
        initialTemplate={MOCK_TEMPLATE}
        onClose={vi.fn()}
      />,
    );

    expect(
      (screen.getByTestId("ai-builder-title-input") as HTMLInputElement).value,
    ).toBe("Food Spend by Member");
  });

  it("preserves Live Data mode and aborts stale live preview when Builder AI returns READY", async () => {
    const state: {
      executeCallCount: number;
      staleSignal: AbortSignal | null;
      resolveStalePreview: ((value: Response) => void) | null;
      refreshedExecuteBody: {
        spec?: { filters?: { search?: string } };
      } | null;
    } = {
      executeCallCount: 0,
      staleSignal: null,
      resolveStalePreview: null,
      refreshedExecuteBody: null,
    };

    const freshLiveResponse: ReportExecutionResponse = {
      ...MOCK_LIVE_PREVIEW_RESPONSE,
      data: {
        ...MOCK_LIVE_PREVIEW_RESPONSE.data,
        rows: [
          {
            rowKey: "row-fresh",
            paidById: "usr-alice",
            currency: "USD",
            sumAmountCents: 99900,
          },
        ],
      },
      meta: {
        ...MOCK_LIVE_PREVIEW_RESPONSE.meta,
        isMock: false,
        truncated: false,
        totalCount: 1,
        limit: 25,
        lastSyncedAt: "2026-08-12T15:30:00Z",
      },
    };

    const staleLiveResponse: ReportExecutionResponse = {
      ...MOCK_LIVE_PREVIEW_RESPONSE,
      data: {
        ...MOCK_LIVE_PREVIEW_RESPONSE.data,
        rows: [
          {
            rowKey: "row-stale",
            paidById: "usr-alice",
            currency: "USD",
            sumAmountCents: 11111,
          },
        ],
      },
      meta: {
        ...MOCK_LIVE_PREVIEW_RESPONSE.meta,
        isMock: false,
        truncated: false,
        totalCount: 1,
        limit: 25,
        lastSyncedAt: "2026-08-12T15:30:00Z",
      },
    };

    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/ai/reports/preview")) {
        state.executeCallCount += 1;
        if (state.executeCallCount === 1) {
          return Promise.resolve(
            new Response(JSON.stringify(MOCK_LIVE_PREVIEW_RESPONSE), {
              status: 200,
            }),
          );
        }
        if (state.executeCallCount === 2) {
          state.staleSignal = init?.signal ?? null;
          return new Promise<Response>((resolve) => {
            state.resolveStalePreview = resolve;
          });
        }
        state.refreshedExecuteBody = JSON.parse(String(init?.body ?? "{}")) as {
          spec?: { filters?: { search?: string } };
        };
        return Promise.resolve(
          new Response(JSON.stringify(freshLiveResponse), { status: 200 }),
        );
      }
      if (url.includes("/api/ai/reports/builder")) {
        return Promise.resolve(
          new Response(JSON.stringify(MOCK_AI_CHAT_RESPONSE), { status: 200 }),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
    });

    render(
      <AiReportBuilderModal
        open
        mode="edit"
        initialTemplate={MOCK_TEMPLATE}
        onClose={vi.fn()}
      />,
    );

    const liveSwitch = screen.getByTestId("ai-builder-test-live-btn");
    fireEvent.click(liveSwitch);

    await waitFor(() => {
      expect(liveSwitch.getAttribute("aria-checked")).toBe("true");
      expect(state.executeCallCount).toBe(1);
    });

    // Trigger a slow in-flight live preview request via filter change
    fireEvent.change(screen.getByTestId("report-filter-description"), {
      target: { value: "coffee" },
    });

    await waitFor(() => {
      expect(state.executeCallCount).toBe(2);
      expect(state.staleSignal).not.toBeNull();
      expect(state.staleSignal?.aborted).toBe(false);
    });

    // Send an interpretive prompt that returns READY while Live Data is active
    fireEvent.change(screen.getByTestId("ai-builder-chat-input"), {
      target: { value: "Explain why our spending shifted and build a view" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      expect(state.staleSignal?.aborted).toBe(true);
      expect(state.executeCallCount).toBe(3);
      expect(liveSwitch.getAttribute("aria-checked")).toBe("true");
      expect(
        screen.getByTestId("ai-builder-preview-pane").textContent,
      ).toContain("$999.00");
    });

    expect(state.refreshedExecuteBody?.spec?.filters?.search).toBe("market");

    // Even if the aborted stale preview resolves later, it must not overwrite the newer live result
    state.resolveStalePreview?.(
      new Response(JSON.stringify(staleLiveResponse), { status: 200 }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId("ai-builder-preview-pane").textContent).toContain(
      "$999.00",
    );
    expect(
      screen.getByTestId("ai-builder-preview-pane").textContent,
    ).not.toContain("$111.11");
    expect(liveSwitch.getAttribute("aria-checked")).toBe("true");
  });

  it("isolates Builder cooldown from Quick Chat cooldown and detects offline state on localhost", async () => {
    // Cooldown set on Quick Chat must not block Builder live requests
    quickChatCooldownState.untilMs = Date.now() + 60_000;
    quickChatCooldownState.reason = REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE;

    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(MOCK_AI_CHAT_RESPONSE), { status: 200 }),
    );

    render(<AiReportBuilderModal open mode="create" onClose={vi.fn()} />);

    fireEvent.change(screen.getByTestId("ai-builder-chat-input"), {
      target: { value: "Explain why our spending shifted and build a view" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      expect(
        (screen.getByTestId("ai-builder-title-input") as HTMLInputElement)
          .value,
      ).toBe("Alice Food Breakdown");
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(isReportLiveCooldownActive(Date.now(), quickChatCooldownState)).toBe(
      true,
    );
    expect(isReportLiveCooldownActive(Date.now(), builderCooldownState)).toBe(
      false,
    );

    // Offline detection on localhost respects navigator.onLine === false
    const onLineSpy = vi
      .spyOn(window.navigator, "onLine", "get")
      .mockReturnValue(false);
    try {
      fireEvent.change(screen.getByTestId("ai-builder-chat-input"), {
        target: { value: "Explain why our costs changed again" },
      });
      fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

      await waitFor(() => {
        expect(
          screen.getByText(
            AI_REPORT_CLIENT_MESSAGES.OFFLINE_UNRECOGNIZED_MESSAGE,
          ),
        ).toBeTruthy();
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(isReportLiveCooldownActive(Date.now(), builderCooldownState)).toBe(
        true,
      );
    } finally {
      onLineSpy.mockRestore();
    }
  });

  it("restores user prompt input on non-abort error without overwriting newly typed text", async () => {
    const fetchMock = vi.mocked(fetch);
    render(<AiReportBuilderModal open mode="create" onClose={vi.fn()} />);

    const chatInput = screen.getByTestId(
      "ai-builder-chat-input",
    ) as HTMLTextAreaElement;

    // 1. Restore typed prompt when request returns 429
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Slow down please." }), {
        status: 429,
      }),
    );
    fireEvent.change(chatInput, {
      target: { value: "Explain why our dining costs spiked" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("ai-builder-chat-error").textContent).toContain(
        "AI rate limit reached",
      );
      expect(chatInput.value).toBe("Explain why our dining costs spiked");
    });

    // 2. Do not overwrite newly typed prompt when an in-flight request fails
    const deferred: { resolve: ((res: Response) => void) | null } = {
      resolve: null,
    };
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        deferred.resolve = resolve;
      }),
    );
    fireEvent.change(chatInput, {
      target: { value: "First failing prompt" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      expect(chatInput.value).toBe("");
    });

    fireEvent.change(chatInput, {
      target: { value: "New draft prompt" },
    });
    deferred.resolve?.(
      new Response(JSON.stringify({ error: "Bad request." }), {
        status: 400,
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("ai-builder-chat-error").textContent).toContain(
        "Bad request.",
      );
    });
    expect(chatInput.value).toBe("New draft prompt");
  });

  it("supports reverting to a previous user message and restoring prior title, spec, and chat input", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(MOCK_AI_CHAT_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(
      <AiReportBuilderModal open mode="create" onClose={vi.fn()} />,
    );

    const titleInput = screen.getByTestId(
      "ai-builder-title-input",
    ) as HTMLInputElement;
    expect(titleInput.value).toBe("Untitled Report");

    const chatInput = screen.getByTestId(
      "ai-builder-chat-input",
    ) as HTMLInputElement;
    fireEvent.change(chatInput, {
      target: { value: "Explain why our dining costs spiked" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      expect(
        screen.getByText("Built a Food spend report grouped by payer."),
      ).toBeTruthy();
      expect(titleInput.value).toBe("Alice Food Breakdown");
    });

    const revertBtn = screen.getByTestId("ai-builder-revert-msg");
    fireEvent.click(revertBtn);

    await waitFor(() => {
      expect(
        screen.queryByText("Built a Food spend report grouped by payer."),
      ).toBeNull();
    });
    expect(titleInput.value).toBe("Untitled Report");
    expect(chatInput.value).toBe("Explain why our dining costs spiked");
  });

  it("supports stopping an in-flight chat request and restoring the prompt", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => {}));

    render(
      <AiReportBuilderModal open mode="create" onClose={vi.fn()} />,
    );

    const chatInput = screen.getByTestId(
      "ai-builder-chat-input",
    ) as HTMLInputElement;
    fireEvent.change(chatInput, {
      target: { value: "Explain why our dining costs spiked" },
    });
    fireEvent.click(screen.getByTestId("ai-builder-chat-send-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("ai-builder-chat-stop-btn")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("ai-builder-chat-stop-btn"));

    await waitFor(() => {
      expect(screen.queryByTestId("ai-builder-chat-stop-btn")).toBeNull();
    });
    expect(chatInput.value).toBe("Explain why our dining costs spiked");
  });
});

describe("buildContextHandshakeMessages clamping", () => {
  it("clamps a 1995-char user prompt + handshake note to MAX_MESSAGE_LENGTH (2000)", () => {
    const prompt = "a".repeat(1995);
    const result = buildContextHandshakeMessages(
      [{ role: "user", content: prompt }],
      [
        {
          source: "USER_SELECTION",
          summary: "Filtered by Groceries",
          timestamp: "2026-12-21T00:00:00Z",
        },
      ],
    );

    expect(result).toHaveLength(1);
    expect(result[0].content.length).toBe(AI_REPORT_LIMITS.MAX_MESSAGE_LENGTH);
    expect(result[0].content.startsWith(`${prompt}\n\n[Co`)).toBe(true);
  });

  it("keeps base prompt unchanged (clamped to MAX_MESSAGE_LENGTH) when remaining budget is <= 0", () => {
    const exact1998 = "b".repeat(1998);
    const resultExact = buildContextHandshakeMessages(
      [{ role: "user", content: exact1998 }],
      [
        {
          source: "INTERNAL",
          summary: "Selected report component",
          timestamp: "2026-12-21T00:00:00Z",
        },
      ],
    );
    expect(resultExact[0].content).toBe(exact1998);
    expect(resultExact[0].content.includes("[Context handshake]")).toBe(false);

    const overLimit = "c".repeat(2050);
    const resultOver = buildContextHandshakeMessages(
      [{ role: "user", content: overLimit }],
      [
        {
          source: "INTERNAL",
          summary: "Selected report component",
          timestamp: "2026-12-21T00:00:00Z",
        },
      ],
    );
    expect(resultOver[0].content.length).toBe(
      AI_REPORT_LIMITS.MAX_MESSAGE_LENGTH,
    );
    expect(resultOver[0].content).toBe("c".repeat(2000));
  });

  it("clamps a 1500-char prompt + 800-char handshake note to MAX_MESSAGE_LENGTH (2000)", () => {
    const prompt = "p".repeat(1500);
    const longSummary = "s".repeat(800);
    const result = buildContextHandshakeMessages(
      [{ role: "user", content: prompt }],
      [
        {
          source: "USER_SELECTION",
          summary: longSummary,
          timestamp: "2026-12-21T00:00:00Z",
        },
      ],
    );

    expect(result).toHaveLength(1);
    expect(result[0].content.length).toBe(AI_REPORT_LIMITS.MAX_MESSAGE_LENGTH);
    expect(
      result[0].content.startsWith(`${prompt}\n\n[Context handshake]\n`),
    ).toBe(true);
  });

  it("clamps the push-only fallback to MAX_MESSAGE_LENGTH (2000) for empty history", () => {
    const hugeSummary = "x".repeat(2500);
    const result = buildContextHandshakeMessages(
      [],
      [
        {
          source: "INSPECT_TARGET",
          summary: hugeSummary,
          timestamp: "2026-12-21T00:00:00Z",
        },
      ],
    );

    expect(result).toHaveLength(1);
    expect(result[0].role).toBe("user");
    expect(result[0].content.length).toBe(AI_REPORT_LIMITS.MAX_MESSAGE_LENGTH);
    expect(result[0].content.startsWith("[Context handshake]\n")).toBe(true);
  });
});

describe("toSpecRequestFromDataSpec filter control labels", () => {
  it("maps filterControlTypes keys to human-readable FILTER_CONTROL_DEFAULT_LABELS and falls back to raw key", () => {
    const fallback: ReportSpecRequest = {
      schemaVersion: 1,
      dataset: "EXPENSE_REPORTS",
      timeWindow: "SINGLE_CYCLE",
      groupBy: [],
      metrics: ["SUM_AMOUNT"],
      filters: {},
      filterControls: [],
      sort: { field: "expense_date", direction: "DESC" },
    };

    const spec = toSpecRequestFromDataSpec(
      {
        ...MOCK_TEMPLATE.spec,
        filterControlTypes: {
          expenseDate: "DATE_RANGE",
          categories: "CATEGORY_MULTI_SELECT",
          paidByIds: "MEMBER_SELECT",
          splitMethods: "SPLIT_METHOD_SELECT",
          isLocked: "BOOLEAN",
          search: "SEARCH",
          customKey: "SEARCH",
        } as typeof MOCK_TEMPLATE.spec.filterControlTypes,
        filterSearchFields: ["description"],
      },
      fallback,
    );

    const labelByKey = Object.fromEntries(
      spec.filterControls.map((ctrl) => [ctrl.key, ctrl.label]),
    );
    expect(labelByKey).toEqual({
      expenseDate: "Expense Date",
      categories: "Categories",
      paidByIds: "Paid By",
      splitMethods: "Split Method",
      isLocked: "Locked Only",
      search: "Search",
      customKey: "customKey",
    });

    const searchControl = spec.filterControls.find((c) => c.key === "search");
    expect(searchControl?.searchFields).toEqual(["description"]);
  });
});

describe("404 RECORD_NOT_FOUND empty-collection contract", () => {
  it("normalizes canonical 404 RECORD_NOT_FOUND empty responses", async () => {
    const res = emptyCollectionResponse();
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("RECORD_NOT_FOUND");
  });
});
