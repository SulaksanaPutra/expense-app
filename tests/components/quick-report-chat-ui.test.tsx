// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { AiQuickChatDataResource } from "@/dto/ai-reports";
import * as exportUtils from "@/utils/export";
import { QuickReportChatDrawer } from "@/app/(app)/reports/components/quick-report-chat-drawer";
import {
  builderCooldownState,
  isReportLiveCooldownActive,
  quickChatCooldownState,
  REPORT_FALLBACK_REASON,
  resetReportLiveCooldown,
  sendQuickReportChatMessage,
} from "@/app/(app)/reports/utils/ai-report-client";
import { AI_REPORT_STATUS_REASON } from "@/types/report-templates";
import { AI_REPORT_CLIENT_MESSAGES } from "@/utils/ai-report-ui-types";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeReadyData(
  overrides: Partial<AiQuickChatDataResource> = {},
): AiQuickChatDataResource {
  return {
    status: "READY",
    assistantMessage:
      "Across 2 groups in April 2026, your Utilities expenses totaled $312.40.",
    suggestedName: "Monthly Utilities by Group",
    suggestedDescription: "Utilities spend grouped by group and lock status.",
    spec: {
      schemaVersion: 1,
      dataset: "EXPENSE_REPORTS",
      timeWindow: "SINGLE_CYCLE",
      groupBy: ["group_id"],
      metrics: ["SUM_AMOUNT", "COUNT"],
      columns: [],
      filterDate: null,
      filterDateFrom: null,
      filterDateTo: null,
      filterCategories: ["Utilities"],
      filterPaidByIds: [],
      filterSplitMethods: [],
      filterIsLocked: null,
      filterSearch: null,
      filterControlTypes: {},
      filterSearchFields: [],
      sortField: "SUM_AMOUNT",
      sortDirection: "DESC",
    },
    scopeOverride: {
      groupId: "33333333-3333-4333-8333-333333333333",
      cycleSlug: "2026-03",
    },
    resolvedEntities: [],
    clarificationCandidates: [],
    columns: [
      {
        key: "groupId",
        label: "Group",
        type: "STRING",
        sortable: false,
        entityType: "GROUP",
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
        label: "Total Spend",
        type: "MONEY",
        currencyKey: "currency",
        align: "RIGHT",
        sortable: true,
      },
      {
        key: "lockState",
        label: "Lock Status",
        type: "BADGE",
        align: "CENTER",
        sortable: false,
      },
    ],
    rows: [
      {
        rowKey: "r1",
        groupId: "grp-1",
        count: 4,
        currency: "USD",
        sumAmountCents: 22480,
        lockState: "ALL_LOCKED",
      },
      {
        rowKey: "r2",
        groupId: "grp-2",
        count: 2,
        currency: "USD",
        sumAmountCents: 8760,
        lockState: "PARTIAL",
      },
      {
        rowKey: "r3",
        groupId: "grp-missing",
        count: 1,
        currency: "EUR",
        sumAmountCents: 4500,
        lockState: "OPEN",
      },
    ],
    filters: [],
    entities: [
      {
        entityType: "GROUP",
        id: "grp-1",
        label: "Apartment 4B",
        secondaryLabel: null,
        avatarUrl: null,
      },
      {
        entityType: "GROUP",
        id: "grp-2",
        label: "Weekend Cabin Crew",
        secondaryLabel: null,
        avatarUrl: null,
      },
    ],
    ...overrides,
  };
}

describe("QuickReportChatDrawer (#246)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    resetReportLiveCooldown();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    resetReportLiveCooldown();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("opens/closes the Drawer and shows 2 EXPENSE_REPORTS quick-suggestion chips without split-share prompts", () => {
    const onClose = vi.fn();
    render(
      <QuickReportChatDrawer
        open
        onClose={onClose}
        groupId="grp-1"
        cycleSlug="2026-04"
      />,
    );

    expect(screen.getByTestId("quick-report-chat-drawer")).toBeTruthy();

    const welcomeBubble = screen.getByTestId("quick-chat-welcome");
    expect(welcomeBubble.textContent).toContain(
      "Ask about your spending across categories, payers, groups, or cycles.",
    );
    expect(welcomeBubble.textContent).not.toContain("Instant expense answers");
    expect(welcomeBubble.className).toContain("rounded-2xl");

    const sendBtn = screen.getByTestId("quick-chat-send-btn");
    expect(sendBtn.getAttribute("aria-label")).toBe("Send question");
    expect(sendBtn.textContent?.trim()).toBe("");
    expect(sendBtn.className).toContain("rounded-full");

    const chipsContainer = screen.getByTestId("quick-chat-suggestion-chips");
    expect(chipsContainer.textContent).toContain(
      "Top food spend by member this month",
    );
    expect(chipsContainer.textContent).toContain(
      "Locked vs open expenses last 3 months",
    );
    expect(chipsContainer.textContent).not.toContain("My share this month");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders live <=10-row answer card with Locked/Partial/Open badges, unified fallback labels, native currency, Export CSV, Save as Template, and Open in AI Builder handoff", async () => {
    const downloadSpy = vi
      .spyOn(exportUtils, "downloadDynamicReportCsv")
      .mockReturnValue("csv");
    const onClose = vi.fn();
    const onSavedTemplate = vi.fn();
    const onOpenInBuilder = vi.fn();
    const readyData = makeReadyData();

    fetchMock.mockResolvedValueOnce(jsonResponse({ data: readyData }));

    render(
      <QuickReportChatDrawer
        open
        onClose={onClose}
        groupId="grp-1"
        cycleSlug="2026-04"
        onSavedTemplate={onSavedTemplate}
        onOpenInBuilder={onOpenInBuilder}
      />,
    );

    // Send an interpretive prompt so it routes to live AI (/api/ai/reports/quick-chat)
    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Explain why spending changed across groups" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));

    await waitFor(() => {
      expect(screen.getByText("Apartment 4B")).toBeTruthy();
      expect(screen.getAllByText("Group").length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText("Lock Status").length).toBeGreaterThanOrEqual(3);
      expect(screen.getByText("Locked")).toBeTruthy();
      expect(screen.getByText("Partial")).toBeTruthy();
      expect(screen.getByText("Open")).toBeTruthy();
      expect(screen.getByText("$224.80")).toBeTruthy();
      expect(screen.getByText("€45.00")).toBeTruthy();
      expect(screen.queryByRole("table")).toBeNull();
    });

    const bubble = screen.getByTestId(/^quick-chat-bubble-/);
    const card = screen.getByTestId(/^quick-chat-answer-card-/);
    expect(card.contains(bubble)).toBe(false);
    expect(bubble.contains(card)).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(downloadSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        templateName: "Monthly Utilities by Group",
        cycleSlug: "2026-03",
      }),
    );

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ data: { id: "tpl-new" } }, 201),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save as Template" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/report-templates",
        expect.objectContaining({ method: "POST" }),
      );
      expect(onSavedTemplate).toHaveBeenCalledTimes(1);
    });

    const saveCallBody = JSON.parse(
      (fetchMock.mock.calls[1]?.[1] as { body: string }).body,
    );
    expect(saveCallBody.name).toBe("Monthly Utilities by Group");
    expect(saveCallBody.spec.dataset).toBe("EXPENSE_REPORTS");
    expect(saveCallBody.scopeOverride).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "Open in AI Builder" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenInBuilder).toHaveBeenCalledWith(
      readyData.spec,
      "Monthly Utilities by Group",
    );

    fireEvent.click(screen.getByTestId("quick-chat-clear-btn"));
    expect(screen.getByTestId("quick-chat-welcome")).toBeTruthy();
  });

  it("rejects interpretive prompts with offline notice and Reconnect button when AI is unavailable", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ error: "AI service unavailable." }, 503),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            liveAvailable: false,
            reason: AI_REPORT_STATUS_REASON.ALL_MODELS_COOLING_DOWN,
          },
        }),
      );

    render(
      <QuickReportChatDrawer open onClose={vi.fn()} cycleSlug="2026-04" />,
    );

    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Explain why our spending spiked anomalously" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));

    await waitFor(() => {
      const notice = screen.getByTestId("quick-report-chat-offline-notice");
      expect(notice.textContent).toContain(
        AI_REPORT_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL,
      );
      expect(notice.textContent).toContain(
        AI_REPORT_CLIENT_MESSAGES.INTERNAL_MODE_BADGE,
      );
      expect(
        screen.getByText(
          AI_REPORT_CLIENT_MESSAGES.OFFLINE_QUICK_CHAT_UNRECOGNIZED_MESSAGE,
        ),
      ).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("quick-report-chat-retry-live"));
    await waitFor(() => {
      expect(
        screen.getByTestId("quick-report-chat-reconnect-feedback").textContent,
      ).toContain(AI_REPORT_CLIENT_MESSAGES.STILL_OFFLINE_LABEL);
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/ai/reports/status");
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("GET");
  });

  it("handles 409 quota on Save as Template, local UNSUPPORTED, 429, 503 fallback, and 10-turn history cap", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: makeReadyData() }));

    render(
      <QuickReportChatDrawer open onClose={vi.fn()} cycleSlug="2026-04" />,
    );

    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Explain why spending changed across groups" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Save as Template" }),
      ).toBeTruthy();
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { error: "Maximum of 50 saved report templates reached." },
        409,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save as Template" }));
    await waitFor(() => {
      const banner = screen.getByTestId("quick-chat-banner");
      expect(banner.textContent).toContain("Template limit reached (50/50)");
    });

    // UNSUPPORTED query is intercepted locally by the deterministic INTERNAL engine
    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Who owes me money?" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
    await waitFor(() => {
      expect(screen.getByText("Unsupported in v1")).toBeTruthy();
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "Rate limit exceeded." }, 429),
    );
    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Rate limited query" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("quick-chat-banner").textContent).toContain(
        "AI rate limit reached",
      );
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "AI service unavailable." }, 503),
    );
    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Unavailable query" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
    await waitFor(() => {
      expect(
        screen.getByTestId("quick-report-chat-offline-notice"),
      ).toBeTruthy();
    });

    // Reset live AI cooldown so subsequent turns hit /api/ai/reports/quick-chat
    resetReportLiveCooldown();
    fetchMock.mockReset();
    for (let i = 0; i < 6; i++) {
      fetchMock.mockResolvedValueOnce(
        jsonResponse({
          data: makeReadyData({ assistantMessage: `Reply ${i}` }),
        }),
      );
      fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
        target: { value: `Turn ${i}` },
      });
      fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
      await waitFor(() => {
        expect(screen.getByText(`Reply ${i}`)).toBeTruthy();
      });
    }

    const lastCallBody = JSON.parse(
      (fetchMock.mock.calls.at(-1)?.[1] as { body: string }).body,
    );
    expect(lastCallBody.messages.length).toBeLessThanOrEqual(10);
  });

  it("displays a truncation notice badge when Quick Chat returns truncated meta or more total rows", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: makeReadyData(),
        meta: { truncated: true, totalCount: 42, cycleSlug: "2026-03" },
      }),
    );

    render(
      <QuickReportChatDrawer open onClose={vi.fn()} cycleSlug="2026-04" />,
    );

    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Explain why these totals look unusual" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));

    await waitFor(() => {
      expect(screen.getByText("Showing 3 of 42 rows")).toBeTruthy();
    });
  });

  it("surfaces explicit error banners without mock rows when deterministic live execution fails (500, invalid JSON, network, offline)", async () => {
    render(
      <QuickReportChatDrawer
        open
        onClose={vi.fn()}
        groupId="grp-1"
        cycleSlug="2026-04"
      />,
    );

    // 1. HTTP 500 error from /api/reports/execute
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "Database execution failed." }, 500),
    );
    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Top food spend by member this month" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
    await waitFor(() => {
      const banner = screen.getByTestId("quick-chat-banner");
      expect(banner.textContent).toContain("Unable to run Quick Report Chat");
      expect(banner.textContent).toContain("Database execution failed.");
    });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/Sample/i)).toBeNull();

    // 2. Invalid/empty JSON payload (missing data) from /api/reports/execute
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 200));
    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Top food spend by member this month" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
    await waitFor(() => {
      const banner = screen.getByTestId("quick-chat-banner");
      expect(banner.textContent).toContain("Unable to run Quick Report Chat");
      expect(banner.textContent).toContain("invalid response");
    });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/Sample/i)).toBeNull();

    // 3. Network failure on /api/reports/execute
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Top food spend by member this month" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
    await waitFor(() => {
      const banner = screen.getByTestId("quick-chat-banner");
      expect(banner.textContent).toContain("Unable to run Quick Report Chat");
      expect(banner.textContent).toContain("Something went wrong");
    });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/Sample/i)).toBeNull();

    // 4. Offline deterministic execution returns warning error (status: 0) with no mock rows
    const offlineResult = await sendQuickReportChatMessage({
      messages: [
        { role: "user", content: "Top food spend by member this month" },
      ],
      activeGroupId: "grp-1",
      anchorCycleSlug: "2026-04",
      isOnline: () => false,
    });
    expect(offlineResult.ok).toBe(false);
    if (!offlineResult.ok) {
      expect(offlineResult.status).toBe(0);
      expect(offlineResult.tone).toBe("warning");
      expect(offlineResult.title).toContain("Unable to run Quick Report Chat");
      expect(offlineResult.description).toContain("offline");
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("isolates Quick Chat cooldown from Builder cooldown and detects offline state on localhost", async () => {
    // Cooldown set on Builder must not block Quick Chat live requests
    builderCooldownState.untilMs = Date.now() + 60_000;
    builderCooldownState.reason = REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE;

    fetchMock.mockResolvedValueOnce(jsonResponse({ data: makeReadyData() }));

    render(
      <QuickReportChatDrawer
        open
        onClose={vi.fn()}
        groupId="grp-1"
        cycleSlug="2026-04"
      />,
    );

    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Explain why spending changed across groups" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));

    await waitFor(() => {
      expect(screen.getByText("Apartment 4B")).toBeTruthy();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(isReportLiveCooldownActive(Date.now(), builderCooldownState)).toBe(
      true,
    );
    expect(isReportLiveCooldownActive(Date.now(), quickChatCooldownState)).toBe(
      false,
    );

    // Offline detection on localhost respects navigator.onLine === false
    const onLineSpy = vi
      .spyOn(window.navigator, "onLine", "get")
      .mockReturnValue(false);
    try {
      const offlineRes = await sendQuickReportChatMessage({
        messages: [
          {
            role: "user",
            content: "Explain why spending changed across groups",
          },
        ],
        anchorCycleSlug: "2026-04",
      });
      expect(offlineRes.ok).toBe(true);
      if (offlineRes.ok) {
        expect(offlineRes.fallbackReason).toBe(REPORT_FALLBACK_REASON.OFFLINE);
        expect(offlineRes.rejectedOffline).toBe(true);
      }
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      onLineSpy.mockRestore();
    }
  });

  it("restores user prompt input on non-abort error without overwriting newly typed text", async () => {
    render(
      <QuickReportChatDrawer
        open
        onClose={vi.fn()}
        groupId="grp-1"
        cycleSlug="2026-04"
      />,
    );

    const input = screen.getByTestId(
      "quick-chat-composer-input",
    ) as HTMLTextAreaElement;

    // 1. Restore typed prompt when request returns 429
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: "Rate limit exceeded." }, 429),
    );
    fireEvent.change(input, {
      target: { value: "Explain why our dining spend jumped" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("quick-chat-banner").textContent).toContain(
        "AI rate limit reached",
      );
      expect(input.value).toBe("Explain why our dining spend jumped");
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
    fireEvent.change(input, {
      target: { value: "First failing question" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));
    await waitFor(() => {
      expect(input.value).toBe("");
    });

    fireEvent.change(input, {
      target: { value: "New draft question" },
    });
    deferred.resolve?.(jsonResponse({ error: "Bad request." }, 400));

    await waitFor(() => {
      expect(screen.getByTestId("quick-chat-banner").textContent).toContain(
        "Bad request.",
      );
    });
    expect(input.value).toBe("New draft question");
  });

  it("supports reverting to a previous user turn and restoring the prompt to the composer input", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: makeReadyData() }));

    render(
      <QuickReportChatDrawer
        open
        onClose={vi.fn()}
        groupId="grp-1"
        cycleSlug="2026-04"
      />,
    );

    const input = screen.getByTestId(
      "quick-chat-composer-input",
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: { value: "Explain why our dining spend jumped" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("quick-chat-revert-msg")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("quick-chat-revert-msg"));

    await waitFor(() => {
      expect(screen.queryByTestId("quick-chat-revert-msg")).toBeNull();
    });
    expect(input.value).toBe("Explain why our dining spend jumped");
  });

  it("shows typing indicator, supports stopping an in-flight request, and supports inline clarify cancel", async () => {
    const deferred: { resolve: ((res: Response) => void) | null } = {
      resolve: null,
    };
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        deferred.resolve = resolve;
      }),
    );

    render(
      <QuickReportChatDrawer
        open
        onClose={vi.fn()}
        groupId="grp-1"
        cycleSlug="2026-04"
      />,
    );

    const input = screen.getByTestId(
      "quick-chat-composer-input",
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: { value: "Explain why our dining spend jumped" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("quick-chat-loading-status")).toBeTruthy();
      expect(screen.getByTestId("quick-chat-stop-btn")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("quick-chat-stop-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("quick-chat-loading-status")).toBeNull();
    });
    expect(input.value).toBe("Explain why our dining spend jumped");

    // CLARIFY turn renders inline cancel link that clears clarification candidates
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: makeReadyData({
          status: "CLARIFY",
          assistantMessage: "Which member did you mean?",
          clarificationCandidates: [
            { entityType: "USER", id: "usr-1", label: "Alice" },
          ],
          rows: [],
          columns: [],
        }),
      }),
    );
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("quick-chat-inline-cancel")).toBeTruthy();
      expect(screen.getByTestId("quick-chat-candidate-usr-1")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("quick-chat-inline-cancel"));
    await waitFor(() => {
      expect(screen.queryByTestId("quick-chat-inline-cancel")).toBeNull();
      expect(screen.queryByTestId("quick-chat-candidate-usr-1")).toBeNull();
    });
  });

  it("renders a separate natural-language bubble above a labeled key-value card with zero table", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: {
          columns: [
            { key: "paidById", label: "Paid By", type: "STRING", sortable: false, entityType: "USER" },
            { key: "currency", label: "Currency", type: "STRING", sortable: false },
            { key: "sumAmountCents", label: "Sum Amount", type: "MONEY", currencyKey: "currency", align: "RIGHT", sortable: true },
          ],
          rows: [
            {
              rowKey: "r-single",
              paidById: "usr-jordan",
              currency: "USD",
              sumAmountCents: 204000,
            },
          ],
          filters: [],
          entities: [
            {
              entityType: "USER",
              id: "usr-jordan",
              label: "Jordan Doe",
              secondaryLabel: null,
              avatarUrl: null,
            },
          ],
        },
        meta: {
          isMock: false,
          truncated: false,
          totalCount: 1,
          limit: 10,
          cycleSlug: "2026-12",
          lastSyncedAt: null,
        },
      }),
    );

    render(
      <QuickReportChatDrawer
        open
        onClose={vi.fn()}
        groupId="grp-1"
        cycleSlug="2026-12"
      />,
    );

    fireEvent.change(screen.getByTestId("quick-chat-composer-input"), {
      target: { value: "Top food spend by member this month" },
    });
    fireEvent.click(screen.getByTestId("quick-chat-send-btn"));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Jordan Doe spent $2,040.00 on dining & social in December 2026.",
        ),
      ).toBeTruthy();
    });
    const bubble = screen.getByTestId(/^quick-chat-bubble-/);
    const card = screen.getByTestId(/^quick-chat-answer-card-/);
    expect(card.contains(bubble)).toBe(false);
    expect(bubble.textContent).toBe(
      "Jordan Doe spent $2,040.00 on dining & social in December 2026.",
    );
    expect(card.textContent).toContain("Paid By");
    expect(card.textContent).toContain("Jordan Doe");
    expect(card.textContent).toContain("Sum Amount");
    expect(card.textContent).toContain("$2,040.00");
    expect(screen.queryByRole("table")).toBeNull();
  });
});
