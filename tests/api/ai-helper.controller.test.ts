import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  getUserIdMock,
  getByGroupAndUserMock,
  getGroupByIdMock,
  listCyclesByGroupMock,
  listByGroupMock,
  listUsersByIdsMock,
  generateReplyMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  getGroupByIdMock: vi.fn(),
  listCyclesByGroupMock: vi.fn(),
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

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    getById: getGroupByIdMock,
  },
}));

vi.mock("@/services/billing-cycles.service", () => ({
  billingCyclesService: {
    listByGroup: listCyclesByGroupMock,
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
  HelperHandoffContextRequest,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import {
  markModelCooldown,
  resetGeminiRouterForTests,
} from "@/lib/api/gemini-model-router";
import {
  RecordNotFoundError,
  UnauthenticatedError,
  ValidationError,
} from "@/lib/errors";
import {
  BILLING_CYCLE_STATUS,
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_ENTITY_KIND,
  HELPER_HTTP_METHOD,
  HELPER_LIMITS,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  HELPER_RESPONSE_SOURCE,
  HELPER_STATUS_REASON,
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
  const originalGeminiModels = process.env.GEMINI_MODELS;

  beforeEach(() => {
    vi.clearAllMocks();
    resetGeminiRouterForTests();
    getUserIdMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue({
      group_id: GROUP_ID,
      user_id: USER_ID,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
    });
    getGroupByIdMock.mockResolvedValue({
      id: GROUP_ID,
      status: GROUP_STATUS.ACTIVE,
    });
    listCyclesByGroupMock.mockResolvedValue([]);
    listByGroupMock.mockResolvedValue({ members: [], totalCount: 0 });
    listUsersByIdsMock.mockResolvedValue([]);
  });

  afterEach(() => {
    resetGeminiRouterForTests();
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
    if (originalGeminiModels === undefined) {
      delete process.env.GEMINI_MODELS;
    } else {
      process.env.GEMINI_MODELS = originalGeminiModels;
    }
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
    expect(getGroupByIdMock).not.toHaveBeenCalled();
    expect(listCyclesByGroupMock).not.toHaveBeenCalled();
    expect(generateReplyMock).not.toHaveBeenCalled();
  });

  it("declines admin actions when client spoofs ADMIN role but server membership is MEMBER", async () => {
    getByGroupAndUserMock.mockResolvedValueOnce({
      group_id: GROUP_ID,
      user_id: USER_ID,
      role: MEMBER_ROLE.MEMBER,
      status: MEMBER_STATUS.ACTIVE,
    });

    const res = await aiHelperController.chat({
      message: "Close the billing cycle now",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        pathname: "/split-groups",
        currentUserRole: MEMBER_ROLE.ADMIN,
      }),
      history: [],
    });

    expect(res.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(res.data.message).toContain("Admin");
    expect(getByGroupAndUserMock).toHaveBeenCalledWith(GROUP_ID, USER_ID);
    expect(getGroupByIdMock).toHaveBeenCalledWith(GROUP_ID);
    expect(getByGroupAndUserMock.mock.invocationCallOrder[0]).toBeLessThan(
      getGroupByIdMock.mock.invocationCallOrder[0]!,
    );
    expect(generateReplyMock).not.toHaveBeenCalled();
  });

  it("declines mutations when client spoofs ACTIVE status but server group is ARCHIVED, and passes serverVerifiedSnapshot to aiHelperService", async () => {
    getGroupByIdMock.mockResolvedValueOnce({
      id: GROUP_ID,
      status: GROUP_STATUS.ARCHIVED,
    });

    const archivedRes = await aiHelperController.chat({
      message: "Add a $30 dinner expense",
      pageSnapshot: buildSnapshot({
        activeGroupStatus: GROUP_STATUS.ACTIVE,
      }),
      history: [],
    });
    expect(archivedRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(archivedRes.data.message.toLowerCase()).toContain("archived");
    expect(generateReplyMock).not.toHaveBeenCalled();

    getByGroupAndUserMock.mockResolvedValueOnce({
      group_id: GROUP_ID,
      user_id: USER_ID,
      role: MEMBER_ROLE.MEMBER,
      status: MEMBER_STATUS.ACTIVE,
    });
    getGroupByIdMock.mockResolvedValueOnce({
      id: GROUP_ID,
      status: GROUP_STATUS.NEEDS_RATIO_UPDATE,
    });
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message: "Explained.",
      capabilities: [],
      followUpChips: [],
      actionProposal: null,
      actionPreviewFields: [],
      redirectProposal: null,
    });

    await aiHelperController.chat({
      message: "Explain my balances",
      pageSnapshot: buildSnapshot({
        currentUserRole: MEMBER_ROLE.ADMIN,
        activeGroupStatus: GROUP_STATUS.ACTIVE,
      }),
      history: [],
    });

    const forwardedInput = generateReplyMock.mock.calls[0]?.[0] as {
      request: { pageSnapshot: HelperPageSnapshotRequest };
    };
    expect(forwardedInput.request.pageSnapshot.currentUserRole).toBe(
      MEMBER_ROLE.MEMBER,
    );
    expect(forwardedInput.request.pageSnapshot.activeGroupStatus).toBe(
      GROUP_STATUS.NEEDS_RATIO_UPDATE,
    );
  });

  it("server-verifies isCycleLocked for CLOSED, OPEN, and null cycleSlug after membership check", async () => {
    listCyclesByGroupMock.mockResolvedValueOnce([
      {
        id: "cycle-closed-1",
        group_id: GROUP_ID,
        period_start: "2026-12-01",
        period_end: "2026-12-31",
        status: BILLING_CYCLE_STATUS.CLOSED,
      },
    ]);

    const lockedRes = await aiHelperController.chat({
      message: "Edit the grocery expense to $50",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        cycleSlug: "2026-12",
        isCycleLocked: false,
      }),
      history: [],
    });

    expect(lockedRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(lockedRes.data.message).toContain("ExpenseAdjustment");
    expect(getByGroupAndUserMock).toHaveBeenCalledWith(GROUP_ID, USER_ID);
    expect(listCyclesByGroupMock).toHaveBeenCalledWith(GROUP_ID);
    expect(getByGroupAndUserMock.mock.invocationCallOrder[0]).toBeLessThan(
      listCyclesByGroupMock.mock.invocationCallOrder[0]!,
    );
    expect(generateReplyMock).not.toHaveBeenCalled();

    listCyclesByGroupMock.mockResolvedValueOnce([
      {
        id: "cycle-open-1",
        group_id: GROUP_ID,
        period_start: "2026-12-01",
        period_end: "2026-12-31",
        status: BILLING_CYCLE_STATUS.OPEN,
      },
    ]);
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message: "Cycle is open.",
      capabilities: [],
      followUpChips: [],
      actionProposal: null,
      actionPreviewFields: [],
      redirectProposal: null,
    });

    const openRes = await aiHelperController.chat({
      message: "Edit the grocery expense to $50",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        cycleSlug: "2026-12",
        isCycleLocked: true,
      }),
      history: [],
    });

    expect(openRes.data.message).toBe("Cycle is open.");
    const openForwarded = generateReplyMock.mock.calls[0]?.[0] as {
      request: { pageSnapshot: HelperPageSnapshotRequest };
    };
    expect(openForwarded.request.pageSnapshot.isCycleLocked).toBe(false);

    listCyclesByGroupMock.mockClear();
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message: "No cycle selected.",
      capabilities: [],
      followUpChips: [],
      actionProposal: null,
      actionPreviewFields: [],
      redirectProposal: null,
    });

    await aiHelperController.chat({
      message: "Edit the grocery expense to $50",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        cycleSlug: null,
        isCycleLocked: true,
      }),
      history: [],
    });

    expect(listCyclesByGroupMock).not.toHaveBeenCalled();
    const nullCycleForwarded = generateReplyMock.mock.calls[1]?.[0] as {
      request: { pageSnapshot: HelperPageSnapshotRequest };
    };
    expect(nullCycleForwarded.request.pageSnapshot.isCycleLocked).toBe(false);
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

    getByGroupAndUserMock.mockResolvedValueOnce({
      group_id: GROUP_ID,
      user_id: USER_ID,
      role: MEMBER_ROLE.MEMBER,
      status: MEMBER_STATUS.ACTIVE,
    });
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

    getGroupByIdMock.mockResolvedValueOnce({
      id: GROUP_ID,
      status: GROUP_STATUS.ARCHIVED,
    });
    const archivedRes = await aiHelperController.chat({
      message: "Add a $30 dinner expense",
      pageSnapshot: buildSnapshot({
        activeGroupStatus: GROUP_STATUS.ARCHIVED,
      }),
      history: [],
    });
    expect(archivedRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(archivedRes.data.message.toLowerCase()).toContain("archived");

    listCyclesByGroupMock.mockResolvedValueOnce([
      {
        id: "cycle-closed-2",
        group_id: GROUP_ID,
        period_start: "2026-12-01",
        period_end: "2026-12-31",
        status: BILLING_CYCLE_STATUS.CLOSED,
      },
    ]);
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

  it("reassigns canonical validatedProposal fields onto output.actionProposal", async () => {
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Ready to remind Sam Rivera.",
      capabilities: ["Send a payment reminder to a debtor"],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
        title: "Spoofed Title",
        targetMethod: HELPER_HTTP_METHOD.PATCH,
        targetEndpoint: "/api/evil/endpoint",
        confirmLabel: "Spoofed Confirm",
        payloadJson: JSON.stringify({
          groupId: GROUP_ID,
          debtorId: OTHER_USER_ID,
          injectedField: "should-be-stripped",
        }),
      },
      actionPreviewFields: [{ label: "  Debtor  ", value: "  Sam Rivera  " }],
      redirectProposal: null,
    });

    const res = await aiHelperController.chat({
      message: "Remind Sam about the rent balance",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.DASHBOARD,
        pathname: "/dashboard",
      }),
      history: [],
    });

    expect(res.data.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(res.data.actionProposal).toEqual({
      actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
      title: "Send Payment Reminder",
      targetMethod: HELPER_HTTP_METHOD.POST,
      targetEndpoint: "/api/reminders",
      confirmLabel: "Send Reminder",
      payloadJson: JSON.stringify({
        groupId: GROUP_ID,
        debtorId: OTHER_USER_ID,
      }),
    });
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

  it("declines cross-group admin action proposals when user is MEMBER in proposedGroupId", async () => {
    getByGroupAndUserMock
      .mockResolvedValueOnce({
        group_id: GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        group_id: OTHER_GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.MEMBER,
        status: MEMBER_STATUS.ACTIVE,
      });
    getGroupByIdMock
      .mockResolvedValueOnce({
        id: GROUP_ID,
        status: GROUP_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        id: OTHER_GROUP_ID,
        status: GROUP_STATUS.ACTIVE,
      });

    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Ready to update group settings.",
      capabilities: ["Update group settings"],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS,
        title: "Update Group Settings",
        targetMethod: HELPER_HTTP_METHOD.PATCH,
        targetEndpoint: `/api/groups/${OTHER_GROUP_ID}/settings`,
        confirmLabel: "Save Group Settings",
        payloadJson: JSON.stringify({
          groupId: OTHER_GROUP_ID,
          autoSettleOnReset: true,
        }),
      },
      actionPreviewFields: [{ label: "Auto Settle", value: "On" }],
      redirectProposal: null,
    });

    const res = await aiHelperController.chat({
      message: "Enable auto settle on the other group",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        pathname: "/split-groups",
        currentUserRole: MEMBER_ROLE.ADMIN,
        activeGroupStatus: GROUP_STATUS.ACTIVE,
        cycleSlug: null,
      }),
      history: [],
    });

    expect(res.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(res.data.message).toContain("Admin");
    expect(res.data.actionProposal).toBeNull();
    expect(getByGroupAndUserMock).toHaveBeenNthCalledWith(
      2,
      OTHER_GROUP_ID,
      USER_ID,
    );
    expect(getGroupByIdMock).toHaveBeenNthCalledWith(2, OTHER_GROUP_ID);
    expect(getByGroupAndUserMock.mock.invocationCallOrder[1]).toBeLessThan(
      getGroupByIdMock.mock.invocationCallOrder[1]!,
    );
  });

  it("declines cross-group mutation proposals when proposedGroupId is ARCHIVED", async () => {
    getByGroupAndUserMock
      .mockResolvedValueOnce({
        group_id: GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        group_id: OTHER_GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      });
    getGroupByIdMock
      .mockResolvedValueOnce({
        id: GROUP_ID,
        status: GROUP_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        id: OTHER_GROUP_ID,
        status: GROUP_STATUS.ARCHIVED,
      });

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

    const res = await aiHelperController.chat({
      message: "Remind Sam in the archived group",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.DASHBOARD,
        pathname: "/dashboard",
        activeGroupStatus: GROUP_STATUS.ACTIVE,
        cycleSlug: null,
      }),
      history: [],
    });

    expect(res.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(res.data.message.toLowerCase()).toContain("archived");
    expect(res.data.actionProposal).toBeNull();
    expect(getGroupByIdMock).toHaveBeenNthCalledWith(2, OTHER_GROUP_ID);
  });

  it("declines cross-group locked-cycle proposals when the target group cycle is CLOSED and allows when OPEN", async () => {
    getByGroupAndUserMock
      .mockResolvedValueOnce({
        group_id: GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        group_id: OTHER_GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      });
    getGroupByIdMock
      .mockResolvedValueOnce({
        id: GROUP_ID,
        status: GROUP_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        id: OTHER_GROUP_ID,
        status: GROUP_STATUS.ACTIVE,
      });
    listCyclesByGroupMock
      .mockResolvedValueOnce([
        {
          id: "active-cycle-open",
          group_id: GROUP_ID,
          period_start: "2026-12-01",
          period_end: "2026-12-31",
          status: BILLING_CYCLE_STATUS.OPEN,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "other-cycle-closed",
          group_id: OTHER_GROUP_ID,
          period_start: "2026-12-01",
          period_end: "2026-12-31",
          status: BILLING_CYCLE_STATUS.CLOSED,
        },
      ]);

    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Ready to update expense.",
      capabilities: ["Update an expense"],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
        title: "Update Expense",
        targetMethod: HELPER_HTTP_METHOD.PATCH,
        targetEndpoint: `/api/expenses/${EXPENSE_ID}`,
        confirmLabel: "Save Expense",
        payloadJson: JSON.stringify({
          groupId: OTHER_GROUP_ID,
          expenseId: EXPENSE_ID,
          amountCents: 5000,
        }),
      },
      actionPreviewFields: [{ label: "Amount", value: "$50.00" }],
      redirectProposal: null,
    });

    const declined = await aiHelperController.chat({
      message: "Update grocery expense in other group",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
        cycleSlug: "2026-12",
        isCycleLocked: false,
      }),
      history: [],
    });

    expect(declined.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(declined.data.message).toContain("ExpenseAdjustment");
    expect(declined.data.actionProposal).toBeNull();
    expect(listCyclesByGroupMock).toHaveBeenNthCalledWith(2, OTHER_GROUP_ID);
    expect(getByGroupAndUserMock.mock.invocationCallOrder[1]).toBeLessThan(
      listCyclesByGroupMock.mock.invocationCallOrder[1]!,
    );

    getByGroupAndUserMock
      .mockResolvedValueOnce({
        group_id: GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        group_id: OTHER_GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      });
    getGroupByIdMock
      .mockResolvedValueOnce({
        id: GROUP_ID,
        status: GROUP_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        id: OTHER_GROUP_ID,
        status: GROUP_STATUS.ACTIVE,
      });
    listCyclesByGroupMock
      .mockResolvedValueOnce([
        {
          id: "active-cycle-open-2",
          group_id: GROUP_ID,
          period_start: "2026-12-01",
          period_end: "2026-12-31",
          status: BILLING_CYCLE_STATUS.OPEN,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "other-cycle-open",
          group_id: OTHER_GROUP_ID,
          period_start: "2026-12-01",
          period_end: "2026-12-31",
          status: BILLING_CYCLE_STATUS.OPEN,
        },
      ]);

    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Ready to update expense.",
      capabilities: ["Update an expense"],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
        title: "Update Expense",
        targetMethod: HELPER_HTTP_METHOD.PATCH,
        targetEndpoint: `/api/expenses/${EXPENSE_ID}`,
        confirmLabel: "Save Expense",
        payloadJson: JSON.stringify({
          groupId: OTHER_GROUP_ID,
          expenseId: EXPENSE_ID,
          amountCents: 5000,
        }),
      },
      actionPreviewFields: [{ label: "Amount", value: "$50.00" }],
      redirectProposal: null,
    });

    const allowed = await aiHelperController.chat({
      message: "Update grocery expense in other group",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
        cycleSlug: "2026-12",
        isCycleLocked: false,
      }),
      history: [],
    });

    expect(allowed.data.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(allowed.data.actionProposal?.targetEndpoint).toBe(
      `/api/expenses/${EXPENSE_ID}`,
    );
  });

  it("declines cross-group CLOSE_BILLING_CYCLE using payload cycleSlug when target cycle is CLOSED", async () => {
    getByGroupAndUserMock
      .mockResolvedValueOnce({
        group_id: GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        group_id: OTHER_GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.ADMIN,
        status: MEMBER_STATUS.ACTIVE,
      });
    getGroupByIdMock
      .mockResolvedValueOnce({
        id: GROUP_ID,
        status: GROUP_STATUS.ACTIVE,
      })
      .mockResolvedValueOnce({
        id: OTHER_GROUP_ID,
        status: GROUP_STATUS.ACTIVE,
      });
    listCyclesByGroupMock
      .mockResolvedValueOnce([
        {
          id: "active-cycle-open-3",
          group_id: GROUP_ID,
          period_start: "2026-12-01",
          period_end: "2026-12-31",
          status: BILLING_CYCLE_STATUS.OPEN,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "other-nov-closed",
          group_id: OTHER_GROUP_ID,
          period_start: "2026-11-01",
          period_end: "2026-11-30",
          status: BILLING_CYCLE_STATUS.CLOSED,
        },
      ]);

    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Ready to close billing cycle.",
      capabilities: ["Close a billing cycle"],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
        title: "Close Billing Cycle",
        targetMethod: HELPER_HTTP_METHOD.POST,
        targetEndpoint: "/api/billing-cycles/close",
        confirmLabel: "Close Cycle",
        payloadJson: JSON.stringify({
          groupId: OTHER_GROUP_ID,
          cycleSlug: "2026-11",
        }),
      },
      actionPreviewFields: [{ label: "Cycle", value: "2026-11" }],
      redirectProposal: null,
    });

    const res = await aiHelperController.chat({
      message: "Close November cycle in other group",
      pageSnapshot: buildSnapshot({
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        pathname: "/split-groups",
        cycleSlug: "2026-12",
        isCycleLocked: false,
      }),
      history: [],
    });

    expect(res.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(res.data.message.toLowerCase()).toContain("locked");
    expect(res.data.actionProposal).toBeNull();
  });

  it("accepts a valid handoffContext and forwards it to aiHelperService.generateReply", async () => {
    const handoffContext: HelperHandoffContextRequest = {
      lastInspectedElement: {
        label: "Cycle Total",
        kind: "kpi",
        sectionTitle: "Summary",
        textSnippet: "$320.00",
        explanation: "Sum of all shared expenses in this billing cycle.",
      },
      activeProposal: {
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        title: "Add Shared Expense",
        payloadJson: JSON.stringify({
          groupId: GROUP_ID,
          description: "Dinner",
          amountCents: 3000,
        }),
        previewFields: [{ label: "Amount", value: "$30.00" }],
        source: HELPER_RESPONSE_SOURCE.INTERNAL,
      },
      lastDeterministicSummary: "Prepared a $30.00 Dinner expense proposal.",
    };

    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message: "Updated based on your proposal.",
      capabilities: ["Add a new shared expense"],
      followUpChips: [],
      actionProposal: null,
      actionPreviewFields: [],
      redirectProposal: null,
      guidedFormHandoff: null,
    });

    const res = await aiHelperController.chat({
      message: "Change the amount to $25",
      pageSnapshot: buildSnapshot(),
      history: [],
      handoffContext,
    });

    expect(res.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(generateReplyMock).toHaveBeenCalledTimes(1);
    const forwardedInput = generateReplyMock.mock.calls[0]?.[0] as {
      request: { handoffContext?: HelperHandoffContextRequest };
    };
    expect(forwardedInput.request.handoffContext).toEqual(handoffContext);
  });

  it("forwards DispatchContext.signal to aiHelperService.generateReply and omits it when absent", async () => {
    const controller = new AbortController();
    generateReplyMock.mockResolvedValue({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message: "Explained.",
      capabilities: [],
      followUpChips: [],
      actionProposal: null,
      actionPreviewFields: [],
      redirectProposal: null,
    });

    await aiHelperController.chat(
      {
        message: "Explain my balances",
        pageSnapshot: buildSnapshot(),
        history: [],
      },
      { signal: controller.signal },
    );

    const withSignalInput = generateReplyMock.mock.calls[0]?.[0] as {
      signal?: AbortSignal;
    };
    expect(withSignalInput.signal).toBe(controller.signal);

    await aiHelperController.chat({
      message: "Explain my balances",
      pageSnapshot: buildSnapshot(),
      history: [],
    });

    const withoutSignalInput = generateReplyMock.mock.calls[1]?.[0] as {
      signal?: AbortSignal;
    };
    expect(withoutSignalInput.signal).toBeUndefined();
    expect("signal" in withoutSignalInput).toBe(false);
  });

  it("rejects unknown keys and oversized fields in handoffContext with ValidationError", async () => {
    const baseInput = {
      message: "Change the amount to $25",
      pageSnapshot: buildSnapshot(),
      history: [],
    };

    await expect(
      aiHelperController.chat({
        ...baseInput,
        handoffContext: {
          extraKey: "not allowed",
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      aiHelperController.chat({
        ...baseInput,
        handoffContext: {
          lastInspectedElement: {
            label: "Cycle Total",
            kind: "kpi",
            unexpected: true,
          },
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      aiHelperController.chat({
        ...baseInput,
        handoffContext: {
          activeProposal: {
            actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
            title: "Add Expense",
            payloadJson: "x".repeat(
              HELPER_LIMITS.MAX_HANDOFF_PAYLOAD_JSON_LENGTH + 1,
            ),
            previewFields: [],
          },
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      aiHelperController.chat({
        ...baseInput,
        handoffContext: {
          activeProposal: {
            actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
            title: "Add Expense",
            payloadJson: "{}",
            previewFields: Array.from(
              { length: HELPER_LIMITS.MAX_HANDOFF_PREVIEW_FIELDS + 1 },
              (_, idx) => ({ label: `Field ${idx}`, value: "val" }),
            ),
          },
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      aiHelperController.chat({
        ...baseInput,
        handoffContext: {
          lastDeterministicSummary: "s".repeat(
            HELPER_LIMITS.MAX_HANDOFF_EXPLANATION_LENGTH + 1,
          ),
        },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    expect(generateReplyMock).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated callers on status", async () => {
    getUserIdMock.mockRejectedValueOnce(new UnauthenticatedError());

    await expect(aiHelperController.status()).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
    expect(generateReplyMock).not.toHaveBeenCalled();
  });

  it("reports status based on GEMINI_API_KEY without calling LLM or DB", async () => {
    process.env.GEMINI_API_KEY = "configured-key";
    const available = await aiHelperController.status();
    expect(available).toEqual({
      data: {
        liveAvailable: true,
        reason: HELPER_STATUS_REASON.OK,
      },
    });

    delete process.env.GEMINI_API_KEY;
    const missing = await aiHelperController.status();
    expect(missing).toEqual({
      data: {
        liveAvailable: false,
        reason: HELPER_STATUS_REASON.MISSING_API_KEY,
      },
    });

    process.env.GEMINI_API_KEY = "   ";
    const blank = await aiHelperController.status();
    expect(blank).toEqual({
      data: {
        liveAvailable: false,
        reason: HELPER_STATUS_REASON.MISSING_API_KEY,
      },
    });

    expect(generateReplyMock).not.toHaveBeenCalled();
    expect(getUserIdMock).toHaveBeenCalledTimes(3);
    expect(getByGroupAndUserMock).not.toHaveBeenCalled();
    expect(getGroupByIdMock).not.toHaveBeenCalled();
    expect(listCyclesByGroupMock).not.toHaveBeenCalled();
    expect(listByGroupMock).not.toHaveBeenCalled();
    expect(listUsersByIdsMock).not.toHaveBeenCalled();
  });

  it("returns ALL_MODELS_COOLING_DOWN when all configured models are in cooldown and OK when at least one is available", async () => {
    process.env.GEMINI_API_KEY = "configured-key";
    process.env.GEMINI_MODELS = "gemini-2.5-flash,gemini-2.0-flash";
    markModelCooldown("gemini-2.5-flash");

    const partialCooldown = await aiHelperController.status();
    expect(partialCooldown).toEqual({
      data: {
        liveAvailable: true,
        reason: HELPER_STATUS_REASON.OK,
      },
    });

    markModelCooldown("gemini-2.0-flash");
    const allCoolingDown = await aiHelperController.status();
    expect(allCoolingDown).toEqual({
      data: {
        liveAvailable: false,
        reason: HELPER_STATUS_REASON.ALL_MODELS_COOLING_DOWN,
      },
    });

    expect(generateReplyMock).not.toHaveBeenCalled();
    expect(getByGroupAndUserMock).not.toHaveBeenCalled();
    expect(getGroupByIdMock).not.toHaveBeenCalled();
    expect(listCyclesByGroupMock).not.toHaveBeenCalled();
    expect(listByGroupMock).not.toHaveBeenCalled();
    expect(listUsersByIdsMock).not.toHaveBeenCalled();
  });
});
