import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getUserIdMock,
  getByGroupAndUserMock,
  listByGroupMock,
  listUsersByIdsMock,
  listGroupsMock,
  generateReplyMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  listByGroupMock: vi.fn(),
  listUsersByIdsMock: vi.fn(),
  listGroupsMock: vi.fn(),
  generateReplyMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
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

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    list: listGroupsMock,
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
import { RecordNotFoundError } from "@/lib/errors";
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_ENTITY_KIND,
  HELPER_HTTP_METHOD,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
  MEMBER_STATUS,
} from "@/types";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";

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
    listGroupsMock.mockResolvedValue({ groups: [], totalCount: 0 });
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
      async (_input: unknown, resolveEntities: (q: HelperEntityLookupRequest) => Promise<HelperEntityLookupOutput>) => {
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
});
