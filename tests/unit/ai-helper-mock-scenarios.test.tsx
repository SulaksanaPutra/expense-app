// @vitest-environment jsdom
import React from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FloatingPanel } from "@/components/ui/floating-panel";
import {
  isHelperLiveCooldownActive,
  probeLiveAi,
  resetHelperLiveCooldown,
  sendHelperChatMessage,
  type HelperCooldownState,
} from "@/components/shell/utils/ai-helper-client";
import { detectEditFlowIntent } from "@/components/shell/utils/ai-helper-edit-flow";
import { generateInternalHelperTurn } from "@/components/shell/utils/ai-helper-internal";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { matchHelperFlowOption } from "@/utils/ai-helper-shared";
import {
  HELPER_INTERNAL_TURN_STATUS,
  HELPER_UI_INTENT_PATTERN_SOURCE,
  HELPER_UI_REGEX_FLAGS,
} from "@/utils/ai-helper-ui-types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";

const EXPENSES_SNAPSHOT: HelperPageSnapshotRequest = {
  pageId: "expenses",
  pathname: "/expenses",
  activeGroupId: GROUP_ID,
  activeGroupName: "Household",
  activeGroupStatus: "ACTIVE",
  currentUserRole: "ADMIN",
  currency: "USD",
  cycleSlug: "2026-12",
  isCycleLocked: false,
  visibleKpis: [],
  activeFilterSummary: null,
  expenses: [],
  groups: [],
  settlements: [],
  settlementHandles: [],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ai-helper-v2 regression scenarios", () => {
  it("applies shrink-0 to FloatingPanel header/footer and min-h-0 flex-1 to body", () => {
    render(
      <FloatingPanel
        open
        onClose={() => undefined}
        title="LedgerSplit Helper"
        testId="helper-panel"
        footer={<div>Footer content</div>}
      >
        <div>Body content</div>
      </FloatingPanel>,
    );

    const panel = screen.getByTestId("helper-panel");
    const header = panel.querySelector("header");
    const body = screen.getByTestId("helper-panel-body");
    const footer = screen.getByTestId("helper-panel-footer");

    expect(header?.className).toContain("shrink-0");
    expect(body.className).toContain("min-h-0");
    expect(body.className).toContain("flex-1");
    expect(footer.className).toContain("shrink-0");
  });

  it("matches guided flow options unambiguously by token/substring", () => {
    const options = [
      { label: "Groceries", value: "Groceries" },
      { label: "Dining & Social", value: "Dining & Social" },
      { label: "Travel & Fuel", value: "Travel & Fuel" },
    ];

    expect(matchHelperFlowOption("dining", options)?.value).toBe(
      "Dining & Social",
    );
    expect(matchHelperFlowOption("social", options)?.value).toBe(
      "Dining & Social",
    );
    expect(matchHelperFlowOption("&", options)).toBeNull();
  });

  it("hydrates Dining & Social slot for 'can you add expense for dining'", () => {
    const outcome = generateInternalHelperTurn({
      message: "can you add expense for dining",
      pageSnapshot: EXPENSES_SNAPSHOT,
      history: [],
    });

    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(outcome.result.nextSession?.action).toBe("CREATE_EXPENSE");
    expect(outcome.result.nextSession?.values.category).toBe("Dining & Social");
  });

  it("recognizes polite phrasing in detectEditFlowIntent", () => {
    expect(
      detectEditFlowIntent("can you edit the expense for me", "expenses"),
    ).toBe("EDIT_EXPENSE");
    expect(detectEditFlowIntent("please update an expense", "expenses")).toBe(
      "EDIT_EXPENSE",
    );
  });

  it("maps HTTP 403 GROUP_MEMBER_REQUIRED to actionable stale-group recovery", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "GROUP_MEMBER_REQUIRED",
          error: "Group membership required.",
        }),
        {
          status: 403,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    const res = await sendHelperChatMessage({
      request: {
        message: "hello",
        pageSnapshot: EXPENSES_SNAPSHOT,
        history: [],
      },
      forceLive: true,
      isOnline: () => true,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.title).toBe("Group access expired");
      expect(res.description).toContain("Group membership required.");
    }
  });

  it("HLP-14: cancels locally when preferLiveForRetweak is true and user sends cancel", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const res = await sendHelperChatMessage({
      request: {
        message: "cancel",
        pageSnapshot: EXPENSES_SNAPSHOT,
        history: [],
      },
      guidedSession: null,
      preferLiveForRetweak: true,
      isOnline: () => true,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.responseSource).toBe("INTERNAL");
      expect(res.data.message).toContain("Cancelled");
    }
  });

  it("HLP-06 & HLP-03: strips ISO date before parsing amount and includes expenseDate in proposal", () => {
    const outcome = generateInternalHelperTurn({
      message: 'add expense 2026-12-20 "Team Lunch" $45',
      pageSnapshot: EXPENSES_SNAPSHOT,
      history: [],
    });

    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(outcome.result.reply.kind).toBe("ACTION_PROPOSAL");

    const payload = JSON.parse(
      outcome.result.reply.actionProposal?.payloadJson ?? "{}",
    );
    expect(payload.amountCents).toBe(4500);
    expect(payload.expenseDate).toBe("2026-12-20");
    expect(payload.description).toBe("Team Lunch");
    expect(payload.category).toBe("Dining & Social");
    expect(outcome.result.reply.actionPreviewFields).toContainEqual({
      label: "Date",
      value: "2026-12-20",
    });
  });

  it("HLP-11: blocks modified delete expense phrasing in DANGER_ZONE", () => {
    const dangerRe = new RegExp(
      HELPER_UI_INTENT_PATTERN_SOURCE.DANGER_ZONE,
      HELPER_UI_REGEX_FLAGS.CASE_INSENSITIVE,
    );
    expect(dangerRe.test("delete the last expense")).toBe(true);

    const outcome = generateInternalHelperTurn({
      message: "delete the last expense",
      pageSnapshot: EXPENSES_SNAPSHOT,
      history: [],
    });
    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(outcome.result.reply.kind).toBe("EXPLANATION");
    expect(outcome.result.reply.actionProposal).toBeNull();
  });

  it("HLP-05: supports shorthand 'log coffee 6.50' on the expenses page", () => {
    const outcome = generateInternalHelperTurn({
      message: "log coffee 6.50",
      pageSnapshot: EXPENSES_SNAPSHOT,
      history: [],
    });

    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(outcome.result.reply.kind).toBe("ACTION_PROPOSAL");

    const payload = JSON.parse(
      outcome.result.reply.actionProposal?.payloadJson ?? "{}",
    );
    expect(payload.description).toBe("coffee");
    expect(payload.amountCents).toBe(650);
    expect(payload.category).toBe("Dining & Social");
  });

  it("HLP-36: does not invert negative amounts into positive expense proposals", () => {
    const inputs = [
      'add expense -50 "Refund"',
      'add expense -$50 "Refund"',
      'add expense USD -50 "Refund"',
    ];

    for (const message of inputs) {
      const outcome = generateInternalHelperTurn({
        message,
        pageSnapshot: EXPENSES_SNAPSHOT,
        history: [],
      });

      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(outcome.result.reply.kind).not.toBe("ACTION_PROPOSAL");
      expect(outcome.result.reply.actionProposal).toBeNull();
      expect(outcome.result.nextSession?.values.amountCents).toBeUndefined();
    }
  });

  it("HLP-40: returns canonical local cancel explanation for retweak cancel", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    for (const message of ["cancel", "stop", "exit", "never mind"]) {
      const res = await sendHelperChatMessage({
        request: {
          message,
          pageSnapshot: EXPENSES_SNAPSHOT,
          history: [],
        },
        guidedSession: null,
        preferLiveForRetweak: true,
        isOnline: () => true,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.responseSource).toBe("INTERNAL");
        expect(res.data.kind).toBe("EXPLANATION");
        expect(res.data.message).toBe(
          "Cancelled. What would you like to do next?",
        );
      }
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("HLP-49: preserves 60s cooldown backoff when probeLiveAi fails after 3 failures", async () => {
    const baseNow = 1_700_000_000_000;
    const cooldownState: HelperCooldownState = {
      untilMs: 0,
      reason: null,
      consecutiveFailures: 0,
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            code: "AI_SERVICE_UNAVAILABLE",
            error: "Unavailable",
          }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    vi.spyOn(Date, "now").mockReturnValue(baseNow);

    await probeLiveAi(EXPENSES_SNAPSHOT, {
      cooldownState,
      isOnline: () => true,
    });
    expect(cooldownState.consecutiveFailures).toBe(1);
    expect(cooldownState.untilMs - baseNow).toBe(15_000);

    await probeLiveAi(EXPENSES_SNAPSHOT, {
      cooldownState,
      isOnline: () => true,
    });
    expect(cooldownState.consecutiveFailures).toBe(2);
    expect(cooldownState.untilMs - baseNow).toBe(30_000);

    await probeLiveAi(EXPENSES_SNAPSHOT, {
      cooldownState,
      isOnline: () => true,
    });
    expect(cooldownState.consecutiveFailures).toBe(3);
    expect(cooldownState.untilMs - baseNow).toBe(60_000);

    const fourth = await probeLiveAi(EXPENSES_SNAPSHOT, {
      cooldownState,
      isOnline: () => true,
    });
    expect(fourth).toEqual({
      ok: false,
      reason: "UPSTREAM_UNAVAILABLE",
    });
    expect(cooldownState.consecutiveFailures).toBe(4);
    expect(cooldownState.untilMs - baseNow).toBe(60_000);
    expect(isHelperLiveCooldownActive(baseNow + 59_000, cooldownState)).toBe(
      true,
    );

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { liveAvailable: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const recovered = await probeLiveAi(EXPENSES_SNAPSHOT, {
      cooldownState,
      isOnline: () => true,
    });
    expect(recovered).toEqual({ ok: true });
    expect(cooldownState.consecutiveFailures).toBe(0);
    expect(cooldownState.untilMs).toBe(0);

    resetHelperLiveCooldown(cooldownState);
  });
});
