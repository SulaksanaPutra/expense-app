import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  BillingCycle,
  Expense,
  Group,
  GroupInvite,
  GroupMember,
  Settlement,
  User,
} from "@/types";
import type { Database } from "@/types/database";

const mockSession = vi.hoisted(() => ({
  supabase: null as SupabaseClient<Database> | null,
  userId: null as string | null,
  memberships: [] as GroupMember[],
  profile: null as User | null,
}));

vi.mock("@/services/session.service", () => ({
  getRequestSupabaseClient: vi.fn(async () => mockSession.supabase),
  getAuthenticatedUserId: vi.fn(async () => mockSession.userId),
  getAuthenticatedMemberships: vi.fn(async () => mockSession.memberships),
  getAuthenticatedProfile: vi.fn(async () => mockSession.profile),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: vi.fn(() => false),
  createAdminClient: vi.fn(),
}));

import {
  computeEqualSplit,
  computeExactSplit,
  computePercentageSplit,
  computeSharesSplit,
  validateCustomRatios,
  validateShareUnits,
  validateSplitBreakdown,
} from "@/services/engines/split-engine";
import {
  computeGroupMemberNetBalances,
  computeMemberNetBalancesFromEdges,
  computeMultiGroupDebtEdges,
  computePairwiseGroupDebtEdges,
  simplifyBipartiteGroupDebts,
} from "@/services/engines/debt-simplification";
import {
  computeExpensesKpiSummary,
  evaluateExpenseLockAndSettlement,
  filterAndSortExpenses,
} from "@/services/engines/expense-ledger";
import {
  createExpense,
  deleteExpense,
  getExpensesReport,
  listExpenses,
  updateExpense,
} from "@/services/expenses.service";
import {
  confirmSettlement,
  createSettlement,
  deleteSettlement,
  listSettlements,
} from "@/services/settlements.service";
import {
  closeBillingCycle,
  listBillingCycles,
} from "@/services/billing-cycles.service";
import {
  archiveGroup,
  createGroup,
  deleteGroup,
  listGroups,
  restoreGroup,
  updateGroup,
  updateGroupRatios,
} from "@/services/groups.service";
import {
  claimGroupGuest,
  createGroupGuest,
  leaveGroup,
  listGroupMembers,
  removeGroupMember,
} from "@/services/group-members.service";
import {
  createSignedInviteToken,
  INVITE_TOKEN_TTL_MS,
  joinGroup,
  regenerateGroupInvite,
  revokeGroupInvite,
  sendGroupInvite,
  verifySignedInviteToken,
} from "@/services/group-invites.service";

type MockRow = Record<string, unknown>;

interface QueryResult {
  data: unknown;
  error: { message: string; code?: string } | null;
}

type TableHandler = (ctx: {
  table: string;
  op: "select" | "insert" | "update" | "delete";
  payload?: MockRow;
  filters: Array<{ kind: string; col?: string; val?: unknown }>;
  singleMode: "many" | "single" | "maybeSingle";
}) => QueryResult;

function createMockSupabase(handler: TableHandler): SupabaseClient<Database> {
  return {
    from: (table: string) => {
      let op: "select" | "insert" | "update" | "delete" = "select";
      let payload: MockRow | undefined;
      const filters: Array<{ kind: string; col?: string; val?: unknown }> = [];
      let singleMode: "many" | "single" | "maybeSingle" = "many";

      const builder = {
        select: (_cols?: string) => builder,
        insert: (data: MockRow) => {
          op = "insert";
          payload = data;
          return builder;
        },
        update: (data: MockRow) => {
          op = "update";
          payload = data;
          return builder;
        },
        delete: () => {
          op = "delete";
          return builder;
        },
        eq: (col: string, val: unknown) => {
          filters.push({ kind: "eq", col, val });
          return builder;
        },
        neq: (col: string, val: unknown) => {
          filters.push({ kind: "neq", col, val });
          return builder;
        },
        in: (col: string, val: unknown) => {
          filters.push({ kind: "in", col, val });
          return builder;
        },
        is: (col: string, val: unknown) => {
          filters.push({ kind: "is", col, val });
          return builder;
        },
        gte: (col: string, val: unknown) => {
          filters.push({ kind: "gte", col, val });
          return builder;
        },
        lte: (col: string, val: unknown) => {
          filters.push({ kind: "lte", col, val });
          return builder;
        },
        order: (_col: string, _opts?: { ascending?: boolean }) => builder,
        limit: (_n: number) => builder,
        single: () => {
          singleMode = "single";
          return Promise.resolve(
            handler({ table, op, payload, filters, singleMode }),
          );
        },
        maybeSingle: () => {
          singleMode = "maybeSingle";
          return Promise.resolve(
            handler({ table, op, payload, filters, singleMode }),
          );
        },
        then: (
          onFulfilled: (val: QueryResult) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) => {
          return Promise.resolve(
            handler({ table, op, payload, filters, singleMode }),
          ).then(onFulfilled, onRejected);
        },
      };

      return builder;
    },
  } as unknown as SupabaseClient<Database>;
}

const USER_1 = "11111111-1111-4111-8111-111111111111";
const USER_2 = "22222222-2222-4222-8222-222222222222";
const USER_3 = "33333333-3333-4333-8333-333333333333";
const GROUP_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const GROUP_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function makeMember(
  userId: string,
  role: "ADMIN" | "MEMBER" = "MEMBER",
  status: "ACTIVE" | "FORMER_MEMBER" = "ACTIVE",
  sharePercentage = 50,
): GroupMember {
  return {
    group_id: GROUP_1,
    user_id: userId,
    role,
    status,
    share_percentage: sharePercentage,
    share_units: 1,
    joined_at: "2026-01-01T00:00:00.000Z",
  };
}

function makeGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: GROUP_1,
    name: "Test House",
    slug: "test-house",
    group_type: "RESIDENTIAL",
    category: "HOME",
    status: "ACTIVE",
    base_currency: "USD",
    default_split_mode: "EQUAL",
    operational_budget_cents: 100_000,
    billing_cycle_anchor_day: 1,
    cycle_reset_day: 1,
    auto_settle_on_reset: true,
    allow_any_member_add_expense: true,
    require_receipt_over_100: false,
    send_cycle_close_reminders: true,
    trip_auto_archive_enabled: true,
    trip_auto_archive_days: 14,
    residential_lease_prompt_enabled: true,
    zero_balance_since: null,
    lease_prompt_snoozed_until: null,
    archived_at: null,
    archived_by: null,
    invite_token: "token",
    invite_token_version: 1,
    created_by: USER_1,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    group_id: GROUP_1,
    created_by: USER_1,
    paid_by: USER_1,
    description: "Groceries",
    category: "Groceries",
    expense_date: "2026-12-05",
    amount_cents: 1000,
    currency: "USD",
    split_method: "EQUAL",
    split_breakdown: [
      { user_id: USER_1, share_cents: 500, percentage: 50 },
      { user_id: USER_2, share_cents: 500, percentage: 50 },
    ],
    receipt_url: null,
    adjustment_for_expense_id: null,
    is_locked: false,
    deleted_at: null,
    created_at: "2026-12-05T00:00:00.000Z",
    updated_at: "2026-12-05T00:00:00.000Z",
    ...overrides,
  };
}

function makeSettlement(overrides: Partial<Settlement> = {}): Settlement {
  return {
    id: "ssssssss-ssss-4sss-8sss-ssssssssssss",
    group_id: GROUP_1,
    payer_id: USER_2,
    recipient_id: USER_1,
    amount_cents: 500,
    currency: "USD",
    payment_rail: "VENMO",
    settlement_handle_id: null,
    status: "PENDING_CONFIRMATION",
    confirmed_by: null,
    confirmed_at: null,
    settled_at: "2026-12-06T00:00:00.000Z",
    ...overrides,
  };
}

describe("Wave 2 Server Engines (#179)", () => {
  describe("split-engine", () => {
    it("distributes equal splits with deterministic payer-first penny rounding", () => {
      const breakdown = computeEqualSplit({
        amountCents: 100,
        paidBy: USER_2,
        participantIds: [USER_1, USER_2, USER_3],
      });
      expect(breakdown).toHaveLength(3);
      const sum = breakdown.reduce((acc, item) => acc + item.share_cents, 0);
      expect(sum).toBe(100);
      expect(breakdown.find((b) => b.user_id === USER_2)?.share_cents).toBe(34);
      expect(breakdown.find((b) => b.user_id === USER_1)?.share_cents).toBe(33);
      expect(breakdown.find((b) => b.user_id === USER_3)?.share_cents).toBe(33);
    });

    it("computes percentage, shares, and exact splits with zero penny bleed", () => {
      const pct = computePercentageSplit({
        amountCents: 1001,
        paidBy: USER_1,
        participants: [
          { userId: USER_1, percentage: 33.33 },
          { userId: USER_2, percentage: 66.67 },
        ],
      });
      expect(pct.ok).toBe(true);
      if (pct.ok) {
        expect(pct.breakdown.reduce((s, b) => s + b.share_cents, 0)).toBe(1001);
      }

      const shares = computeSharesSplit({
        amountCents: 1000,
        paidBy: USER_1,
        participants: [
          { userId: USER_1, shares: 1 },
          { userId: USER_2, shares: 2 },
        ],
      });
      expect(shares.ok).toBe(true);
      if (shares.ok) {
        expect(shares.breakdown.reduce((s, b) => s + b.share_cents, 0)).toBe(
          1000,
        );
      }

      const exact = computeExactSplit({
        amountCents: 500,
        participants: [
          { userId: USER_1, shareCents: 200 },
          { userId: USER_2, shareCents: 300 },
        ],
      });
      expect(exact.ok).toBe(true);
    });

    it("rejects former or non-group members in validateSplitBreakdown", () => {
      const res = validateSplitBreakdown({
        amountCents: 1000,
        splitMethod: "EQUAL",
        splitBreakdown: [
          { user_id: USER_1, share_cents: 500 },
          { user_id: USER_3, share_cents: 500 },
        ],
        activeMemberIds: [USER_1, USER_2],
        paidBy: USER_1,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INVALID_SPLIT_PARTICIPANT");
      }
    });

    it("validates custom ratios and share units", () => {
      const okRatios = validateCustomRatios(
        [
          { userId: USER_1, sharePercentage: 40 },
          { userId: USER_2, sharePercentage: 60 },
        ],
        [USER_1, USER_2],
      );
      expect(okRatios.ok).toBe(true);

      const badRatios = validateCustomRatios(
        [
          { userId: USER_1, sharePercentage: 40 },
          { userId: USER_2, sharePercentage: 50 },
        ],
        [USER_1, USER_2],
      );
      expect(badRatios.ok).toBe(false);

      const okUnits = validateShareUnits(
        [
          { userId: USER_1, shareUnits: 1.5 },
          { userId: USER_2, shareUnits: 2.5 },
        ],
        [USER_1, USER_2],
      );
      expect(okUnits.ok).toBe(true);
    });
  });

  describe("debt-simplification", () => {
    it("simplifies bipartite debts while preserving net balances to the cent", () => {
      const expenses = [
        makeExpense({
          id: "e1",
          paid_by: USER_1,
          amount_cents: 3000,
          split_breakdown: [
            { user_id: USER_1, share_cents: 1000 },
            { user_id: USER_2, share_cents: 1000 },
            { user_id: USER_3, share_cents: 1000 },
          ],
        }),
        makeExpense({
          id: "e2",
          paid_by: USER_2,
          amount_cents: 1500,
          split_breakdown: [
            { user_id: USER_1, share_cents: 500 },
            { user_id: USER_2, share_cents: 500 },
            { user_id: USER_3, share_cents: 500 },
          ],
        }),
      ];
      const settlements = [
        makeSettlement({
          status: "PENDING_CONFIRMATION",
          amount_cents: 9999,
        }),
      ];

      const groupCtx = {
        id: GROUP_1,
        name: "Test House",
        base_currency: "USD",
        members: [
          { userId: USER_1, name: "Alice" },
          { userId: USER_2, name: "Bob" },
          { userId: USER_3, name: "Carol" },
        ],
      };

      const netBefore = computeGroupMemberNetBalances({
        groupId: GROUP_1,
        memberIds: [USER_1, USER_2, USER_3],
        expenses,
        settlements,
      });

      const edges = simplifyBipartiteGroupDebts({
        group: groupCtx,
        netByUser: netBefore,
      });
      const netAfter = computeMemberNetBalancesFromEdges(edges, [
        USER_1,
        USER_2,
        USER_3,
      ]);

      expect(netAfter.get(USER_1)).toBe(netBefore.get(USER_1));
      expect(netAfter.get(USER_2)).toBe(netBefore.get(USER_2));
      expect(netAfter.get(USER_3)).toBe(netBefore.get(USER_3));
      expect(edges).toHaveLength(1);
      expect(edges[0]).toMatchObject({
        payerId: USER_3,
        recipientId: USER_1,
        amountCents: 1500,
      });
    });

    it("isolates debts strictly per group_id", () => {
      const edges = computeMultiGroupDebtEdges({
        groups: [
          {
            id: GROUP_1,
            name: "G1",
            base_currency: "USD",
            members: [
              { userId: USER_1, name: "A" },
              { userId: USER_2, name: "B" },
            ],
          },
          {
            id: GROUP_2,
            name: "G2",
            base_currency: "EUR",
            members: [
              { userId: USER_1, name: "A" },
              { userId: USER_2, name: "B" },
            ],
          },
        ],
        expenses: [
          makeExpense({
            group_id: GROUP_1,
            paid_by: USER_1,
            amount_cents: 1000,
            split_breakdown: [
              { user_id: USER_1, share_cents: 500 },
              { user_id: USER_2, share_cents: 500 },
            ],
          }),
          makeExpense({
            group_id: GROUP_2,
            paid_by: USER_2,
            amount_cents: 1000,
            split_breakdown: [
              { user_id: USER_1, share_cents: 500 },
              { user_id: USER_2, share_cents: 500 },
            ],
          }),
        ],
        settlements: [],
      });

      expect(edges).toHaveLength(2);
      expect(edges[0].groupId).toBe(GROUP_1);
      expect(edges[1].groupId).toBe(GROUP_2);

      const pairwise = computePairwiseGroupDebtEdges({
        group: {
          id: GROUP_1,
          name: "G1",
          base_currency: "USD",
          members: [
            { userId: USER_1, name: "A" },
            { userId: USER_2, name: "B" },
          ],
        },
        expenses: [makeExpense()],
        settlements: [],
      });
      expect(pairwise).toHaveLength(1);
    });
  });

  describe("expense-ledger", () => {
    it("evaluates hybrid locking via closed cycles and confirmed settlement watermarks", () => {
      const exp = makeExpense({ expense_date: "2026-12-05" });
      const closedCycle: BillingCycle = {
        id: "bc-1",
        group_id: GROUP_1,
        period_start: "2026-12-01",
        period_end: "2026-12-31",
        status: "CLOSED",
        closed_by: USER_1,
        closed_at: "2026-12-31T00:00:00.000Z",
        created_at: "2026-12-01T00:00:00.000Z",
      };

      const lockedByCycle = evaluateExpenseLockAndSettlement({
        expense: exp,
        currentUserId: USER_1,
        billingCycles: [closedCycle],
        settlements: [],
      });
      expect(lockedByCycle.isCycleClosed).toBe(true);
      expect(lockedByCycle.isLocked).toBe(true);
      expect(lockedByCycle.isSettledForUser).toBe(true);

      const lockedByWatermark = evaluateExpenseLockAndSettlement({
        expense: exp,
        currentUserId: USER_2,
        billingCycles: [],
        settlements: [
          makeSettlement({
            status: "CONFIRMED",
            settled_at: "2026-12-06T00:00:00.000Z",
          }),
        ],
      });
      expect(lockedByWatermark.isSettledByWatermark).toBe(true);
      expect(lockedByWatermark.isLocked).toBe(true);
      expect(lockedByWatermark.isSettledForUser).toBe(true);
    });

    it("filters, sorts, and computes KPI summary", () => {
      const exp1 = makeExpense({ id: "e1", amount_cents: 2000, category: "Groceries" });
      const exp2 = makeExpense({
        id: "e2",
        paid_by: USER_2,
        amount_cents: 4000,
        category: "Dining & Social",
        split_breakdown: [
          { user_id: USER_1, share_cents: 2000 },
          { user_id: USER_2, share_cents: 2000 },
        ],
      });

      const filtered = filterAndSortExpenses({
        expenses: [exp1, exp2],
        activeGroupId: GROUP_1,
        cycleSlug: "2026-12",
        currentUserId: USER_1,
        ownership: "split-with-me",
        sortBy: "amount-desc",
      });
      expect(filtered.map((e) => e.id)).toEqual(["e2"]);

      const summary = computeExpensesKpiSummary({
        expenses: [exp1, exp2],
        groups: [
          {
            id: GROUP_1,
            name: "Test House",
            base_currency: "USD",
            operational_budget_cents: 10_000,
            billing_cycle_anchor_day: 1,
            cycle_reset_day: 1,
            auto_settle_on_reset: true,
            members: [
              { user_id: USER_1, status: "ACTIVE", name: "Alice" },
              { user_id: USER_2, status: "ACTIVE", name: "Bob" },
            ],
          },
        ],
        settlements: [],
        activeGroupId: GROUP_1,
        cycleSlug: "2026-12",
        currentUserId: USER_1,
        userBaseCurrency: "USD",
        personalShareCapCents: 5000,
      });

      expect(summary.totalGroupExpensesCents).toBe(6000);
      expect(summary.transactionCount).toBe(2);
      expect(summary.personalShareCents).toBe(2500);
      expect(summary.youOweCents).toBe(500);
    });
  });
});

describe("Wave 2 Services (#182 & #183)", () => {
  beforeEach(() => {
    mockSession.supabase = null;
    mockSession.userId = null;
    mockSession.memberships = [];
    mockSession.profile = null;
  });

  describe("401 UNAUTHORIZED short-circuiting", () => {
    it("returns 401 across all domain services when unauthenticated", async () => {
      mockSession.supabase = createMockSupabase(() => ({ data: [], error: null }));
      mockSession.userId = null;

      const results = await Promise.all([
        listExpenses({}),
        getExpensesReport({}),
        listSettlements({ groupId: GROUP_1 }),
        listBillingCycles({ groupId: GROUP_1 }),
        listGroups({}),
        listGroupMembers(GROUP_1),
        sendGroupInvite({ groupId: GROUP_1, email: "a@example.com" }),
      ]);

      for (const res of results) {
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.status).toBe(401);
          expect(res.code).toBe("UNAUTHORIZED");
        }
      }
    });
  });

  describe("expenses.service", () => {
    it("enforces group isolation (403) and caps report at 10,000 rows", async () => {
      mockSession.userId = USER_1;
      mockSession.memberships = [makeMember(USER_1, "ADMIN")];
      const manyRows = Array.from({ length: 10_001 }, (_, idx) =>
        makeExpense({ id: `exp-${idx}` }),
      );
      mockSession.supabase = createMockSupabase(({ table }) => {
        if (table === "expenses") return { data: manyRows, error: null };
        return { data: [], error: null };
      });

      const forbidden = await listExpenses({ groupId: GROUP_2 });
      expect(forbidden.ok).toBe(false);
      if (!forbidden.ok) expect(forbidden.status).toBe(403);

      const report = await getExpensesReport({
        groupId: GROUP_1,
        cycleSlug: "2026-12",
      });
      expect(report.ok).toBe(true);
      if (report.ok) {
        expect(report.data.expenses).toHaveLength(10_000);
        expect(report.data.totalCount).toBe(10_001);
        expect(report.data.truncated).toBe(true);
      }
    });

    it("blocks updates/deletes on locked expenses (409) and records revisions when unlocked", async () => {
      mockSession.userId = USER_1;
      mockSession.memberships = [makeMember(USER_1, "ADMIN")];
      let revisionInserted = false;
      const lockedExp = makeExpense({ is_locked: true });
      const unlockedExp = makeExpense({ is_locked: false });

      mockSession.supabase = createMockSupabase(({ table, op }) => {
        if (table === "expenses" && op === "select") {
          return { data: lockedExp, error: null };
        }
        return { data: [], error: null };
      });

      const lockedUpdate = await updateExpense({
        groupId: GROUP_1,
        expenseId: lockedExp.id,
        description: "New",
      });
      expect(lockedUpdate.ok).toBe(false);
      if (!lockedUpdate.ok) expect(lockedUpdate.status).toBe(409);

      const lockedDelete = await deleteExpense({
        groupId: GROUP_1,
        expenseId: lockedExp.id,
      });
      expect(lockedDelete.ok).toBe(false);
      if (!lockedDelete.ok) expect(lockedDelete.status).toBe(409);

      mockSession.supabase = createMockSupabase(({ table, op }) => {
        if (table === "expenses" && op === "select") {
          return { data: unlockedExp, error: null };
        }
        if (table === "group_members") {
          return {
            data: [{ user_id: USER_1 }, { user_id: USER_2 }],
            error: null,
          };
        }
        if (table === "expenses" && op === "update") {
          return {
            data: { ...unlockedExp, description: "Updated" },
            error: null,
          };
        }
        if (table === "expense_revisions" && op === "insert") {
          revisionInserted = true;
          return { data: null, error: null };
        }
        return { data: [], error: null };
      });

      const updated = await updateExpense({
        groupId: GROUP_1,
        expenseId: unlockedExp.id,
        description: "Updated",
      });
      expect(updated.ok).toBe(true);
      expect(revisionInserted).toBe(true);
    });

    it("creates expense and rejects archived groups", async () => {
      mockSession.userId = USER_1;
      mockSession.memberships = [makeMember(USER_1, "ADMIN")];
      mockSession.supabase = createMockSupabase(({ table }) => {
        if (table === "groups") {
          return { data: makeGroup({ status: "ARCHIVED" }), error: null };
        }
        if (table === "group_members") {
          return { data: [{ user_id: USER_1, status: "ACTIVE" }], error: null };
        }
        return { data: [], error: null };
      });

      const res = await createExpense({
        groupId: GROUP_1,
        description: "Dinner",
        category: "Dining & Social",
        amountCents: 2000,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.status).toBe(409);
    });
  });

  describe("settlements.service", () => {
    it("creates, confirms with watermark locking, and cancels pending settlements", async () => {
      mockSession.userId = USER_1;
      mockSession.memberships = [makeMember(USER_1, "ADMIN")];
      const pending = makeSettlement({ status: "PENDING_CONFIRMATION" });
      const confirmed = makeSettlement({ status: "CONFIRMED" });
      let lockedExpenseIds: unknown = null;

      mockSession.supabase = createMockSupabase(({ table, op, payload }) => {
        if (table === "groups") return { data: makeGroup(), error: null };
        if (table === "group_members") {
          return { data: makeMember(USER_1, "ADMIN"), error: null };
        }
        if (table === "settlements" && op === "select") {
          return { data: pending, error: null };
        }
        if (table === "settlements" && op === "update") {
          return { data: confirmed, error: null };
        }
        if (table === "expenses" && op === "select") {
          return { data: [makeExpense()], error: null };
        }
        if (table === "expenses" && op === "update") {
          lockedExpenseIds = payload;
          return { data: [], error: null };
        }
        return { data: [], error: null };
      });

      const confirmRes = await confirmSettlement({
        groupId: GROUP_1,
        settlementId: pending.id,
      });
      expect(confirmRes.ok).toBe(true);
      expect(lockedExpenseIds).toEqual({ is_locked: true });

      const badCreate = await createSettlement({
        groupId: GROUP_1,
        payerId: USER_1,
        recipientId: USER_1,
        amountCents: 500,
      });
      expect(badCreate.ok).toBe(false);
      if (!badCreate.ok) expect(badCreate.status).toBe(400);

      mockSession.supabase = createMockSupabase(({ table, op }) => {
        if (table === "groups") return { data: makeGroup(), error: null };
        if (table === "group_members") {
          return { data: makeMember(USER_1, "ADMIN"), error: null };
        }
        if (table === "settlements" && op === "select") {
          return { data: pending, error: null };
        }
        if (table === "settlements" && op === "delete") {
          return { data: { id: pending.id }, error: null };
        }
        return { data: [], error: null };
      });

      const delRes = await deleteSettlement({
        groupId: GROUP_1,
        settlementId: pending.id,
      });
      expect(delRes.ok).toBe(true);
    });
  });

  describe("billing-cycles.service", () => {
    it("closes an open billing cycle and locks expenses in window", async () => {
      mockSession.userId = USER_1;
      mockSession.memberships = [makeMember(USER_1, "ADMIN")];
      const closedCycle: BillingCycle = {
        id: "bc-1",
        group_id: GROUP_1,
        period_start: "2026-12-01",
        period_end: "2026-12-31",
        status: "CLOSED",
        closed_by: USER_1,
        closed_at: "2026-12-08T00:00:00.000Z",
        created_at: "2026-12-08T00:00:00.000Z",
      };

      mockSession.supabase = createMockSupabase(({ table, op }) => {
        if (table === "groups") return { data: makeGroup(), error: null };
        if (table === "billing_cycles" && op === "select") {
          return { data: null, error: null };
        }
        if (table === "billing_cycles" && op === "insert") {
          return { data: closedCycle, error: null };
        }
        if (table === "expenses" && op === "update") {
          return { data: [{ id: "e1" }, { id: "e2" }], error: null };
        }
        return { data: [], error: null };
      });

      const res = await closeBillingCycle({
        groupId: GROUP_1,
        cycleSlug: "2026-12",
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.billingCycle.status).toBe("CLOSED");
        expect(res.data.lockedExpenseCount).toBe(2);
      }
    });
  });

  describe("groups.service", () => {
    it("creates, updates, archives, restores with ratio check, and guards delete", async () => {
      mockSession.userId = USER_1;
      mockSession.memberships = [makeMember(USER_1, "ADMIN")];

      mockSession.supabase = createMockSupabase(({ table, op }) => {
        if (table === "groups" && op === "insert") {
          return { data: makeGroup(), error: null };
        }
        if (table === "groups" && op === "update") {
          return { data: makeGroup(), error: null };
        }
        if (table === "groups" && op === "select") {
          return { data: makeGroup(), error: null };
        }
        if (table === "group_members") {
          return {
            data: [{ user_id: USER_1 }, { user_id: USER_2 }],
            error: null,
          };
        }
        return { data: [], error: null };
      });

      const created = await createGroup({
        name: "Trip 2026",
        category: "TRIP",
        baseCurrency: "USD",
        defaultSplitMode: "EQUAL",
        operationalBudgetCents: 50_000,
        billingCycleAnchorDay: 1,
        memberEmails: [],
      });
      expect(created.ok).toBe(true);

      const updated = await updateGroup({
        groupId: GROUP_1,
        name: "Renamed",
      });
      expect(updated.ok).toBe(true);

      const ratios = await updateGroupRatios({
        groupId: GROUP_1,
        defaultSplitMode: "PERCENTAGE",
        allocations: [
          { userId: USER_1, sharePercentage: 60 },
          { userId: USER_2, sharePercentage: 40 },
        ],
      });
      expect(ratios.ok).toBe(true);

      const archived = await archiveGroup({ groupId: GROUP_1 });
      expect(archived.ok).toBe(true);
      if (archived.ok) expect(archived.data.status).toBe("ARCHIVED");

      mockSession.supabase = createMockSupabase(({ table, op }) => {
        if (table === "groups" && op === "select") {
          return {
            data: makeGroup({
              status: "ARCHIVED",
              default_split_mode: "PERCENTAGE",
            }),
            error: null,
          };
        }
        if (table === "group_members") {
          return { data: [{ share_percentage: 50 }], error: null };
        }
        return { data: [], error: null };
      });

      const restored = await restoreGroup({ groupId: GROUP_1 });
      expect(restored.ok).toBe(true);
      if (restored.ok) {
        expect(restored.data.status).toBe("NEEDS_RATIO_UPDATE");
      }

      const deleteUnsettled = await deleteGroup({ groupId: GROUP_1 });
      expect(deleteUnsettled.ok).toBe(true);
    });
  });

  describe("group-members.service", () => {
    it("enforces departure guards and FORMER_MEMBER transitions", async () => {
      mockSession.userId = USER_1;
      mockSession.memberships = [makeMember(USER_1, "ADMIN")];

      mockSession.supabase = createMockSupabase(({ table, op }) => {
        if (table === "groups") return { data: makeGroup(), error: null };
        if (table === "group_members" && op === "select") {
          return {
            data: [
              makeMember(USER_1, "ADMIN", "ACTIVE", 50),
              makeMember(USER_2, "MEMBER", "ACTIVE", 50),
            ],
            error: null,
          };
        }
        if (table === "expenses") {
          return { data: [makeExpense()], error: null };
        }
        if (table === "settlements") {
          return { data: [], error: null };
        }
        return { data: [], error: null };
      });

      const blockedLeave = await leaveGroup({ groupId: GROUP_1 });
      expect(blockedLeave.ok).toBe(false);
      if (!blockedLeave.ok) expect(blockedLeave.code).toBe("UNSETTLED_BALANCE");

      const selfRemove = await removeGroupMember({
        groupId: GROUP_1,
        targetUserId: USER_1,
      });
      expect(selfRemove.ok).toBe(false);
      if (!selfRemove.ok) {
        expect(selfRemove.code).toBe("SELF_REMOVE_USE_LEAVE");
      }

      const formerRes = await removeGroupMember({
        groupId: GROUP_1,
        targetUserId: USER_2,
      });
      expect(formerRes.ok).toBe(true);
      if (formerRes.ok) {
        expect(formerRes.data.transition).toBe("FORMER_MEMBER");
        expect(formerRes.data.netBalanceCents).toBe(-500);
      }

      mockSession.supabase = createMockSupabase(({ table, op }) => {
        if (table === "groups") return { data: makeGroup(), error: null };
        if (table === "group_members" && op === "insert") {
          return { data: makeMember(USER_3, "MEMBER"), error: null };
        }
        if (table === "group_members" && op === "select") {
          return { data: makeMember(USER_3, "MEMBER"), error: null };
        }
        return { data: [], error: null };
      });

      const guest = await createGroupGuest({ groupId: GROUP_1, name: "Guest" });
      expect(guest.ok).toBe(true);

      const claimed = await claimGroupGuest({
        groupId: GROUP_1,
        guestUserId: USER_3,
      });
      expect(claimed.ok).toBe(true);
    });
  });

  describe("group-invites.service", () => {
    it("generates and verifies 14-day signed invite tokens and handles expiry/revocation", async () => {
      const nowMs = Date.UTC(2026, 11, 8, 0, 0, 0);
      const token = createSignedInviteToken({
        groupId: GROUP_1,
        slug: "test-house",
        version: 1,
        issuedAtMs: nowMs,
        expiresInMs: INVITE_TOKEN_TTL_MS,
      });

      const valid = verifySignedInviteToken({
        token,
        expectedSlug: "test-house",
        currentVersion: 1,
        nowMs: nowMs + 1000,
      });
      expect(valid.ok).toBe(true);

      const expired = verifySignedInviteToken({
        token,
        expectedSlug: "test-house",
        currentVersion: 1,
        nowMs: nowMs + INVITE_TOKEN_TTL_MS + 1,
      });
      expect(expired.ok).toBe(false);
      if (!expired.ok) expect(expired.code).toBe("EXPIRED");

      const revoked = verifySignedInviteToken({
        token,
        expectedSlug: "test-house",
        currentVersion: 2,
        nowMs: nowMs + 1000,
      });
      expect(revoked.ok).toBe(false);
      if (!revoked.ok) expect(revoked.code).toBe("REVOKED");

      mockSession.userId = USER_1;
      mockSession.memberships = [makeMember(USER_1, "ADMIN")];
      const inviteRow: GroupInvite = {
        id: "inv-1",
        group_id: GROUP_1,
        invited_email: "friend@example.com",
        invited_by: USER_1,
        token,
        status: "PENDING",
        expires_at: "2026-12-22T00:00:00.000Z",
        created_at: "2026-12-08T00:00:00.000Z",
      };

      mockSession.supabase = createMockSupabase(({ table, op }) => {
        if (table === "groups") return { data: makeGroup(), error: null };
        if (table === "group_invites" && op === "insert") {
          return { data: inviteRow, error: null };
        }
        if (table === "group_invites" && op === "update") {
          return { data: { id: "inv-1" }, error: null };
        }
        return { data: [], error: null };
      });

      const sent = await sendGroupInvite({
        groupId: GROUP_1,
        email: "friend@example.com",
      });
      expect(sent.ok).toBe(true);

      const regen = await regenerateGroupInvite({ groupId: GROUP_1 });
      expect(regen.ok).toBe(true);
      if (regen.ok) expect(regen.data.inviteTokenVersion).toBe(2);

      const rev = await revokeGroupInvite(GROUP_1, "inv-1");
      expect(rev.ok).toBe(true);

      const joined = await joinGroup({ slug: "test-house", token });
      expect(joined.ok).toBe(true);
    });
  });
});
