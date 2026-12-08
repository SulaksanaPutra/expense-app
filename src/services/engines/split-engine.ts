import type {
  ExpenseSplitMethod,
  MemberStatus,
  SplitBreakdownItem,
  SplitMode,
} from "@/types";

export const EXPENSE_CATEGORIES = [
  "Groceries",
  "Housing & Utilities",
  "Dining & Social",
  "Travel & Fuel",
  "Supplies & Misc",
  "Entertainment",
  "General",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface PercentageParticipantInput {
  userId: string;
  percentage: number;
}

export interface ExactParticipantInput {
  userId: string;
  shareCents: number;
}

export interface SharesParticipantInput {
  userId: string;
  shares: number;
}

export type SplitComputationResult =
  | { ok: true; breakdown: SplitBreakdownItem[] }
  | { ok: false; code: string; message: string };

export interface MemberRatioInput {
  userId: string;
  sharePercentage: number;
}

export type ValidateCustomRatiosResult =
  | { ok: true; normalized: Map<string, number> }
  | { ok: false; message: string };

export interface MemberShareUnitsInput {
  userId: string;
  shareUnits: number;
}

export type ValidateShareUnitsResult =
  | { ok: true; normalized: Map<string, number> }
  | { ok: false; message: string };

export interface GroupMemberSplitCandidate {
  userId: string;
  status: MemberStatus;
  sharePercentage: number;
  shareUnits?: number;
}

function buildPayerFirstDistributionOrder(
  eligibleIndices: readonly number[],
  payerIndex: number,
): number[] {
  if (eligibleIndices.length === 0) return [];
  if (payerIndex >= 0 && eligibleIndices.includes(payerIndex)) {
    return [
      payerIndex,
      ...eligibleIndices.filter((idx) => idx !== payerIndex),
    ];
  }
  return [...eligibleIndices];
}

export function computeEqualSplit(params: {
  amountCents: number;
  paidBy: string;
  participantIds: readonly string[];
}): SplitBreakdownItem[] {
  const safeAmount = Math.trunc(params.amountCents);
  if (!Number.isSafeInteger(safeAmount)) {
    return [];
  }

  const seen = new Set<string>();
  const uniqueIds: string[] = [];
  for (const id of params.participantIds) {
    if (typeof id === "string" && id.length > 0 && !seen.has(id)) {
      seen.add(id);
      uniqueIds.push(id);
    }
  }

  const count = uniqueIds.length;
  if (count === 0) {
    return [];
  }

  const bigAmount = BigInt(safeAmount);
  const bigCount = BigInt(count);
  const baseShare = Number(bigAmount / bigCount);
  const shares = new Array<number>(count).fill(baseShare);
  let remainder = safeAmount - baseShare * count;

  const payerIndex = uniqueIds.indexOf(params.paidBy);
  const allIndices = uniqueIds.map((_, idx) => idx);
  const order = buildPayerFirstDistributionOrder(allIndices, payerIndex);

  let cursor = 0;
  while (remainder !== 0) {
    const step = remainder > 0 ? 1 : -1;
    const targetIdx = order[cursor % order.length];
    shares[targetIdx] += step;
    remainder -= step;
    cursor += 1;
  }

  const baseBps = Math.floor(10_000 / count);
  const bpsShares = new Array<number>(count).fill(baseBps);
  let remBps = 10_000 - baseBps * count;
  let bpsCursor = 0;
  while (remBps > 0) {
    const targetIdx = order[bpsCursor % order.length];
    bpsShares[targetIdx] += 1;
    remBps -= 1;
    bpsCursor += 1;
  }

  return uniqueIds.map((userId, idx) => ({
    user_id: userId,
    share_cents: shares[idx],
    percentage: bpsShares[idx] / 100,
  }));
}

export function computePercentageSplit(params: {
  amountCents: number;
  paidBy: string;
  participants: readonly PercentageParticipantInput[];
  allowNegative?: boolean;
}): SplitComputationResult {
  const safeAmount = Math.trunc(params.amountCents);
  if (
    !Number.isSafeInteger(safeAmount) ||
    safeAmount === 0 ||
    (!params.allowNegative && safeAmount < 0)
  ) {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: params.allowNegative
        ? "Expense amount must be a non-zero integer in minor units."
        : "Expense amount must be a positive integer in minor units.",
    };
  }

  if (!Array.isArray(params.participants) || params.participants.length === 0) {
    return {
      ok: false,
      code: "NO_PARTICIPANTS",
      message: "Select at least one participant for the split.",
    };
  }

  const seen = new Set<string>();
  const bpsList: number[] = [];
  const cleanParticipants: PercentageParticipantInput[] = [];
  let totalBps = 0;

  for (const entry of params.participants) {
    if (!entry || typeof entry.userId !== "string" || !entry.userId) {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT",
        message: "Invalid participant in split breakdown.",
      };
    }
    if (seen.has(entry.userId)) {
      return {
        ok: false,
        code: "DUPLICATE_PARTICIPANT",
        message: "Duplicate participant in split breakdown.",
      };
    }
    seen.add(entry.userId);

    const pct = entry.percentage;
    if (
      typeof pct !== "number" ||
      !Number.isFinite(pct) ||
      pct < 0 ||
      pct > 100
    ) {
      return {
        ok: false,
        code: "INVALID_PERCENTAGE",
        message: "Percentages must be numbers between 0 and 100.",
      };
    }
    const scaled = pct * 100;
    const bps = Math.round(scaled);
    if (Math.abs(scaled - bps) > 1e-6) {
      return {
        ok: false,
        code: "INVALID_PERCENTAGE_PRECISION",
        message: "Percentages support up to 2 decimal places.",
      };
    }
    bpsList.push(bps);
    cleanParticipants.push({ userId: entry.userId, percentage: bps / 100 });
    totalBps += bps;
  }

  if (totalBps !== 10_000) {
    return {
      ok: false,
      code: "PERCENTAGE_SUM_MISMATCH",
      message: `Split percentages must sum to 100.00% (currently ${(totalBps / 100).toFixed(2)}%).`,
    };
  }

  const bigAmount = BigInt(safeAmount);
  const bigTenThousand = BigInt(10_000);
  const shares = bpsList.map((bps) =>
    Number((bigAmount * BigInt(bps)) / bigTenThousand),
  );
  const allocated = shares.reduce((sum, s) => sum + s, 0);
  let remainder = safeAmount - allocated;

  const nonZeroIndices = bpsList
    .map((bps, idx) => (bps > 0 ? idx : -1))
    .filter((idx) => idx >= 0);
  const eligibleIndices =
    nonZeroIndices.length > 0
      ? nonZeroIndices
      : cleanParticipants.map((_, idx) => idx);
  const payerIndex = cleanParticipants.findIndex(
    (p) => p.userId === params.paidBy,
  );
  const order = buildPayerFirstDistributionOrder(eligibleIndices, payerIndex);

  let cursor = 0;
  while (remainder !== 0 && order.length > 0) {
    const step = remainder > 0 ? 1 : -1;
    const targetIdx = order[cursor % order.length];
    shares[targetIdx] += step;
    remainder -= step;
    cursor += 1;
  }

  return {
    ok: true,
    breakdown: cleanParticipants.map((p, idx) => ({
      user_id: p.userId,
      share_cents: shares[idx],
      percentage: p.percentage,
    })),
  };
}

export function computeSharesSplit(params: {
  amountCents: number;
  paidBy: string;
  participants: readonly SharesParticipantInput[];
  allowNegative?: boolean;
}): SplitComputationResult {
  const safeAmount = Math.trunc(params.amountCents);
  if (
    !Number.isSafeInteger(safeAmount) ||
    safeAmount === 0 ||
    (!params.allowNegative && safeAmount < 0)
  ) {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: params.allowNegative
        ? "Expense amount must be a non-zero integer in minor units."
        : "Expense amount must be a positive integer in minor units.",
    };
  }

  if (!Array.isArray(params.participants) || params.participants.length === 0) {
    return {
      ok: false,
      code: "NO_PARTICIPANTS",
      message: "Select at least one participant for the split.",
    };
  }

  const SHARE_SCALE = 10_000;
  const seen = new Set<string>();
  const scaledWeights: bigint[] = [];
  const cleanParticipants: SharesParticipantInput[] = [];
  let totalWeight = BigInt(0);

  for (const entry of params.participants) {
    if (!entry || typeof entry.userId !== "string" || !entry.userId) {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT",
        message: "Invalid participant in split breakdown.",
      };
    }
    if (seen.has(entry.userId)) {
      return {
        ok: false,
        code: "DUPLICATE_PARTICIPANT",
        message: "Duplicate participant in split breakdown.",
      };
    }
    seen.add(entry.userId);

    const rawShares = entry.shares;
    if (
      typeof rawShares !== "number" ||
      !Number.isFinite(rawShares) ||
      rawShares < 0
    ) {
      return {
        ok: false,
        code: "INVALID_SHARES",
        message: "Share weights must be non-negative numbers.",
      };
    }

    const scaled = rawShares * SHARE_SCALE;
    const rounded = Math.round(scaled);
    if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) > 1e-4) {
      return {
        ok: false,
        code: "INVALID_SHARES_PRECISION",
        message: "Share weights support up to 4 decimal places.",
      };
    }

    const weightBig = BigInt(rounded);
    scaledWeights.push(weightBig);
    cleanParticipants.push({
      userId: entry.userId,
      shares: rounded / SHARE_SCALE,
    });
    totalWeight += weightBig;
  }

  if (totalWeight <= BigInt(0)) {
    return {
      ok: false,
      code: "INVALID_SHARES",
      message: "Total shares must be greater than zero.",
    };
  }

  const bigAmount = BigInt(safeAmount);
  const sharesCents = scaledWeights.map((weight) =>
    Number((bigAmount * weight) / totalWeight),
  );
  const allocated = sharesCents.reduce((sum, s) => sum + s, 0);
  let remainder = safeAmount - allocated;

  const nonZeroIndices = scaledWeights
    .map((weight, idx) => (weight > BigInt(0) ? idx : -1))
    .filter((idx) => idx >= 0);
  const payerIndex = cleanParticipants.findIndex(
    (p) => p.userId === params.paidBy,
  );
  const order = buildPayerFirstDistributionOrder(nonZeroIndices, payerIndex);

  let cursor = 0;
  while (remainder !== 0 && order.length > 0) {
    const step = remainder > 0 ? 1 : -1;
    const targetIdx = order[cursor % order.length];
    sharesCents[targetIdx] += step;
    remainder -= step;
    cursor += 1;
  }

  const bigTenThousand = BigInt(10_000);
  const bpsShares = scaledWeights.map((weight) =>
    Number((bigTenThousand * weight) / totalWeight),
  );
  let remBps = 10_000 - bpsShares.reduce((sum, b) => sum + b, 0);
  let bpsCursor = 0;
  while (remBps > 0 && order.length > 0) {
    const targetIdx = order[bpsCursor % order.length];
    bpsShares[targetIdx] += 1;
    remBps -= 1;
    bpsCursor += 1;
  }

  return {
    ok: true,
    breakdown: cleanParticipants.map((p, idx) => ({
      user_id: p.userId,
      share_cents: sharesCents[idx],
      shares: p.shares,
      percentage: bpsShares[idx] / 100,
    })),
  };
}

export function computeExactSplit(params: {
  amountCents: number;
  participants: readonly ExactParticipantInput[];
  allowNegative?: boolean;
}): SplitComputationResult {
  const safeAmount = Math.trunc(params.amountCents);
  if (
    !Number.isSafeInteger(safeAmount) ||
    safeAmount === 0 ||
    (!params.allowNegative && safeAmount < 0)
  ) {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: params.allowNegative
        ? "Expense amount must be a non-zero integer in minor units."
        : "Expense amount must be a positive integer in minor units.",
    };
  }

  if (!Array.isArray(params.participants) || params.participants.length === 0) {
    return {
      ok: false,
      code: "NO_PARTICIPANTS",
      message: "Select at least one participant for the split.",
    };
  }

  const seen = new Set<string>();
  const breakdown: SplitBreakdownItem[] = [];
  let sumCents = 0;

  for (const entry of params.participants) {
    if (!entry || typeof entry.userId !== "string" || !entry.userId) {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT",
        message: "Invalid participant in split breakdown.",
      };
    }
    if (seen.has(entry.userId)) {
      return {
        ok: false,
        code: "DUPLICATE_PARTICIPANT",
        message: "Duplicate participant in split breakdown.",
      };
    }
    seen.add(entry.userId);

    const shareCents = entry.shareCents;
    if (
      !Number.isSafeInteger(shareCents) ||
      (safeAmount > 0 && shareCents < 0) ||
      (safeAmount < 0 && shareCents > 0)
    ) {
      return {
        ok: false,
        code: "INVALID_SHARE",
        message:
          safeAmount < 0
            ? "Exact split amounts for negative adjustments must be zero or negative integer minor units."
            : "Exact split amounts must be non-negative integer minor units.",
      };
    }

    sumCents += shareCents;
    breakdown.push({
      user_id: entry.userId,
      share_cents: shareCents,
    });
  }

  if (sumCents !== safeAmount) {
    return {
      ok: false,
      code: "SPLIT_SUM_MISMATCH",
      message: `Split breakdown (${sumCents}) must equal amount_cents (${safeAmount}).`,
    };
  }

  return { ok: true, breakdown };
}

export function validateSplitBreakdown(params: {
  amountCents: number;
  splitMethod: ExpenseSplitMethod;
  splitBreakdown: readonly SplitBreakdownItem[];
  activeMemberIds: readonly string[];
  allowNegative?: boolean;
  paidBy?: string;
}): SplitComputationResult {
  const safeAmount = Math.trunc(params.amountCents);
  if (
    !Number.isSafeInteger(safeAmount) ||
    safeAmount === 0 ||
    (!params.allowNegative && safeAmount < 0)
  ) {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: params.allowNegative
        ? "Expense amount_cents must be a non-zero integer."
        : "Expense amount_cents must be a positive integer.",
    };
  }

  if (
    params.splitMethod !== "EQUAL" &&
    params.splitMethod !== "PERCENTAGE" &&
    params.splitMethod !== "EXACT" &&
    params.splitMethod !== "SHARES"
  ) {
    return {
      ok: false,
      code: "INVALID_SPLIT_METHOD",
      message: "Split method must be EQUAL, PERCENTAGE, EXACT, or SHARES.",
    };
  }

  if (
    !Array.isArray(params.splitBreakdown) ||
    params.splitBreakdown.length === 0
  ) {
    return {
      ok: false,
      code: "NO_PARTICIPANTS",
      message: "Split breakdown must include at least one active group member.",
    };
  }

  const activeSet = new Set(params.activeMemberIds);
  const seen = new Set<string>();
  const normalized: SplitBreakdownItem[] = [];
  let sumCents = 0;
  let totalBps = 0;
  let hasPercentages = false;
  let totalShares = 0;
  let hasShares = false;

  for (const item of params.splitBreakdown) {
    if (!item || typeof item.user_id !== "string" || !item.user_id) {
      return {
        ok: false,
        code: "INVALID_SPLIT_PARTICIPANT",
        message: "Each split entry must reference a valid user_id.",
      };
    }

    if (!activeSet.has(item.user_id)) {
      return {
        ok: false,
        code: "INVALID_SPLIT_PARTICIPANT",
        message:
          "Former or non-group members cannot be included in new expense splits.",
      };
    }

    if (seen.has(item.user_id)) {
      return {
        ok: false,
        code: "DUPLICATE_PARTICIPANT",
        message: "Duplicate user_id in split breakdown.",
      };
    }
    seen.add(item.user_id);

    if (
      typeof item.share_cents !== "number" ||
      !Number.isSafeInteger(item.share_cents)
    ) {
      return {
        ok: false,
        code: "INVALID_SHARE",
        message: "Each share_cents value must be a safe integer.",
      };
    }

    if (safeAmount > 0 && item.share_cents < 0) {
      return {
        ok: false,
        code: "INVALID_SHARE",
        message: "Share amounts cannot be negative for standard expenses.",
      };
    }
    if (safeAmount < 0 && item.share_cents > 0) {
      return {
        ok: false,
        code: "INVALID_SHARE",
        message: "Share amounts cannot be positive for negative adjustments.",
      };
    }

    sumCents += item.share_cents;

    const normalizedItem: SplitBreakdownItem = {
      user_id: item.user_id,
      share_cents: item.share_cents,
    };

    if (item.percentage !== undefined) {
      hasPercentages = true;
      if (
        typeof item.percentage !== "number" ||
        !Number.isFinite(item.percentage) ||
        item.percentage < 0 ||
        item.percentage > 100
      ) {
        return {
          ok: false,
          code: "INVALID_PERCENTAGE",
          message: "Split percentages must be between 0 and 100.",
        };
      }
      totalBps += Math.round(item.percentage * 100);
      normalizedItem.percentage = Math.round(item.percentage * 100) / 100;
    }

    if (item.shares !== undefined) {
      hasShares = true;
      if (
        typeof item.shares !== "number" ||
        !Number.isFinite(item.shares) ||
        item.shares < 0
      ) {
        return {
          ok: false,
          code: "INVALID_SHARES",
          message: "Split shares must be non-negative numbers.",
        };
      }
      const cleanShares = Math.round(item.shares * 10_000) / 10_000;
      totalShares += cleanShares;
      normalizedItem.shares = cleanShares;
    }

    normalized.push(normalizedItem);
  }

  if (sumCents !== safeAmount) {
    return {
      ok: false,
      code: "SPLIT_SUM_MISMATCH",
      message: `Split breakdown (${sumCents}) must equal amount_cents (${safeAmount}).`,
    };
  }

  if (params.splitMethod === "PERCENTAGE" && hasPercentages) {
    if (normalized.some((item) => item.percentage === undefined)) {
      return {
        ok: false,
        code: "INVALID_PERCENTAGE",
        message: "Each split entry must include a percentage.",
      };
    }
    if (totalBps !== 10_000) {
      return {
        ok: false,
        code: "PERCENTAGE_SUM_MISMATCH",
        message: `Percentage split must sum to 100.00% (currently ${(totalBps / 100).toFixed(2)}%).`,
      };
    }

    if (params.paidBy) {
      const expected = computePercentageSplit({
        amountCents: safeAmount,
        paidBy: params.paidBy,
        participants: normalized.map((item) => ({
          userId: item.user_id,
          percentage: item.percentage ?? 0,
        })),
        allowNegative: params.allowNegative,
      });
      if (!expected.ok) {
        return expected;
      }
      const expectedById = new Map<string, number>(
        expected.breakdown.map((b) => [b.user_id, b.share_cents]),
      );
      for (const item of normalized) {
        if (item.share_cents !== expectedById.get(item.user_id)) {
          return {
            ok: false,
            code: "SPLIT_MISMATCH",
            message:
              "Split share_cents must match the deterministic percentage allocation.",
          };
        }
      }
    } else {
      const bigAmount = BigInt(safeAmount);
      const bigTenThousand = BigInt(10_000);
      for (const item of normalized) {
        const bps = Math.round((item.percentage ?? 0) * 100);
        const floorShare = Number((bigAmount * BigInt(bps)) / bigTenThousand);
        const validShare =
          bps === 0
            ? item.share_cents === 0
            : safeAmount > 0
              ? item.share_cents === floorShare ||
                item.share_cents === floorShare + 1
              : item.share_cents === floorShare ||
                item.share_cents === floorShare - 1;
        if (!validShare) {
          return {
            ok: false,
            code: "SPLIT_MISMATCH",
            message:
              "Split share_cents must match the deterministic percentage allocation.",
          };
        }
      }
    }
  }

  if (params.splitMethod === "SHARES" && hasShares) {
    if (normalized.some((item) => item.shares === undefined)) {
      return {
        ok: false,
        code: "INVALID_SHARES",
        message: "Each split entry must include a shares weight.",
      };
    }
    if (totalShares <= 0) {
      return {
        ok: false,
        code: "INVALID_SHARES",
        message: "Total shares must be greater than zero.",
      };
    }

    if (params.paidBy) {
      const expected = computeSharesSplit({
        amountCents: safeAmount,
        paidBy: params.paidBy,
        participants: normalized.map((item) => ({
          userId: item.user_id,
          shares: item.shares ?? 0,
        })),
        allowNegative: params.allowNegative,
      });
      if (!expected.ok) {
        return expected;
      }
      const expectedById = new Map<string, number>(
        expected.breakdown.map((b) => [b.user_id, b.share_cents]),
      );
      for (const item of normalized) {
        if (item.share_cents !== expectedById.get(item.user_id)) {
          return {
            ok: false,
            code: "SPLIT_MISMATCH",
            message:
              "Split share_cents must match the deterministic shares allocation.",
          };
        }
      }
    } else {
      const SHARE_SCALE = 10_000;
      const weights = normalized.map((item) =>
        BigInt(Math.round((item.shares ?? 0) * SHARE_SCALE)),
      );
      const totalWeight = weights.reduce((sum, w) => sum + w, BigInt(0));
      const bigAmount = BigInt(safeAmount);
      for (let i = 0; i < normalized.length; i += 1) {
        const item = normalized[i];
        const weight = weights[i];
        const floorShare = Number((bigAmount * weight) / totalWeight);
        const validShare =
          weight === BigInt(0)
            ? item.share_cents === 0
            : safeAmount > 0
              ? item.share_cents === floorShare ||
                item.share_cents === floorShare + 1
              : item.share_cents === floorShare ||
                item.share_cents === floorShare - 1;
        if (!validShare) {
          return {
            ok: false,
            code: "SPLIT_MISMATCH",
            message:
              "Split share_cents must match the deterministic shares allocation.",
          };
        }
      }
    }
  }

  return { ok: true, breakdown: normalized };
}

export function computeEqualSharePercentages(
  memberIds: readonly string[],
): Map<string, number> {
  const result = new Map<string, number>();
  const count = memberIds.length;
  if (count === 0) {
    return result;
  }

  const totalBps = 10_000;
  const baseBps = Math.floor(totalBps / count);
  const remainderBps = totalBps % count;

  memberIds.forEach((memberId, index) => {
    const memberBps = baseBps + (index < remainderBps ? 1 : 0);
    result.set(memberId, memberBps / 100);
  });

  return result;
}

export function validateCustomRatios(
  allocations: readonly MemberRatioInput[],
  activeMemberIds: readonly string[],
): ValidateCustomRatiosResult {
  if (activeMemberIds.length === 0) {
    return { ok: false, message: "Group has no active members to allocate." };
  }

  const activeSet = new Set(activeMemberIds);
  const byUser = new Map<string, number>();
  let totalBps = 0;

  for (const entry of allocations) {
    if (!entry || typeof entry.userId !== "string") {
      return { ok: false, message: "Invalid member allocation entry." };
    }
    if (!activeSet.has(entry.userId)) {
      return {
        ok: false,
        message: "Allocations may only include active group members.",
      };
    }
    if (byUser.has(entry.userId)) {
      return {
        ok: false,
        message: "Duplicate member allocation provided.",
      };
    }

    const rawPct = entry.sharePercentage;
    if (typeof rawPct !== "number" || !Number.isFinite(rawPct)) {
      return {
        ok: false,
        message: "Each member share percentage must be a valid number.",
      };
    }
    if (rawPct < 0 || rawPct > 100) {
      return {
        ok: false,
        message: "Share percentages must be between 0% and 100%.",
      };
    }

    const scaled = rawPct * 100;
    const bps = Math.round(scaled);
    if (Math.abs(scaled - bps) > 1e-6) {
      return {
        ok: false,
        message: "Share percentages support up to 2 decimal places.",
      };
    }

    byUser.set(entry.userId, bps / 100);
    totalBps += bps;
  }

  for (const activeId of activeMemberIds) {
    if (!byUser.has(activeId)) {
      return {
        ok: false,
        message:
          "Every active group member must have an assigned share percentage.",
      };
    }
  }

  if (totalBps !== 10_000) {
    const currentTotal = (totalBps / 100).toFixed(2);
    return {
      ok: false,
      message: `Active member shares must sum to 100.00% (currently ${currentTotal}%).`,
    };
  }

  return { ok: true, normalized: byUser };
}

export function validateShareUnits(
  allocations: readonly MemberShareUnitsInput[],
  activeMemberIds: readonly string[],
): ValidateShareUnitsResult {
  if (activeMemberIds.length === 0) {
    return { ok: false, message: "Group has no active members to allocate." };
  }

  const activeSet = new Set(activeMemberIds);
  const byUser = new Map<string, number>();
  let totalUnits = 0;

  for (const entry of allocations) {
    if (!entry || typeof entry.userId !== "string") {
      return { ok: false, message: "Invalid member share unit entry." };
    }
    if (!activeSet.has(entry.userId)) {
      return {
        ok: false,
        message: "Allocations may only include active group members.",
      };
    }
    if (byUser.has(entry.userId)) {
      return {
        ok: false,
        message: "Duplicate member allocation provided.",
      };
    }

    const rawUnits = entry.shareUnits;
    if (
      typeof rawUnits !== "number" ||
      !Number.isFinite(rawUnits) ||
      rawUnits < 0
    ) {
      return {
        ok: false,
        message: "Share units must be non-negative numbers.",
      };
    }
    const cleanUnits = Math.round(rawUnits * 10_000) / 10_000;
    byUser.set(entry.userId, cleanUnits);
    totalUnits += cleanUnits;
  }

  for (const activeId of activeMemberIds) {
    if (!byUser.has(activeId)) {
      return {
        ok: false,
        message: "Every active group member must have assigned share units.",
      };
    }
  }

  if (totalUnits <= 0) {
    return {
      ok: false,
      message: "Total share units must be greater than zero.",
    };
  }

  return { ok: true, normalized: byUser };
}

export function filterEligibleSplitMembers<T extends { status: MemberStatus }>(
  members: readonly T[],
): T[] {
  return members.filter((member) => member.status === "ACTIVE");
}

export function buildDefaultSplitBreakdownFromGroup(params: {
  amountCents: number;
  paidBy: string;
  defaultSplitMode: SplitMode;
  activeMembers: ReadonlyArray<{
    userId: string;
    sharePercentage: number;
    shareUnits?: number;
  }>;
}): SplitBreakdownItem[] {
  const { amountCents, paidBy, defaultSplitMode, activeMembers } = params;
  const safeAmount = Math.trunc(amountCents);
  if (activeMembers.length === 0) return [];

  if (defaultSplitMode === "EQUAL") {
    return computeEqualSplit({
      amountCents: safeAmount,
      paidBy,
      participantIds: activeMembers.map((m) => m.userId),
    });
  }

  if (defaultSplitMode === "SHARES") {
    const sharesResult = computeSharesSplit({
      amountCents: safeAmount,
      paidBy,
      participants: activeMembers.map((m) => ({
        userId: m.userId,
        shares:
          typeof m.shareUnits === "number" && Number.isFinite(m.shareUnits)
            ? m.shareUnits
            : 1,
      })),
    });
    if (sharesResult.ok) {
      return sharesResult.breakdown;
    }
  }

  const pctResult = computePercentageSplit({
    amountCents: safeAmount,
    paidBy,
    participants: activeMembers.map((m) => ({
      userId: m.userId,
      percentage: m.sharePercentage,
    })),
  });
  if (pctResult.ok) {
    return pctResult.breakdown;
  }

  return computeEqualSplit({
    amountCents: safeAmount,
    paidBy,
    participantIds: activeMembers.map((m) => m.userId),
  });
}

export function buildDefaultSplitExcludingFormerMembers(params: {
  amountCents: number;
  paidBy: string;
  defaultSplitMode: SplitMode;
  members: readonly GroupMemberSplitCandidate[];
}): SplitBreakdownItem[] {
  const activeMembers = filterEligibleSplitMembers(params.members);
  return buildDefaultSplitBreakdownFromGroup({
    amountCents: params.amountCents,
    paidBy: params.paidBy,
    defaultSplitMode: params.defaultSplitMode,
    activeMembers,
  });
}
