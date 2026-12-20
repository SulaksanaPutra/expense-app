import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import {
  GROUP_STATUS,
  HELPER_FALLBACK_REASON,
  HELPER_PAGE_ID,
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
    };

    const res = await probeLiveAi(snapshot, { cooldownState, isOnline: () => true });
    expect(res).toEqual({ ok: true });
    expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(false);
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

  it("probeLiveAi returns UPSTREAM_UNAVAILABLE on 503 and NETWORK_ERROR on rejection", async () => {
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ error: "Down" }), { status: 503 }),
    ) as unknown as typeof fetch;
    expect(await probeLiveAi(snapshot, { cooldownState, isOnline: () => true })).toEqual({
      ok: false,
      reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
    });

    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("Network down");
    }) as unknown as typeof fetch;
    expect(await probeLiveAi(snapshot, { cooldownState, isOnline: () => true })).toEqual({
      ok: false,
      reason: HELPER_FALLBACK_REASON.NETWORK_ERROR,
    });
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
