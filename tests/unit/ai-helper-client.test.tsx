import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import {
  GROUP_STATUS,
  HELPER_FALLBACK_REASON,
  HELPER_LIMITS,
  HELPER_PAGE_ID,
  MEMBER_ROLE,
} from "@/types";
import {
  HELPER_CLIENT_LIMITS,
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

  it("aligns client timeout (45s) above server total deadline (35s)", () => {
    expect(HELPER_CLIENT_LIMITS.CLIENT_TIMEOUT_MS).toBe(45_000);
    expect(HELPER_LIMITS.TOTAL_DEADLINE_MS).toBe(35_000);
    expect(HELPER_LIMITS.GEMINI_TIMEOUT_MS).toBe(15_000);
    expect(HELPER_CLIENT_LIMITS.CLIENT_TIMEOUT_MS).toBeGreaterThan(
      HELPER_LIMITS.TOTAL_DEADLINE_MS,
    );
  });

  it("exposes plain-text offline notice copy (not badge-only 'Live AI offline') and Reconnect labels", () => {
    const expectedPlainText =
      "Live AI is currently offline. You can still inspect the page and run guided actions locally.";
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL).toBe(expectedPlainText);
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_MODE_ACTIVE_LABEL).toBe(expectedPlainText);
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL).not.toBe("Live AI offline");
    expect(HELPER_CLIENT_MESSAGES.RETRY_LIVE_LABEL).toBe("Reconnect");
    expect(HELPER_CLIENT_MESSAGES.RECONNECTING_LABEL).toBe("Reconnecting...");
    expect(HELPER_CLIENT_MESSAGES.STILL_OFFLINE_LABEL).toBe("Still offline");
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_OFFLINE_NOTICE).not.toContain("•");
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_OFFLINE_NOTICE).not.toContain("·");
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_UNAVAILABLE_NOTICE).not.toContain("•");
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_TIMEOUT_NOTICE).not.toContain("•");
    expect(HELPER_CLIENT_MESSAGES.INTERNAL_NETWORK_NOTICE).not.toContain("•");
  });

  it("probeLiveAi returns ok: true and clears cooldown on 200", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: {} }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const cooldownState: HelperCooldownState = {
      untilMs: Date.now() + 60_000,
      reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      consecutiveFailures: 2,
    };

    const res = await probeLiveAi(snapshot, { cooldownState, isOnline: () => true });
    expect(res).toEqual({ ok: true });
    expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(false);
    expect(cooldownState.consecutiveFailures).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("probeLiveAi returns ok: false with OFFLINE when navigator is offline without calling fetch", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

    const res = await probeLiveAi(snapshot, { cooldownState, isOnline: () => false });
    expect(res).toEqual({ ok: false, reason: HELPER_FALLBACK_REASON.OFFLINE });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(true);
  });

  it("probeLiveAi does not lock cooldown on 401, 403, or 429", async () => {
    for (const status of [401, 403, 429]) {
      const cooldownState: HelperCooldownState = { untilMs: 0, reason: null, consecutiveFailures: 0 };
      globalThis.fetch = vi.fn(
        async () => new Response(JSON.stringify({ error: `HTTP ${status}` }), { status }),
      ) as unknown as typeof fetch;

      const res = await probeLiveAi(snapshot, { cooldownState, isOnline: () => true });
      expect(res).toEqual({ ok: false, reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE });
      expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(false);
      expect(cooldownState.consecutiveFailures).toBe(0);
    }
  });

  it("probeLiveAi returns UPSTREAM_UNAVAILABLE on 503 and NETWORK_ERROR on rejection", async () => {
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ error: "Down" }), { status: 503 }),
    ) as unknown as typeof fetch;
    expect(await probeLiveAi(snapshot, { cooldownState, isOnline: () => true })).toEqual({
      ok: false,
      reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
    });
    expect(cooldownState.consecutiveFailures).toBe(1);

    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("Network down");
    }) as unknown as typeof fetch;
    expect(await probeLiveAi(snapshot, { cooldownState, isOnline: () => true })).toEqual({
      ok: false,
      reason: HELPER_FALLBACK_REASON.NETWORK_ERROR,
    });
    expect(cooldownState.consecutiveFailures).toBe(2);
  });

  it("applies progressive cooldown (15s, 30s, 60s) and resets on success", async () => {
    let fakeNow = 1_000_000;
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ error: "Down" }), { status: 503 }),
    ) as unknown as typeof fetch;

    await sendHelperChatMessage({
      request: { message: "Test 1", pageSnapshot: snapshot, history: [] },
      cooldownState,
      now: () => fakeNow,
      isOnline: () => true,
      forceLive: true,
    });
    expect(cooldownState.consecutiveFailures).toBe(1);
    expect(cooldownState.untilMs - fakeNow).toBe(15_000);

    fakeNow += 15_000;
    await sendHelperChatMessage({
      request: { message: "Test 2", pageSnapshot: snapshot, history: [] },
      cooldownState,
      now: () => fakeNow,
      isOnline: () => true,
      forceLive: true,
    });
    expect(cooldownState.consecutiveFailures).toBe(2);
    expect(cooldownState.untilMs - fakeNow).toBe(30_000);

    fakeNow += 30_000;
    await sendHelperChatMessage({
      request: { message: "Test 3", pageSnapshot: snapshot, history: [] },
      cooldownState,
      now: () => fakeNow,
      isOnline: () => true,
      forceLive: true,
    });
    expect(cooldownState.consecutiveFailures).toBe(3);
    expect(cooldownState.untilMs - fakeNow).toBe(60_000);

    fakeNow += 60_000;
    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ data: { kind: "EXPLANATION", message: "ok", capabilities: [], followUpChips: [], actionProposal: null, actionPreviewFields: [], redirectProposal: null } }), { status: 200 }),
    ) as unknown as typeof fetch;
    const success = await sendHelperChatMessage({
      request: { message: "Test 4", pageSnapshot: snapshot, history: [] },
      cooldownState,
      now: () => fakeNow,
      isOnline: () => true,
    });
    expect(success.ok).toBe(true);
    expect(cooldownState.consecutiveFailures).toBe(0);
    expect(cooldownState.untilMs).toBe(0);
  });

  it("does not poison cooldown when aborted by caller signal", async () => {
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null, consecutiveFailures: 0 };
    const callerController = new AbortController();

    globalThis.fetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
          callerController.abort();
        }),
    ) as unknown as typeof fetch;

    const result = await sendHelperChatMessage({
      request: { message: "Cancel me", pageSnapshot: snapshot, history: [] },
      cooldownState,
      signal: callerController.signal,
      isOnline: () => true,
    });

    expect(result.ok).toBe(false);
    expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(false);
    expect(cooldownState.consecutiveFailures).toBe(0);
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
        request: { message: "Explain this page", pageSnapshot: snapshot, history: [] },
        cooldownState,
        isOnline: () => true,
      });

      expect(result.ok).toBe(false);
      expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(false);
    }
  });
});
