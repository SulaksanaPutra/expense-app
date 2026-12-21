import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  getUserIdMock,
  getByGroupAndUserMock,
  listByGroupMock,
  listUsersByIdsMock,
  generateReplyMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  listByGroupMock: vi.fn(),
  listUsersByIdsMock: vi.fn(),
  generateReplyMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    getByGroupAndUser: getByGroupAndUserMock,
    listByGroup: listByGroupMock,
  },
}));

vi.mock("@/services/users.service", () => ({
  usersService: {
    listByIds: listUsersByIdsMock,
  },
}));

vi.mock("@/services/ai-helper.service", () => ({
  aiHelperService: {
    generateReply: generateReplyMock,
  },
}));

import { aiHelperController } from "@/controllers/ai-helper.controller";
import type {
  HelperEntityLookupOutput,
  HelperEntityLookupRequest,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import { AiServiceUnavailableError, RecordNotFoundError } from "@/lib/errors";
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_ENTITY_KIND,
  HELPER_HTTP_METHOD,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SETTLEMENT_HANDLE_PROVIDER,
  SETTLEMENT_STATUS,
} from "@/types";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_GROUP_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "55555555-5555-4555-8555-555555555555";
const SETTLEMENT_ID = "66666666-6666-4666-8666-666666666666";
const HANDLE_ID = "77777777-7777-4777-8777-777777777777";

function buildSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: HELPER_PAGE_ID.EXPENSES,
    pathname: "/expenses",
    activeGroupId: GROUP_ID,
    activeGroupName: "Apartment 4B",
    activeGroupStatus: GROUP_STATUS.ACTIVE,
    currentUserRole: MEMBER_ROLE.ADMIN,
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [{ label: "Cycle Total", value: "$320.00" }],
    activeFilterSummary: null,
    ...overrides,
  };
}

describe("aiHelperController — membership guard, proactive pre-checks & entity resolution", () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue({
      group_id: GROUP_ID,
      user_id: USER_ID,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
    });
    listByGroupMock.mockResolvedValue({ members: [], totalCount: 0 });
    listUsersByIdsMock.mockResolvedValue([]);
  });

  afterEach(() => {
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
  });

  it("short-circuits ping health checks without calling Gemini when configured, and throws when missing key", async () => {
    process.env.GEMINI_API_KEY = "configured-key";
    const okRes = await aiHelperController.chat({
      message: "ping",
      pageSnapshot: buildSnapshot(),
      history: [],
    });
    expect(okRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(okRes.data.message).toBe("Live AI is reachable.");
    expect(okRes.data.actionProposal).toBeNull();
    expect(generateReplyMock).not.toHaveBeenCalled();

    delete process.env.GEMINI_API_KEY;
    await expect(
      aiHelperController.chat({
        message: "PING",
        pageSnapshot: buildSnapshot(),
        history: [],
      }),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);
    expect(generateReplyMock).not.toHaveBeenCalled();
  });

  it("enforces active group membership guard when activeGroupId is present", async () => {
    getByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());

    await expect(
      aiHelperController.chat({
        message: "Explain my balances",
        pageSnapshot: buildSnapshot(),
        history: [],
      }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);

    expect(getByGroupAndUserMock).toHaveBeenCalledWith(GROUP_ID, USER_ID);
    expect(generateReplyMock).not.toHaveBeenCalled();
  });

  it("short-circuits analytical reports, non-Admin, Archived group, Danger-Zone, and locked expense edit pre-checks", async () => {
    const reportRes = await aiHelperController.chat({
      message: "Export a PDF spending report for this month",
      pageSnapshot: buildSnapshot(),
      history: [],
    });
    expect(reportRes.data.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(reportRes.data.redirectProposal?.targetPath).toBe(
      `/reports?group=${GROUP_ID}&cycle=2026-12`,
    );
    expect(reportRes.data.redirectProposal?.label).toBe("Open Reports →");

    const nonAdminRes = await aiHelperController.chat({
      message: "Close the billing cycle now",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        pathname: "/split-groups",
        currentUserRole: MEMBER_ROLE.MEMBER,
      }),
      history: [],
    });
    expect(nonAdminRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(nonAdminRes.data.message).toContain("Admin");

    const archivedRes = await aiHelperController.chat({
      message: "Add a $30 dinner expense",
      pageSnapshot: buildSnapshot({
        activeGroupStatus: GROUP_STATUS.ARCHIVED,
      }),
      history: [],
    });
    expect(archivedRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(archivedRes.data.message.toLowerCase()).toContain("archived");

    const lockedRes = await aiHelperController.chat({
      message: "Edit the grocery expense to $50",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        isCycleLocked: true,
      }),
      history: [],
    });
    expect(lockedRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(lockedRes.data.message).toContain("ExpenseAdjustment");

    const dangerRes = await aiHelperController.chat({
      message: "Delete my account permanently",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.SETTINGS,
        pathname: "/settings",
        activeGroupId: null,
      }),
      history: [],
    });
    expect(dangerRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(generateReplyMock).not.toHaveBeenCalled();
  });

  it("delegates to aiHelperService with LIMIT 10 RLS-scoped resolveEntities and returns HelperChatResource", async () => {
    listByGroupMock.mockResolvedValueOnce({
      members: Array.from({ length: 12 }, (_, idx) => ({
        group_id: GROUP_ID,
        user_id:
          idx === 0
            ? OTHER_USER_ID
            : `00000000-0000-4000-8000-${String(idx).padStart(12, "0")}`,
        role: MEMBER_ROLE.MEMBER,
        status: MEMBER_STATUS.ACTIVE,
      })),
      totalCount: 12,
    });
    listUsersByIdsMock.mockResolvedValueOnce([
      { id: OTHER_USER_ID, full_name: "Sam Rivera", email: "sam@example.com" },
    ]);

    generateReplyMock.mockImplementationOnce(
      async (
        _input: unknown,
        resolveEntities: (
          q: HelperEntityLookupRequest,
        ) => Promise<HelperEntityLookupOutput>,
      ) => {
        const lookup = await resolveEntities({
          entityKind: HELPER_ENTITY_KIND.MEMBERS,
          groupId: GROUP_ID,
        });
        expect(lookup.items).toHaveLength(10);
        expect(lookup.items[0]?.label).toBe("Sam Rivera");

        return {
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Ready to remind Sam Rivera.",
          capabilities: ["Send a payment reminder to a debtor"],
          followUpChips: ["Record a settlement"],
          actionProposal: {
            actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
            title: "Send Payment Reminder",
            targetMethod: HELPER_HTTP_METHOD.POST,
            targetEndpoint: "/api/reminders",
            confirmLabel: "Send Reminder",
            payloadJson: JSON.stringify({
              groupId: GROUP_ID,
              debtorId: OTHER_USER_ID,
            }),
          },
          actionPreviewFields: [{ label: "Debtor", value: "Sam Rivera" }],
          redirectProposal: null,
        };
      },
    );

    const res = await aiHelperController.chat({
      message: "Remind Sam about the rent balance",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.DASHBOARD,
        pathname: "/dashboard",
      }),
      history: [],
    });

    expect(listByGroupMock).toHaveBeenCalledWith(GROUP_ID, {
      page: 1,
      pageSize: 10,
    });
    expect(listUsersByIdsMock.mock.calls[0]?.[0]).toHaveLength(10);
    expect(res.data.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(res.data.actionProposal?.targetEndpoint).toBe("/api/reminders");
    expect(res.data.actionPreviewFields).toEqual([
      { label: "Debtor", value: "Sam Rivera" },
    ]);
  });

  it("resolves groups, expenses, settlements, and settlementHandles from pageSnapshot without cross-domain service calls", async () => {
    generateReplyMock.mockImplementationOnce(
      async (
        _input: unknown,
        resolveEntities: (
          q: HelperEntityLookupRequest,
        ) => Promise<HelperEntityLookupOutput>,
      ) => {
        const groupsRes = await resolveEntities({
          entityKind: HELPER_ENTITY_KIND.GROUPS,
          search: "apartment",
        });
        expect(groupsRes.items).toEqual([
          { id: GROUP_ID, label: "Apartment 4B", detail: GROUP_STATUS.ACTIVE },
        ]);

        const expensesRes = await resolveEntities({
          entityKind: HELPER_ENTITY_KIND.EXPENSES,
          search: "groceries",
        });
        expect(expensesRes.items).toEqual([
          { id: EXPENSE_ID, label: "Whole Foods Groceries", detail: "4500" },
        ]);

        const settlementsRes = await resolveEntities({
          entityKind: HELPER_ENTITY_KIND.SETTLEMENTS,
          groupId: GROUP_ID,
        });
        expect(settlementsRes.items).toEqual([
          {
            id: SETTLEMENT_ID,
            label: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
            detail: "2500",
          },
        ]);

        const handlesRes = await resolveEntities({
          entityKind: HELPER_ENTITY_KIND.HANDLES,
          search: "venmo",
        });
        expect(handlesRes.items).toEqual([
          {
            id: HANDLE_ID,
            label: "@alex-venmo",
            detail: SETTLEMENT_HANDLE_PROVIDER.VENMO,
          },
        ]);

        return {
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "All entities resolved from the active page snapshot.",
          capabilities: ["Explain cycle totals, filters, and split breakdowns"],
          followUpChips: ["Add a shared expense"],
          actionProposal: null,
          actionPreviewFields: [],
          redirectProposal: null,
        };
      },
    );

    const res = await aiHelperController.chat({
      message: "Find my groceries expense and venmo handle",
      pageSnapshot: buildSnapshot({
        groups: [
          { id: GROUP_ID, name: "Apartment 4B", status: GROUP_STATUS.ACTIVE },
          { id: OTHER_GROUP_ID, name: "Ski Trip", status: GROUP_STATUS.ACTIVE },
        ],
        expenses: [
          {
            id: EXPENSE_ID,
            groupId: GROUP_ID,
            description: "Whole Foods Groceries",
            amountCents: 4500,
          },
          {
            id: "88888888-8888-4888-8888-888888888888",
            groupId: OTHER_GROUP_ID,
            description: "Ski Groceries",
            amountCents: 9900,
          },
        ],
        settlements: [
          {
            id: SETTLEMENT_ID,
            groupId: GROUP_ID,
            status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
            amountCents: 2500,
          },
        ],
        settlementHandles: [
          {
            id: HANDLE_ID,
            handle: "@alex-venmo",
            provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
          },
        ],
      }),
      history: [],
    });

    expect(res.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(res.data.message).toContain("page snapshot");
  });

  it("blocks action proposals targeting an unauthorized groupId via server-side groupMembersService guard", async () => {
    getByGroupAndUserMock
      .mockResolvedValueOnce({
        group_id: GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      })
      .mockRejectedValueOnce(new RecordNotFoundError());

    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Ready to remind Sam.",
      capabilities: ["Send a payment reminder to a debtor"],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
        title: "Send Payment Reminder",
        targetMethod: HELPER_HTTP_METHOD.POST,
        targetEndpoint: "/api/reminders",
        confirmLabel: "Send Reminder",
        payloadJson: JSON.stringify({
          groupId: OTHER_GROUP_ID,
          debtorId: OTHER_USER_ID,
        }),
      },
      actionPreviewFields: [{ label: "Debtor", value: "Sam Rivera" }],
      redirectProposal: null,
    });

    await expect(
      aiHelperController.chat({
        message: "Remind Sam in another group",
        pageSnapshot: buildSnapshot({
          pageId: HELPER_PAGE_ID.DASHBOARD,
          pathname: "/dashboard",
        }),
        history: [],
      }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);

    expect(getByGroupAndUserMock).toHaveBeenNthCalledWith(1, GROUP_ID, USER_ID);
    expect(getByGroupAndUserMock).toHaveBeenNthCalledWith(
      2,
      OTHER_GROUP_ID,
      USER_ID,
    );
  });
});
