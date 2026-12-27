import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AiBuilderChatResponse,
  AiQuickChatResponse,
} from "@/dto/ai-reports";
import type { ReportSpecRequest } from "@/dto/report-templates";
import {
  AI_REPORT_INSPECT_TARGET_ID,
  type AiReportContextHandshakeEntry,
  type AiReportCooldownState,
  type AiReportInspectedTarget,
} from "@/utils/ai-report-ui-types";
import {
  AI_REPORT_STATUS_REASON,
  REPORT_DATASET,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
} from "@/types/report-templates";
import {
  builderCooldownState,
  quickChatCooldownState,
  REPORT_FALLBACK_REASON,
  REPORT_RESPONSE_SOURCE,
  buildContextHandshakeMessages,
  isReportLiveCooldownActive,
  probeReportLiveAi,
  resetReportLiveCooldown,
  sendQuickReportChatMessage,
  sendReportBuilderMessage,
} from "@/app/(app)/reports/utils/ai-report-client";

const ANCHOR_CYCLE = "2026-12";

function makeBaseSpec(): ReportSpecRequest {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [],
    metrics: [],
    filters: {},
    filterControls: [],
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
  };
}

function makeHandshakeEntries(): AiReportContextHandshakeEntry[] {
  return [
    {
      source: "USER_SELECTION",
      summary: "Set time window to Trailing 3 Cycles",
      timestamp: "2026-12-20T00:00:00.000Z",
    },
    {
      source: "INTERNAL",
      summary: "Set categories filter to Groceries",
      timestamp: "2026-12-20T00:01:00.000Z",
    },
  ];
}

function makeSelectedTarget(): AiReportInspectedTarget {
  return {
    id: AI_REPORT_INSPECT_TARGET_ID.FILTER_BAR,
    label: "Report Filter Bar",
    kind: "filter",
    targetKey: "categories",
    textSnippet: "Categories: Groceries, Dining",
  };
}

describe("ai-report-client", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetReportLiveCooldown();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetReportLiveCooldown();
    vi.restoreAllMocks();
  });

  describe("buildContextHandshakeMessages", () => {
    it("appends deterministic selections and selected component to the latest user message", () => {
      const history: Array<{ role: "user" | "assistant"; content: string }> = [
        { role: "user", content: "create a report" },
        { role: "assistant", content: "Updated report." },
        {
          role: "user",
          content: "why did spending spike and suggest where to cut back",
        },
      ];

      const enriched = buildContextHandshakeMessages(
        history,
        makeHandshakeEntries(),
        makeSelectedTarget(),
      );

      expect(enriched).toHaveLength(3);
      expect(enriched[0].content).toBe("create a report");
      expect(enriched[2].content).toContain("[Context handshake]");
      expect(enriched[2].content).toContain(
        "[USER_SELECTION] Set time window to Trailing 3 Cycles",
      );
      expect(enriched[2].content).toContain(
        "[INTERNAL] Set categories filter to Groceries",
      );
      expect(enriched[2].content).toContain(
        "Selected report component: Report Filter Bar",
      );
    });
  });

  describe("sendReportBuilderMessage", () => {
    it("handles deterministic requests locally with zero network calls", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      const result = await sendReportBuilderMessage({
        messages: [{ role: "user", content: "create a report" }],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        cooldownState,
        isOnline: () => true,
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.responseSource).toBe(REPORT_RESPONSE_SOURCE.INTERNAL);
        expect(result.fallbackReason).toBeNull();
        expect(result.optionCatalog.filters.length).toBeGreaterThan(0);
      }
    });

    it("forwards interpretive NEEDS_AI prompts to Gemini with context handshake", async () => {
      const geminiBody: AiBuilderChatResponse = {
        data: {
          status: "READY",
          assistantMessage: "Dining drove the spike this cycle.",
          suggestedName: "Spending Spike Insights",
          suggestedDescription: "Analysis of recent spending",
          spec: null,
          resolvedEntities: [],
          clarificationCandidates: [],
          previewColumns: [],
          previewRows: [],
          previewFilters: [],
          previewEntities: [],
        },
      };

      const fetchMock = vi.fn<typeof fetch>(
        async () =>
          new Response(JSON.stringify(geminiBody), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      );
      globalThis.fetch = fetchMock;
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      const result = await sendReportBuilderMessage({
        messages: [
          {
            role: "user",
            content: "why did spending spike and suggest where to cut back",
          },
        ],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        handshakeEntries: makeHandshakeEntries(),
        selectedTarget: makeSelectedTarget(),
        cooldownState,
        isOnline: () => true,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0] ?? [];
      const sentBody = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      expect(sentBody.messages[0].content).toContain("[Context handshake]");
      expect(sentBody.messages[0].content).toContain("Report Filter Bar");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.responseSource).toBe(REPORT_RESPONSE_SOURCE.GEMINI);
        expect(result.fallbackReason).toBeNull();
        expect(result.data.assistantMessage).toBe(
          "Dining drove the spike this cycle.",
        );
      }
    });

    it("rejects offline on NEEDS_AI with rejectedOffline: true and sets 60s cooldown", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      const result = await sendReportBuilderMessage({
        messages: [
          {
            role: "user",
            content: "why did spending spike and suggest where to cut back",
          },
        ],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        cooldownState,
        isOnline: () => false,
        now: () => 1_000,
        cooldownMs: 60_000,
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.responseSource).toBe(REPORT_RESPONSE_SOURCE.INTERNAL);
        expect(result.fallbackReason).toBe(REPORT_FALLBACK_REASON.OFFLINE);
        expect(result.rejectedOffline).toBe(true);
      }
      expect(isReportLiveCooldownActive(30_000, cooldownState)).toBe(true);
      expect(isReportLiveCooldownActive(62_000, cooldownState)).toBe(false);
    });

    it("rejects cleanly on 503 or timeout with rejectedOffline: true and sets 60s cooldown", async () => {
      const cooldown503: AiReportCooldownState = { untilMs: 0, reason: null };
      globalThis.fetch = vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "Unavailable" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          }),
      ) as unknown as typeof fetch;

      const res503 = await sendReportBuilderMessage({
        messages: [
          {
            role: "user",
            content: "why did spending spike and suggest where to cut back",
          },
        ],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        cooldownState: cooldown503,
        isOnline: () => true,
        now: () => 2_000,
        cooldownMs: 60_000,
      });

      expect(res503.ok).toBe(true);
      if (res503.ok) {
        expect(res503.responseSource).toBe(REPORT_RESPONSE_SOURCE.INTERNAL);
        expect(res503.fallbackReason).toBe(
          REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        );
        expect(res503.rejectedOffline).toBe(true);
      }
      expect(isReportLiveCooldownActive(32_000, cooldown503)).toBe(true);

      const cooldownTimeout: AiReportCooldownState = {
        untilMs: 0,
        reason: null,
      };
      globalThis.fetch = vi.fn(async () => {
        const abortErr = new Error("Request aborted");
        abortErr.name = "AbortError";
        throw abortErr;
      }) as unknown as typeof fetch;

      const resTimeout = await sendReportBuilderMessage({
        messages: [
          {
            role: "user",
            content: "why did spending spike and suggest where to cut back",
          },
        ],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        cooldownState: cooldownTimeout,
        isOnline: () => true,
        now: () => 5_000,
        cooldownMs: 60_000,
      });

      expect(resTimeout.ok).toBe(true);
      if (resTimeout.ok) {
        expect(resTimeout.responseSource).toBe(REPORT_RESPONSE_SOURCE.INTERNAL);
        expect(resTimeout.fallbackReason).toBe(REPORT_FALLBACK_REASON.TIMEOUT);
        expect(resTimeout.rejectedOffline).toBe(true);
      }
      expect(isReportLiveCooldownActive(35_000, cooldownTimeout)).toBe(true);
    });

    it("returns hard errors without cooldown or fallback on 429, 401, and 403", async () => {
      for (const status of [429, 401, 403]) {
        const cooldownState: AiReportCooldownState = {
          untilMs: 0,
          reason: null,
        };
        globalThis.fetch = vi.fn(
          async () =>
            new Response(JSON.stringify({ error: `HTTP ${status}` }), {
              status,
              headers: { "Content-Type": "application/json" },
            }),
        ) as unknown as typeof fetch;

        const result = await sendReportBuilderMessage({
          messages: [
            {
              role: "user",
              content: "why did spending spike and suggest where to cut back",
            },
          ],
          currentSpec: makeBaseSpec(),
          anchorCycleSlug: ANCHOR_CYCLE,
          cooldownState,
          isOnline: () => true,
        });

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.status).toBe(status);
        }
        expect(isReportLiveCooldownActive(Date.now(), cooldownState)).toBe(
          false,
        );
      }
    });
  });

  describe("sendQuickReportChatMessage", () => {
    it("forwards interpretive NEEDS_AI prompts to Gemini and returns responseSource GEMINI", async () => {
      const geminiBody: AiQuickChatResponse = {
        data: {
          status: "READY",
          assistantMessage: "Quick insight from Gemini.",
          suggestedName: null,
          suggestedDescription: null,
          spec: null,
          scopeOverride: null,
          resolvedEntities: [],
          clarificationCandidates: [],
          columns: [],
          rows: [],
          filters: [],
          entities: [],
        },
      };

      const fetchMock = vi.fn<typeof fetch>(
        async () =>
          new Response(JSON.stringify(geminiBody), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      );
      globalThis.fetch = fetchMock;
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      const result = await sendQuickReportChatMessage({
        messages: [
          {
            role: "user",
            content: "why did spending spike and suggest where to cut back",
          },
        ],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        cooldownState,
        isOnline: () => true,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.responseSource).toBe(REPORT_RESPONSE_SOURCE.GEMINI);
        expect(result.data.assistantMessage).toBe("Quick insight from Gemini.");
      }
    });

    it("returns hard errors without cooldown on 429, 401, and 403", async () => {
      for (const status of [429, 401, 403]) {
        const cooldownState: AiReportCooldownState = {
          untilMs: 0,
          reason: null,
        };
        globalThis.fetch = vi.fn(
          async () =>
            new Response(JSON.stringify({ error: `HTTP ${status}` }), {
              status,
              headers: { "Content-Type": "application/json" },
            }),
        ) as unknown as typeof fetch;

        const result = await sendQuickReportChatMessage({
          messages: [
            {
              role: "user",
              content: "why did spending spike and suggest where to cut back",
            },
          ],
          currentSpec: makeBaseSpec(),
          anchorCycleSlug: ANCHOR_CYCLE,
          cooldownState,
          isOnline: () => true,
        });

        expect(result.ok).toBe(false);
        expect(isReportLiveCooldownActive(Date.now(), cooldownState)).toBe(
          false,
        );
      }
    });
  });

  describe("per-surface cooldown isolation and localhost offline detection", () => {
    it("isolates default cooldown state between Builder and Quick Chat", async () => {
      globalThis.fetch = vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "Unavailable" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          }),
      ) as unknown as typeof fetch;

      await sendReportBuilderMessage({
        messages: [
          {
            role: "user",
            content: "why did spending spike and suggest where to cut back",
          },
        ],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        isOnline: () => true,
        now: () => 1_000,
        cooldownMs: 60_000,
      });

      expect(isReportLiveCooldownActive(30_000, builderCooldownState)).toBe(
        true,
      );
      expect(isReportLiveCooldownActive(30_000, quickChatCooldownState)).toBe(
        false,
      );

      // Resetting builderCooldownState only should leave quickChatCooldownState untouched
      await sendQuickReportChatMessage({
        messages: [
          {
            role: "user",
            content: "why did spending spike and suggest where to cut back",
          },
        ],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        isOnline: () => true,
        now: () => 2_000,
        cooldownMs: 60_000,
      });

      expect(isReportLiveCooldownActive(30_000, quickChatCooldownState)).toBe(
        true,
      );
      resetReportLiveCooldown(builderCooldownState);
      expect(isReportLiveCooldownActive(30_000, builderCooldownState)).toBe(
        false,
      );
      expect(isReportLiveCooldownActive(30_000, quickChatCooldownState)).toBe(
        true,
      );

      // Calling resetReportLiveCooldown() without arguments resets both surfaces
      resetReportLiveCooldown();
      expect(isReportLiveCooldownActive(30_000, quickChatCooldownState)).toBe(
        false,
      );
    });

    it("respects navigator.onLine === false even on localhost without dev bypass", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const originalWindow = globalThis.window;
      const originalNavigator = globalThis.navigator;

      Object.defineProperty(globalThis, "window", {
        value: { location: { hostname: "localhost" } },
        configurable: true,
      });
      Object.defineProperty(globalThis, "navigator", {
        value: { onLine: false },
        configurable: true,
      });

      try {
        const res = await sendReportBuilderMessage({
          messages: [
            {
              role: "user",
              content: "why did spending spike and suggest where to cut back",
            },
          ],
          currentSpec: makeBaseSpec(),
          anchorCycleSlug: ANCHOR_CYCLE,
          now: () => 1_000,
          cooldownMs: 60_000,
        });

        expect(fetchMock).not.toHaveBeenCalled();
        expect(res.ok).toBe(true);
        if (res.ok) {
          expect(res.fallbackReason).toBe(REPORT_FALLBACK_REASON.OFFLINE);
          expect(res.rejectedOffline).toBe(true);
        }
        expect(isReportLiveCooldownActive(30_000, builderCooldownState)).toBe(
          true,
        );
        expect(isReportLiveCooldownActive(30_000, quickChatCooldownState)).toBe(
          false,
        );
      } finally {
        Object.defineProperty(globalThis, "window", {
          value: originalWindow,
          configurable: true,
        });
        Object.defineProperty(globalThis, "navigator", {
          value: originalNavigator,
          configurable: true,
        });
      }
    });
  });

  describe("probeReportLiveAi", () => {
    it("calls GET /api/ai/reports/status with AbortSignal and clears active cooldown when liveAvailable is true", async () => {
      const fetchMock = vi.fn<typeof fetch>(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                liveAvailable: true,
                reason: AI_REPORT_STATUS_REASON.OK,
              },
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
      );
      globalThis.fetch = fetchMock;
      const cooldownState: AiReportCooldownState = {
        untilMs: Date.now() + 60_000,
        reason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      };

      const res = await probeReportLiveAi({
        anchorCycleSlug: "",
        cooldownState,
        isOnline: () => true,
      });

      expect(res).toEqual({ ok: true });
      expect(isReportLiveCooldownActive(Date.now(), cooldownState)).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe("/api/ai/reports/status");
      expect(init?.method).toBe("GET");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(init?.body).toBeUndefined();
    });

    it("records UPSTREAM_UNAVAILABLE cooldown when MISSING_API_KEY is returned", async () => {
      const fetchMock = vi.fn<typeof fetch>(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                liveAvailable: false,
                reason: AI_REPORT_STATUS_REASON.MISSING_API_KEY,
              },
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
      );
      globalThis.fetch = fetchMock;
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      const res = await probeReportLiveAi({
        cooldownState,
        isOnline: () => true,
        now: () => 1_000,
        cooldownMs: 60_000,
      });

      expect(res).toEqual({
        ok: false,
        reason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      });
      expect(isReportLiveCooldownActive(30_000, cooldownState)).toBe(true);
      expect(cooldownState.reason).toBe(
        REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      );
    });

    it("records UPSTREAM_UNAVAILABLE cooldown when ALL_MODELS_COOLING_DOWN is returned", async () => {
      const fetchMock = vi.fn<typeof fetch>(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                liveAvailable: false,
                reason: AI_REPORT_STATUS_REASON.ALL_MODELS_COOLING_DOWN,
              },
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
      );
      globalThis.fetch = fetchMock;
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      const res = await probeReportLiveAi({
        cooldownState,
        isOnline: () => true,
        now: () => 2_000,
        cooldownMs: 60_000,
      });

      expect(res).toEqual({
        ok: false,
        reason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      });
      expect(isReportLiveCooldownActive(30_000, cooldownState)).toBe(true);
      expect(cooldownState.reason).toBe(
        REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      );
    });

    it("records UPSTREAM_UNAVAILABLE cooldown on non-OK HTTP responses or missing liveAvailable payload", async () => {
      for (const responseFactory of [
        () =>
          new Response(JSON.stringify({ error: "Unavailable" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          }),
        () =>
          new Response(JSON.stringify({ error: "Unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          }),
        () =>
          new Response(JSON.stringify({ data: {} }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        () =>
          new Response("not-json", {
            status: 200,
            headers: { "Content-Type": "text/plain" },
          }),
      ]) {
        globalThis.fetch = vi.fn<typeof fetch>(async () => responseFactory());
        const cooldownState: AiReportCooldownState = {
          untilMs: 0,
          reason: null,
        };

        const res = await probeReportLiveAi({
          cooldownState,
          isOnline: () => true,
          now: () => 3_000,
          cooldownMs: 60_000,
        });

        expect(res).toEqual({
          ok: false,
          reason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        });
        expect(isReportLiveCooldownActive(30_000, cooldownState)).toBe(true);
      }
    });

    it("returns OFFLINE without calling fetch when client is offline", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      const res = await probeReportLiveAi({
        cooldownState,
        isOnline: () => false,
        now: () => 4_000,
        cooldownMs: 60_000,
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(res).toEqual({
        ok: false,
        reason: REPORT_FALLBACK_REASON.OFFLINE,
      });
      expect(isReportLiveCooldownActive(30_000, cooldownState)).toBe(true);
      expect(cooldownState.reason).toBe(REPORT_FALLBACK_REASON.OFFLINE);
    });

    it("records TIMEOUT cooldown on AbortError", async () => {
      globalThis.fetch = vi.fn<typeof fetch>(async () => {
        const abortErr = new Error("Request aborted");
        abortErr.name = "AbortError";
        throw abortErr;
      });
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      const res = await probeReportLiveAi({
        cooldownState,
        isOnline: () => true,
        now: () => 5_000,
        cooldownMs: 60_000,
      });

      expect(res).toEqual({
        ok: false,
        reason: REPORT_FALLBACK_REASON.TIMEOUT,
      });
      expect(isReportLiveCooldownActive(30_000, cooldownState)).toBe(true);
      expect(cooldownState.reason).toBe(REPORT_FALLBACK_REASON.TIMEOUT);
    });

    it("records NETWORK_ERROR cooldown on network rejection", async () => {
      globalThis.fetch = vi.fn<typeof fetch>(async () => {
        throw new TypeError("Failed to fetch");
      });
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      const res = await probeReportLiveAi({
        cooldownState,
        isOnline: () => true,
        now: () => 6_000,
        cooldownMs: 60_000,
      });

      expect(res).toEqual({
        ok: false,
        reason: REPORT_FALLBACK_REASON.NETWORK_ERROR,
      });
      expect(isReportLiveCooldownActive(30_000, cooldownState)).toBe(true);
      expect(cooldownState.reason).toBe(REPORT_FALLBACK_REASON.NETWORK_ERROR);
    });

    it("rethrows external AbortSignal cancellation without recording TIMEOUT cooldown", async () => {
      const externalController = new AbortController();
      globalThis.fetch = vi.fn<typeof fetch>(async (_input, init) => {
        externalController.abort();
        const abortErr = new Error("Aborted externally");
        abortErr.name = "AbortError";
        if (init?.signal?.aborted) {
          throw abortErr;
        }
        throw abortErr;
      });
      const cooldownState: AiReportCooldownState = { untilMs: 0, reason: null };

      await expect(
        probeReportLiveAi({
          cooldownState,
          isOnline: () => true,
          now: () => 7_000,
          cooldownMs: 60_000,
          signal: externalController.signal,
        }),
      ).rejects.toThrow("Aborted externally");

      expect(isReportLiveCooldownActive(30_000, cooldownState)).toBe(false);
      expect(cooldownState.reason).toBeNull();
    });

    it("returns CLARIFY with quickChips for ambiguous total-money prompts in Quick Chat", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const result = await sendQuickReportChatMessage({
        messages: [{ role: "user", content: "how much my total money" }],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        isOnline: () => true,
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.status).toBe("CLARIFY");
        expect(result.data.spec).toBeNull();
        expect(result.data.rows).toHaveLength(0);
        expect(result.quickChips).toEqual([
          "Total spend this month",
          "Spend by category",
          "Spend by payer",
        ]);
      }
    });
  });
});
