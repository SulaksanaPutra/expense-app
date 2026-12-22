// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGroupsRulesForm } from "@/app/(app)/split-groups/hooks/use-groups-rules-form";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
} from "@/types";

function makeGroup() {
  return {
    id: "grp-1",
    name: "Apartment 4B",
    slug: "apartment-4b",
    description: null,
    category: GROUP_CATEGORY.HOME,
    baseCurrency: "USD",
    splitMode: SPLIT_MODE.EQUAL,
    operationalBudgetCents: null,
    billingCycleAnchorDay: 1,
    cycleResetDay: 1,
    autoSettleOnReset: true,
    allowAnyMemberAddExpense: true,
    requireReceiptOver100: false,
    sendCycleCloseReminders: true,
    status: GROUP_STATUS.ACTIVE,
    createdBy: "user-1",
    archivedAt: null,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    currentUserRole: MEMBER_ROLE.ADMIN,
    currentUserStatus: MEMBER_STATUS.ACTIVE,
    totalSpendCents: 0,
    totalSettledCents: 0,
    memberCount: 2,
    pendingInviteCount: 0,
    outstandingBalanceCents: 0,
    unsettledExpenseCount: 0,
    latestActivityAt: null,
    members: [
      {
        id: "mem-1",
        groupId: "grp-1",
        userId: "user-1",
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
        sharePercentage: 50,
        shareUnits: 1,
        joinedAt: "2026-12-01T00:00:00Z",
        isCurrentUser: true,
        user: {
          id: "user-1",
          fullName: "Alex",
          email: "alex@example.com",
          avatarUrl: null,
        },
        balanceCents: 0,
        paidCents: 0,
        shareCents: 0,
      },
      {
        id: "mem-2",
        groupId: "grp-1",
        userId: "user-2",
        role: MEMBER_ROLE.MEMBER,
        status: MEMBER_STATUS.ACTIVE,
        sharePercentage: 50,
        shareUnits: 1,
        joinedAt: "2026-12-01T00:00:00Z",
        isCurrentUser: false,
        user: {
          id: "user-2",
          fullName: "Jordan",
          email: "jordan@example.com",
          avatarUrl: null,
        },
        balanceCents: 0,
        paidCents: 0,
        shareCents: 0,
      },
    ],
    pendingInvites: [],
  };
}

describe("useGroupsRulesForm partial-failure handling", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reconciles group state and reports settings failure when PATCH /groups succeeds and PATCH /settings fails", async () => {
    const group = makeGroup();
    const onRulesSaved = vi.fn();
    const onNotify = vi.fn();

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/settings")) {
        return new Response(
          JSON.stringify({ error: "Settings service unavailable" }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            id: group.id,
            name: "Renamed Group",
            slug: group.slug,
            category: group.category,
            baseCurrency: group.baseCurrency,
            splitMode: group.splitMode,
            operationalBudgetCents: group.operationalBudgetCents,
            billingCycleAnchorDay: group.billingCycleAnchorDay,
            cycleResetDay: group.cycleResetDay,
            status: group.status,
            createdBy: group.createdBy,
            createdAt: group.createdAt,
            updatedAt: "2026-12-10T00:00:00Z",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() =>
      useGroupsRulesForm({
        group: group as never,
        canEdit: true,
        onRulesSaved,
        onNotify,
      }),
    );

    act(() => {
      result.current.setGroupName("Renamed Group");
      result.current.setRequireReceiptOver100(true);
    });

    let ok = true;
    await act(async () => {
      ok = await result.current.flushPendingSave();
    });

    expect(ok).toBe(false);
    expect(onRulesSaved).toHaveBeenCalledTimes(1);
    expect(onRulesSaved.mock.calls[0][0].name).toBe("Renamed Group");
    expect(onRulesSaved.mock.calls[0][0].requireReceiptOver100).toBe(false);
    expect(result.current.autoSaveStatus).toBe("error");
    expect(result.current.validationError).toContain("Group details saved");
    expect(result.current.validationError).toContain("group settings failed");
    expect(onNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: "error",
        title: "Partial auto-save failure",
      }),
    );
  });

  it("reconciles settings state and reports group failure when PATCH /groups rejects and PATCH /settings succeeds", async () => {
    const group = makeGroup();
    const onRulesSaved = vi.fn();
    const onNotify = vi.fn();

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/settings")) {
        return new Response(
          JSON.stringify({
            data: {
              groupId: group.id,
              autoSettleOnReset: true,
              allowAnyMemberAddExpense: true,
              requireReceiptOver100: true,
              sendCycleCloseReminders: true,
              updatedAt: "2026-12-10T00:00:00Z",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error("Connection reset");
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() =>
      useGroupsRulesForm({
        group: group as never,
        canEdit: true,
        onRulesSaved,
        onNotify,
      }),
    );

    act(() => {
      result.current.setGroupName("Renamed Group");
      result.current.setRequireReceiptOver100(true);
    });

    let ok = true;
    await act(async () => {
      ok = await result.current.flushPendingSave();
    });

    expect(ok).toBe(false);
    expect(onRulesSaved).toHaveBeenCalledTimes(1);
    expect(onRulesSaved.mock.calls[0][0].name).toBe("Apartment 4B");
    expect(onRulesSaved.mock.calls[0][0].requireReceiptOver100).toBe(true);
    expect(result.current.autoSaveStatus).toBe("error");
    expect(result.current.validationError).toContain("Group settings saved");
    expect(result.current.validationError).toContain("group details failed");
    expect(result.current.validationError).toContain("Connection reset");
  });

  it("does not call onRulesSaved when both PATCH calls fail", async () => {
    const group = makeGroup();
    const onRulesSaved = vi.fn();
    const onNotify = vi.fn();

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() =>
      useGroupsRulesForm({
        group: group as never,
        canEdit: true,
        onRulesSaved,
        onNotify,
      }),
    );

    act(() => {
      result.current.setGroupName("Renamed Group");
    });

    let ok = true;
    await act(async () => {
      ok = await result.current.flushPendingSave();
    });

    expect(ok).toBe(false);
    expect(onRulesSaved).not.toHaveBeenCalled();
    expect(result.current.autoSaveStatus).toBe("error");
    expect(onNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: "error",
        title: "Auto-save failed",
      }),
    );
  });
});
