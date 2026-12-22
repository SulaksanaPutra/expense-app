import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCollectionResponse } from "../helpers/mock-api-response";
import type {
  HelperChatResponse,
  HelperPageSnapshotRequest,
  HelperStatusResponse,
} from "@/dto/ai-helper";
import {
  GROUP_STATUS,
  HELPER_FALLBACK_REASON,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  HELPER_RESPONSE_SOURCE,
  HELPER_STATUS_REASON,
  MEMBER_ROLE,
} from "@/types";
import {
  HELPER_CLIENT_MESSAGES,
  isHelperLiveCooldownActive,
  probeLiveAi,
  resetHelperLiveCooldown,
  sendHelperChatMessage,
  type HelperCooldownState,
} from "@/components/shell/utils/ai-helper-client";

const snapshot: HelperPageSnapshotRequest = {
  pageId: HELPER_PAGE_ID.DASHBOARD,
  pathname: "/dashboard",
  activeGroupId: "11111111-1111-4111-8111-111111111111",
  activeGroupName: "Apt 4B Roommates",
  activeGroupStatus: GROUP_STATUS.ACTIVE,
  currentUserRole: MEMBER_ROLE.ADMIN,
  cycleSlug: "2026-12",
  currency: "USD",
  isCycleLocked: false,
  visibleKpis: [],
  activeFilterSummary: null,
  groups: [],
  expenses: [],
  settlements: [],
  settlementHandles: [],
};

const liveChatBody: HelperChatResponse = {
  data: {
    kind: HELPER_RESPONSE_KIND.EXPLANATION,
    message: "Live Gemini answer.",
    capabilities: [],
    followUpChips: [],
    actionProposal: null,
    actionPreviewFields: [],
    redirectProposal: null,
  },
};

describe("ai-helper-client", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetHelperLiveCooldown();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetHelperLiveCooldown();
    vi.restoreAllMocks();
  });

  it("exposes plain-text offline notice copy (not badge-only 'Live AI offline') and Reconnect labels", () => {
    const expectedPlainText =
      "Live AI is currently offline. You can still inspect the page and run guided actions locally.";
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL).toBe(
      expectedPlainText,
    );
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_MODE_ACTIVE_LABEL).toBe(
      expectedPlainText,
    );
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL).not.toBe(
      "Live AI offline",
    );
    expect(HELPER_CLIENT_MESSAGES.RETRY_LIVE_LABEL).toBe("Reconnect");
    expect(HELPER_CLIENT_MESSAGES.RECONNECTING_LABEL).toBe("Reconnecting...");
    expect(HELPER_CLIENT_MESSAGES.STILL_OFFLINE_LABEL).toBe("Still offline");
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_OFFLINE_NOTICE).not.toContain("•");
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_OFFLINE_NOTICE).not.toContain("·");
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_UNAVAILABLE_NOTICE).not.toContain(
      "•",
    );
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_TIMEOUT_NOTICE).not.toContain("•");
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_NETWORK_NOTICE).not.toContain("•");
  });

  describe("probeLiveAi", () => {
    it("calls GET /api/ai-helper/status and clears cooldown when liveAvailable is true", async () => {
      const statusBody: HelperStatusResponse = {
        data: { liveAvailable: true, reason: HELPER_STATUS_REASON.OK },
      };
      const fetchMock = vi.fn<
        (url: string, init?: RequestInit) => Promise<Response>
      >(
        async () =>
          new Response(JSON.stringify(statusBody), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: HelperCooldownState = {
        untilMs: Date.now() + 60_000,
        reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      };

      const res = await probeLiveAi(snapshot, {
        cooldownState,
        isOnline: () => true,
      });
      expect(res).toEqual({ ok: true });
      expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("/api/ai-helper/status");
      expect(init?.method).toBe("GET");
    });

    it("returns UPSTREAM_UNAVAILABLE and keeps cooldown when liveAvailable is false", async () => {
      const statusBody: HelperStatusResponse = {
        data: {
          liveAvailable: false,
          reason: HELPER_STATUS_REASON.MISSING_API_KEY,
        },
      };
      const fetchMock = vi.fn<
        (url: string, init?: RequestInit) => Promise<Response>
      >(
        async () =>
          new Response(JSON.stringify(statusBody), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

      const res = await probeLiveAi(snapshot, {
        cooldownState,
        isOnline: () => true,
      });
      expect(res).toEqual({
        ok: false,
        reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      });
      expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("/api/ai-helper/status");
      expect(init?.method).toBe("GET");
    });

    it("returns ok: false with OFFLINE when navigator is offline without calling fetch", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

      const res = await probeLiveAi(snapshot, {
        cooldownState,
        isOnline: () => false,
      });
      expect(res).toEqual({
        ok: false,
        reason: HELPER_FALLBACK_REASON.OFFLINE,
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(true);
    });

    it("returns UPSTREAM_UNAVAILABLE on 503 and NETWORK_ERROR on rejection", async () => {
      const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

      globalThis.fetch = vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "Down" }), { status: 503 }),
      ) as unknown as typeof fetch;
      expect(
        await probeLiveAi(snapshot, { cooldownState, isOnline: () => true }),
      ).toEqual({
        ok: false,
        reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      });

      globalThis.fetch = vi.fn(async () => {
        throw new TypeError("Network down");
      }) as unknown as typeof fetch;
      expect(
        await probeLiveAi(snapshot, { cooldownState, isOnline: () => true }),
      ).toEqual({
        ok: false,
        reason: HELPER_FALLBACK_REASON.NETWORK_ERROR,
      });
    });
  });

  describe("deterministic-first routing in sendHelperChatMessage", () => {
    it("skips fetch and returns fallbackReason: null for HANDLED turns when live AI is healthy", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

      const result = await sendHelperChatMessage({
        request: {
          message: "Explain debt simplification",
          pageSnapshot: snapshot,
          history: [],
        },
        cooldownState,
        isOnline: () => true,
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.responseSource).toBe(HELPER_RESPONSE_SOURCE.INTERNAL);
        expect(result.fallbackReason).toBeNull();
      }
    });

    it("falls back to POST /api/ai-helper/chat for UNRECOGNIZED and OUT_OF_SCOPE turns", async () => {
      for (const message of [
        "explain balances",
        "summary",
        "compare month over month trends",
      ]) {
        const fetchMock = vi.fn<
          (url: string, init?: RequestInit) => Promise<Response>
        >(
          async () =>
            new Response(JSON.stringify(liveChatBody), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
        );
        globalThis.fetch = fetchMock as unknown as typeof fetch;
        const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

        const result = await sendHelperChatMessage({
          request: { message, pageSnapshot: snapshot, history: [] },
          cooldownState,
          isOnline: () => true,
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("/api/ai-helper/chat");
        expect(init?.method).toBe("POST");
        expect(result.ok).toBe(true);
        if (result.ok) {
          expect(result.responseSource).toBe(HELPER_RESPONSE_SOURCE.GEMINI);
          expect(result.fallbackReason).toBeNull();
        }
      }
    });

    it("routes preferLiveForRetweak straight to AI-live with handoffContext", async () => {
      const fetchMock = vi.fn<
        (url: string, init?: RequestInit) => Promise<Response>
      >(
        async () =>
          new Response(JSON.stringify(liveChatBody), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };
      const handoffContext = {
        activeProposal: {
          actionType: "CREATE_EXPENSE" as const,
          title: "Create expense",
          payloadJson: JSON.stringify({ amountCents: 1500 }),
          previewFields: [{ label: "Amount", value: "$15.00" }],
          source: HELPER_RESPONSE_SOURCE.INTERNAL,
        },
      };

      const result = await sendHelperChatMessage({
        request: {
          message: "Explain debt simplification",
          pageSnapshot: snapshot,
          history: [],
          handoffContext,
        },
        preferLiveForRetweak: true,
        cooldownState,
        isOnline: () => true,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("/api/ai-helper/chat");
      expect(JSON.parse(String(init?.body))).toMatchObject({ handoffContext });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.responseSource).toBe(HELPER_RESPONSE_SOURCE.GEMINI);
      }
    });

    it("keeps danger-zone guard local even when preferLiveForRetweak is true", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

      const result = await sendHelperChatMessage({
        request: {
          message: "delete my account",
          pageSnapshot: snapshot,
          history: [],
        },
        preferLiveForRetweak: true,
        cooldownState,
        isOnline: () => true,
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.responseSource).toBe(HELPER_RESPONSE_SOURCE.INTERNAL);
        expect(result.fallbackReason).toBeNull();
      }
    });

    it("returns local fallback during active cooldown or offline for UNRECOGNIZED turns", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const activeCooldown: HelperCooldownState = {
        untilMs: 999_999,
        reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      };

      const cooled = await sendHelperChatMessage({
        request: {
          message: "explain balances",
          pageSnapshot: snapshot,
          history: [],
        },
        cooldownState: activeCooldown,
        now: () => 1_000,
        isOnline: () => true,
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(cooled.ok).toBe(true);
      if (cooled.ok) {
        expect(cooled.responseSource).toBe(HELPER_RESPONSE_SOURCE.INTERNAL);
        expect(cooled.fallbackReason).toBe(
          HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        );
      }

      const offlineState: HelperCooldownState = { untilMs: 0, reason: null };
      const offline = await sendHelperChatMessage({
        request: {
          message: "explain balances",
          pageSnapshot: snapshot,
          history: [],
        },
        cooldownState: offlineState,
        now: () => 1_000,
        isOnline: () => false,
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(offline.ok).toBe(true);
      if (offline.ok) {
        expect(offline.responseSource).toBe(HELPER_RESPONSE_SOURCE.INTERNAL);
        expect(offline.fallbackReason).toBe(HELPER_FALLBACK_REASON.OFFLINE);
      }
      expect(isHelperLiveCooldownActive(2_000, offlineState)).toBe(true);
    });

    it("preserves no-fallback behavior on 429, 401, and 403", async () => {
      for (const status of [429, 401, 403]) {
        const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };
        globalThis.fetch = vi.fn(
          async () =>
            new Response(JSON.stringify({ error: `HTTP ${status}` }), {
              status,
              headers: { "Content-Type": "application/json" },
            }),
        ) as unknown as typeof fetch;

        const result = await sendHelperChatMessage({
          request: {
            message: "explain balances",
            pageSnapshot: snapshot,
            history: [],
          },
          cooldownState,
          isOnline: () => true,
        });

        expect(result.ok).toBe(false);
        expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(
          false,
        );
      }
    });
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
