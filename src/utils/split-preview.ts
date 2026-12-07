/**
 * Lightweight, non-authoritative client-safe split preview helpers for live UI
 * typing feedback across EQUAL, PERCENTAGE, SHARES, and EXACT modes.
 *
 * IMPORTANT: Visual preview only. Zero database, auth, Supabase, or
 * authoritative validation/persistence logic. The server-side split engine
 * (`src/services/expenses/split-engine.ts`) remains the sole source of truth on save.
 */

export type SplitPreviewMethod = "EQUAL" | "PERCENTAGE" | "SHARES" | "EXACT";

export interface SplitPreviewParticipantInput {
  userId: string;
  percentage?: number;
  shares?: number;
  exactCents?: number;
}

export interface SplitPreviewLine {
  userId: string;
  shareCents: number;
  percentage: number;
}

export interface SplitPreviewResult {
  method: SplitPreviewMethod;
  totalCents: number;
  allocatedCents: number;
  remainingCents: number;
  totalPercentage: number;
  totalShares: number;
  isBalanced: boolean;
  lines: SplitPreviewLine[];
}

function toSafeMinorUnits(amountCents: number): number {
  if (!Number.isFinite(amountCents)) return 0;
  return Math.trunc(amountCents);
}

function buildPayerFirstOrder(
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

function dedupeIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const id of ids) {
    if (typeof id === "string" && id.length > 0 && !seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  return unique;
}

function dedupeParticipants<T extends { userId: string }>(
  participants: readonly T[],
): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const item of participants) {
    if (
      item &&
      typeof item.userId === "string" &&
      item.userId.length > 0 &&
      !seen.has(item.userId)
    ) {
      seen.add(item.userId);
      unique.push(item);
    }
  }
  return unique;
}

function emptyPreview(
  method: SplitPreviewMethod,
  totalCents: number,
): SplitPreviewResult {
  return {
    method,
    totalCents,
    allocatedCents: 0,
    remainingCents: totalCents,
    totalPercentage: 0,
    totalShares: 0,
    isBalanced: false,
    lines: [],
  };
}

export function previewEqualSplit(
  amountCents: number,
  participantIds: readonly string[],
  paidBy?: string,
): SplitPreviewResult {
  const safeTotal = toSafeMinorUnits(amountCents);
  const uniqueIds = dedupeIds(participantIds);
  const count = uniqueIds.length;
  if (count === 0) {
    return emptyPreview("EQUAL", safeTotal);
  }

  const baseShare = Number(BigInt(safeTotal) / BigInt(count));
  const shares = new Array<number>(count).fill(baseShare);
  let remainder = safeTotal - baseShare * count;

  const payerIndex = paidBy ? uniqueIds.indexOf(paidBy) : -1;
  const order = buildPayerFirstOrder(
    uniqueIds.map((_, idx) => idx),
    payerIndex,
  );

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

  const lines: SplitPreviewLine[] = uniqueIds.map((userId, idx) => ({
    userId,
    shareCents: shares[idx],
    percentage: bpsShares[idx] / 100,
  }));

  return {
    method: "EQUAL",
    totalCents: safeTotal,
    allocatedCents: safeTotal,
    remainingCents: 0,
    totalPercentage: 100,
    totalShares: count,
    isBalanced: safeTotal > 0,
    lines,
  };
}

export function previewPercentageSplit(
  amountCents: number,
  participants: readonly { userId: string; percentage: number }[],
  paidBy?: string,
): SplitPreviewResult {
  const safeTotal = toSafeMinorUnits(amountCents);
  const clean = dedupeParticipants(participants);
  if (clean.length === 0) {
    return emptyPreview("PERCENTAGE", safeTotal);
  }

  const bpsList = clean.map((p) => {
    const pct =
      typeof p.percentage === "number" && Number.isFinite(p.percentage) && p.percentage >= 0
        ? p.percentage
        : 0;
    return Math.round(pct * 100);
  });

  const totalBps = bpsList.reduce((acc, bps) => acc + bps, 0);
  const totalPercentage = Number((totalBps / 100).toFixed(2));

  const bigAmount = BigInt(safeTotal);
  const shares = bpsList.map((bps) =>
    Number((bigAmount * BigInt(bps)) / BigInt(10_000)),
  );

  // Distribute residual cents only when percentages sum to 100% (10,000 bps)
  if (totalBps === 10_000 && safeTotal !== 0) {
    const allocatedRaw = shares.reduce((acc, s) => acc + s, 0);
    let remainder = safeTotal - allocatedRaw;
    const eligible = bpsList
      .map((bps, idx) => (bps > 0 ? idx : -1))
      .filter((idx) => idx >= 0);
    const payerIndex = paidBy
      ? clean.findIndex((p) => p.userId === paidBy)
      : -1;
    const order = buildPayerFirstOrder(eligible, payerIndex);

    let cursor = 0;
    while (remainder !== 0 && order.length > 0) {
      const step = remainder > 0 ? 1 : -1;
      const targetIdx = order[cursor % order.length];
      shares[targetIdx] += step;
      remainder -= step;
      cursor += 1;
    }
  }

  const allocatedCents = shares.reduce((acc, s) => acc + s, 0);
  const remainingCents = safeTotal - allocatedCents;

  const lines: SplitPreviewLine[] = clean.map((p, idx) => ({
    userId: p.userId,
    shareCents: shares[idx],
    percentage: bpsList[idx] / 100,
  }));

  return {
    method: "PERCENTAGE",
    totalCents: safeTotal,
    allocatedCents,
    remainingCents,
    totalPercentage,
    totalShares: 0,
    isBalanced: safeTotal > 0 && totalBps === 10_000 && remainingCents === 0,
    lines,
  };
}

export function previewSharesSplit(
  amountCents: number,
  participants: readonly { userId: string; shares: number }[],
  paidBy?: string,
): SplitPreviewResult {
  const safeTotal = toSafeMinorUnits(amountCents);
  const clean = dedupeParticipants(participants);
  if (clean.length === 0) {
    return emptyPreview("SHARES", safeTotal);
  }

  const weights = clean.map((p) =>
    typeof p.shares === "number" && Number.isFinite(p.shares) && p.shares > 0
      ? p.shares
      : 0,
  );
  const totalShares = weights.reduce((acc, w) => acc + w, 0);

  if (totalShares <= 0) {
    return {
      method: "SHARES",
      totalCents: safeTotal,
      allocatedCents: 0,
      remainingCents: safeTotal,
      totalPercentage: 0,
      totalShares: 0,
      isBalanced: false,
      lines: clean.map((p) => ({
        userId: p.userId,
        shareCents: 0,
        percentage: 0,
      })),
    };
  }

  // Scale weights to integer units (up to 4 decimal places) for deterministic floor math
  const scaledWeights = weights.map((w) => Math.round(w * 10_000));
  const totalScaled = scaledWeights.reduce((acc, w) => acc + w, 0);
  if (totalScaled <= 0) {
    return {
      method: "SHARES",
      totalCents: safeTotal,
      allocatedCents: 0,
      remainingCents: safeTotal,
      totalPercentage: 0,
      totalShares: 0,
      isBalanced: false,
      lines: clean.map((p) => ({
        userId: p.userId,
        shareCents: 0,
        percentage: 0,
      })),
    };
  }

  const bigAmount = BigInt(safeTotal);
  const bigTotalScaled = BigInt(totalScaled);
  const shares = scaledWeights.map((w) =>
    Number((bigAmount * BigInt(w)) / bigTotalScaled),
  );

  const allocatedRaw = shares.reduce((acc, s) => acc + s, 0);
  let remainder = safeTotal - allocatedRaw;

  const eligible = scaledWeights
    .map((w, idx) => (w > 0 ? idx : -1))
    .filter((idx) => idx >= 0);
  const payerIndex = paidBy
    ? clean.findIndex((p) => p.userId === paidBy)
    : -1;
  const order = buildPayerFirstOrder(eligible, payerIndex);

  let cursor = 0;
  while (remainder !== 0 && order.length > 0) {
    const step = remainder > 0 ? 1 : -1;
    const targetIdx = order[cursor % order.length];
    shares[targetIdx] += step;
    remainder -= step;
    cursor += 1;
  }

  const allocatedCents = shares.reduce((acc, s) => acc + s, 0);
  const lines: SplitPreviewLine[] = clean.map((p, idx) => ({
    userId: p.userId,
    shareCents: shares[idx],
    percentage: Number(((scaledWeights[idx] / totalScaled) * 100).toFixed(2)),
  }));

  return {
    method: "SHARES",
    totalCents: safeTotal,
    allocatedCents,
    remainingCents: safeTotal - allocatedCents,
    totalPercentage: 100,
    totalShares: Number(totalShares.toFixed(4)),
    isBalanced: safeTotal > 0 && allocatedCents === safeTotal,
    lines,
  };
}

export function previewExactSplit(
  amountCents: number,
  participants: readonly { userId: string; exactCents: number }[],
): SplitPreviewResult {
  const safeTotal = toSafeMinorUnits(amountCents);
  const clean = dedupeParticipants(participants);
  if (clean.length === 0) {
    return emptyPreview("EXACT", safeTotal);
  }

  const shares = clean.map((p) =>
    typeof p.exactCents === "number" && Number.isFinite(p.exactCents)
      ? Math.trunc(p.exactCents)
      : 0,
  );
  const allocatedCents = shares.reduce((acc, s) => acc + s, 0);
  const remainingCents = safeTotal - allocatedCents;

  const lines: SplitPreviewLine[] = clean.map((p, idx) => ({
    userId: p.userId,
    shareCents: shares[idx],
    percentage:
      safeTotal !== 0
        ? Number(((shares[idx] / safeTotal) * 100).toFixed(2))
        : 0,
  }));

  const totalPercentage = Number(
    lines.reduce((acc, l) => acc + l.percentage, 0).toFixed(2),
  );

  return {
    method: "EXACT",
    totalCents: safeTotal,
    allocatedCents,
    remainingCents,
    totalPercentage,
    totalShares: 0,
    isBalanced: safeTotal > 0 && remainingCents === 0,
    lines,
  };
}

export function computeSplitPreview(params: {
  method: SplitPreviewMethod;
  amountCents: number;
  paidBy?: string;
  participants: readonly SplitPreviewParticipantInput[];
}): SplitPreviewResult {
  switch (params.method) {
    case "EQUAL":
      return previewEqualSplit(
        params.amountCents,
        params.participants.map((p) => p.userId),
        params.paidBy,
      );
    case "PERCENTAGE":
      return previewPercentageSplit(
        params.amountCents,
        params.participants.map((p) => ({
          userId: p.userId,
          percentage: p.percentage ?? 0,
        })),
        params.paidBy,
      );
    case "SHARES":
      return previewSharesSplit(
        params.amountCents,
        params.participants.map((p) => ({
          userId: p.userId,
          shares: p.shares ?? 0,
        })),
        params.paidBy,
      );
    case "EXACT":
      return previewExactSplit(
        params.amountCents,
        params.participants.map((p) => ({
          userId: p.userId,
          exactCents: p.exactCents ?? 0,
        })),
      );
  }
}
