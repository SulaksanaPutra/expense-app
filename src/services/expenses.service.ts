import type { ListExpensesOutput, ListExpensesRequest } from "@/dto/expenses";
import { ValidationDomainError } from "@/lib/errors";
import { getPaginationRange } from "@/lib/pagination";
import { sessionService } from "@/services/session.service";
import { SPLIT_METHOD, type Expense, type ExpenseSplitMethod, type SplitBreakdownItem } from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

function assertValidSplitAmount(amountCents: number, allowNegative?: boolean): number {
  const safeAmount = Math.trunc(amountCents);
  if (!Number.isSafeInteger(safeAmount) || safeAmount === 0 || (!allowNegative && safeAmount < 0)) {
    throw new ValidationDomainError({ code: "INVALID_AMOUNT" });
  }
  return safeAmount;
}

function buildPayerFirstDistributionOrder(
  eligibleIndices: readonly number[],
  payerIndex: number,
): number[] {
  if (eligibleIndices.length > 0 && payerIndex >= 0 && eligibleIndices.includes(payerIndex)) {
    return [payerIndex, ...eligibleIndices.filter((idx) => idx !== payerIndex)];
  }
  return [...eligibleIndices];
}

function distributeRemainder(
  shares: number[],
  remainderInput: number,
  order: readonly number[],
): void {
  let remainder = remainderInput;
  let cursor = 0;
  while (remainder !== 0 && order.length > 0) {
    const step = remainder > 0 ? 1 : -1;
    shares[order[cursor % order.length]] += step;
    remainder -= step;
    cursor += 1;
  }
}

function computeEqualSplit(params: {
  amountCents: number;
  paidBy: string;
  participantIds: readonly string[];
}): SplitBreakdownItem[] {
  const safeAmount = Math.trunc(params.amountCents);
  if (!Number.isSafeInteger(safeAmount)) return [];

  const uniqueIds = Array.from(
    new Set(params.participantIds.filter((id) => typeof id === "string" && id.length > 0)),
  );
  const count = uniqueIds.length;
  if (count === 0) return [];

  const baseShare = Number(BigInt(safeAmount) / BigInt(count));
  const shares = new Array<number>(count).fill(baseShare);
  const order = buildPayerFirstDistributionOrder(
    uniqueIds.map((_, idx) => idx),
    uniqueIds.indexOf(params.paidBy),
  );
  distributeRemainder(shares, safeAmount - baseShare * count, order);

  const baseBps = Math.floor(10_000 / count);
  const bpsShares = new Array<number>(count).fill(baseBps);
  distributeRemainder(bpsShares, 10_000 - baseBps * count, order);

  return uniqueIds.map((userId, idx) => ({
    user_id: userId,
    share_cents: shares[idx],
    percentage: bpsShares[idx] / 100,
  }));
}

function computePercentageSplit(params: {
  amountCents: number;
  paidBy: string;
  participants: readonly { userId: string; percentage: number }[];
  allowNegative?: boolean;
}): SplitBreakdownItem[] {
  const safeAmount = assertValidSplitAmount(params.amountCents, params.allowNegative);
  if (!Array.isArray(params.participants) || params.participants.length === 0) {
    throw new ValidationDomainError({ code: "NO_PARTICIPANTS" });
  }

  const seen = new Set<string>();
  const bpsList: number[] = [];
  const cleanParticipants: { userId: string; percentage: number }[] = [];
  let totalBps = 0;

  for (const entry of params.participants) {
    if (!entry || typeof entry.userId !== "string" || !entry.userId) {
      throw new ValidationDomainError({ code: "INVALID_PARTICIPANT" });
    }
    if (seen.has(entry.userId)) throw new ValidationDomainError({ code: "DUPLICATE_PARTICIPANT" });
    seen.add(entry.userId);

    const pct = entry.percentage;
    if (typeof pct !== "number" || !Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw new ValidationDomainError({ code: "INVALID_PERCENTAGE" });
    }
    const scaled = pct * 100;
    const bps = Math.round(scaled);
    if (Math.abs(scaled - bps) > 1e-6) {
      throw new ValidationDomainError({ code: "INVALID_PERCENTAGE_PRECISION" });
    }
    bpsList.push(bps);
    cleanParticipants.push({ userId: entry.userId, percentage: bps / 100 });
    totalBps += bps;
  }

  if (totalBps !== 10_000) throw new ValidationDomainError({ code: "PERCENTAGE_SUM_MISMATCH" });

  const bigAmount = BigInt(safeAmount);
  const bigTenThousand = BigInt(10_000);
  const shares = bpsList.map((bps) => Number((bigAmount * BigInt(bps)) / bigTenThousand));
  const allocated = shares.reduce((sum, s) => sum + s, 0);
  const nonZeroIndices = bpsList.map((bps, idx) => (bps > 0 ? idx : -1)).filter((idx) => idx >= 0);
  const eligibleIndices =
    nonZeroIndices.length > 0 ? nonZeroIndices : cleanParticipants.map((_, idx) => idx);
  const order = buildPayerFirstDistributionOrder(
    eligibleIndices,
    cleanParticipants.findIndex((p) => p.userId === params.paidBy),
  );
  distributeRemainder(shares, safeAmount - allocated, order);

  return cleanParticipants.map((p, idx) => ({
    user_id: p.userId,
    share_cents: shares[idx],
    percentage: p.percentage,
  }));
}

function computeSharesSplit(params: {
  amountCents: number;
  paidBy: string;
  participants: readonly { userId: string; shares: number }[];
  allowNegative?: boolean;
}): SplitBreakdownItem[] {
  const safeAmount = assertValidSplitAmount(params.amountCents, params.allowNegative);
  if (!Array.isArray(params.participants) || params.participants.length === 0) {
    throw new ValidationDomainError({ code: "NO_PARTICIPANTS" });
  }

  const SHARE_SCALE = 10_000;
  const seen = new Set<string>();
  const scaledWeights: bigint[] = [];
  const cleanParticipants: { userId: string; shares: number }[] = [];
  let totalWeight = BigInt(0);

  for (const entry of params.participants) {
    if (!entry || typeof entry.userId !== "string" || !entry.userId) {
      throw new ValidationDomainError({ code: "INVALID_PARTICIPANT" });
    }
    if (seen.has(entry.userId)) throw new ValidationDomainError({ code: "DUPLICATE_PARTICIPANT" });
    seen.add(entry.userId);

    const rawShares = entry.shares;
    if (typeof rawShares !== "number" || !Number.isFinite(rawShares) || rawShares < 0) {
      throw new ValidationDomainError({ code: "INVALID_SHARES" });
    }
    const scaled = rawShares * SHARE_SCALE;
    const rounded = Math.round(scaled);
    if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) > 1e-4) {
      throw new ValidationDomainError({ code: "INVALID_SHARES_PRECISION" });
    }
    const weightBig = BigInt(rounded);
    scaledWeights.push(weightBig);
    cleanParticipants.push({ userId: entry.userId, shares: rounded / SHARE_SCALE });
    totalWeight += weightBig;
  }

  if (totalWeight <= BigInt(0)) throw new ValidationDomainError({ code: "INVALID_SHARES" });

  const bigAmount = BigInt(safeAmount);
  const sharesCents = scaledWeights.map((w) => Number((bigAmount * w) / totalWeight));
  const allocated = sharesCents.reduce((sum, s) => sum + s, 0);
  const nonZeroIndices = scaledWeights.map((w, idx) => (w > BigInt(0) ? idx : -1)).filter((idx) => idx >= 0);
  const order = buildPayerFirstDistributionOrder(
    nonZeroIndices,
    cleanParticipants.findIndex((p) => p.userId === params.paidBy),
  );
  distributeRemainder(sharesCents, safeAmount - allocated, order);

  const bigTenThousand = BigInt(10_000);
  const bpsShares = scaledWeights.map((w) => Number((bigTenThousand * w) / totalWeight));
  distributeRemainder(bpsShares, 10_000 - bpsShares.reduce((sum, b) => sum + b, 0), order);

  return cleanParticipants.map((p, idx) => ({
    user_id: p.userId,
    share_cents: sharesCents[idx],
    shares: p.shares,
    percentage: bpsShares[idx] / 100,
  }));
}

function computeExactSplit(params: {
  amountCents: number;
  participants: readonly { userId: string; shareCents: number }[];
  allowNegative?: boolean;
}): SplitBreakdownItem[] {
  const safeAmount = assertValidSplitAmount(params.amountCents, params.allowNegative);
  if (!Array.isArray(params.participants) || params.participants.length === 0) {
    throw new ValidationDomainError({ code: "NO_PARTICIPANTS" });
  }

  const seen = new Set<string>();
  const breakdown: SplitBreakdownItem[] = [];
  let sumCents = 0;

  for (const entry of params.participants) {
    if (!entry || typeof entry.userId !== "string" || !entry.userId) {
      throw new ValidationDomainError({ code: "INVALID_PARTICIPANT" });
    }
    if (seen.has(entry.userId)) throw new ValidationDomainError({ code: "DUPLICATE_PARTICIPANT" });
    seen.add(entry.userId);

    const shareCents = entry.shareCents;
    if (!Number.isSafeInteger(shareCents) || (safeAmount > 0 && shareCents < 0) || (safeAmount < 0 && shareCents > 0)) {
      throw new ValidationDomainError({ code: "INVALID_SHARE" });
    }
    sumCents += shareCents;
    breakdown.push({ user_id: entry.userId, share_cents: shareCents });
  }

  if (sumCents !== safeAmount) throw new ValidationDomainError({ code: "SPLIT_SUM_MISMATCH" });
  return breakdown;
}

function resolveSplitBreakdown(params: {
  amountCents: number;
  splitMethod: ExpenseSplitMethod;
  splitBreakdown: readonly SplitBreakdownItem[];
  activeMemberIds: readonly string[];
  allowNegative?: boolean;
  paidBy?: string;
}): SplitBreakdownItem[] {
  const safeAmount = assertValidSplitAmount(params.amountCents, params.allowNegative);
  if (
    params.splitMethod !== SPLIT_METHOD.EQUAL &&
    params.splitMethod !== SPLIT_METHOD.PERCENTAGE &&
    params.splitMethod !== SPLIT_METHOD.EXACT &&
    params.splitMethod !== SPLIT_METHOD.SHARES
  ) {
    throw new ValidationDomainError({ code: "INVALID_SPLIT_METHOD" });
  }
  if (!Array.isArray(params.splitBreakdown) || params.splitBreakdown.length === 0) {
    throw new ValidationDomainError({ code: "NO_PARTICIPANTS" });
  }

  const activeSet = new Set(params.activeMemberIds);
  const seen = new Set<string>();
  const resolved: SplitBreakdownItem[] = [];
  let sumCents = 0;

  for (const item of params.splitBreakdown) {
    if (!item || typeof item.user_id !== "string" || !activeSet.has(item.user_id)) {
      throw new ValidationDomainError({ code: "INVALID_SPLIT_PARTICIPANT" });
    }
    if (seen.has(item.user_id)) throw new ValidationDomainError({ code: "DUPLICATE_PARTICIPANT" });
    seen.add(item.user_id);

    if (
      typeof item.share_cents !== "number" ||
      !Number.isSafeInteger(item.share_cents) ||
      (safeAmount > 0 && item.share_cents < 0) ||
      (safeAmount < 0 && item.share_cents > 0)
    ) {
      throw new ValidationDomainError({ code: "INVALID_SHARE" });
    }

    sumCents += item.share_cents;
    resolved.push({
      user_id: item.user_id,
      share_cents: item.share_cents,
      ...(item.percentage !== undefined ? { percentage: Math.round(item.percentage * 100) / 100 } : {}),
      ...(item.shares !== undefined ? { shares: Math.round(item.shares * 10_000) / 10_000 } : {}),
    });
  }

  if (sumCents !== safeAmount) throw new ValidationDomainError({ code: "SPLIT_SUM_MISMATCH" });

  if (params.splitMethod === SPLIT_METHOD.PERCENTAGE && resolved.every((i) => i.percentage !== undefined)) {
    return computePercentageSplit({
      amountCents: safeAmount,
      paidBy: params.paidBy ?? resolved[0].user_id,
      participants: resolved.map((i) => ({ userId: i.user_id, percentage: i.percentage as number })),
      allowNegative: params.allowNegative,
    });
  }

  if (params.splitMethod === SPLIT_METHOD.SHARES && resolved.every((i) => i.shares !== undefined)) {
    return computeSharesSplit({
      amountCents: safeAmount,
      paidBy: params.paidBy ?? resolved[0].user_id,
      participants: resolved.map((i) => ({ userId: i.user_id, shares: i.shares as number })),
      allowNegative: params.allowNegative,
    });
  }

  return resolved;
}

async function list(request: ListExpensesRequest = {}): Promise<ListExpensesOutput> {
  const supabase = await sessionService.getClient();
  const { from, to } = getPaginationRange(request);
  let query = supabase.from("expenses").select("*", { count: "exact" }).is("deleted_at", null);

  const requestedGroupId = request.groupId?.trim();
  if (requestedGroupId && requestedGroupId !== ALL_GROUPS_VALUE) query = query.eq("group_id", requestedGroupId);

  const requestedCategory = request.category?.trim();
  if (requestedCategory && requestedCategory !== ALL_GROUPS_VALUE) query = query.eq("category", requestedCategory);

  if (request.ownership === "paid-by-me") {
    const userId = await sessionService.getUserId();
    query = query.eq("paid_by", userId);
  }

  const searchQuery = request.searchQuery?.trim();
  if (searchQuery) query = query.ilike("description", `%${searchQuery}%`);

  if (request.sortBy === "date-asc") query = query.order("expense_date", { ascending: true });
  else if (request.sortBy === "amount-desc") query = query.order("amount_cents", { ascending: false });
  else if (request.sortBy === "amount-asc") query = query.order("amount_cents", { ascending: true });
  else query = query.order("expense_date", { ascending: false });

  const { data, count } = await query.range(from, to);
  return { expenses: data, totalCount: count ?? data.length };
}

async function getById(expenseId: string, groupId?: string): Promise<Expense> {
  const supabase = await sessionService.getClient();
  let query = supabase.from("expenses").select("*").eq("id", expenseId).is("deleted_at", null);
  if (groupId) query = query.eq("group_id", groupId);
  return query.single();
}

export const expensesService = { list, getById, computeEqualSplit, computePercentageSplit, computeSharesSplit, computeExactSplit, resolveSplitBreakdown };
