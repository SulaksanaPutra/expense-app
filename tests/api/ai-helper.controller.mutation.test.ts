import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import {
  BILLING_CYCLE_STATUS,
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_CHAT_ROLE,
  HELPER_ENTITY_KIND,
  HELPER_HTTP_METHOD,
  HELPER_LIMITS,
  HELPER_MESSAGES,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SETTLEMENT_HANDLE_PROVIDER,
  SETTLEMENT_STATUS,
  type GroupMember,
  type User,
} from "@/types";
import type {
  HelperEntityLookupOutput,
  HelperEntityLookupRequest,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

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
  authSession: { getUserId: getUserIdMock },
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
  usersService: { listByIds: listUsersByIdsMock },
}));

vi.mock("@/services/ai-helper.service", () => ({
  aiHelperService: { generateReply: generateReplyMock },
}));

import { aiHelperController } from "@/controllers/ai-helper.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const THIRD_USER_ID = "33333333-3333-4333-8333-333333333333";
const FOURTH_USER_ID = "33333333-3333-4333-8333-333333333334";
const GROUP_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_GROUP_ID = "55555555-5555-4555-8555-555555555555";
const EXPENSE_ID_1 = "66666666-6666-4666-8666-666666666661";
const EXPENSE_ID_2 = "66666666-6666-4666-8666-666666666662";
const EXPENSE_ID_3 = "66666666-6666-4666-8666-666666666663";
const EXPENSE_ID_4 = "66666666-6666-4666-8666-666666666664";
const SETTLEMENT_ID_1 = "77777777-7777-4777-8777-777777777771";
const SETTLEMENT_ID_2 = "77777777-7777-4777-8777-777777777772";
const HANDLE_ID_1 = "88888888-8888-4888-8888-888888888881";
const HANDLE_ID_2 = "88888888-8888-4888-8888-888888888882";
const TS = "2026-12-01T00:00:00.000Z";

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: HELPER_PAGE_ID.EXPENSES,
    pathname: "/expenses",
    activeGroupId: GROUP_ID,
    activeGroupName: "Apt 4B",
    activeGroupStatus: GROUP_STATUS.ACTIVE,
    currentUserRole: MEMBER_ROLE.ADMIN,
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [{ label: "Total", value: "$100" }],
    activeFilterSummary: null,
    ...overrides,
  };
}

function makeMember(
  groupId: string,
  userId: string,
  role: GroupMember["role"] = MEMBER_ROLE.ADMIN,
): GroupMember {
  return {
    group_id: groupId,
    user_id: userId,
    role,
    status: MEMBER_STATUS.ACTIVE,
    share_percentage: 50,
    share_units: 1,
    joined_at: TS,
  };
}

function makeUser(id: string, fullName: string, email: string): User {
  return {
    id,
    full_name: fullName,
    email,
    phone_number: null,
    phone_verified: false,
    timezone: "UTC",
    base_currency: "USD",
    display_currency: "USD",
    personal_share_cap_cents: null,
    is_guest: false,
    guest_created_by: null,
    created_at: TS,
    updated_at: TS,
  };
}

describe("aiHelperController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue(makeMember(GROUP_ID, USER_ID));
    getGroupByIdMock.mockResolvedValue({
      id: GROUP_ID,
      status: GROUP_STATUS.ACTIVE,
    });
    listCyclesByGroupMock.mockResolvedValue([]);
    listByGroupMock.mockResolvedValue({ members: [], totalCount: 0 });
    listUsersByIdsMock.mockResolvedValue([]);
    generateReplyMock.mockResolvedValue({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message: "Here is your answer.",
      capabilities: ["View balances"],
      followUpChips: ["Next"],
      actionProposal: null,
      actionPreviewFields: [],
      redirectProposal: null,
    });
  });

  it("enforces strict schema validation, trimming, regex anchors, currency uppercasing, and array limits", async () => {
    // Currency trim + uppercase transform and activeFilterSummary trim
    await aiHelperController.chat({
      message: "  Explain balances  ",
      pageSnapshot: makeSnapshot({
        activeGroupId: null,
        currency: "  eur ",
        cycleSlug: "2026-01",
        activeFilterSummary: "  locked only  ",
      }),
      history: [{ role: HELPER_CHAT_ROLE.USER, content: "Hi" }],
    });
    expect(getByGroupAndUserMock).not.toHaveBeenCalled();
    expect(getGroupByIdMock).not.toHaveBeenCalled();
    expect(listCyclesByGroupMock).not.toHaveBeenCalled();
    expect(generateReplyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          message: "Explain balances",
          pageSnapshot: expect.objectContaining({
            currency: "EUR",
            activeFilterSummary: "locked only",
          }),
        }),
      }),
      expect.any(Function),
    );

    const invalidInputs: unknown[] = [
      { message: "   ", pageSnapshot: makeSnapshot(), history: [] },
      {
        message: "x".repeat(HELPER_LIMITS.MAX_MESSAGE_LENGTH + 1),
        pageSnapshot: makeSnapshot(),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot(),
        history: [],
        extraTop: true,
      },
      {
        message: "ok",
        pageSnapshot: { ...makeSnapshot(), extraSnap: true },
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({ activeGroupName: "   " }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({ cycleSlug: "2026-00" }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({ cycleSlug: "2026-13" }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({ cycleSlug: "12026-01" }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({ cycleSlug: "2026-011" }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({ currency: "US" }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({ currency: "1USD" }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({ currency: "USD1" }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({ pathname: "   " }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({
          visibleKpis: [{ label: "   ", value: "$10" }],
        }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({
          visibleKpis: [{ label: "Total", value: "   " }],
        }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({
          visibleKpis: Array.from({ length: 9 }, (_, i) => ({
            label: `K${i}`,
            value: "1",
          })),
        }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({
          visibleKpis: [
            { label: "K", value: "1", extra: 1 } as unknown as {
              label: string;
              value: string;
            },
          ],
        }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({
          activeFilterSummary: "a".repeat(201),
        }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({
          groups: [{ id: GROUP_ID, name: "   ", status: GROUP_STATUS.ACTIVE }],
        }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({
          expenses: [
            {
              id: EXPENSE_ID_1,
              description: "   ",
              amountCents: 100,
            },
          ],
        }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({
          expenses: [
            {
              id: EXPENSE_ID_1,
              description: "Lunch",
              amountCents: 12.5,
            },
          ],
        }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot({
          settlementHandles: [
            {
              id: HANDLE_ID_1,
              handle: "   ",
              provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
            },
          ],
        }),
        history: [],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot(),
        history: [{ role: HELPER_CHAT_ROLE.USER, content: "   " }],
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot(),
        history: Array.from(
          { length: HELPER_LIMITS.MAX_HISTORY_TURNS + 1 },
          () => ({ role: HELPER_CHAT_ROLE.USER, content: "hi" }),
        ),
      },
      {
        message: "ok",
        pageSnapshot: makeSnapshot(),
        history: [
          {
            role: HELPER_CHAT_ROLE.USER,
            content: "hi",
            extra: 1,
          } as unknown as { role: "user"; content: string },
        ],
      },
    ];

    for (const bad of invalidInputs) {
      await expect(aiHelperController.chat(bad)).rejects.toThrow(
        ValidationError,
      );
    }
  });

  it("handles pre-check boundaries for danger-zone, reports redirect, admin role, archived group, and locked cycle", async () => {
    // Danger zone via action name populates capabilities and quickChips
    const dangerRes = await aiHelperController.chat({
      message: "DELETE_ACCOUNT",
      pageSnapshot: makeSnapshot(),
      history: [],
    });
    expect(dangerRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(dangerRes.data.message).toBe(HELPER_MESSAGES.DANGER_ZONE_DECLINE);
    expect(dangerRes.data.capabilities.length).toBeGreaterThan(0);
    expect(dangerRes.data.followUpChips.length).toBeGreaterThan(0);
    expect(generateReplyMock).not.toHaveBeenCalled();

    // Report intent redirects with non-empty capabilities and followUpChips
    const reportRes = await aiHelperController.chat({
      message: "Build a monthly report for this group",
      pageSnapshot: makeSnapshot(),
      history: [],
    });
    expect(reportRes.data.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(reportRes.data.capabilities.length).toBeGreaterThan(0);
    expect(reportRes.data.followUpChips.length).toBeGreaterThan(0);
    expect(reportRes.data.redirectProposal).not.toBeNull();
    expect(generateReplyMock).not.toHaveBeenCalled();

    // Non-member (ADMIN) is NOT declined on admin action
    await aiHelperController.chat({
      message: "Close the billing cycle",
      pageSnapshot: makeSnapshot({ currentUserRole: MEMBER_ROLE.ADMIN }),
      history: [],
    });
    expect(generateReplyMock).toHaveBeenCalledTimes(1);

    // Archived group on SETTINGS page is NOT declined on mutation intent
    await aiHelperController.chat({
      message: "Add a settlement handle",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.SETTINGS,
        pathname: "/settings",
        activeGroupStatus: GROUP_STATUS.ARCHIVED,
      }),
      history: [],
    });
    expect(generateReplyMock).toHaveBeenCalledTimes(2);

    // Locked cycle on EXPENSES page with adjustment intent is NOT declined
    await aiHelperController.chat({
      message: "Edit this locked expense using an adjustment",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        isCycleLocked: true,
      }),
      history: [],
    });
    expect(generateReplyMock).toHaveBeenCalledTimes(3);

    // Locked cycle on DASHBOARD page is NOT declined by expense edit check
    await aiHelperController.chat({
      message: "Edit expense amount",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.DASHBOARD,
        pathname: "/dashboard",
        isCycleLocked: true,
      }),
      history: [],
    });
    expect(generateReplyMock).toHaveBeenCalledTimes(4);

    // Locked cycle on EXPENSES page without adjustment intent IS declined with locked chips
    listCyclesByGroupMock.mockResolvedValueOnce([
      {
        id: "cycle-closed-mutation-1",
        group_id: GROUP_ID,
        period_start: "2026-12-01",
        period_end: "2026-12-31",
        status: BILLING_CYCLE_STATUS.CLOSED,
      },
    ]);
    const lockedRes = await aiHelperController.chat({
      message: "Edit expense amount",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        isCycleLocked: true,
      }),
      history: [],
    });
    expect(lockedRes.data.message).toBe(HELPER_MESSAGES.LOCKED_EXPENSE_DECLINE);
    expect(lockedRes.data.capabilities.length).toBeGreaterThan(0);
    expect(lockedRes.data.followUpChips).toEqual([
      HELPER_MESSAGES.LOCKED_CHIP_ADJUST,
      HELPER_MESSAGES.LOCKED_CHIP_EXPLAIN,
    ]);
    expect(generateReplyMock).toHaveBeenCalledTimes(4);
  });

  it("exercises all entity lookup branches including filtering, ALL_GROUPS_VALUE, limits, null profile fields, and label priorities", async () => {
    let lookupFn:
      | ((q: HelperEntityLookupRequest) => Promise<HelperEntityLookupOutput>)
      | undefined;

    generateReplyMock.mockImplementationOnce(
      async (
        _ctx: unknown,
        resolver: (
          q: HelperEntityLookupRequest,
        ) => Promise<HelperEntityLookupOutput>,
      ) => {
        lookupFn = resolver;
        return {
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Done",
          capabilities: [],
          followUpChips: [],
          actionProposal: null,
          actionPreviewFields: [],
          redirectProposal: null,
        };
      },
    );

    const manyGroups = Array.from(
      { length: HELPER_LIMITS.ENTITY_LIMIT + 3 },
      (_, i) => ({
        id: `44444444-4444-4444-8444-4444444444${String(i).padStart(2, "0")}`,
        name: i === 0 ? "Bali Trip" : `Group ${i}`,
        status: GROUP_STATUS.ACTIVE,
      }),
    );

    const extraExpenses = Array.from(
      { length: HELPER_LIMITS.ENTITY_LIMIT },
      (_, i) => ({
        id: `66666666-6666-4666-8666-6666666661${String(i).padStart(2, "0")}`,
        groupId: GROUP_ID,
        description: `Extra Expense ${i}`,
        amountCents: 100 + i,
      }),
    );

    const extraSettlements = Array.from(
      { length: HELPER_LIMITS.ENTITY_LIMIT },
      (_, i) => ({
        id: `77777777-7777-4777-8777-7777777771${String(i).padStart(2, "0")}`,
        groupId: GROUP_ID,
        status: SETTLEMENT_STATUS.CONFIRMED,
        amountCents: 200 + i,
      }),
    );

    const extraHandles = Array.from(
      { length: HELPER_LIMITS.ENTITY_LIMIT },
      (_, i) => ({
        id: `88888888-8888-4888-8888-8888888881${String(i).padStart(2, "0")}`,
        handle: `@extra-${i}`,
        provider: SETTLEMENT_HANDLE_PROVIDER.PAYPAL,
      }),
    );

    await aiHelperController.chat({
      message: "Help me inspect entities",
      pageSnapshot: makeSnapshot({
        groups: manyGroups,
        expenses: [
          {
            id: EXPENSE_ID_1,
            groupId: GROUP_ID,
            description: "Grocery Run",
            amountCents: 4500,
          },
          {
            id: EXPENSE_ID_3,
            groupId: GROUP_ID,
            description: "Morning Coffee",
            amountCents: 600,
          },
          {
            id: EXPENSE_ID_4,
            description: "Unassigned Snack",
            amountCents: 500,
          },
          {
            id: EXPENSE_ID_2,
            groupId: OTHER_GROUP_ID,
            description: "Other Group Dinner",
            amountCents: 9000,
          },
          ...extraExpenses,
        ],
        settlements: [
          {
            id: SETTLEMENT_ID_1,
            groupId: GROUP_ID,
            status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
            amountCents: 1200,
          },
          {
            id: SETTLEMENT_ID_2,
            groupId: OTHER_GROUP_ID,
            status: SETTLEMENT_STATUS.CONFIRMED,
            amountCents: 3000,
          },
          ...extraSettlements,
        ],
        settlementHandles: [
          {
            id: HANDLE_ID_1,
            handle: "@alex-venmo",
            provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
          },
          {
            id: HANDLE_ID_2,
            handle: "alex@bank",
            provider: SETTLEMENT_HANDLE_PROVIDER.ZELLE,
          },
          ...extraHandles,
        ],
      }),
      history: [],
    });

    expect(lookupFn).toBeDefined();
    if (!lookupFn) return;

    // GROUPS: unfiltered slices to ENTITY_LIMIT; filtered matches trimmed lowercase
    const allGroups = await lookupFn({ entityKind: HELPER_ENTITY_KIND.GROUPS });
    expect(allGroups.items).toHaveLength(HELPER_LIMITS.ENTITY_LIMIT);
    const filteredGroups = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      search: "  BALI ",
    });
    expect(filteredGroups.items).toEqual([
      {
        id: manyGroups[0]?.id,
        label: "Bali Trip",
        detail: GROUP_STATUS.ACTIVE,
      },
    ]);

    // MEMBERS: ALL_GROUPS_VALUE returns []
    const allGroupsMembers = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.MEMBERS,
      groupId: ALL_GROUPS_VALUE,
    });
    expect(allGroupsMembers.items).toEqual([]);

    // MEMBERS: same group skips re-auth, empty members skips usersService.listByIds
    listByGroupMock.mockResolvedValueOnce({ members: [], totalCount: 0 });
    const emptyMembers = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.MEMBERS,
      groupId: GROUP_ID,
    });
    expect(emptyMembers.items).toEqual([]);
    expect(listUsersByIdsMock).not.toHaveBeenCalled();
    expect(getByGroupAndUserMock).toHaveBeenCalledTimes(1);

    // MEMBERS: different group checks auth + tests full_name > email > user_id fallback including undefined fields
    getByGroupAndUserMock.mockResolvedValueOnce(
      makeMember(OTHER_GROUP_ID, USER_ID),
    );
    listByGroupMock.mockResolvedValueOnce({
      members: [
        makeMember(OTHER_GROUP_ID, USER_ID, MEMBER_ROLE.ADMIN),
        makeMember(OTHER_GROUP_ID, OTHER_USER_ID, MEMBER_ROLE.MEMBER),
        makeMember(OTHER_GROUP_ID, THIRD_USER_ID, MEMBER_ROLE.MEMBER),
        makeMember(OTHER_GROUP_ID, FOURTH_USER_ID, MEMBER_ROLE.MEMBER),
      ],
      totalCount: 4,
    });
    listUsersByIdsMock.mockResolvedValueOnce([
      makeUser(USER_ID, "  Alex Putra  ", "alex@example.com"),
      makeUser(OTHER_USER_ID, "   ", "  sam@example.com  "),
      {
        ...makeUser(FOURTH_USER_ID, "", ""),
        full_name: undefined as unknown as string,
        email: undefined as unknown as string,
      },
    ]);
    const otherMembers = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.MEMBERS,
      groupId: OTHER_GROUP_ID,
    });
    expect(getByGroupAndUserMock).toHaveBeenLastCalledWith(
      OTHER_GROUP_ID,
      USER_ID,
    );
    expect(otherMembers.items).toEqual([
      { id: USER_ID, label: "Alex Putra", detail: MEMBER_ROLE.ADMIN },
      {
        id: OTHER_USER_ID,
        label: "sam@example.com",
        detail: MEMBER_ROLE.MEMBER,
      },
      { id: THIRD_USER_ID, label: THIRD_USER_ID, detail: MEMBER_ROLE.MEMBER },
      { id: FOURTH_USER_ID, label: FOURTH_USER_ID, detail: MEMBER_ROLE.MEMBER },
    ]);

    // EXPENSES: search filters out non-matching in same group; unfiltered slices to ENTITY_LIMIT; ALL_GROUPS_VALUE includes other group
    const expBySearch = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.EXPENSES,
      search: "  grocery ",
    });
    expect(expBySearch.items).toEqual([
      { id: EXPENSE_ID_1, label: "Grocery Run", detail: "4500" },
    ]);

    const expUnfiltered = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.EXPENSES,
    });
    expect(expUnfiltered.items).toHaveLength(HELPER_LIMITS.ENTITY_LIMIT);
    expect(expUnfiltered.items.some((e) => e.id === EXPENSE_ID_4)).toBe(true);
    expect(expUnfiltered.items.some((e) => e.id === EXPENSE_ID_2)).toBe(false);

    const expAllGroups = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.EXPENSES,
      groupId: ALL_GROUPS_VALUE,
      search: "other group",
    });
    expect(expAllGroups.items).toEqual([
      { id: EXPENSE_ID_2, label: "Other Group Dinner", detail: "9000" },
    ]);

    const expOtherGroup = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.EXPENSES,
      groupId: OTHER_GROUP_ID,
    });
    expect(expOtherGroup.items).toEqual([
      { id: EXPENSE_ID_4, label: "Unassigned Snack", detail: "500" },
      { id: EXPENSE_ID_2, label: "Other Group Dinner", detail: "9000" },
    ]);

    // SETTLEMENTS: ALL_GROUPS_VALUE returns []; active group filters out other group and slices to ENTITY_LIMIT
    const settlementsAllGroups = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.SETTLEMENTS,
      groupId: ALL_GROUPS_VALUE,
    });
    expect(settlementsAllGroups.items).toEqual([]);

    const settlementsRes = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.SETTLEMENTS,
    });
    expect(settlementsRes.items).toHaveLength(HELPER_LIMITS.ENTITY_LIMIT);
    expect(settlementsRes.items[0]).toEqual({
      id: SETTLEMENT_ID_1,
      label: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
      detail: "1200",
    });
    expect(settlementsRes.items.some((s) => s.id === SETTLEMENT_ID_2)).toBe(
      false,
    );

    // SETTLEMENT_HANDLES: match by handle, by provider, and unfiltered slices to ENTITY_LIMIT
    const byHandle = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.HANDLES,
      search: "  @alex ",
    });
    expect(byHandle.items).toEqual([
      {
        id: HANDLE_ID_1,
        label: "@alex-venmo",
        detail: SETTLEMENT_HANDLE_PROVIDER.VENMO,
      },
    ]);
    const byProvider = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.HANDLES,
      search: "  ZELLE ",
    });
    expect(byProvider.items).toEqual([
      {
        id: HANDLE_ID_2,
        label: "alex@bank",
        detail: SETTLEMENT_HANDLE_PROVIDER.ZELLE,
      },
    ]);
    const allHandles = await lookupFn({
      entityKind: HELPER_ENTITY_KIND.HANDLES,
    });
    expect(allHandles.items).toHaveLength(HELPER_LIMITS.ENTITY_LIMIT);
  });

  it("handles entity lookups when activeGroupId and optional snapshot arrays are omitted", async () => {
    let lookupFn:
      | ((q: HelperEntityLookupRequest) => Promise<HelperEntityLookupOutput>)
      | undefined;

    generateReplyMock.mockImplementationOnce(
      async (
        _ctx: unknown,
        resolver: (
          q: HelperEntityLookupRequest,
        ) => Promise<HelperEntityLookupOutput>,
      ) => {
        lookupFn = resolver;
        return {
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Empty",
          capabilities: [],
          followUpChips: [],
          actionProposal: null,
          actionPreviewFields: [],
          redirectProposal: null,
        };
      },
    );

    await aiHelperController.chat({
      message: "Check empty state",
      pageSnapshot: makeSnapshot({ activeGroupId: null }),
      history: [],
    });

    if (!lookupFn) throw new Error("lookupFn not captured");
    expect(
      (await lookupFn({ entityKind: HELPER_ENTITY_KIND.GROUPS })).items,
    ).toEqual([]);
    expect(
      (await lookupFn({ entityKind: HELPER_ENTITY_KIND.MEMBERS })).items,
    ).toEqual([]);
    expect(
      (await lookupFn({ entityKind: HELPER_ENTITY_KIND.EXPENSES })).items,
    ).toEqual([]);
    expect(
      (await lookupFn({ entityKind: HELPER_ENTITY_KIND.SETTLEMENTS })).items,
    ).toEqual([]);
    expect(
      (await lookupFn({ entityKind: HELPER_ENTITY_KIND.HANDLES })).items,
    ).toEqual([]);
  });

  it("validates ACTION_PROPOSAL including same-group vs cross-group auth, JSON error handling, non-object payloads, off-page redirect, danger-zone, and unknown action", async () => {
    // 0. Non-ACTION_PROPOSAL with actionProposal attached bypasses proposal validation
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message: "Plain explanation",
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
        title: "Update settings",
        summary: "Off-page if validated",
        endpoint: "/api/settings",
        method: HELPER_HTTP_METHOD.PATCH,
        payloadJson: JSON.stringify({ autoIncludeInExpenses: false }),
        previewFields: [],
      },
      actionPreviewFields: [],
      redirectProposal: null,
    });
    const nonProposalRes = await aiHelperController.chat({
      message: "Explain settings",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
      }),
      history: [],
    });
    expect(nonProposalRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(nonProposalRes.data.message).toBe("Plain explanation");

    // 1. Valid ACTION_PROPOSAL with same groupId skips extra membership check
    getByGroupAndUserMock.mockClear();
    getByGroupAndUserMock.mockResolvedValue(makeMember(GROUP_ID, USER_ID));
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Same group reminder",
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
        title: "Send reminder",
        summary: "Remind member",
        endpoint: "/api/reminders",
        method: HELPER_HTTP_METHOD.POST,
        payloadJson: JSON.stringify({
          groupId: GROUP_ID,
          debtorId: OTHER_USER_ID,
          channel: "PUSH",
        }),
        previewFields: [{ label: "Channel", value: "PUSH" }],
      },
      actionPreviewFields: [{ label: "Channel", value: "PUSH" }],
      redirectProposal: null,
    });
    const sameGroupRes = await aiHelperController.chat({
      message: "Send a reminder",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.DASHBOARD,
        pathname: "/dashboard",
      }),
      history: [],
    });
    expect(sameGroupRes.data.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(getByGroupAndUserMock).toHaveBeenCalledTimes(1);

    // 2. Valid ACTION_PROPOSAL with different groupId triggers membership check
    getByGroupAndUserMock
      .mockResolvedValueOnce(makeMember(GROUP_ID, USER_ID))
      .mockResolvedValueOnce(null);
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Ready to send reminder",
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
        title: "Send reminder",
        summary: "Remind member",
        endpoint: "/api/reminders",
        method: HELPER_HTTP_METHOD.POST,
        payloadJson: JSON.stringify({
          groupId: OTHER_GROUP_ID,
          debtorId: OTHER_USER_ID,
          channel: "PUSH",
        }),
        previewFields: [{ label: "Channel", value: "PUSH" }],
      },
      actionPreviewFields: [{ label: "Channel", value: "PUSH" }],
      redirectProposal: null,
    });
    await expect(
      aiHelperController.chat({
        message: "Send a reminder",
        pageSnapshot: makeSnapshot({
          pageId: HELPER_PAGE_ID.DASHBOARD,
          pathname: "/dashboard",
        }),
        history: [],
      }),
    ).rejects.toThrow(AccessDeniedError);

    // 3. Valid ACTION_PROPOSAL with null, array, and non-string groupId payloads does not crash or re-check membership
    for (const payloadJson of [
      "null",
      "[]",
      JSON.stringify({ groupId: 123 }),
    ]) {
      getByGroupAndUserMock.mockClear();
      getByGroupAndUserMock.mockResolvedValue(makeMember(GROUP_ID, USER_ID));
      generateReplyMock.mockResolvedValueOnce({
        kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
        message: "Non-group payload",
        capabilities: [],
        followUpChips: [],
        actionProposal: {
          actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
          title: "Update settings",
          summary: "Update",
          endpoint: "/api/settings",
          method: HELPER_HTTP_METHOD.PATCH,
          payloadJson,
          previewFields: [],
        },
        actionPreviewFields: [],
        redirectProposal: null,
      });
      const res = await aiHelperController.chat({
        message: "Update settings",
        pageSnapshot: makeSnapshot({
          pageId: HELPER_PAGE_ID.SETTINGS,
          pathname: "/settings",
        }),
        history: [],
      });
      expect(res.data.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(getByGroupAndUserMock).toHaveBeenCalledTimes(1);
    }

    // 4. Malformed JSON payload does not throw SyntaxError; non-SyntaxError from JSON.parse is rethrown
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Broken payload",
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
        title: "Send reminder",
        summary: "Remind",
        endpoint: "/api/reminders",
        method: HELPER_HTTP_METHOD.POST,
        payloadJson: "{invalid-json",
        previewFields: [],
      },
      actionPreviewFields: [],
      redirectProposal: null,
    });
    const malformedRes = await aiHelperController.chat({
      message: "Send reminder",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.DASHBOARD,
        pathname: "/dashboard",
      }),
      history: [],
    });
    expect(malformedRes.data.message).toBe("Broken payload");

    const parseSpy = vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
      throw new TypeError("unexpected json parse failure");
    });
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Parse error",
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
        title: "Send reminder",
        summary: "Remind",
        endpoint: "/api/reminders",
        method: HELPER_HTTP_METHOD.POST,
        payloadJson: "{}",
        previewFields: [],
      },
      actionPreviewFields: [],
      redirectProposal: null,
    });
    await expect(
      aiHelperController.chat({
        message: "Send reminder",
        pageSnapshot: makeSnapshot({
          pageId: HELPER_PAGE_ID.DASHBOARD,
          pathname: "/dashboard",
        }),
        history: [],
      }),
    ).rejects.toThrow("unexpected json parse failure");
    parseSpy.mockRestore();

    // 5. OFF_PAGE action proposal converts into REDIRECT_PROPOSAL with non-empty capabilities & chips
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Update settings",
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
        title: "Update settings",
        summary: "Change prefs",
        endpoint: "/api/settings",
        method: HELPER_HTTP_METHOD.PATCH,
        payloadJson: JSON.stringify({ autoIncludeInExpenses: false }),
        previewFields: [],
      },
      actionPreviewFields: [],
      redirectProposal: null,
    });
    const offPageRes = await aiHelperController.chat({
      message: "Update my notification preferences",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
      }),
      history: [],
    });
    expect(offPageRes.data.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(offPageRes.data.capabilities.length).toBeGreaterThan(0);
    expect(offPageRes.data.followUpChips.length).toBeGreaterThan(0);
    expect(offPageRes.data.actionProposal).toBeNull();
    expect(offPageRes.data.redirectProposal).not.toBeNull();

    // 6. DANGER_ZONE actionType declines with DANGER_ZONE_DECLINE
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Delete account",
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType: "DELETE_ACCOUNT" as unknown as HelperActionTypeParam,
        title: "Delete account",
        summary: "Danger",
        endpoint: "/api/account",
        method: HELPER_HTTP_METHOD.POST,
        payloadJson: "{}",
        previewFields: [],
      },
      actionPreviewFields: [],
      redirectProposal: null,
    });
    const dangerActionRes = await aiHelperController.chat({
      message: "Help me with my profile",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.SETTINGS,
        pathname: "/settings",
      }),
      history: [],
    });
    expect(dangerActionRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(dangerActionRes.data.message).toBe(
      HELPER_MESSAGES.DANGER_ZONE_DECLINE,
    );

    // 7. UNKNOWN_ACTION declines with DANGER_ZONE_DECLINE
    generateReplyMock.mockResolvedValueOnce({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Mystery",
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType:
          "TOTALLY_UNKNOWN_ACTION" as unknown as HelperActionTypeParam,
        title: "Unknown",
        summary: "Unknown",
        endpoint: "/api/unknown",
        method: HELPER_HTTP_METHOD.POST,
        payloadJson: "{}",
        previewFields: [],
      },
      actionPreviewFields: [],
      redirectProposal: null,
    });
    const unknownRes = await aiHelperController.chat({
      message: "Do something",
      pageSnapshot: makeSnapshot(),
      history: [],
    });
    expect(unknownRes.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(unknownRes.data.message).toBe(HELPER_MESSAGES.DANGER_ZONE_DECLINE);
  });
});

type HelperActionTypeParam =
  (typeof HELPER_ACTION_TYPE)[keyof typeof HELPER_ACTION_TYPE];
