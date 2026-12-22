// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { renderWithQuery as render } from "../helpers/query-wrapper";
import type { PaginationResponse } from "@/dto/common";
import type { ReportTemplateResource } from "@/dto/report-templates";
import { ReportsGalleryClient } from "@/app/(app)/reports/components/reports-gallery-client";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

let mockShellState = {
  activeGroupId: "all",
  groups: [
    { id: "grp-1", name: "Apt 4B", baseCurrency: "USD", status: "ACTIVE" },
  ],
  cycle: "2026-04",
  buildNavHref: (pathname: string) =>
    `${pathname}?group=${mockShellState.activeGroupId}&cycle=${mockShellState.cycle}`,
};

vi.mock("@/components/shell/active-group-context", () => ({
  useActiveGroup: () => mockShellState,
  useOptionalActiveGroup: () => mockShellState,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function makeTemplate(
  overrides: Partial<ReportTemplateResource> = {},
): ReportTemplateResource {
  return {
    id: "tpl-1",
    userId: "user-1",
    name: "Monthly Utilities Breakdown",
    description: "Recurring electricity, internet, and shared household bills.",
    dataset: "EXPENSE_REPORTS",
    schemaVersion: 1,
    spec: {
      schemaVersion: 1,
      dataset: "EXPENSE_REPORTS",
      timeWindow: "SINGLE_CYCLE",
      groupBy: ["category"],
      metrics: ["SUM_AMOUNT", "COUNT"],
      columns: [],
      filterDate: null,
      filterDateFrom: null,
      filterDateTo: null,
      filterCategories: ["Utilities", "Internet"],
      filterPaidByIds: [],
      filterSplitMethods: ["EQUAL"],
      filterIsLocked: false,
      filterSearch: null,
      filterControlTypes: {},
      filterSearchFields: [],
      sortField: "SUM_AMOUNT",
      sortDirection: "DESC",
    },
    isPinned: true,
    lastRunAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    lastRunRowCount: 24,
    createdAt: "2026-04-01T10:00:00.000Z",
    updatedAt: "2026-04-01T12:00:00.000Z",
    ...overrides,
  };
}

function makePagination(
  overrides: Partial<PaginationResponse> = {},
): PaginationResponse {
  const page = overrides.page ?? 1;
  const totalPages = overrides.totalPages ?? 1;
  return {
    page,
    pageSize: overrides.pageSize ?? 12,
    totalItems: overrides.totalItems ?? 2,
    totalPages,
    hasNextPage: overrides.hasNextPage ?? page < totalPages,
    hasPreviousPage: overrides.hasPreviousPage ?? page > 1,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ReportsGalleryClient (#241)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    mockShellState = {
      activeGroupId: "all",
      groups: [
        { id: "grp-1", name: "Apt 4B", baseCurrency: "USD", status: "ACTIVE" },
      ],
      cycle: "2026-04",
      buildNavHref: (pathname: string) =>
        `${pathname}?group=${mockShellState.activeGroupId}&cycle=${mockShellState.cycle}`,
    };
    mockPush.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("hydrates SSR templates, renders spec pills without static Group/Currency pills, and preserves query params on Open Report", () => {
    const pinnedTemplate = makeTemplate();
    const unpinnedTemplate = makeTemplate({
      id: "tpl-2",
      name: "Itemized Dining Spend",
      description: null,
      isPinned: false,
      lastRunAt: null,
      lastRunRowCount: null,
      spec: {
        schemaVersion: 1,
        dataset: "EXPENSE_REPORTS",
        timeWindow: "TRAILING_3_CYCLES",
        groupBy: [],
        metrics: ["SUM_AMOUNT"],
        columns: [],
        filterDate: null,
        filterDateFrom: null,
        filterDateTo: null,
        filterCategories: [],
        filterPaidByIds: [],
        filterSplitMethods: [],
        filterIsLocked: null,
        filterSearch: null,
        filterControlTypes: {},
        filterSearchFields: [],
        sortField: "expense_date",
        sortDirection: "DESC",
      },
    });

    mockShellState.activeGroupId = "grp-apt-4b";
    mockShellState.cycle = "2026-04";

    const onOpenQuickChat = vi.fn();
    const onOpenBuilder = vi.fn();

    render(
      <ReportsGalleryClient
        initialTemplates={[pinnedTemplate, unpinnedTemplate]}
        initialPagination={makePagination({ totalItems: 2, totalPages: 1 })}
        initialTotalCount={2}
        initialGroupId="grp-apt-4b"
        initialCycleSlug="2026-04"
        onOpenQuickChat={onOpenQuickChat}
        onOpenBuilder={onOpenBuilder}
      />,
    );

    expect(fetchMock).not.toHaveBeenCalled();

    expect(screen.getByText("Monthly Utilities Breakdown")).toBeTruthy();
    expect(screen.getByText("Itemized Dining Spend")).toBeTruthy();
    expect(screen.getByTestId("report-pinned-badge-tpl-1")).toBeTruthy();
    expect(screen.queryByTestId("report-pinned-badge-tpl-2")).toBeNull();

    const pills1 = screen.getByTestId("report-spec-pills-tpl-1");
    expect(pills1.textContent).toContain("Window: Single Cycle");
    expect(pills1.textContent).toContain("Group by: Category");
    expect(pills1.textContent).toContain("Categories: 2");
    expect(pills1.textContent).toContain("Split: Equal");
    expect(pills1.textContent).toContain("Unlocked only");
    expect(pills1.textContent).not.toContain("Group:");
    expect(pills1.textContent).not.toContain("Currency:");

    const pills2 = screen.getByTestId("report-spec-pills-tpl-2");
    expect(pills2.textContent).toContain("Window: Trailing 3 Cycles");
    expect(pills2.textContent).toContain("Group by: Itemized");
    expect(pills2.textContent).not.toContain("Group:");
    expect(pills2.textContent).not.toContain("Currency:");

    expect(screen.getByTestId("report-last-run-tpl-1").textContent).toContain(
      "24 rows",
    );
    expect(screen.getByTestId("report-last-run-tpl-2").textContent).toBe(
      "Not run yet",
    );

    const openLink = screen.getByTestId("open-report-link-tpl-1");
    expect(openLink.getAttribute("href")).toBe(
      "/reports/tpl-1?group=grp-apt-4b&cycle=2026-04",
    );

    fireEvent.click(screen.getByTestId("reports-quick-chat-btn"));
    expect(onOpenQuickChat).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("reports-create-new-btn"));
    expect(onOpenBuilder).toHaveBeenCalledTimes(1);
  });

  it("queries GET /api/report-templates on debounced search, Pinned tab, and Sort changes", async () => {
    const initial = [makeTemplate()];
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: initial,
        meta: { pagination: makePagination({ totalItems: 1 }), totalCount: 1 },
      }),
    );

    render(
      <ReportsGalleryClient
        initialTemplates={initial}
        initialPagination={makePagination({ totalItems: 1 })}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Pinned" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(
          "/api/report-templates?page=1&pageSize=12&sort=recent&pinned=true",
        ),
        expect.objectContaining({ method: "GET" }),
      );
    });

    fetchMock.mockClear();
    fireEvent.click(screen.getByTestId("reports-sort-select"));
    fireEvent.click(screen.getByRole("option", { name: "Sort: Name (A–Z)" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("sort=name"),
        expect.objectContaining({ method: "GET" }),
      );
    });

    fetchMock.mockClear();
    vi.useFakeTimers();
    const searchInput = screen.getByTestId("reports-search-input");
    fireEvent.change(searchInput, { target: { value: "utilities" } });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(320);
    });
    vi.useRealTimers();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("search=utilities"),
        expect.objectContaining({ method: "GET" }),
      );
    });
  });

  it("shows loading skeleton without flashing unpinned SSR templates when switching to Pinned tab and invalidates on unpin", async () => {
    const unpinnedTemplate = makeTemplate({
      id: "tpl-unpinned",
      name: "Unpinned SSR Template",
      isPinned: false,
    });
    const pinnedTemplate = makeTemplate({
      id: "tpl-pinned",
      name: "Pinned Server Template",
      isPinned: true,
    });

    let resolvePinnedFetch!: (value: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolvePinnedFetch = resolve;
        }),
    );

    render(
      <ReportsGalleryClient
        initialTemplates={[unpinnedTemplate]}
        initialPagination={makePagination({ totalItems: 1 })}
      />,
    );

    expect(screen.getByText("Unpinned SSR Template")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Pinned" }));

    const loadingSkeleton = await screen.findByTestId(
      "reports-gallery-loading",
    );
    expect(loadingSkeleton.getAttribute("role")).toBe("status");
    expect(loadingSkeleton.getAttribute("aria-live")).toBe("polite");
    expect(screen.queryByText("Unpinned SSR Template")).toBeNull();

    await act(async () => {
      resolvePinnedFetch(
        jsonResponse({
          data: [pinnedTemplate],
          meta: {
            pagination: makePagination({ totalItems: 1 }),
            totalCount: 1,
          },
        }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByTestId("reports-gallery-loading")).toBeNull();
      expect(screen.getByText("Pinned Server Template")).toBeTruthy();
    });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: { ...pinnedTemplate, isPinned: false },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [],
          meta: {
            pagination: makePagination({
              page: 1,
              totalItems: 0,
              totalPages: 1,
            }),
            totalCount: 0,
          },
        }),
      );

    fireEvent.click(screen.getByTestId("report-card-menu-tpl-pinned"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpin" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/report-templates/tpl-pinned",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ isPinned: false }),
        }),
      );
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(
          "/api/report-templates?page=1&pageSize=12&sort=recent&pinned=true",
        ),
        expect.objectContaining({ method: "GET" }),
      );
      expect(screen.getByText("No pinned templates yet")).toBeTruthy();
    });
  });

  it("supports Run, Rename, Pin/Unpin, Duplicate, and Delete actions without overlapping Open or Edit with AI items", async () => {
    const tpl = makeTemplate();

    render(
      <ReportsGalleryClient
        initialTemplates={[tpl]}
        initialPagination={makePagination({ totalItems: 1 })}
        initialGroupId="grp-1"
        initialCycleSlug="2026-04"
      />,
    );

    const openMenu = () =>
      fireEvent.click(screen.getByTestId("report-card-menu-tpl-1"));

    openMenu();
    expect(screen.queryByRole("menuitem", { name: "Open" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Edit with AI" })).toBeNull();
    openMenu();

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: tpl }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: { rows: [] },
          meta: { totalCount: 42 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: { ...tpl, lastRunRowCount: 42 },
        }),
      );
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Run" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/reports/execute",
        expect.objectContaining({ method: "POST" }),
      );
      expect(screen.getByTestId("report-last-run-tpl-1").textContent).toContain(
        "42 rows",
      );
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: { ...tpl, name: "Q2 Household Utilities" },
      }),
    );
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const renameInput = screen.getByTestId("rename-template-input");
    fireEvent.change(renameInput, {
      target: { value: "Q2 Household Utilities" },
    });
    fireEvent.click(screen.getByTestId("rename-template-save-btn"));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/report-templates/tpl-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ name: "Q2 Household Utilities" }),
        }),
      );
      expect(screen.getByText("Q2 Household Utilities")).toBeTruthy();
    });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: { ...tpl, name: "Q2 Household Utilities", isPinned: false },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ ...tpl, name: "Q2 Household Utilities", isPinned: false }],
          meta: {
            pagination: makePagination({ totalItems: 1 }),
            totalCount: 1,
          },
        }),
      );
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpin" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/report-templates/tpl-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ isPinned: false }),
        }),
      );
      expect(screen.queryByTestId("report-pinned-badge-tpl-1")).toBeNull();
    });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ data: { ...tpl, id: "tpl-copy" } }, 201),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            tpl,
            makeTemplate({ id: "tpl-copy", name: "Copy of Utilities" }),
          ],
          meta: {
            pagination: makePagination({ totalItems: 2 }),
            totalCount: 2,
          },
        }),
      );
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/report-templates/tpl-1/duplicate",
        expect.objectContaining({ method: "POST" }),
      );
      expect(screen.getByText("Copy of Utilities")).toBeTruthy();
    });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ data: { deletedTemplateId: "tpl-1" } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [makeTemplate({ id: "tpl-copy", name: "Copy of Utilities" })],
          meta: {
            pagination: makePagination({ totalItems: 1 }),
            totalCount: 1,
          },
        }),
      );
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    const confirmDialog = screen.getByRole("dialog", {
      name: "Delete report template",
    });
    fireEvent.click(
      within(confirmDialog).getByRole("button", { name: "Delete template" }),
    );
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/report-templates/tpl-1",
        expect.objectContaining({ method: "DELETE" }),
      );
      expect(screen.queryByTestId("report-template-card-tpl-1")).toBeNull();
    });
  });

  it("displays graceful 409 quota feedback when duplicating at the 50-template limit", async () => {
    const tpl = makeTemplate();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          error: "Maximum of 50 saved report templates reached.",
          code: "TEMPLATE_LIMIT_REACHED",
        },
        409,
      ),
    );

    render(
      <ReportsGalleryClient
        initialTemplates={[tpl]}
        initialPagination={makePagination({ totalItems: 50, totalPages: 5 })}
        initialTotalCount={50}
      />,
    );

    fireEvent.click(screen.getByTestId("report-card-menu-tpl-1"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));

    await waitFor(() => {
      const banner = screen.getByTestId("reports-gallery-banner");
      expect(banner.textContent).toContain("Template limit reached (50/50)");
      expect(banner.textContent).toContain(
        "Maximum of 50 saved report templates reached.",
      );
    });
  });

  it("displays proactive N / 50 templates quota badge when totalCount >= 40 and warning tone at 50", () => {
    const tpl = makeTemplate();

    render(
      <ReportsGalleryClient
        initialTemplates={[tpl]}
        initialPagination={makePagination({ totalItems: 39, totalPages: 4 })}
        initialTotalCount={39}
      />,
    );
    expect(screen.queryByTestId("reports-quota-badge")).toBeNull();

    cleanup();
    render(
      <ReportsGalleryClient
        initialTemplates={[tpl]}
        initialPagination={makePagination({ totalItems: 40, totalPages: 4 })}
        initialTotalCount={40}
      />,
    );
    const approachingBadge = screen.getByTestId("reports-quota-badge");
    expect(approachingBadge.textContent).toBe("40 / 50 templates");
    expect(approachingBadge.className).toContain("tabular-nums");
    expect(approachingBadge.className).not.toContain("bg-amber-50");

    cleanup();
    render(
      <ReportsGalleryClient
        initialTemplates={[tpl]}
        initialPagination={makePagination({ totalItems: 50, totalPages: 5 })}
        initialTotalCount={50}
      />,
    );
    const limitBadge = screen.getByTestId("reports-quota-badge");
    expect(limitBadge.textContent).toBe("50 / 50 templates");
    expect(limitBadge.className).toContain("tabular-nums");
    expect(limitBadge.className).toContain("bg-amber-50");
  });

  it("renders zero-template empty state, zero-match empty state, and pagination controls", async () => {
    const onOpenBuilder = vi.fn();
    render(
      <ReportsGalleryClient
        initialTemplates={[]}
        initialPagination={makePagination({ totalItems: 0, totalPages: 1 })}
        initialTotalCount={0}
        onOpenBuilder={onOpenBuilder}
      />,
    );

    expect(screen.getByTestId("reports-empty-state")).toBeTruthy();
    fireEvent.click(screen.getByTestId("reports-empty-create-btn"));
    expect(onOpenBuilder).toHaveBeenCalledTimes(1);

    cleanup();
    const tpl = makeTemplate();

    render(
      <ReportsGalleryClient
        initialTemplates={[tpl]}
        initialPagination={makePagination({
          page: 1,
          pageSize: 12,
          totalItems: 24,
          totalPages: 2,
        })}
        initialTotalCount={24}
      />,
    );

    const nextBtn = screen.getByRole("button", { name: "Next" });
    expect(nextBtn).toBeTruthy();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [makeTemplate({ id: "tpl-page-2", name: "Page Two Template" })],
        meta: {
          pagination: makePagination({
            page: 2,
            pageSize: 12,
            totalItems: 24,
            totalPages: 2,
          }),
          totalCount: 24,
        },
      }),
    );

    fireEvent.click(nextBtn);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("page=2"),
        expect.objectContaining({ method: "GET" }),
      );
      expect(screen.getByText("Page Two Template")).toBeTruthy();
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [],
        meta: {
          pagination: makePagination({ page: 1, totalItems: 0, totalPages: 1 }),
          totalCount: 0,
        },
      }),
    );
    fireEvent.click(screen.getByRole("tab", { name: "Pinned" }));
    await waitFor(() => {
      const emptyState = screen.getByTestId("reports-empty-search-state");
      expect(emptyState).toBeTruthy();
      expect(screen.getByText("No pinned templates yet")).toBeTruthy();
      expect(
        screen.getByText(
          "Pin your most-used report templates to keep them handy here.",
        ),
      ).toBeTruthy();
      const cta = screen.getByTestId("reports-reset-filters-btn");
      expect(cta.textContent).toContain("View all templates");
      expect(cta.getAttribute("aria-label")).toBe("View all templates");
    });
  });
});
