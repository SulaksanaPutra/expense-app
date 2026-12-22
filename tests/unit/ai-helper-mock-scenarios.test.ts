import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HelperChatRequest,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import {
  GROUP_STATUS,
  HELPER_INTERNAL_TURN_STATUS,
  HELPER_PAGE_ID,
  MEMBER_ROLE,
} from "@/types";
import {
  resetHelperLiveCooldown,
  sendHelperChatMessage,
  type HelperCooldownState,
} from "@/components/shell/utils/ai-helper-client";
import { detectEditFlowIntent } from "@/components/shell/utils/ai-helper-edit-flow";
import { generateInternalHelperTurn } from "@/components/shell/utils/ai-helper-internal";
import { FloatingPanel } from "@/components/ui/floating-panel";
import { matchHelperFlowOption } from "@/utils/ai-helper-shared";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const EXPENSE_ID_1 = "33333333-3333-4333-8333-333333333333";

const EXPENSE_CATEGORY_OPTIONS = [
  { label: "Groceries", value: "Groceries" },
  { label: "Housing & Utilities", value: "Housing & Utilities" },
  { label: "Dining & Social", value: "Dining & Social" },
  { label: "Travel & Fuel", value: "Travel & Fuel" },
  { label: "Supplies & Misc", value: "Supplies & Misc" },
  { label: "Entertainment", value: "Entertainment" },
  { label: "General", value: "General" },
] as const;

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: HELPER_PAGE_ID.EXPENSES,
    pathname: "/expenses",
    activeGroupId: GROUP_ID,
    activeGroupName: "Apt 4B Roommates",
    activeGroupStatus: GROUP_STATUS.ACTIVE,
    currentUserRole: MEMBER_ROLE.ADMIN,
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [],
    activeFilterSummary: null,
    groups: [{ id: GROUP_ID, name: "Apt 4B Roommates", status: "ACTIVE" }],
    expenses: [
      { id: EXPENSE_ID_1, description: "Sushi Dinner", amountCents: 6550 },
    ],
    settlements: [],
    settlementHandles: [],
    ...overrides,
  };
}

function makeRequest(
  message: string,
  snapshotOverrides: Partial<HelperPageSnapshotRequest> = {},
): HelperChatRequest {
  return {
    message,
    pageSnapshot: makeSnapshot(snapshotOverrides),
    history: [],
  };
}

describe("ai-helper mock screenshot scenarios", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetHelperLiveCooldown();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetHelperLiveCooldown();
    vi.restoreAllMocks();
  });

  it("prefills category 'Dining & Social' for 'can you add expense for dining' through Step 3 of 4", () => {
    const start = generateInternalHelperTurn(
      makeRequest("can you add expense for dining"),
    );

    expect(start.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(start.result.nextSession?.action).toBe("CREATE_EXPENSE");
    expect(start.result.nextSession?.stepIndex).toBe(0);
    expect(start.result.nextSession?.values).toMatchObject({
      category: "Dining & Social",
      categoryLabel: "Dining & Social",
    });

    const afterDesc = generateInternalHelperTurn(
      makeRequest("Team lunch"),
      start.result.nextSession,
    );
    expect(afterDesc.result.nextSession?.stepIndex).toBe(1);

    const afterAmount = generateInternalHelperTurn(
      makeRequest("45.00"),
      afterDesc.result.nextSession,
    );
    expect(afterAmount.result.nextSession?.stepIndex).toBe(2);
    expect(afterAmount.result.promptMeta?.fieldLabel).toBe("Category");
    expect(afterAmount.result.promptMeta?.defaultValue).toBe("Dining & Social");
  });

  it("prefills clean partial amount/date slots without mistaking ISO date for amount", () => {
    const outcome = generateInternalHelperTurn(
      makeRequest("add expense for social on 2026-12-15"),
    );

    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(outcome.result.nextSession?.values).toMatchObject({
      category: "Dining & Social",
      expenseDate: "2026-12-15",
    });
    expect(outcome.result.nextSession?.values.amountCents).toBeUndefined();
  });

  it("detects polite and conversational edit intents", () => {
    expect(
      detectEditFlowIntent("can you edit the expense for me", "expenses"),
    ).toBe("EDIT_EXPENSE");
    expect(detectEditFlowIntent("please edit an expense", "expenses")).toBe(
      "EDIT_EXPENSE",
    );
    expect(
      detectEditFlowIntent("could you update my split group please?", "split-groups"),
    ).toBe("EDIT_GROUP");
    expect(
      detectEditFlowIntent("please change my payout handle", "settings"),
    ).toBe("EDIT_SETTLEMENT_HANDLE");

    const turn = generateInternalHelperTurn(
      makeRequest("can you edit the expense for me"),
    );
    expect(turn.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(turn.result.nextSession?.action).toBe("EDIT_EXPENSE");
  });

  it("matches option labels unambiguously and rejects ambiguous tokens", () => {
    expect(
      matchHelperFlowOption("dining", EXPENSE_CATEGORY_OPTIONS),
    ).toEqual({ label: "Dining & Social", value: "Dining & Social" });
    expect(
      matchHelperFlowOption("travel", EXPENSE_CATEGORY_OPTIONS),
    ).toEqual({ label: "Travel & Fuel", value: "Travel & Fuel" });

    expect(matchHelperFlowOption("&", EXPENSE_CATEGORY_OPTIONS)).toBeNull();
    expect(
      matchHelperFlowOption("expense", [
        { label: "Expense A", value: "a" },
        { label: "Expense B", value: "b" },
      ]),
    ).toBeNull();
  });

  it("returns actionable message on HTTP 403 GROUP_MEMBER_REQUIRED and preserves generic 403", async () => {
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

    globalThis.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: "Forbidden",
            code: "GROUP_MEMBER_REQUIRED",
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        ),
    ) as unknown as typeof fetch;

    const groupForbidden = await sendHelperChatMessage({
      request: makeRequest("explain balances"),
      cooldownState,
      isOnline: () => true,
    });

    expect(groupForbidden.ok).toBe(false);
    if (!groupForbidden.ok) {
      expect(groupForbidden.tone).toBe("error");
      expect(groupForbidden.title).toBe("Group selection unavailable");
      expect(groupForbidden.description).toBe(
        "Your current group selection is no longer active. Please switch to another group or All Groups and try again.",
      );
      expect(groupForbidden.title).not.toBe("Access denied");
    }

    globalThis.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: "Forbidden", code: "OTHER_FORBIDDEN" }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        ),
    ) as unknown as typeof fetch;

    const genericForbidden = await sendHelperChatMessage({
      request: makeRequest("explain balances"),
      cooldownState,
      isOnline: () => true,
    });

    expect(genericForbidden.ok).toBe(false);
    if (!genericForbidden.ok) {
      expect(genericForbidden.tone).toBe("error");
      expect(genericForbidden.title).toBe("Access denied");
    }
  });

  it("renders FloatingPanel header/footer with shrink-0 and scrollable body with min-h-0 flex-1", () => {
    const html = renderToStaticMarkup(
      createElement(
        FloatingPanel,
        {
          open: true,
          onClose: () => {},
          title: "Add shared expense",
          testId: "ai-helper-panel",
          footer: createElement(
            "div",
            null,
            createElement("button", { type: "button" }, "Cancel"),
            createElement("button", { type: "button" }, "Next"),
          ),
        },
        createElement("div", null, "Step 3 of 4"),
      ),
    );

    const headerMatch = html.match(/<header[^>]*class="([^"]*)"/);
    expect(headerMatch?.[1]).toContain("shrink-0");

    const bodyMatch = html.match(
      /data-testid="ai-helper-panel-body"[^>]*class="([^"]*)"/,
    );
    expect(bodyMatch?.[1]).toContain("min-h-0");
    expect(bodyMatch?.[1]).toContain("flex-1");
    expect(bodyMatch?.[1]).toContain("overflow-y-auto");

    const footerMatch = html.match(
      /data-testid="ai-helper-panel-footer"[^>]*class="([^"]*)"/,
    );
    expect(footerMatch?.[1]).toContain("shrink-0");
  });
});
