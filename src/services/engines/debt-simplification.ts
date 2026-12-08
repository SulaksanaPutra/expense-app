import type {
  Expense,
  Group,
  Settlement,
  SettlementHandle,
  SplitBreakdownItem,
} from "@/types";

export type MemberSettlementHandle = Pick<
  SettlementHandle,
  "id" | "provider" | "handle" | "display_note" | "is_default"
>;

export interface DebtMemberProfile {
  userId: string;
  name: string;
  settlementHandles?: MemberSettlementHandle[];
}

export type DebtGroupContext = Pick<Group, "id" | "name" | "base_currency"> & {
  members: readonly DebtMemberProfile[];
};

export type DebtExpenseInput = Pick<
  Expense,
  "group_id" | "paid_by" | "amount_cents" | "split_breakdown"
> & {
  deleted_at?: string | null;
};

export type DebtSettlementInput = Pick<
  Settlement,
  "group_id" | "payer_id" | "recipient_id" | "amount_cents" | "status"
>;

export interface SimplifiedDebtEdge {
  groupId: string;
  groupName: string;
  currency: string;
  payerId: string;
  payerName: string;
  recipientId: string;
  recipientName: string;
  recipientSettlementHandles?: MemberSettlementHandle[];
  amountCents: number;
}

/**
 * Computes exact integer minor-unit net balances for every member within a single `groupId`.
 * Positive balance = creditor (is owed money). Negative balance = debtor (owes money).
 * Strictly ignores soft-deleted expenses, pending settlements, and other groups.
 */
export function computeGroupMemberNetBalances(params: {
  groupId: string;
  memberIds?: readonly string[];
  expenses: readonly DebtExpenseInput[];
  settlements: readonly DebtSettlementInput[];
}): Map<string, number> {
  const { groupId, memberIds = [], expenses, settlements } = params;
  const netByUser = new Map<string, number>();

  for (const userId of memberIds) {
    netByUser.set(userId, 0);
  }

  for (const exp of expenses) {
    if (exp.group_id !== groupId) continue;
    if (exp.deleted_at) continue;
    const paid = Math.trunc(exp.amount_cents);
    if (paid !== 0) {
      netByUser.set(exp.paid_by, (netByUser.get(exp.paid_by) ?? 0) + paid);
    }
    const breakdown: readonly SplitBreakdownItem[] = Array.isArray(
      exp.split_breakdown,
    )
      ? exp.split_breakdown
      : [];
    for (const part of breakdown) {
      if (!part || typeof part.user_id !== "string") continue;
      const share = Math.trunc(part.share_cents);
      if (share !== 0) {
        netByUser.set(part.user_id, (netByUser.get(part.user_id) ?? 0) - share);
      } else if (!netByUser.has(part.user_id)) {
        netByUser.set(part.user_id, 0);
      }
    }
  }

  for (const s of settlements) {
    if (s.group_id !== groupId || s.status === "PENDING_CONFIRMATION") continue;
    const amt = Math.trunc(s.amount_cents);
    if (amt === 0) continue;
    netByUser.set(s.payer_id, (netByUser.get(s.payer_id) ?? 0) + amt);
    netByUser.set(s.recipient_id, (netByUser.get(s.recipient_id) ?? 0) - amt);
  }

  return netByUser;
}

/**
 * Computes the net balance per user implied by a list of directed debt edges.
 * For each edge (payerId -> recipientId, amountCents):
 *   recipient receives +amountCents, payer sends -amountCents.
 */
export function computeMemberNetBalancesFromEdges(
  edges: readonly Pick<
    SimplifiedDebtEdge,
    "payerId" | "recipientId" | "amountCents"
  >[],
  seedMemberIds: readonly string[] = [],
): Map<string, number> {
  const netByUser = new Map<string, number>();
  for (const userId of seedMemberIds) {
    netByUser.set(userId, 0);
  }

  for (const edge of edges) {
    const amt = Math.trunc(edge.amountCents);
    if (amt === 0) continue;
    netByUser.set(edge.payerId, (netByUser.get(edge.payerId) ?? 0) - amt);
    netByUser.set(
      edge.recipientId,
      (netByUser.get(edge.recipientId) ?? 0) + amt,
    );
  }

  return netByUser;
}

/**
 * Bipartite graph debt simplification within a single group.
 * Partitions members into debtors (net < 0) and creditors (net > 0), matches
 * exact-magnitude pairs first to minimize transfer count, then greedily matches
 * remaining largest debtor and creditor until all balances clear.
 */
export function simplifyBipartiteGroupDebts(params: {
  group: DebtGroupContext;
  netByUser: ReadonlyMap<string, number>;
}): SimplifiedDebtEdge[] {
  const { group, netByUser } = params;
  const memberById = new Map<string, DebtMemberProfile>(
    group.members.map((m) => [m.userId, m]),
  );

  const debtors: Array<{ userId: string; amount: number }> = [];
  const creditors: Array<{ userId: string; amount: number }> = [];

  for (const [userId, rawBal] of netByUser.entries()) {
    const bal = Math.trunc(rawBal);
    if (bal < 0) {
      debtors.push({ userId, amount: -bal });
    } else if (bal > 0) {
      creditors.push({ userId, amount: bal });
    }
  }

  debtors.sort(
    (a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId),
  );
  creditors.sort(
    (a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId),
  );

  const edges: SimplifiedDebtEdge[] = [];

  const pushEdge = (
    payerId: string,
    recipientId: string,
    amountCents: number,
  ): void => {
    if (amountCents <= 0 || payerId === recipientId) return;
    const payerInfo = memberById.get(payerId);
    const recipientInfo = memberById.get(recipientId);
    edges.push({
      groupId: group.id,
      groupName: group.name,
      currency: group.base_currency,
      payerId,
      payerName: payerInfo?.name ?? "Member",
      recipientId,
      recipientName: recipientInfo?.name ?? "Member",
      ...(recipientInfo?.settlementHandles
        ? { recipientSettlementHandles: recipientInfo.settlementHandles }
        : {}),
      amountCents,
    });
  };

  for (const debtor of debtors) {
    if (debtor.amount <= 0) continue;
    const exactCreditor = creditors.find(
      (c) => c.amount === debtor.amount && c.userId !== debtor.userId,
    );
    if (exactCreditor) {
      const transfer = debtor.amount;
      debtor.amount = 0;
      exactCreditor.amount = 0;
      pushEdge(debtor.userId, exactCreditor.userId, transfer);
    }
  }

  const remainingDebtors = debtors.filter((d) => d.amount > 0);
  const remainingCreditors = creditors.filter((c) => c.amount > 0);

  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < remainingDebtors.length && cIdx < remainingCreditors.length) {
    const debtor = remainingDebtors[dIdx];
    const creditor = remainingCreditors[cIdx];
    const transfer = Math.min(debtor.amount, creditor.amount);

    if (transfer > 0) {
      pushEdge(debtor.userId, creditor.userId, transfer);
    }

    debtor.amount -= transfer;
    creditor.amount -= transfer;
    if (debtor.amount === 0) dIdx += 1;
    if (creditor.amount === 0) cIdx += 1;
  }

  return edges.sort(
    (x, y) =>
      y.amountCents - x.amountCents ||
      x.payerId.localeCompare(y.payerId) ||
      x.recipientId.localeCompare(y.recipientId),
  );
}

/**
 * Computes direct pairwise debt edges strictly within a single group.
 * Nets opposing direct obligations between the exact same pair of members inside group.id,
 * without consolidating multi-person chains across third parties.
 */
export function computePairwiseGroupDebtEdges(params: {
  group: DebtGroupContext;
  expenses: readonly DebtExpenseInput[];
  settlements: readonly DebtSettlementInput[];
}): SimplifiedDebtEdge[] {
  const { group, expenses, settlements } = params;
  const memberById = new Map<string, DebtMemberProfile>(
    group.members.map((m) => [m.userId, m]),
  );

  const pairMap = new Map<string, number>();
  const addDirected = (
    fromId: string,
    toId: string,
    amount: number,
  ): void => {
    const intAmount = Math.trunc(amount);
    if (fromId === toId || intAmount === 0) return;
    const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
    const key = `${a}::${b}`;
    const signed = fromId < toId ? intAmount : -intAmount;
    pairMap.set(key, (pairMap.get(key) ?? 0) + signed);
  };

  for (const exp of expenses) {
    if (exp.group_id !== group.id || exp.deleted_at) continue;
    const breakdown: readonly SplitBreakdownItem[] = Array.isArray(
      exp.split_breakdown,
    )
      ? exp.split_breakdown
      : [];
    for (const part of breakdown) {
      if (!part || typeof part.user_id !== "string") continue;
      if (part.user_id !== exp.paid_by) {
        addDirected(part.user_id, exp.paid_by, Math.trunc(part.share_cents));
      }
    }
  }

  for (const s of settlements) {
    if (s.group_id !== group.id || s.status === "PENDING_CONFIRMATION") continue;
    addDirected(s.payer_id, s.recipient_id, -Math.trunc(s.amount_cents));
  }

  const edges: SimplifiedDebtEdge[] = [];
  for (const [key, net] of pairMap.entries()) {
    if (net === 0) continue;
    const [a, b] = key.split("::");
    const payerId = net > 0 ? a : b;
    const recipientId = net > 0 ? b : a;
    const amountCents = Math.abs(net);
    const payerInfo = memberById.get(payerId);
    const recipientInfo = memberById.get(recipientId);
    edges.push({
      groupId: group.id,
      groupName: group.name,
      currency: group.base_currency,
      payerId,
      payerName: payerInfo?.name ?? "Member",
      recipientId,
      recipientName: recipientInfo?.name ?? "Member",
      ...(recipientInfo?.settlementHandles
        ? { recipientSettlementHandles: recipientInfo.settlementHandles }
        : {}),
      amountCents,
    });
  }

  return edges.sort(
    (x, y) =>
      y.amountCents - x.amountCents ||
      x.payerId.localeCompare(y.payerId) ||
      x.recipientId.localeCompare(y.recipientId),
  );
}

/**
 * Computes settlement edges for a single group (bipartite simplification by default).
 * Strictly isolated to `group.id`.
 */
export function computePerGroupDebtEdges(params: {
  group: DebtGroupContext;
  expenses: readonly DebtExpenseInput[];
  settlements: readonly DebtSettlementInput[];
  simplify?: boolean;
}): SimplifiedDebtEdge[] {
  const { group, expenses, settlements, simplify = true } = params;

  if (simplify) {
    const netByUser = computeGroupMemberNetBalances({
      groupId: group.id,
      memberIds: group.members.map((m) => m.userId),
      expenses,
      settlements,
    });
    return simplifyBipartiteGroupDebts({ group, netByUser });
  }

  return computePairwiseGroupDebtEdges({ group, expenses, settlements });
}

/**
 * Computes debt edges across multiple groups by running `computePerGroupDebtEdges`
 * independently per `group.id`. Never nets debts across distinct groups.
 */
export function computeMultiGroupDebtEdges(params: {
  groups: readonly DebtGroupContext[];
  expenses: readonly DebtExpenseInput[];
  settlements: readonly DebtSettlementInput[];
  simplify?: boolean;
}): SimplifiedDebtEdge[] {
  return params.groups.flatMap((group) =>
    computePerGroupDebtEdges({
      group,
      expenses: params.expenses,
      settlements: params.settlements,
      simplify: params.simplify,
    }),
  );
}
