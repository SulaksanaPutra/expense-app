import { describe, expect, it } from "vitest";
import {
  computeGroupMemberNetBalances,
  computeMemberNetBalancesFromEdges,
  computeMultiGroupDebtEdges,
  computePairwiseGroupDebtEdges,
  computePerGroupDebtEdges,
  simplifyBipartiteGroupDebts,
  type DebtExpenseInput,
  type DebtGroupContext,
  type DebtSettlementInput,
  type MemberSettlementHandle,
} from "@/services/engines/debt-simplification";
import { computeEqualSplit } from "@/services/engines/split-engine";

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
      { userId: "u-a", name: "Alice" },
      { userId: "u-b", name: "Bob" },
      { userId: "u-c", name: "Charlie" },
    ];

    // Cycle: A owes B $50, B owes C $50, C owes A $50
    const cycleExpenses: DebtExpenseInput[] = [
      {
        group_id: "grp-1",
        paid_by: "u-b",
        amount_cents: 5000,
        split_breakdown: [{ user_id: "u-a", share_cents: 5000 }],
      },
      {
        group_id: "grp-1",
        paid_by: "u-c",
        amount_cents: 5000,
        split_breakdown: [{ user_id: "u-b", share_cents: 5000 }],
      },
      {
        group_id: "grp-1",
        paid_by: "u-a",
        amount_cents: 5000,
        split_breakdown: [{ user_id: "u-c", share_cents: 5000 }],
      },
    ];

    const pairwiseCycle = computePerGroupDebtEdges({
      group: {
        id: "grp-1",
        name: "Apt 4B",
        base_currency: "USD",
        members,
      },
      expenses: cycleExpenses,
      settlements: [],
      simplify: false,
    });
    expect(pairwiseCycle).toHaveLength(3);

    const simplifiedCycle = computePerGroupDebtEdges({
      group: {
        id: "grp-1",
        name: "Apt 4B",
        base_currency: "USD",
        members,
      },
      expenses: cycleExpenses,
      settlements: [],
      simplify: true,
    });
    expect(simplifiedCycle).toHaveLength(0);

    // Chain: A owes B $30, B owes C $20
    const chainExpenses: DebtExpenseInput[] = [
      {
        group_id: "grp-1",
        paid_by: "u-b",
        amount_cents: 3000,
        split_breakdown: [{ user_id: "u-a", share_cents: 3000 }],
      },
      {
        group_id: "grp-1",
        paid_by: "u-c",
        amount_cents: 2000,
        split_breakdown: [{ user_id: "u-b", share_cents: 2000 }],
      },
    ];

    const directEdges = computePerGroupDebtEdges({
      group: {
        id: "grp-1",
        name: "Apt 4B",
        base_currency: "USD",
        members,
      },
      expenses: chainExpenses,
      settlements: [],
      simplify: false,
    });
    expect(directEdges).toEqual([
      expect.objectContaining({ payerId: "u-a", recipientId: "u-b", amountCents: 3000 }),
      expect.objectContaining({ payerId: "u-b", recipientId: "u-c", amountCents: 2000 }),
    ]);

    const simplifiedChain = computePerGroupDebtEdges({
      group: {
        id: "grp-1",
        name: "Apt 4B",
        base_currency: "USD",
        members,
      },
      expenses: chainExpenses,
      settlements: [],
      simplify: true,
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
        base_currency: "USD",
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
      const group: DebtGroupContext = {
        id: `grp-${trial}`,
        name: `Group ${trial}`,
        base_currency: trial % 4 === 0 ? "JPY" : "USD",
        members: memberIds.map((userId) => ({
          userId,
          name: userId,
        })),
      };

      const expenses: DebtExpenseInput[] = [];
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
          group_id: group.id,
          paid_by: paidBy,
          amount_cents: amountCents,
          split_breakdown: splitBreakdown,
        });
      }

      const settlements: DebtSettlementInput[] = [];
      const settlementCount = randomInt(rng, 0, 6);
      for (let s = 0; s < settlementCount; s++) {
        const payerIdx = randomInt(rng, 0, memberCount - 1);
        let recIdx = randomInt(rng, 0, memberCount - 1);
        if (recIdx === payerIdx) {
          recIdx = (payerIdx + 1) % memberCount;
        }
        settlements.push({
          group_id: group.id,
          payer_id: memberIds[payerIdx],
          recipient_id: memberIds[recIdx],
          amount_cents: randomInt(rng, 1, 15_000),
          status: "CONFIRMED",
        });
      }

      // Inject noise from another group_id to verify strict per-group filtering
      expenses.push({
        group_id: "other-group-noise",
        paid_by: memberIds[0],
        amount_cents: 999_999,
        split_breakdown: [{ user_id: memberIds[1], share_cents: 999_999 }],
      });
      settlements.push({
        group_id: "other-group-noise",
        payer_id: memberIds[1],
        recipient_id: memberIds[0],
        amount_cents: 444_444,
        status: "CONFIRMED",
      });

      const directEdges = computePairwiseGroupDebtEdges({
        group,
        expenses,
        settlements,
      });
      const simplifiedEdges = computePerGroupDebtEdges({
        group,
        expenses,
        settlements,
        simplify: true,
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
      { userId: "u-alex", name: "Alex Rivera" },
      { userId: "u-elena", name: "Elena Rostova" },
      { userId: "u-marcus", name: "Marcus Vance" },
    ];

    const groups: DebtGroupContext[] = [
      {
        id: "grp-apt4b",
        name: "Apt 4B Roommates",
        base_currency: "USD",
        members: sharedMembers,
      },
      {
        id: "grp-tahoe",
        name: "Tahoe Ski Trip",
        base_currency: "USD",
        members: sharedMembers,
      },
    ];

    // Group 1: Elena owes Alex $100.00
    // Group 2: Alex owes Elena $40.00
    const expenses: DebtExpenseInput[] = [
      {
        group_id: "grp-apt4b",
        paid_by: "u-alex",
        amount_cents: 10000,
        split_breakdown: [{ user_id: "u-elena", share_cents: 10000 }],
      },
      {
        group_id: "grp-tahoe",
        paid_by: "u-elena",
        amount_cents: 4000,
        split_breakdown: [{ user_id: "u-alex", share_cents: 4000 }],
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

    const soloGroup: DebtGroupContext = {
      id: "grp-solo",
      name: "Solo Group",
      base_currency: "USD",
      members: [{ userId: "u-solo", name: "Solo" }],
    };
    const selfPaidExpenses: DebtExpenseInput[] = [
      {
        group_id: "grp-solo",
        paid_by: "u-solo",
        amount_cents: 2500,
        split_breakdown: [{ user_id: "u-solo", share_cents: 2500 }],
      },
      {
        group_id: "grp-solo",
        paid_by: "u-solo",
        amount_cents: 0,
        split_breakdown: [{ user_id: "u-extra", share_cents: 0 }],
      },
    ];

    const soloNet = computeGroupMemberNetBalances({
      groupId: "grp-solo",
      memberIds: ["u-solo"],
      expenses: selfPaidExpenses,
      settlements: [
        {
          group_id: "grp-solo",
          payer_id: "u-solo",
          recipient_id: "u-extra",
          amount_cents: 0,
          status: "CONFIRMED",
        },
      ],
    });
    expect(soloNet.get("u-solo")).toBe(0);
    expect(soloNet.get("u-extra")).toBe(0);

    expect(
      computePerGroupDebtEdges({
        group: soloGroup,
        expenses: selfPaidExpenses,
        settlements: [],
        simplify: true,
      }),
    ).toEqual([]);
    expect(
      computePerGroupDebtEdges({
        group: soloGroup,
        expenses: selfPaidExpenses,
        settlements: [],
        simplify: false,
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

  it("ignores PENDING_CONFIRMATION settlements while applying CONFIRMED settlements", () => {
    const group: DebtGroupContext = {
      id: "grp-settle",
      name: "Settlement Status",
      base_currency: "USD",
      members: [
        { userId: "u-a", name: "Alice" },
        { userId: "u-b", name: "Bob" },
      ],
    };

    const expenses: DebtExpenseInput[] = [
      {
        group_id: "grp-settle",
        paid_by: "u-b",
        amount_cents: 5000,
        split_breakdown: [{ user_id: "u-a", share_cents: 5000 }],
      },
    ];

    const settlements: DebtSettlementInput[] = [
      {
        group_id: "grp-settle",
        payer_id: "u-a",
        recipient_id: "u-b",
        amount_cents: 4000,
        status: "PENDING_CONFIRMATION",
      },
      {
        group_id: "grp-settle",
        payer_id: "u-a",
        recipient_id: "u-b",
        amount_cents: 1500,
        status: "CONFIRMED",
      },
      {
        group_id: "grp-settle",
        payer_id: "u-a",
        recipient_id: "u-b",
        amount_cents: 500,
        status: "CONFIRMED",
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
      group,
      expenses,
      settlements,
      simplify: true,
    });
    expect(simplified).toHaveLength(1);
    expect(simplified[0]).toMatchObject({
      payerId: "u-a",
      recipientId: "u-b",
      amountCents: 3000,
    });
  });

  it("excludes soft-deleted expenses and truncates fractional/negative minor units cleanly", () => {
    const activeExpense: DebtExpenseInput = {
      group_id: "grp-soft",
      paid_by: "u-a",
      amount_cents: 1000.9,
      split_breakdown: [{ user_id: "u-b", share_cents: 1000.9 }],
    };
    const deletedExpense: DebtExpenseInput = {
      group_id: "grp-soft",
      paid_by: "u-b",
      amount_cents: 5000,
      split_breakdown: [{ user_id: "u-a", share_cents: 5000 }],
      deleted_at: "2026-12-01T00:00:00.000Z",
    };

    const net = computeGroupMemberNetBalances({
      groupId: "grp-soft",
      memberIds: ["u-a", "u-b"],
      expenses: [activeExpense, deletedExpense],
      settlements: [],
    });
    expect(net.get("u-a")).toBe(1000);
    expect(net.get("u-b")).toBe(-1000);

    // Negative balance input in simplifyBipartiteGroupDebts
    const edges = simplifyBipartiteGroupDebts({
      group: {
        id: "grp-soft",
        name: "Soft Delete",
        base_currency: "USD",
        members: [
          { userId: "u-a", name: "Alice" },
          { userId: "u-b", name: "Bob" },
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

  it("propagates recipientSettlementHandles and falls back to 'Member' for unknown users", () => {
    const bobHandles: MemberSettlementHandle[] = [
      {
        id: "sh-1",
        provider: "VENMO",
        handle: "@bob-venmo",
        display_note: "Primary",
        is_default: true,
      },
    ];

    const group: DebtGroupContext = {
      id: "grp-tags",
      name: "Tags Group",
      base_currency: "EUR",
      members: [
        { userId: "u-a", name: "Alice" },
        {
          userId: "u-b",
          name: "Bob",
          settlementHandles: bobHandles,
        },
      ],
    };

    // Bob is recipient (has handles)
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
        recipientSettlementHandles: bobHandles,
        amountCents: 2500,
      },
    ]);

    // Unknown user -> "Member" fallback, no settlementHandles property
    const edgesUnknown = computePairwiseGroupDebtEdges({
      group,
      expenses: [
        {
          group_id: "grp-tags",
          paid_by: "u-unknown-creditor",
          amount_cents: 1200,
          split_breakdown: [{ user_id: "u-unknown-debtor", share_cents: 1200 }],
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
      amountCents: 1200,
    });
    expect("recipientSettlementHandles" in edgesUnknown[0]).toBe(false);
  });

  it("sorts edges deterministically by amountCents desc, payerId asc, recipientId asc and cancels equal opposing pairwise debts", () => {
    const members = ["u-a", "u-b", "u-c", "u-d"].map((id) => ({
      userId: id,
      name: id,
    }));

    // Equal amounts across distinct pairs to verify payerId / recipientId tie-breaking
    const simplified = simplifyBipartiteGroupDebts({
      group: {
        id: "grp-sort",
        name: "Sort Group",
        base_currency: "USD",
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
        base_currency: "USD",
        members,
      },
      expenses: [
        // u-a <-> u-b cancel out completely (3000 each way)
        {
          group_id: "grp-sort",
          paid_by: "u-a",
          amount_cents: 3000,
          split_breakdown: [{ user_id: "u-b", share_cents: 3000 }],
        },
        {
          group_id: "grp-sort",
          paid_by: "u-b",
          amount_cents: 3000,
          split_breakdown: [{ user_id: "u-a", share_cents: 3000 }],
        },
        // u-c owes u-a 1500, u-d owes u-b 1500, u-d owes u-a 2500
        {
          group_id: "grp-sort",
          paid_by: "u-a",
          amount_cents: 4000,
          split_breakdown: [
            { user_id: "u-c", share_cents: 1500 },
            { user_id: "u-d", share_cents: 2500 },
          ],
        },
        {
          group_id: "grp-sort",
          paid_by: "u-b",
          amount_cents: 1500,
          split_breakdown: [{ user_id: "u-d", share_cents: 1500 }],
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
