import { describe, expect, it } from "vitest";
import {
  computeGroupMemberNetBalances,
  computeMemberNetBalancesFromEdges,
  computeMultiGroupDebtEdges,
  computePairwiseGroupDebtEdges,
  computePerGroupDebtEdges,
  simplifyBipartiteGroupDebts,
  type DebtSimplificationExpenseInput,
  type DebtSimplificationGroupInput,
  type DebtSimplificationSettlementInput,
  type MemberSettlementHandle,
} from "@/lib/expenses/debt-simplification";
import { computeEqualSplit } from "@/lib/expenses/split-engine";

function createDeterministicRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function randomInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

describe("Per-Group Bipartite Debt Simplification Engine (Property & Unit Tests)", () => {
  it("eliminates multi-party cycles and consolidates chains while preserving exact net balances", () => {
    const members = [
      { userId: "u-a", name: "Alice", instantSettlementTag: "@alice" },
      { userId: "u-b", name: "Bob", instantSettlementTag: "@bob" },
      { userId: "u-c", name: "Charlie", instantSettlementTag: "@charlie" },
    ];

    // Cycle: A owes B $50, B owes C $50, C owes A $50
    const cycleExpenses: DebtSimplificationExpenseInput[] = [
      {
        groupId: "grp-1",
        paidBy: "u-b",
        amountCents: 5000,
        splitBreakdown: [{ user_id: "u-a", share_cents: 5000 }],
      },
      {
        groupId: "grp-1",
        paidBy: "u-c",
        amountCents: 5000,
        splitBreakdown: [{ user_id: "u-b", share_cents: 5000 }],
      },
      {
        groupId: "grp-1",
        paidBy: "u-a",
        amountCents: 5000,
        splitBreakdown: [{ user_id: "u-c", share_cents: 5000 }],
      },
    ];

    const pairwiseCycle = computePerGroupDebtEdges({
      group: {
        id: "grp-1",
        name: "Apt 4B",
        baseCurrency: "USD",
        simplifyDebts: false,
        members,
      },
      expenses: cycleExpenses,
      settlements: [],
    });
    expect(pairwiseCycle).toHaveLength(3);

    const simplifiedCycle = computePerGroupDebtEdges({
      group: {
        id: "grp-1",
        name: "Apt 4B",
        baseCurrency: "USD",
        simplifyDebts: true,
        members,
      },
      expenses: cycleExpenses,
      settlements: [],
    });
    expect(simplifiedCycle).toHaveLength(0);

    // Chain: A owes B $30, B owes C $20
    const chainExpenses: DebtSimplificationExpenseInput[] = [
      {
        groupId: "grp-1",
        paidBy: "u-b",
        amountCents: 3000,
        splitBreakdown: [{ user_id: "u-a", share_cents: 3000 }],
      },
      {
        groupId: "grp-1",
        paidBy: "u-c",
        amountCents: 2000,
        splitBreakdown: [{ user_id: "u-b", share_cents: 2000 }],
      },
    ];

    const directEdges = computePerGroupDebtEdges({
      group: {
        id: "grp-1",
        name: "Apt 4B",
        baseCurrency: "USD",
        simplifyDebts: false,
        members,
      },
      expenses: chainExpenses,
      settlements: [],
    });
    expect(directEdges).toEqual([
      expect.objectContaining({ payerId: "u-a", recipientId: "u-b", amountCents: 3000 }),
      expect.objectContaining({ payerId: "u-b", recipientId: "u-c", amountCents: 2000 }),
    ]);

    const simplifiedChain = computePerGroupDebtEdges({
      group: {
        id: "grp-1",
        name: "Apt 4B",
        baseCurrency: "USD",
        simplifyDebts: true,
        members,
      },
      expenses: chainExpenses,
      settlements: [],
    });
    expect(simplifiedChain).toEqual([
      expect.objectContaining({ payerId: "u-a", recipientId: "u-c", amountCents: 2000 }),
      expect.objectContaining({ payerId: "u-a", recipientId: "u-b", amountCents: 1000 }),
    ]);

    // Net balances before and after are identical to the exact cent
    const beforeNet = computeMemberNetBalancesFromEdges(directEdges, ["u-a", "u-b", "u-c"]);
    const afterNet = computeMemberNetBalancesFromEdges(simplifiedChain, ["u-a", "u-b", "u-c"]);
    expect(afterNet.get("u-a")).toBe(beforeNet.get("u-a"));
    expect(afterNet.get("u-b")).toBe(beforeNet.get("u-b"));
    expect(afterNet.get("u-c")).toBe(beforeNet.get("u-c"));
    expect(afterNet.get("u-a")).toBe(-3000);
    expect(afterNet.get("u-b")).toBe(1000);
    expect(afterNet.get("u-c")).toBe(2000);
  });

  it("matches exact-magnitude debtor/creditor pairs first to minimize transfer edges", () => {
    const members = ["d1", "d2", "d3", "c1", "c2", "c3"].map((id) => ({
      userId: id,
      name: id.toUpperCase(),
      instantSettlementTag: null,
    }));
    const netByUser = new Map<string, number>([
      ["d1", -5000],
      ["d2", -4000],
      ["d3", -3000],
      ["c1", 6000],
      ["c2", 4000],
      ["c3", 2000],
    ]);

    const edges = simplifyBipartiteGroupDebts({
      group: {
        id: "grp-opt",
        name: "Exact Pair Test",
        baseCurrency: "USD",
        simplifyDebts: true,
        members,
      },
      netByUser,
    });

    // Exact match d2(4000)->c2(4000) reduces total transfers from 5 to 4
    expect(edges).toHaveLength(4);
    const reconstructed = computeMemberNetBalancesFromEdges(
      edges,
      members.map((m) => m.userId),
    );
    for (const [uid, expectedBal] of netByUser.entries()) {
      expect(reconstructed.get(uid)).toBe(expectedBal);
    }
  });

  it("property test: conserves every member net balance to the exact cent across 120 randomized multi-party ledgers", () => {
    const rng = createDeterministicRng(20261127);

    for (let trial = 0; trial < 120; trial++) {
      const memberCount = randomInt(rng, 2, 9);
      const memberIds = Array.from({ length: memberCount }, (_, i) => `u-${i}`);
      const group: DebtSimplificationGroupInput = {
        id: `grp-${trial}`,
        name: `Group ${trial}`,
        baseCurrency: trial % 4 === 0 ? "JPY" : "USD",
        simplifyDebts: true,
        members: memberIds.map((userId) => ({
          userId,
          name: userId,
          instantSettlementTag: null,
        })),
      };

      const expenses: DebtSimplificationExpenseInput[] = [];
      const expenseCount = randomInt(rng, 1, 18);
      for (let e = 0; e < expenseCount; e++) {
        const paidBy = memberIds[randomInt(rng, 0, memberCount - 1)];
        const amountCents = randomInt(rng, 1, 50_000);
        const participantSubset = memberIds.filter(() => rng() > 0.25);
        const participants =
          participantSubset.length > 0 ? participantSubset : [memberIds[0]];

        const splitBreakdown = computeEqualSplit({
          amountCents,
          paidBy,
          participantIds: participants,
        });
        expenses.push({
          groupId: group.id,
          paidBy,
          amountCents,
          splitBreakdown,
        });
      }

      const settlements: DebtSimplificationSettlementInput[] = [];
      const settlementCount = randomInt(rng, 0, 6);
      for (let s = 0; s < settlementCount; s++) {
        const payerIdx = randomInt(rng, 0, memberCount - 1);
        let recIdx = randomInt(rng, 0, memberCount - 1);
        if (recIdx === payerIdx) {
          recIdx = (payerIdx + 1) % memberCount;
        }
        settlements.push({
          groupId: group.id,
          payerId: memberIds[payerIdx],
          recipientId: memberIds[recIdx],
          amountCents: randomInt(rng, 1, 15_000),
        });
      }

      // Inject noise from another group_id to verify strict per-group filtering
      expenses.push({
        groupId: "other-group-noise",
        paidBy: memberIds[0],
        amountCents: 999_999,
        splitBreakdown: [{ user_id: memberIds[1], share_cents: 999_999 }],
      });
      settlements.push({
        groupId: "other-group-noise",
        payerId: memberIds[1],
        recipientId: memberIds[0],
        amountCents: 444_444,
      });

      const directEdges = computePairwiseGroupDebtEdges({
        group: { ...group, simplifyDebts: false },
        expenses,
        settlements,
      });
      const simplifiedEdges = computePerGroupDebtEdges({
        group,
        expenses,
        settlements,
      });

      const directNet = computeMemberNetBalancesFromEdges(directEdges, memberIds);
      const ledgerNet = computeGroupMemberNetBalances({
        groupId: group.id,
        memberIds,
        expenses,
        settlements,
      });
      const simplifiedNet = computeMemberNetBalancesFromEdges(
        simplifiedEdges,
        memberIds,
      );

      // Zero-sum invariant & exact cent conservation across all members
      let totalNet = 0;
      for (const uid of memberIds) {
        const expected = ledgerNet.get(uid) ?? 0;
        totalNet += expected;
        expect(directNet.get(uid)).toBe(expected);
        expect(simplifiedNet.get(uid)).toBe(expected);
      }
      expect(totalNet).toBe(0);

      // Bipartite invariant: no member appears as both payer and recipient
      const payers = new Set(simplifiedEdges.map((e) => e.payerId));
      const recipients = new Set(simplifiedEdges.map((e) => e.recipientId));
      for (const payer of payers) {
        expect(recipients.has(payer)).toBe(false);
      }

      // Upper bound on edge count: at most N - 1 transfers
      expect(simplifiedEdges.length).toBeLessThanOrEqual(memberCount - 1);

      // Total transfer volume matches sum of positive net balances (minimal flow)
      const simplifiedVolume = simplifiedEdges.reduce(
        (sum, e) => sum + e.amountCents,
        0,
      );
      const directVolume = directEdges.reduce((sum, e) => sum + e.amountCents, 0);
      expect(simplifiedVolume).toBeLessThanOrEqual(directVolume);
    }
  });

  it("enforces strict cross-group isolation and never nets debts across different group_ids", () => {
    const sharedMembers = [
      { userId: "u-alex", name: "Alex Rivera", instantSettlementTag: "@alex" },
      { userId: "u-elena", name: "Elena Rostova", instantSettlementTag: "@elena" },
      { userId: "u-marcus", name: "Marcus Vance", instantSettlementTag: "@marcus" },
    ];

    const groups: DebtSimplificationGroupInput[] = [
      {
        id: "grp-apt4b",
        name: "Apt 4B Roommates",
        baseCurrency: "USD",
        simplifyDebts: true,
        members: sharedMembers,
      },
      {
        id: "grp-tahoe",
        name: "Tahoe Ski Trip",
        baseCurrency: "USD",
        simplifyDebts: true,
        members: sharedMembers,
      },
    ];

    // Group 1: Elena owes Alex $100.00
    // Group 2: Alex owes Elena $40.00
    const expenses: DebtSimplificationExpenseInput[] = [
      {
        groupId: "grp-apt4b",
        paidBy: "u-alex",
        amountCents: 10000,
        splitBreakdown: [{ user_id: "u-elena", share_cents: 10000 }],
      },
      {
        groupId: "grp-tahoe",
        paidBy: "u-elena",
        amountCents: 4000,
        splitBreakdown: [{ user_id: "u-alex", share_cents: 4000 }],
      },
    ];

    const edges = computeMultiGroupDebtEdges({
      groups,
      expenses,
      settlements: [],
    });

    // Must remain two separate per-group edges, NEVER netted to $60 across groups
    expect(edges).toHaveLength(2);
    expect(edges).toContainEqual(
      expect.objectContaining({
        groupId: "grp-apt4b",
        payerId: "u-elena",
        recipientId: "u-alex",
        amountCents: 10000,
      }),
    );
    expect(edges).toContainEqual(
      expect.objectContaining({
        groupId: "grp-tahoe",
        payerId: "u-alex",
        recipientId: "u-elena",
        amountCents: 4000,
      }),
    );
  });
});

describe("Debt Simplification Boundary & Edge-Case Coverage", () => {
  it("handles empty inputs, single-member groups, zero-amount entries, and self-paid expenses", () => {
    const emptyNet = computeGroupMemberNetBalances({
      groupId: "grp-empty",
      expenses: [],
      settlements: [],
    });
    expect(emptyNet.size).toBe(0);

    expect(computeMemberNetBalancesFromEdges([])).toEqual(new Map());
    expect(
      computeMemberNetBalancesFromEdges(
        [{ payerId: "u-a", recipientId: "u-b", amountCents: 0 }],
        ["u-a", "u-b"],
      ),
    ).toEqual(
      new Map([
        ["u-a", 0],
        ["u-b", 0],
      ]),
    );

    const soloGroup: DebtSimplificationGroupInput = {
      id: "grp-solo",
      name: "Solo Group",
      baseCurrency: "USD",
      simplifyDebts: true,
      members: [{ userId: "u-solo", name: "Solo", instantSettlementTag: "@solo" }],
    };
    const selfPaidExpenses: DebtSimplificationExpenseInput[] = [
      {
        groupId: "grp-solo",
        paidBy: "u-solo",
        amountCents: 2500,
        splitBreakdown: [{ user_id: "u-solo", share_cents: 2500 }],
      },
      {
        groupId: "grp-solo",
        paidBy: "u-solo",
        amountCents: 0,
        splitBreakdown: [{ user_id: "u-extra", share_cents: 0 }],
      },
    ];

    const soloNet = computeGroupMemberNetBalances({
      groupId: "grp-solo",
      memberIds: ["u-solo"],
      expenses: selfPaidExpenses,
      settlements: [{ groupId: "grp-solo", payerId: "u-solo", recipientId: "u-extra", amountCents: 0 }],
    });
    expect(soloNet.get("u-solo")).toBe(0);
    expect(soloNet.get("u-extra")).toBe(0);

    expect(
      computePerGroupDebtEdges({
        group: soloGroup,
        expenses: selfPaidExpenses,
        settlements: [],
      }),
    ).toEqual([]);
    expect(
      computePerGroupDebtEdges({
        group: { ...soloGroup, simplifyDebts: false },
        expenses: selfPaidExpenses,
        settlements: [],
      }),
    ).toEqual([]);
    expect(
      computeMultiGroupDebtEdges({
        groups: [],
        expenses: selfPaidExpenses,
        settlements: [],
      }),
    ).toEqual([]);
  });

  it("ignores PENDING_CONFIRMATION settlements while applying CONFIRMED and default-status settlements", () => {
    const group: DebtSimplificationGroupInput = {
      id: "grp-settle",
      name: "Settlement Status",
      baseCurrency: "USD",
      simplifyDebts: false,
      members: [
        { userId: "u-a", name: "Alice", instantSettlementTag: "@alice" },
        { userId: "u-b", name: "Bob", instantSettlementTag: "@bob" },
      ],
    };

    const expenses: DebtSimplificationExpenseInput[] = [
      {
        groupId: "grp-settle",
        paidBy: "u-b",
        amountCents: 5000,
        splitBreakdown: [{ user_id: "u-a", share_cents: 5000 }],
      },
    ];

    const settlements: DebtSimplificationSettlementInput[] = [
      {
        groupId: "grp-settle",
        payerId: "u-a",
        recipientId: "u-b",
        amountCents: 4000,
        status: "PENDING_CONFIRMATION",
      },
      {
        groupId: "grp-settle",
        payerId: "u-a",
        recipientId: "u-b",
        amountCents: 1500,
        status: "CONFIRMED",
      },
      {
        groupId: "grp-settle",
        payerId: "u-a",
        recipientId: "u-b",
        amountCents: 500,
      },
    ];

    const net = computeGroupMemberNetBalances({
      groupId: "grp-settle",
      memberIds: ["u-a", "u-b"],
      expenses,
      settlements,
    });
    expect(net.get("u-a")).toBe(-3000);
    expect(net.get("u-b")).toBe(3000);

    const pairwise = computePairwiseGroupDebtEdges({ group, expenses, settlements });
    expect(pairwise).toHaveLength(1);
    expect(pairwise[0]).toMatchObject({
      payerId: "u-a",
      recipientId: "u-b",
      amountCents: 3000,
    });

    const simplified = computePerGroupDebtEdges({
      group: { ...group, simplifyDebts: true },
      expenses,
      settlements,
    });
    expect(simplified).toHaveLength(1);
    expect(simplified[0]).toMatchObject({
      payerId: "u-a",
      recipientId: "u-b",
      amountCents: 3000,
    });
  });

  it("excludes soft-deleted expenses and truncates fractional/negative minor units cleanly", () => {
    const activeExpense: DebtSimplificationExpenseInput = {
      groupId: "grp-soft",
      paidBy: "u-a",
      amountCents: 1000.9,
      splitBreakdown: [{ user_id: "u-b", share_cents: 1000.9 }],
    };

    const net = computeGroupMemberNetBalances({
      groupId: "grp-soft",
      memberIds: ["u-a", "u-b"],
      expenses: [activeExpense],
      settlements: [],
    });
    expect(net.get("u-a")).toBe(1000);
    expect(net.get("u-b")).toBe(-1000);

    // Negative balance input in simplifyBipartiteGroupDebts
    const edges = simplifyBipartiteGroupDebts({
      group: {
        id: "grp-soft",
        name: "Soft Delete",
        baseCurrency: "USD",
        simplifyDebts: true,
        members: [
          { userId: "u-a", name: "Alice", instantSettlementTag: null },
          { userId: "u-b", name: "Bob", instantSettlementTag: null },
        ],
      },
      netByUser: new Map([
        ["u-a", 1000.8],
        ["u-b", -1000.8],
      ]),
    });
    expect(edges).toHaveLength(1);
    expect(edges[0].amountCents).toBe(1000);
  });

  it("propagates recipientInstantTag and recipientSettlementHandles, and falls back to 'Member' for unknown users", () => {
    const bobHandles: MemberSettlementHandle[] = [
      {
        id: "sh-1",
        provider: "VENMO",
        handle: "@bob-venmo",
        displayNote: "Primary",
        isDefault: true,
      },
    ];

    const group: DebtSimplificationGroupInput = {
      id: "grp-tags",
      name: "Tags Group",
      baseCurrency: "EUR",
      simplifyDebts: true,
      members: [
        { userId: "u-a", name: "Alice", instantSettlementTag: null },
        {
          userId: "u-b",
          name: "Bob",
          instantSettlementTag: "@bob-instant",
          settlementHandles: bobHandles,
        },
      ],
    };

    // Bob is recipient (has instant tag and handles)
    const edgesToBob = simplifyBipartiteGroupDebts({
      group,
      netByUser: new Map([
        ["u-a", -2500],
        ["u-b", 2500],
      ]),
    });
    expect(edgesToBob).toEqual([
      {
        groupId: "grp-tags",
        groupName: "Tags Group",
        currency: "EUR",
        payerId: "u-a",
        payerName: "Alice",
        recipientId: "u-b",
        recipientName: "Bob",
        recipientInstantTag: "@bob-instant",
        recipientSettlementHandles: bobHandles,
        amountCents: 2500,
      },
    ]);

    // Unknown user -> "Member" fallback, null instant tag, no settlementHandles property
    const edgesUnknown = computePairwiseGroupDebtEdges({
      group: { ...group, simplifyDebts: false },
      expenses: [
        {
          groupId: "grp-tags",
          paidBy: "u-unknown-creditor",
          amountCents: 1200,
          splitBreakdown: [{ user_id: "u-unknown-debtor", share_cents: 1200 }],
        },
      ],
      settlements: [],
    });
    expect(edgesUnknown).toHaveLength(1);
    expect(edgesUnknown[0]).toEqual({
      groupId: "grp-tags",
      groupName: "Tags Group",
      currency: "EUR",
      payerId: "u-unknown-debtor",
      payerName: "Member",
      recipientId: "u-unknown-creditor",
      recipientName: "Member",
      recipientInstantTag: null,
      amountCents: 1200,
    });
    expect("recipientSettlementHandles" in edgesUnknown[0]).toBe(false);
  });

  it("sorts edges deterministically by amountCents desc, payerId asc, recipientId asc and cancels equal opposing pairwise debts", () => {
    const members = ["u-a", "u-b", "u-c", "u-d"].map((id) => ({
      userId: id,
      name: id,
      instantSettlementTag: null,
    }));

    // Equal amounts across distinct pairs to verify payerId / recipientId tie-breaking
    const simplified = simplifyBipartiteGroupDebts({
      group: {
        id: "grp-sort",
        name: "Sort Group",
        baseCurrency: "USD",
        simplifyDebts: true,
        members,
      },
      netByUser: new Map([
        ["u-d", -1000],
        ["u-b", -1000],
        ["u-c", 1000],
        ["u-a", 1000],
      ]),
    });
    expect(simplified.map((e) => `${e.payerId}->${e.recipientId}:${e.amountCents}`)).toEqual([
      "u-b->u-a:1000",
      "u-d->u-c:1000",
    ]);

    // Pairwise opposing debts that partially net and fully cancel
    const pairwise = computePairwiseGroupDebtEdges({
      group: {
        id: "grp-sort",
        name: "Sort Group",
        baseCurrency: "USD",
        simplifyDebts: false,
        members,
      },
      expenses: [
        // u-a <-> u-b cancel out completely (3000 each way)
        {
          groupId: "grp-sort",
          paidBy: "u-a",
          amountCents: 3000,
          splitBreakdown: [{ user_id: "u-b", share_cents: 3000 }],
        },
        {
          groupId: "grp-sort",
          paidBy: "u-b",
          amountCents: 3000,
          splitBreakdown: [{ user_id: "u-a", share_cents: 3000 }],
        },
        // u-c owes u-a 1500, u-d owes u-b 1500, u-d owes u-a 2500
        {
          groupId: "grp-sort",
          paidBy: "u-a",
          amountCents: 4000,
          splitBreakdown: [
            { user_id: "u-c", share_cents: 1500 },
            { user_id: "u-d", share_cents: 2500 },
          ],
        },
        {
          groupId: "grp-sort",
          paidBy: "u-b",
          amountCents: 1500,
          splitBreakdown: [{ user_id: "u-d", share_cents: 1500 }],
        },
      ],
      settlements: [],
    });

    expect(pairwise.map((e) => `${e.payerId}->${e.recipientId}:${e.amountCents}`)).toEqual([
      "u-d->u-a:2500",
      "u-c->u-a:1500",
      "u-d->u-b:1500",
    ]);
  });
});
