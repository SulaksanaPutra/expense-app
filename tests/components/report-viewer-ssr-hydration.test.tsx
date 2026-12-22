// @vitest-environment jsdom
import * as React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReportViewerState } from "@/app/(app)/reports/hooks/use-report-viewer-state";
import type { ReportTemplateResource } from "@/dto/report-templates";

const SAMPLE_TEMPLATE: ReportTemplateResource = {
  id: "tpl-1",
  userId: "user-1",
  name: "Monthly Spend",
  description: null,
  isPinned: false,
  isArchived: false,
  lastRunAt: null,
  lastRunRowCount: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  spec: {
    version: 1,
    dataset: "EXPENSE_REPORTS",
    visualization: "TABLE",
    timeWindow: "CURRENT_CYCLE",
    groupBy: [],
    metrics: ["TOTAL_SPEND"],
    filterCategories: [],
    filterPaidByIds: [],
    filterSplitMethods: [],
    filterIsLocked: null,
    filterSearch: null,
    filterDate: null,
    filterDateFrom: null,
    filterDateTo: null,
    sortField: "expense_date",
    sortDirection: "DESC",
    limit: 25,
  },
} as unknown as ReportTemplateResource;

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

describe("useReportViewerState SSR hydration safety", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it("renders deterministically on server without reading window.location.search", () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    function Probe({ initialSearch }: { initialSearch?: string }) {
      const state = useReportViewerState({
        template: SAMPLE_TEMPLATE,
        initialExecution: null,
        initialSearch,
        activeGroupId: "grp-1",
        cycle: "2026-12",
      });
      return (
        <div>
          <span data-testid="search">{state.searchQuery}</span>
          <span data-testid="locked">{String(state.isLocked)}</span>
        </div>
      );
    }

    window.history.replaceState(
      null,
      "",
      "/reports/tpl-1?search=coffee&isLocked=false",
    );

    const htmlWithoutInitial = renderToString(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
    expect(htmlWithoutInitial).toContain('data-testid="search"></span>');
    expect(htmlWithoutInitial).toContain('data-testid="locked">null</span>');

    const htmlWithInitial = renderToString(
      <QueryClientProvider client={client}>
        <Probe initialSearch="search=coffee&isLocked=false" />
      </QueryClientProvider>,
    );
    expect(htmlWithInitial).toContain('data-testid="search">coffee</span>');
    expect(htmlWithInitial).toContain('data-testid="locked">false</span>');
  });

  it("hydrates filters from window.location.search on the client when initialSearch is omitted", () => {
    window.history.replaceState(
      null,
      "",
      "/reports/tpl-1?group=grp-1&cycle=2026-12&search=milk&isLocked=false",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ data: { columns: [], rows: [], entities: [] } }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
      ),
    );

    const { result } = renderHook(
      () =>
        useReportViewerState({
          template: SAMPLE_TEMPLATE,
          initialExecution: null,
          activeGroupId: "grp-1",
          cycle: "2026-12",
        }),
      { wrapper: makeWrapper() },
    );

    expect(result.current.searchQuery).toBe("milk");
    expect(result.current.isLocked).toBe(false);
    const params = new URLSearchParams(window.location.search);
    expect(params.get("search")).toBe("milk");
    expect(params.get("isLocked")).toBe("false");
  });
});
