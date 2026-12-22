export function validateAndNormalizeMemberShares(
  memberShares: ReadonlyArray<{
    userId: string;
    sharePercentage?: number;
    shareUnits?: number;
  }>,
  splitMode: string,
  activeMemberIds: ReadonlySet<string>,
):
  | {
      ok: true;
      shares: Array<{
        userId: string;
        sharePercentage: number;
        shareUnits?: number;
      }>;
    }
  | {
      ok: false;
      errorKey:
        | "DUPLICATE_MEMBER_SHARE"
        | "INACTIVE_MEMBER_SHARE"
        | "INVALID_SHARE_UNITS"
        | "INVALID_SHARE_PERCENTAGE"
        | "INVALID_SHARE_PRECISION"
        | "SHARE_TOTAL_MISMATCH";
    } {
  const seen = new Set<string>();
  for (const item of memberShares) {
    if (seen.has(item.userId)) {
      return { ok: false, errorKey: "DUPLICATE_MEMBER_SHARE" };
    }
    seen.add(item.userId);
    if (!activeMemberIds.has(item.userId)) {
      return { ok: false, errorKey: "INACTIVE_MEMBER_SHARE" };
    }
  }

  if (splitMode === "SHARES") {
    let totalUnits = 0;
    for (const item of memberShares) {
      if (
        typeof item.shareUnits !== "number" ||
        !Number.isInteger(item.shareUnits) ||
        item.shareUnits < 1
      ) {
        return { ok: false, errorKey: "INVALID_SHARE_UNITS" };
      }
      totalUnits += item.shareUnits;
    }
    let assignedBps = 0;
    const shares = memberShares.map((item, idx) => {
      const units = item.shareUnits as number;
      let sharePercentage: number;
      if (idx === memberShares.length - 1) {
        sharePercentage = Number(((10_000 - assignedBps) / 100).toFixed(2));
      } else {
        const bps = Math.round((units / totalUnits) * 10_000);
        assignedBps += bps;
        sharePercentage = Number((bps / 100).toFixed(2));
      }
      return {
        userId: item.userId,
        sharePercentage,
        shareUnits: units,
      };
    });
    return { ok: true, shares };
  }

  let totalBps = 0;
  const shares: Array<{
    userId: string;
    sharePercentage: number;
    shareUnits?: number;
  }> = [];

  for (const item of memberShares) {
    if (
      typeof item.sharePercentage !== "number" ||
      !Number.isFinite(item.sharePercentage) ||
      item.sharePercentage < 0 ||
      item.sharePercentage > 100
    ) {
      return { ok: false, errorKey: "INVALID_SHARE_PERCENTAGE" };
    }
    const scaled = item.sharePercentage * 100;
    const bps = Math.round(scaled);
    if (Math.abs(scaled - bps) > 1e-6) {
      return { ok: false, errorKey: "INVALID_SHARE_PRECISION" };
    }
    totalBps += bps;
    shares.push({
      userId: item.userId,
      sharePercentage: Number((bps / 100).toFixed(2)),
      ...(item.shareUnits !== undefined ? { shareUnits: item.shareUnits } : {}),
    });
  }

  if (totalBps !== 10_000) {
    return { ok: false, errorKey: "SHARE_TOTAL_MISMATCH" };
  }

  return { ok: true, shares };
}
