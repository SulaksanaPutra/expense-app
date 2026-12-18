import { describe, expect, it } from "vitest";
import {
  formatCycleRangePill,
  formatShortCycleLabel,
  getBillingCycleDateRange,
  getBillingCycleWindow,
  getNextSettlementDate,
  getUserShareCents,
  isBillingCycleClosedForWindow,
  stepCycleSlugSafe,
} from "@/app/(app)/dashboard/utils/dashboard-cycles";
import {
  computeDashboardKpiSummary,
  createEmptyKpiSummary,
} from "@/app/(app)/dashboard/utils/dashboard-rollup";
import { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { SplitBreakdownOutput } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { UserResource } from "@/dto/users";
import {
  computeEqualSplit,
  computePercentageSplit,
  computeSharesSplit,
  resolveSplitBreakdown,
} from "@/lib/transform/expense-splits";
import { resolveLedgerSplit } from "@/lib/security/ledger-guards";
import { MEMBER_STATUS, SPLIT_METHOD } from "@/types";
import {
  ALL_GROUPS_VALUE,
  getCurrentCycleSlug,
  isValidCycleSlug,
  parseCycleParam,
  stepCycleSlug,
} from "@/utils/cycles";
import { formatCycleLabel } from "@/utils/url-state";

const MS_PER_DAY = 86_400_000;

interface LedgerEntry {
  paidBy: string;
  amountCents: number;
  breakdown: readonly SplitBreakdownOutput[];
}

function accumulateNetBalances(
  entries: readonly LedgerEntry[],
): Map<string, number> {
  const netByUser = new Map<string, number>();

  for (const entry of entries) {
    netByUser.set(
      entry.paidBy,
      (netByUser.get(entry.paidBy) ?? 0) + entry.amountCents,
    );
    for (const share of entry.breakdown) {
      netByUser.set(
        share.user_id,
        (netByUser.get(share.user_id) ?? 0) - share.share_cents,
      );
    }
  }

  return netByUser;
}

function makeUser(id: string, fullName: string): UserResource {
  return {
    id,
    fullName,
    email: `${id}@example.test`,
    avatarUrl: null,
  };
}

function makeGroup(overrides: Partial<GroupResource> = {}): GroupResource {
  return {
    id: "grp-1",
    name: "Household",
    slug: "household",
    groupType: "RESIDENTIAL",
    category: "HOME",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: null,
    billingCycleAnchorDay: 1,
    cycleResetDay: 1,
    tripAutoArchiveEnabled: false,
    tripAutoArchiveDays: 14,
    residentialLeasePromptEnabled: false,
    zeroBalanceSince: null,
    leasePromptSnoozedUntil: null,
    archivedAt: null,
    archivedBy: null,
    inviteToken: "tok-1",
    inviteTokenVersion: 1,
    createdBy: "u-alice",
    currentUserRole: "ADMIN",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeMember(
  groupId: string,
  user: UserResource,
  isCurrentUser = false,
): GroupMemberResource {
  return {
    groupId,
    userId: user.id,
    user,
    role: isCurrentUser ? "ADMIN" : "MEMBER",
    status: "ACTIVE",
    sharePercentage: 25,
    shareUnits: 1,
    joinedAt: "2026-01-01T00:00:00.000Z",
    isCurrentUser,
    isGuest: false,
  };
}

function makeDebt(params: {
  id: string;
  groupId: string;
  payer: UserResource;
  recipient: UserResource;
  amountCents: number;
  currency?: string;
}): GroupDebtResource {
  return {
    id: params.id,
    groupId: params.groupId,
    payerId: params.payer.id,
    payer: params.payer,
    recipientId: params.recipient.id,
    recipient: params.recipient,
    amountCents: params.amountCents,
    currency: params.currency ?? "USD",
    updatedAt: "2026-02-15T00:00:00.000Z",
  };
}

function makeBalance(params: {
  groupId: string;
  user: UserResource;
  balanceCents: number;
  currency?: string;
  unsettledExpenseCount?: number;
}): GroupBalanceResource {
  return {
    groupId: params.groupId,
    userId: params.user.id,
    user: params.user,
    currency: params.currency ?? "USD",
    balanceCents: params.balanceCents,
    unsettledExpenseCount: params.unsettledExpenseCount ?? 1,
    updatedAt: "2026-02-15T00:00:00.000Z",
  };
}

describe("debt netting and balance calculation edge cases", () => {
  describe("circular 3-way and 4-way debts netting to 0", () => {
    it("nets a symmetric 3-way equal split cycle (including 1-cent remainder) to zero", () => {
      const members = ["u-a", "u-b", "u-c"] as const;
      const entries: LedgerEntry[] = members.map((paidBy) => ({
        paidBy,
        amountCents: 100,
        breakdown: computeEqualSplit({
          amountCents: 100,
          paidBy,
          participantIds: members,
        }),
      }));

      const net = accumulateNetBalances(entries);
      for (const userId of members) {
        expect(net.get(userId)).toBe(0);
      }
    });

    it("nets a directed 3-way circular debt (A -> B -> C -> A) to zero", () => {
      const members = ["u-a", "u-b", "u-c"] as const;
      const pairs: ReadonlyArray<{ paidBy: string; owedBy: string }> = [
        { paidBy: "u-a", owedBy: "u-b" },
        { paidBy: "u-b", owedBy: "u-c" },
        { paidBy: "u-c", owedBy: "u-a" },
      ];

      const entries: LedgerEntry[] = pairs.map(({ paidBy, owedBy }) => ({
        paidBy,
        amountCents: 1_500,
        breakdown: resolveSplitBreakdown({
          amountCents: 1_500,
          splitMethod: SPLIT_METHOD.EXACT,
          splitBreakdown: [{ user_id: owedBy, share_cents: 1_500 }],
          activeMemberIds: members,
          paidBy,
        }),
      }));

      const net = accumulateNetBalances(entries);
      expect(net.get("u-a")).toBe(0);
      expect(net.get("u-b")).toBe(0);
      expect(net.get("u-c")).toBe(0);
    });

    it("nets a directed 4-way circular debt (A -> B -> C -> D -> A) to zero", () => {
      const members = ["u-a", "u-b", "u-c", "u-d"] as const;
      const pairs: ReadonlyArray<{ paidBy: string; owedBy: string }> = [
        { paidBy: "u-a", owedBy: "u-b" },
        { paidBy: "u-b", owedBy: "u-c" },
        { paidBy: "u-c", owedBy: "u-d" },
        { paidBy: "u-d", owedBy: "u-a" },
      ];

      const entries: LedgerEntry[] = pairs.map(({ paidBy, owedBy }) => ({
        paidBy,
        amountCents: 2_500,
        breakdown: resolveSplitBreakdown({
          amountCents: 2_500,
          splitMethod: SPLIT_METHOD.EXACT,
          splitBreakdown: [{ user_id: owedBy, share_cents: 2_500 }],
          activeMemberIds: members,
          paidBy,
        }),
      }));

      const net = accumulateNetBalances(entries);
      for (const userId of members) {
        expect(net.get(userId)).toBe(0);
      }
    });

    it("nets a 4-way equal split cycle with 1-cent remainders (101 cents each) to zero", () => {
      const members = ["u-a", "u-b", "u-c", "u-d"] as const;
      const entries: LedgerEntry[] = members.map((paidBy) => ({
        paidBy,
        amountCents: 101,
        breakdown: computeEqualSplit({
          amountCents: 101,
          paidBy,
          participantIds: members,
        }),
      }));

      const net = accumulateNetBalances(entries);
      for (const userId of members) {
        expect(net.get(userId)).toBe(0);
      }
    });
  });

  describe("dust and 1-cent remainder handling", () => {
    it("assigns a 1-cent equal split exclusively to the payer with zero net debt", () => {
      const breakdown = computeEqualSplit({
        amountCents: 1,
        paidBy: "u-b",
        participantIds: ["u-a", "u-b", "u-c"],
      });

      expect(breakdown.map((b) => [b.user_id, b.share_cents])).toEqual([
        ["u-a", 0],
        ["u-b", 1],
        ["u-c", 0],
      ]);

      const net = accumulateNetBalances([
        { paidBy: "u-b", amountCents: 1, breakdown },
      ]);
      expect(net.get("u-a")).toBe(0);
      expect(net.get("u-b")).toBe(0);
      expect(net.get("u-c")).toBe(0);
    });

    it("distributes 6-cent remainder across 7 participants payer-first with exact cent conservation", () => {
      const members = [
        "u-1",
        "u-2",
        "u-3",
        "u-4",
        "u-5",
        "u-6",
        "u-7",
      ] as const;
      const breakdown = computeEqualSplit({
        amountCents: 1_000,
        paidBy: "u-4",
        participantIds: members,
      });

      const sumCents = breakdown.reduce(
        (acc, item) => acc + item.share_cents,
        0,
      );
      expect(sumCents).toBe(1_000);
      expect(breakdown.find((b) => b.user_id === "u-4")?.share_cents).toBe(143);
      expect(breakdown.filter((b) => b.share_cents === 143)).toHaveLength(6);
      expect(breakdown.filter((b) => b.share_cents === 142)).toHaveLength(1);
    });

    it("preserves exact negative dust (-1 cent and -100 cents) on adjustment splits", () => {
      const minusOne = computeEqualSplit({
        amountCents: -1,
        paidBy: "u-b",
        participantIds: ["u-a", "u-b", "u-c"],
      });
      expect(minusOne.map((b) => b.share_cents)).toEqual([0, -1, 0]);

      const minusHundred = computePercentageSplit({
        amountCents: -100,
        paidBy: "u-a",
        participants: [
          { userId: "u-a", percentage: 33.34 },
          { userId: "u-b", percentage: 33.33 },
          { userId: "u-c", percentage: 33.33 },
        ],
        allowNegative: true,
      });
      expect(minusHundred.map((b) => b.share_cents)).toEqual([-34, -33, -33]);
      expect(minusHundred.reduce((sum, b) => sum + b.share_cents, 0)).toBe(
        -100,
      );
    });

    it("never assigns dust remainders to 0% or 0-share participants", () => {
      const pctSplit = computePercentageSplit({
        amountCents: 101,
        paidBy: "u-zero",
        participants: [
          { userId: "u-zero", percentage: 0 },
          { userId: "u-a", percentage: 50 },
          { userId: "u-b", percentage: 50 },
        ],
      });
      expect(pctSplit.map((b) => [b.user_id, b.share_cents])).toEqual([
        ["u-zero", 0],
        ["u-a", 51],
        ["u-b", 50],
      ]);

      const sharesSplit = computeSharesSplit({
        amountCents: 101,
        paidBy: "u-zero",
        participants: [
          { userId: "u-zero", shares: 0 },
          { userId: "u-a", shares: 1 },
          { userId: "u-b", shares: 1 },
        ],
      });
      expect(sharesSplit.map((b) => [b.user_id, b.share_cents])).toEqual([
        ["u-zero", 0],
        ["u-a", 51],
        ["u-b", 50],
      ]);
    });

    it("marks a split group as not fully settled when a 1-cent dust balance remains", () => {
      const alice = makeUser("u-alice", "Alice");
      const bob = makeUser("u-bob", "Bob");
      const group = makeGroup();

      const vm = composeSplitGroupViewModel({
        group,
        members: [
          makeMember(group.id, alice, true),
          makeMember(group.id, bob, false),
        ],
        balances: [
          makeBalance({ groupId: group.id, user: alice, balanceCents: 1 }),
          makeBalance({ groupId: group.id, user: bob, balanceCents: -1 }),
        ],
        debts: [],
        cycleSummaries: [],
        settings: null,
        currentUserId: alice.id,
      });

      expect(vm.isFullySettled).toBe(false);
      expect(vm.userNetLedgerCents).toBe(1);
    });
  });

  describe("single-creditor fan-in", () => {
    it("concentrates all debtor shares onto a single creditor with zero total flow", () => {
      const members = ["u-alice", "u-bob", "u-carol", "u-dave"] as const;
      const entries: LedgerEntry[] = [
        {
          paidBy: "u-alice",
          amountCents: 4_001,
          breakdown: computeEqualSplit({
            amountCents: 4_001,
            paidBy: "u-alice",
            participantIds: members,
          }),
        },
        {
          paidBy: "u-alice",
          amountCents: 1_000,
          breakdown: computeSharesSplit({
            amountCents: 1_000,
            paidBy: "u-alice",
            participants: [
              { userId: "u-alice", shares: 1 },
              { userId: "u-bob", shares: 2 },
              { userId: "u-carol", shares: 3 },
              { userId: "u-dave", shares: 4 },
            ],
          }),
        },
      ];

      const net = accumulateNetBalances(entries);
      const aliceNet = net.get("u-alice") ?? 0;
      const bobNet = net.get("u-bob") ?? 0;
      const carolNet = net.get("u-carol") ?? 0;
      const daveNet = net.get("u-dave") ?? 0;

      expect(aliceNet).toBe(3_900);
      expect(bobNet).toBe(-1_200);
      expect(carolNet).toBe(-1_300);
      expect(daveNet).toBe(-1_400);
      expect(aliceNet + bobNet + carolNet + daveNet).toBe(0);
    });

    it("rolls up a 3-debtor fan-in into dashboard KPI totals accurately", () => {
      const alice = makeUser("u-alice", "Alice");
      const bob = makeUser("u-bob", "Bob");
      const carol = makeUser("u-carol", "Carol");
      const dave = makeUser("u-dave", "Dave");
      const group = makeGroup();

      const kpi = computeDashboardKpiSummary({
        scopedGroups: [
          {
            id: group.id,
            name: group.name,
            slug: group.slug,
            status: group.status,
            baseCurrency: "USD",
            splitMode: group.splitMode,
            operationalBudgetCents: null,
            billingCycleAnchorDay: 1,
            cycleResetDay: 1,
            members: [alice, bob, carol, dave].map((u) => ({
              userId: u.id,
              fullName: u.fullName,
              status: "ACTIVE",
            })),
          },
        ],
        balances: [
          makeBalance({
            groupId: group.id,
            user: alice,
            balanceCents: 3_900,
            unsettledExpenseCount: 2,
          }),
        ],
        debts: [
          makeDebt({
            id: "d-1",
            groupId: group.id,
            payer: bob,
            recipient: alice,
            amountCents: 1_200,
          }),
          makeDebt({
            id: "d-2",
            groupId: group.id,
            payer: carol,
            recipient: alice,
            amountCents: 1_300,
          }),
          makeDebt({
            id: "d-3",
            groupId: group.id,
            payer: dave,
            recipient: alice,
            amountCents: 1_400,
          }),
        ],
        cycleSummaries: [],
        prevCycleSummaries: [],
        currentUserId: alice.id,
        activeGroupId: group.id,
        cycleSlug: "2026-02",
        effectiveDisplayCurrency: "USD",
      });

      expect(kpi.owedToYouCount).toBe(3);
      expect(kpi.owedToYouCents).toBe(3_900);
      expect(kpi.youOweCount).toBe(0);
      expect(kpi.youOweCents).toBe(0);
      expect(kpi.netSettlementCents).toBe(3_900);
      expect(kpi.pendingPeerCount).toBe(3);
      expect(kpi.pendingItemsCount).toBe(2);
    });
  });

  describe("multi-creditor conservation of net flow", () => {
    it("conserves total net flow across mixed split methods and negative adjustments", () => {
      const members = [
        { user_id: "u-1", status: MEMBER_STATUS.ACTIVE },
        { user_id: "u-2", status: MEMBER_STATUS.ACTIVE },
        { user_id: "u-3", status: MEMBER_STATUS.ACTIVE },
        { user_id: "u-4", status: MEMBER_STATUS.ACTIVE },
        { user_id: "u-5", status: MEMBER_STATUS.ACTIVE },
      ];
      const handlers = { computeEqualSplit, resolveSplitBreakdown };

      const exp1 = resolveLedgerSplit(
        {
          members,
          actorId: "u-1",
          paidBy: "u-1",
          amountCents: 12_347,
          splitMethod: SPLIT_METHOD.EQUAL,
        },
        handlers,
      );
      const exp2 = resolveLedgerSplit(
        {
          members,
          actorId: "u-2",
          paidBy: "u-2",
          amountCents: 8_513,
          splitMethod: SPLIT_METHOD.PERCENTAGE,
          splitBreakdown: [
            { userId: "u-1", shareCents: 0, percentage: 15.25 },
            { userId: "u-2", shareCents: 0, percentage: 24.75 },
            { userId: "u-3", shareCents: 0, percentage: 30 },
            { userId: "u-4", shareCents: 0, percentage: 20 },
            { userId: "u-5", shareCents: 8_513, percentage: 10 },
          ],
        },
        handlers,
      );
      const exp3 = resolveLedgerSplit(
        {
          members,
          actorId: "u-3",
          paidBy: "u-3",
          amountCents: 5_003,
          splitMethod: SPLIT_METHOD.SHARES,
          splitBreakdown: [
            { userId: "u-1", shareCents: 1_000, shares: 1.5 },
            { userId: "u-2", shareCents: 1_000, shares: 2.25 },
            { userId: "u-3", shareCents: 1_000, shares: 3.75 },
            { userId: "u-4", shareCents: 1_000, shares: 0.5 },
            { userId: "u-5", shareCents: 1_003, shares: 2 },
          ],
        },
        handlers,
      );
      const adjustment = resolveLedgerSplit(
        {
          members,
          actorId: "u-1",
          paidBy: "u-1",
          amountCents: -777,
          splitMethod: SPLIT_METHOD.EQUAL,
          allowNegative: true,
        },
        handlers,
      );

      const net = accumulateNetBalances([
        { paidBy: exp1.paidBy, amountCents: 12_347, breakdown: exp1.breakdown },
        { paidBy: exp2.paidBy, amountCents: 8_513, breakdown: exp2.breakdown },
        { paidBy: exp3.paidBy, amountCents: 5_003, breakdown: exp3.breakdown },
        {
          paidBy: adjustment.paidBy,
          amountCents: -777,
          breakdown: adjustment.breakdown,
        },
      ]);

      const values = Array.from(net.values());
      const totalNet = values.reduce((sum, v) => sum + v, 0);
      const totalCreditorFlow = values
        .filter((v) => v > 0)
        .reduce((sum, v) => sum + v, 0);
      const totalDebtorFlow = values
        .filter((v) => v < 0)
        .reduce((sum, v) => sum + -v, 0);

      expect(totalNet).toBe(0);
      expect(totalCreditorFlow).toBeGreaterThan(0);
      expect(totalCreditorFlow).toBe(totalDebtorFlow);
    });

    it("nets offsetting cross-group debts to zero and falls back to debt delta when balances are absent", () => {
      const alice = makeUser("u-alice", "Alice");
      const bob = makeUser("u-bob", "Bob");
      const carol = makeUser("u-carol", "Carol");

      const groupA = makeGroup({
        id: "grp-a",
        name: "Group A",
        baseCurrency: "USD",
      });
      const groupB = makeGroup({
        id: "grp-b",
        name: "Group B",
        baseCurrency: "EUR",
      });

      const kpi = computeDashboardKpiSummary({
        scopedGroups: [
          {
            id: groupA.id,
            name: groupA.name,
            slug: groupA.slug,
            status: "ACTIVE",
            baseCurrency: "USD",
            splitMode: "EQUAL",
            operationalBudgetCents: null,
            billingCycleAnchorDay: 1,
            cycleResetDay: 1,
            members: [
              { userId: alice.id, fullName: alice.fullName, status: "ACTIVE" },
              { userId: bob.id, fullName: bob.fullName, status: "ACTIVE" },
            ],
          },
          {
            id: groupB.id,
            name: groupB.name,
            slug: groupB.slug,
            status: "ACTIVE",
            baseCurrency: "EUR",
            splitMode: "EQUAL",
            operationalBudgetCents: null,
            billingCycleAnchorDay: 1,
            cycleResetDay: 1,
            members: [
              { userId: alice.id, fullName: alice.fullName, status: "ACTIVE" },
              { userId: carol.id, fullName: carol.fullName, status: "ACTIVE" },
            ],
          },
        ],
        balances: [],
        debts: [
          makeDebt({
            id: "d-a",
            groupId: groupA.id,
            payer: alice,
            recipient: bob,
            amountCents: 1_100,
            currency: "USD",
          }),
          makeDebt({
            id: "d-b",
            groupId: groupB.id,
            payer: carol,
            recipient: alice,
            amountCents: 1_000,
            currency: "EUR",
          }),
        ],
        cycleSummaries: [],
        prevCycleSummaries: [],
        currentUserId: alice.id,
        activeGroupId: ALL_GROUPS_VALUE,
        cycleSlug: "2026-02",
        effectiveDisplayCurrency: "USD",
        fxRatesToTarget: { EUR: 1.1 },
      });

      expect(kpi.hasMixedCurrencies).toBe(true);
      expect(kpi.isFxRolledUp).toBe(true);
      expect(kpi.youOweCents).toBe(1_100);
      expect(kpi.owedToYouCents).toBe(1_100);
      expect(kpi.unsettledTotalCents).toBe(2_200);
      expect(kpi.netSettlementCents).toBe(0);
    });
  });

  describe("empty and zero-balance inputs", () => {
    it("handles empty participant lists and zero-cent equal splits gracefully", () => {
      expect(
        computeEqualSplit({
          amountCents: 1_000,
          paidBy: "u-a",
          participantIds: [],
        }),
      ).toEqual([]);

      const zeroSplit = computeEqualSplit({
        amountCents: 0,
        paidBy: "u-a",
        participantIds: ["u-a", "u-b", "u-c"],
      });
      expect(zeroSplit.map((s) => s.share_cents)).toEqual([0, 0, 0]);
      expect(
        Math.round(
          zeroSplit.reduce((sum, s) => sum + (s.percentage ?? 0), 0) * 100,
        ),
      ).toBe(10_000);
    });

    it("returns zeroed settlement metrics for empty dashboard inputs", () => {
      const kpi = computeDashboardKpiSummary({
        scopedGroups: [],
        balances: [],
        debts: [],
        cycleSummaries: [],
        prevCycleSummaries: [],
        currentUserId: "u-alice",
        activeGroupId: ALL_GROUPS_VALUE,
        cycleSlug: "2026-02",
        effectiveDisplayCurrency: "USD",
      });

      expect(kpi.netSettlementCents).toBe(0);
      expect(kpi.unsettledTotalCents).toBe(0);
      expect(kpi.youOweCents).toBe(0);
      expect(kpi.owedToYouCents).toBe(0);
      expect(kpi.pendingPeerCount).toBe(0);
      expect(kpi.activeMemberCount).toBe(0);
      expect(kpi.momDeltaPercent).toBeNull();

      const empty = createEmptyKpiSummary("USD", "2026-02");
      expect(empty.netSettlementCents).toBe(0);
      expect(empty.nextSettlementDateIso).toBe("2026-03-01");
    });

    it("marks a group with empty debts and all-zero balances as fully settled", () => {
      const alice = makeUser("u-alice", "Alice");
      const bob = makeUser("u-bob", "Bob");
      const group = makeGroup();

      const vm = composeSplitGroupViewModel({
        group,
        members: [
          makeMember(group.id, alice, true),
          makeMember(group.id, bob, false),
        ],
        balances: [
          makeBalance({ groupId: group.id, user: alice, balanceCents: 0 }),
          makeBalance({ groupId: group.id, user: bob, balanceCents: 0 }),
        ],
        debts: [],
        cycleSummaries: [],
        settings: null,
        currentUserId: alice.id,
      });

      expect(vm.isFullySettled).toBe(true);
      expect(vm.userNetLedgerCents).toBe(0);
    });
  });
});

describe("billing cycle anchor day and UTC boundary edge cases", () => {
  describe("anchor day clamping (28 / 29 / 30 / 31 and out-of-range values)", () => {
    it("clamps anchor days 28, 29, 30, and 31 identically to day 28", () => {
      for (const anchor of [28, 29, 30, 31]) {
        expect(getBillingCycleDateRange("2024-02", anchor)).toEqual({
          periodStart: "2024-02-28",
          periodEnd: "2024-03-27",
        });
        expect(getBillingCycleWindow("2024-02", anchor)).toEqual({
          startMs: Date.UTC(2024, 1, 28, 0, 0, 0, 0),
          endMs: Date.UTC(2024, 2, 28, 0, 0, 0, 0),
        });
        expect(getNextSettlementDate("2024-02", anchor).iso).toBe("2024-03-28");
        expect(formatCycleRangePill("2024-02", anchor)).toBe(
          "Cycle: Feb 28-Mar 27",
        );
      }
    });

    it("clamps non-positive anchor days to 1 and truncates fractional anchor days", () => {
      expect(getBillingCycleDateRange("2026-02", 0)).toEqual({
        periodStart: "2026-02-01",
        periodEnd: "2026-02-28",
      });
      expect(getBillingCycleDateRange("2026-02", -10)).toEqual({
        periodStart: "2026-02-01",
        periodEnd: "2026-02-28",
      });
      expect(getBillingCycleDateRange("2026-02", 15.9)).toEqual({
        periodStart: "2026-02-15",
        periodEnd: "2026-03-14",
      });
    });
  });

  describe("leap year Feb 2024 vs non-leap Feb 2025 and Feb 2026", () => {
    it("produces a 29-day February in 2024 and 28-day Februaries in 2025 and 2026 (anchor 1)", () => {
      expect(getBillingCycleDateRange("2024-02", 1)).toEqual({
        periodStart: "2024-02-01",
        periodEnd: "2024-02-29",
      });
      expect(getBillingCycleDateRange("2025-02", 1)).toEqual({
        periodStart: "2025-02-01",
        periodEnd: "2025-02-28",
      });
      expect(getBillingCycleDateRange("2026-02", 1)).toEqual({
        periodStart: "2026-02-01",
        periodEnd: "2026-02-28",
      });

      const w2024 = getBillingCycleWindow("2024-02", 1);
      const w2025 = getBillingCycleWindow("2025-02", 1);
      const w2026 = getBillingCycleWindow("2026-02", 1);
      expect((w2024.endMs - w2024.startMs) / MS_PER_DAY).toBe(29);
      expect((w2025.endMs - w2025.startMs) / MS_PER_DAY).toBe(28);
      expect((w2026.endMs - w2026.startMs) / MS_PER_DAY).toBe(28);

      expect(formatCycleRangePill("2024-02", 1)).toBe("Cycle: Feb 1-29");
      expect(formatCycleRangePill("2025-02", 1)).toBe("Cycle: Feb 1-28");
      expect(formatCycleRangePill("2026-02", 1)).toBe("Cycle: Feb 1-28");
    });

    it("spans 29 days for Feb 28..Mar 27 in leap year 2024 vs 28 days in 2025 and 2026", () => {
      for (const anchor of [28, 29, 30, 31]) {
        const leapWin = getBillingCycleWindow("2024-02", anchor);
        const nonLeap2025 = getBillingCycleWindow("2025-02", anchor);
        const nonLeap2026 = getBillingCycleWindow("2026-02", anchor);

        expect((leapWin.endMs - leapWin.startMs) / MS_PER_DAY).toBe(29);
        expect((nonLeap2025.endMs - nonLeap2025.startMs) / MS_PER_DAY).toBe(28);
        expect((nonLeap2026.endMs - nonLeap2026.startMs) / MS_PER_DAY).toBe(28);
      }
    });

    it("maintains contiguous, gap-free, non-overlapping windows across all 36 months (2024-2026)", () => {
      for (const anchor of [1, 15, 28, 31]) {
        let current = "2024-01";
        for (let i = 0; i < 36; i += 1) {
          const next = stepCycleSlug(current, 1);
          const curWin = getBillingCycleWindow(current, anchor);
          const nextWin = getBillingCycleWindow(next, anchor);
          expect(curWin.endMs).toBe(nextWin.startMs);

          const curRange = getBillingCycleDateRange(current, anchor);
          const nextRange = getBillingCycleDateRange(next, anchor);
          const curEndMs = Date.parse(`${curRange.periodEnd}T00:00:00.000Z`);
          const nextStartMs = Date.parse(
            `${nextRange.periodStart}T00:00:00.000Z`,
          );
          expect(nextStartMs - curEndMs).toBe(MS_PER_DAY);

          current = next;
        }
      }
    });
  });

  describe("year-boundary rollovers (Dec -> Jan and Jan -> Dec)", () => {
    it("steps cleanly across year boundaries forward and backward", () => {
      expect(stepCycleSlug("2025-12", 1)).toBe("2026-01");
      expect(stepCycleSlug("2026-01", -1)).toBe("2025-12");
      expect(stepCycleSlug("2024-02", 12)).toBe("2025-02");
      expect(stepCycleSlug("2026-01", -13)).toBe("2024-12");

      expect(stepCycleSlugSafe("2025-12", 1)).toBe("2026-01");
      expect(stepCycleSlugSafe("2026-01", -1)).toBe("2025-12");
    });

    it("computes December date ranges and next settlement dates across the year rollover", () => {
      expect(getBillingCycleDateRange("2025-12", 1)).toEqual({
        periodStart: "2025-12-01",
        periodEnd: "2025-12-31",
      });
      expect(getNextSettlementDate("2025-12", 1)).toEqual({
        iso: "2026-01-01",
        label: "Jan 1, 2026",
      });

      expect(getBillingCycleDateRange("2025-12", 15)).toEqual({
        periodStart: "2025-12-15",
        periodEnd: "2026-01-14",
      });
      expect(getNextSettlementDate("2025-12", 15)).toEqual({
        iso: "2026-01-15",
        label: "Jan 15, 2026",
      });
      expect(formatCycleRangePill("2025-12", 15)).toBe("Cycle: Dec 15-Jan 14");

      expect(getBillingCycleDateRange("2025-12", 31)).toEqual({
        periodStart: "2025-12-28",
        periodEnd: "2026-01-27",
      });
      expect(getNextSettlementDate("2025-12", 31).iso).toBe("2026-01-28");
    });
  });

  describe("timezone and UTC boundary dates", () => {
    it("resolves cycle slugs strictly in UTC at midnight and offset boundaries", () => {
      expect(getCurrentCycleSlug(new Date("2025-12-31T23:59:59.999Z"))).toBe(
        "2025-12",
      );
      expect(getCurrentCycleSlug(new Date("2026-01-01T00:00:00.000Z"))).toBe(
        "2026-01",
      );
      expect(getCurrentCycleSlug(new Date("2024-02-29T23:59:59.999Z"))).toBe(
        "2024-02",
      );
      expect(getCurrentCycleSlug(new Date("2024-03-01T00:00:00.000Z"))).toBe(
        "2024-03",
      );
      // 2025-12-31T19:00:00-06:00 === 2026-01-01T01:00:00Z
      expect(getCurrentCycleSlug(new Date("2025-12-31T19:00:00-06:00"))).toBe(
        "2026-01",
      );
      // 2026-01-01T01:00:00+08:00 === 2025-12-31T17:00:00Z
      expect(getCurrentCycleSlug(new Date("2026-01-01T01:00:00+08:00"))).toBe(
        "2025-12",
      );
    });

    it("uses half-open UTC [startMs, endMs) membership at millisecond boundaries", () => {
      const feb2024 = getBillingCycleWindow("2024-02", 1);
      const mar2024 = getBillingCycleWindow("2024-03", 1);

      const lastMsOfFeb = Date.parse("2024-02-29T23:59:59.999Z");
      const firstMsOfMar = Date.parse("2024-03-01T00:00:00.000Z");

      expect(
        lastMsOfFeb >= feb2024.startMs && lastMsOfFeb < feb2024.endMs,
      ).toBe(true);
      expect(
        firstMsOfMar >= feb2024.startMs && firstMsOfMar < feb2024.endMs,
      ).toBe(false);
      expect(
        firstMsOfMar >= mar2024.startMs && firstMsOfMar < mar2024.endMs,
      ).toBe(true);
    });

    it("checks closed billing cycle window overlap strictly without adjacent-cycle bleed", () => {
      const closedCycles: BillingCycleResource[] = [
        {
          id: "bc-prev",
          groupId: "grp-1",
          periodStart: "2026-01-15",
          periodEnd: "2026-02-14",
          status: "CLOSED",
        },
        {
          id: "bc-next",
          groupId: "grp-1",
          periodStart: "2026-03-15",
          periodEnd: "2026-04-14",
          status: "CLOSED",
        },
        {
          id: "bc-open",
          groupId: "grp-1",
          periodStart: "2026-02-15",
          periodEnd: "2026-03-14",
          status: "OPEN",
        },
        {
          id: "bc-other-group",
          groupId: "grp-2",
          periodStart: "2026-02-15",
          periodEnd: "2026-03-14",
          status: "CLOSED",
        },
      ];

      expect(
        isBillingCycleClosedForWindow("grp-1", "2026-02", 15, closedCycles),
      ).toBe(false);

      const withCurrentClosed: BillingCycleResource[] = [
        ...closedCycles,
        {
          id: "bc-cur",
          groupId: "grp-1",
          periodStart: "2026-02-15T00:00:00.000Z",
          periodEnd: "2026-03-14T23:59:59.999Z",
          status: "CLOSED",
        },
      ];
      expect(
        isBillingCycleClosedForWindow(
          "grp-1",
          "2026-02",
          15,
          withCurrentClosed,
        ),
      ).toBe(true);
    });

    it("validates cycle slugs, formats UTC cycle labels, and extracts user share cents", () => {
      expect(isValidCycleSlug("2024-02")).toBe(true);
      expect(isValidCycleSlug("2024-00")).toBe(false);
      expect(isValidCycleSlug("2024-13")).toBe(false);
      expect(isValidCycleSlug("24-02")).toBe(false);
      expect(parseCycleParam("invalid", "2025-12")).toBe("2025-12");

      expect(formatCycleLabel("2024-02", "long")).toBe("February 2024");
      expect(formatShortCycleLabel("2025-12")).toBe("Dec 2025");
      expect(formatShortCycleLabel("not-a-cycle")).toBe("not-a-cycle");

      expect(
        getUserShareCents(
          {
            splitBreakdown: [
              { userId: "u-a", shareCents: 334 },
              { userId: "u-b", shareCents: 333 },
            ],
          },
          "u-a",
        ),
      ).toBe(334);
      expect(getUserShareCents({ splitBreakdown: [] }, "u-missing")).toBe(0);
    });
  });
});
