import type { SplitBreakdownOutput } from "@/dto/expenses";
import { ValidationDomainError } from "@/lib/errors";
import { SPLIT_METHOD, type SplitMethod } from "@/types";

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function assertValidSplitAmount(
  amountCents: number,
  allowNegative?: boolean,
): number {
  const safeAmount = Math.trunc(amountCents);
  if (
    !Number.isSafeInteger(safeAmount) ||
    safeAmount === 0 ||
    (!allowNegative && safeAmount < 0)
  ) {
    throw new ValidationDomainError({ code: "INVALID_AMOUNT" });
  }
  return safeAmount;
}

function buildPayerFirstDistributionOrder(
  eligibleIndices: readonly number[],
  payerIndex: number,
): number[] {
  if (
    eligibleIndices.length > 0 &&
    payerIndex >= 0 &&
    eligibleIndices.includes(payerIndex)
  ) {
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

function runValidatedSplit<T extends { userId: string }>(
  params: {
    amountCents: number;
    participants: readonly T[];
    allowNegative?: boolean;
  },
  onEntry: (entry: T, safeAmount: number) => void,
): number {
  const safeAmount = assertValidSplitAmount(
    params.amountCents,
    params.allowNegative,
  );
  if (!Array.isArray(params.participants) || params.participants.length === 0) {
    throw new ValidationDomainError({ code: "NO_PARTICIPANTS" });
  }

  const seen = new Set<string>();
  for (const entry of params.participants) {
    if (!entry || typeof entry.userId !== "string" || !entry.userId) {
      throw new ValidationDomainError({ code: "INVALID_PARTICIPANT" });
    }
    if (seen.has(entry.userId)) {
      throw new ValidationDomainError({ code: "DUPLICATE_PARTICIPANT" });
    }
    seen.add(entry.userId);
    onEntry(entry, safeAmount);
  }
  return safeAmount;
}

export function computeEqualSplit(params: {
  amountCents: number;
  paidBy: string;
  participantIds: readonly string[];
}): SplitBreakdownOutput[] {
  const safeAmount = Math.trunc(params.amountCents);
  if (
    !Number.isSafeInteger(safeAmount) ||
    !Array.isArray(params.participantIds)
  ) {
    return [];
  }

  const uniqueIds = Array.from(
    new Set(
      params.participantIds.filter(
        (id) => typeof id === "string" && id.length > 0,
      ),
    ),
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
    share_cents: normalizeZero(shares[idx]),
    percentage: normalizeZero(bpsShares[idx] / 100),
  }));
}

export function computePercentageSplit(params: {
  amountCents: number;
  paidBy: string;
  participants: readonly { userId: string; percentage: number }[];
  allowNegative?: boolean;
}): SplitBreakdownOutput[] {
  const bpsList: number[] = [];
  const cleanParticipants: { userId: string; percentage: number }[] = [];
  let totalBps = 0;

  const safeAmount = runValidatedSplit(params, (entry): void => {
    const pct = entry.percentage;
    if (
      typeof pct !== "number" ||
      !Number.isFinite(pct) ||
      pct < 0 ||
      pct > 100
    ) {
      throw new ValidationDomainError({ code: "INVALID_PERCENTAGE" });
    }
    const scaled = pct * 100;
    const bps = Math.round(scaled);
    if (Math.abs(scaled - bps) > 1e-6) {
      throw new ValidationDomainError({ code: "INVALID_PERCENTAGE_PRECISION" });
    }
    bpsList.push(bps);
    cleanParticipants.push({
      userId: entry.userId,
      percentage: normalizeZero(bps / 100),
    });
    totalBps += bps;
  });

  if (totalBps !== 10_000) {
    throw new ValidationDomainError({ code: "PERCENTAGE_SUM_MISMATCH" });
  }

  const bigAmount = BigInt(safeAmount);
  const bigTenThousand = BigInt(10_000);
  const shares = bpsList.map((bps) =>
    Number((bigAmount * BigInt(bps)) / bigTenThousand),
  );
  const allocated = shares.reduce((sum, s) => sum + s, 0);
  const nonZeroIndices = bpsList
    .map((bps, idx) => (bps > 0 ? idx : -1))
    .filter((idx) => idx >= 0);
  const eligibleIndices =
    nonZeroIndices.length > 0
      ? nonZeroIndices
      : cleanParticipants.map((_, idx) => idx);
  const order = buildPayerFirstDistributionOrder(
    eligibleIndices,
    cleanParticipants.findIndex((p) => p.userId === params.paidBy),
  );
  distributeRemainder(shares, safeAmount - allocated, order);

  return cleanParticipants.map((p, idx) => ({
    user_id: p.userId,
    share_cents: normalizeZero(shares[idx]),
    percentage: p.percentage,
  }));
}

export function computeSharesSplit(params: {
  amountCents: number;
  paidBy: string;
  participants: readonly { userId: string; shares: number }[];
  allowNegative?: boolean;
}): SplitBreakdownOutput[] {
  const SHARE_SCALE = 10_000;
  const scaledWeights: bigint[] = [];
  const cleanParticipants: { userId: string; shares: number }[] = [];
  let totalWeight = BigInt(0);

  const safeAmount = runValidatedSplit(params, (entry): void => {
    const rawShares = entry.shares;
    if (
      typeof rawShares !== "number" ||
      !Number.isFinite(rawShares) ||
      rawShares < 0
    ) {
      throw new ValidationDomainError({ code: "INVALID_SHARES" });
    }
    const scaled = rawShares * SHARE_SCALE;
    const rounded = Math.round(scaled);
    if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) > 1e-4) {
      throw new ValidationDomainError({ code: "INVALID_SHARES_PRECISION" });
    }
    const weightBig = BigInt(rounded);
    scaledWeights.push(weightBig);
    cleanParticipants.push({
      userId: entry.userId,
      shares: normalizeZero(rounded / SHARE_SCALE),
    });
    totalWeight += weightBig;
  });

  if (totalWeight <= BigInt(0)) {
    throw new ValidationDomainError({ code: "INVALID_SHARES" });
  }

  const bigAmount = BigInt(safeAmount);
  const sharesCents = scaledWeights.map((w) =>
    Number((bigAmount * w) / totalWeight),
  );
  const allocated = sharesCents.reduce((sum, s) => sum + s, 0);
  const nonZeroIndices = scaledWeights
    .map((w, idx) => (w > BigInt(0) ? idx : -1))
    .filter((idx) => idx >= 0);
  const order = buildPayerFirstDistributionOrder(
    nonZeroIndices,
    cleanParticipants.findIndex((p) => p.userId === params.paidBy),
  );
  distributeRemainder(sharesCents, safeAmount - allocated, order);

  const bigTenThousand = BigInt(10_000);
  const bpsShares = scaledWeights.map((w) =>
    Number((bigTenThousand * w) / totalWeight),
  );
  distributeRemainder(
    bpsShares,
    10_000 - bpsShares.reduce((sum, b) => sum + b, 0),
    order,
  );

  return cleanParticipants.map((p, idx) => ({
    user_id: p.userId,
    share_cents: normalizeZero(sharesCents[idx]),
    shares: p.shares,
    percentage: normalizeZero(bpsShares[idx] / 100),
  }));
}

export function resolveSplitBreakdown(params: {
  amountCents: number;
  splitMethod: SplitMethod;
  splitBreakdown: readonly SplitBreakdownOutput[];
  activeMemberIds: readonly string[];
  allowNegative?: boolean;
  paidBy?: string;
}): SplitBreakdownOutput[] {
  const safeAmount = assertValidSplitAmount(
    params.amountCents,
    params.allowNegative,
  );
  if (
    params.splitMethod !== SPLIT_METHOD.EQUAL &&
    params.splitMethod !== SPLIT_METHOD.PERCENTAGE &&
    params.splitMethod !== SPLIT_METHOD.EXACT &&
    params.splitMethod !== SPLIT_METHOD.SHARES
  ) {
    throw new ValidationDomainError({ code: "INVALID_SPLIT_METHOD" });
  }
  if (
    !Array.isArray(params.splitBreakdown) ||
    params.splitBreakdown.length === 0
  ) {
    throw new ValidationDomainError({ code: "NO_PARTICIPANTS" });
  }

  const activeSet = new Set(
    Array.isArray(params.activeMemberIds) ? params.activeMemberIds : [],
  );
  const seen = new Set<string>();
  const resolved: SplitBreakdownOutput[] = [];
  let sumCents = BigInt(0);

  for (const item of params.splitBreakdown) {
    if (
      !item ||
      typeof item.user_id !== "string" ||
      !item.user_id ||
      !activeSet.has(item.user_id)
    ) {
      throw new ValidationDomainError({ code: "INVALID_SPLIT_PARTICIPANT" });
    }
    if (seen.has(item.user_id)) {
      throw new ValidationDomainError({ code: "DUPLICATE_PARTICIPANT" });
    }
    seen.add(item.user_id);

    if (
      typeof item.share_cents !== "number" ||
      !Number.isSafeInteger(item.share_cents) ||
      (safeAmount > 0 && item.share_cents < 0) ||
      (safeAmount < 0 && item.share_cents > 0)
    ) {
      throw new ValidationDomainError({ code: "INVALID_SHARE" });
    }

    if (
      item.percentage !== undefined &&
      (typeof item.percentage !== "number" ||
        !Number.isFinite(item.percentage) ||
        item.percentage < 0 ||
        item.percentage > 100)
    ) {
      throw new ValidationDomainError({ code: "INVALID_PERCENTAGE" });
    }

    if (
      item.shares !== undefined &&
      (typeof item.shares !== "number" ||
        !Number.isFinite(item.shares) ||
        item.shares < 0)
    ) {
      throw new ValidationDomainError({ code: "INVALID_SHARES" });
    }

    sumCents += BigInt(item.share_cents);
    resolved.push({
      user_id: item.user_id,
      share_cents: normalizeZero(item.share_cents),
      ...(item.percentage !== undefined
        ? { percentage: normalizeZero(Math.round(item.percentage * 100) / 100) }
        : {}),
      ...(item.shares !== undefined
        ? { shares: normalizeZero(Math.round(item.shares * 10_000) / 10_000) }
        : {}),
    });
  }

  if (sumCents !== BigInt(safeAmount)) {
    throw new ValidationDomainError({ code: "SPLIT_SUM_MISMATCH" });
  }

  if (
    params.splitMethod === SPLIT_METHOD.PERCENTAGE &&
    params.splitBreakdown.every((i) => i.percentage !== undefined)
  ) {
    return computePercentageSplit({
      amountCents: safeAmount,
      paidBy: params.paidBy ?? resolved[0].user_id,
      participants: params.splitBreakdown.map((i) => ({
        userId: i.user_id,
        percentage: i.percentage as number,
      })),
      allowNegative: params.allowNegative,
    });
  }

  if (
    params.splitMethod === SPLIT_METHOD.SHARES &&
    params.splitBreakdown.every((i) => i.shares !== undefined)
  ) {
    return computeSharesSplit({
      amountCents: safeAmount,
      paidBy: params.paidBy ?? resolved[0].user_id,
      participants: params.splitBreakdown.map((i) => ({
        userId: i.user_id,
        shares: i.shares as number,
      })),
      allowNegative: params.allowNegative,
    });
  }

  return resolved;
}
