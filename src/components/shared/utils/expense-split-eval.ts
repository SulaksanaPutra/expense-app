import type { ExpenseResource, ExpenseSplitItemResource } from "@/dto/expenses";
import type { ShellMembershipResource } from "@/dto/shell";
import type { GroupResource } from "@/dto/groups";
import {
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
} from "@/utils/money";
import { computeSplitPreview } from "@/utils/split-preview";

export { computeTaxTipExactAllocation } from "./expense-tax-tip-calc";
export function evaluateExpenseSplit(params: {
  selectedGroup:
    | ((Pick<
        GroupResource,
        "id" | "name" | "status" | "groupType" | "baseCurrency"
      > &
        Partial<
          Pick<
            GroupResource,
            "slug" | "category" | "splitMode" | "currentUserRole"
          >
        > & {
          currentUserStatus?: ShellMembershipResource["status"] | null;
          activeSplitCount: number;
        }) & {
        members?: Array<{
          id: string;
          fullName: string;
          email?: string;
          avatarUrl?: string | null;
          sharePercentage?: number;
          shareUnits?: number;
        }>;
        allowAnyMemberAddExpense?: boolean;
        requireReceiptOver100?: boolean;
      })
    | null;
  groupMembers: ReadonlyArray<{
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  }>;
  selectedMemberIds: readonly string[];
  effectiveBaseAmountCents: number | null;
  isAdjustmentMode: boolean;
  splitMethod: ExpenseResource["splitMethod"];
  paidBy: string;
  baseCurrency: string;
  percentageInputs: Record<string, string>;
  shareInputs: Record<string, string>;
  exactInputs: Record<string, string>;
}) {
  const {
    selectedGroup,
    groupMembers,
    selectedMemberIds,
    effectiveBaseAmountCents,
    isAdjustmentMode,
    splitMethod,
    paidBy,
    baseCurrency,
    percentageInputs,
    shareInputs,
    exactInputs,
  } = params;

  if (!selectedGroup || groupMembers.length === 0) {
    return {
      ok: false,
      breakdown: [],
      assignedCents: 0,
      totalBps: 0,
      totalShares: 0,
      errorMessage: "Select a split group with active members.",
    };
  }

  if (selectedMemberIds.length === 0) {
    return {
      ok: false,
      breakdown: [],
      assignedCents: 0,
      totalBps: 0,
      totalShares: 0,
      errorMessage: "Select at least one member to split this expense.",
    };
  }

  const totalCents = effectiveBaseAmountCents ?? 0;
  const hasValidNonZeroTotal = isAdjustmentMode
    ? totalCents !== 0
    : totalCents > 0;
  const amountErrorMsg = isAdjustmentMode
    ? "Enter a non-zero adjustment amount."
    : "Enter an expense amount greater than zero.";

  if (splitMethod === "EQUAL") {
    const preview = hasValidNonZeroTotal
      ? computeSplitPreview({
          method: "EQUAL",
          amountCents: totalCents,
          paidBy,
          participants: selectedMemberIds.map((userId) => ({ userId })),
        })
      : null;
    const breakdown: ExpenseSplitItemResource[] = preview
      ? preview.lines.map((line) => ({
          userId: line.userId,
          shareCents: line.shareCents,
          percentage: line.percentage,
        }))
      : selectedMemberIds.map((id) => ({
          userId: id,
          shareCents: 0,
          percentage: 0,
        }));

    if (!hasValidNonZeroTotal) {
      return {
        ok: false,
        breakdown,
        assignedCents: 0,
        totalBps: 0,
        totalShares: 0,
        errorMessage: amountErrorMsg,
      };
    }

    return {
      ok: true,
      breakdown,
      assignedCents: preview?.allocatedCents ?? 0,
      totalBps: 10_000,
      totalShares: selectedMemberIds.length,
      errorMessage: null,
    };
  }

  if (splitMethod === "PERCENTAGE") {
    const participants: Array<{ userId: string; percentage: number }> = [];
    let totalBps = 0;
    let hasInvalidPct = false;

    for (const id of selectedMemberIds) {
      const raw = (percentageInputs[id] ?? "").trim();
      const num = raw === "" ? 0 : Number(raw);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        hasInvalidPct = true;
        participants.push({ userId: id, percentage: 0 });
      } else {
        const bps = Math.round(num * 100);
        totalBps += bps;
        participants.push({ userId: id, percentage: bps / 100 });
      }
    }

    if (!hasValidNonZeroTotal || hasInvalidPct) {
      return {
        ok: false,
        breakdown: participants.map((p) => ({
          userId: p.userId,
          shareCents: 0,
          percentage: p.percentage,
        })),
        assignedCents: 0,
        totalBps,
        totalShares: 0,
        errorMessage: !hasValidNonZeroTotal
          ? amountErrorMsg
          : "Each percentage must be between 0% and 100%.",
      };
    }

    const preview = computeSplitPreview({
      method: "PERCENTAGE",
      amountCents: totalCents,
      paidBy,
      participants,
    });
    const isValidPct = totalBps === 10_000 && preview.remainingCents === 0;
    return {
      ok: isValidPct,
      breakdown: preview.lines.map((line) => ({
        userId: line.userId,
        shareCents: line.shareCents,
        percentage: line.percentage,
      })),
      assignedCents: preview.allocatedCents,
      totalBps,
      totalShares: 0,
      errorMessage: isValidPct
        ? null
        : "Percentages must total exactly 100.00%.",
    };
  }

  if (splitMethod === "SHARES") {
    const participants: Array<{ userId: string; shares: number }> = [];
    let totalShares = 0;
    let hasInvalidShares = false;

    for (const id of selectedMemberIds) {
      const raw = (shareInputs[id] ?? "").trim();
      const num = raw === "" ? 0 : Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        hasInvalidShares = true;
        participants.push({ userId: id, shares: 0 });
      } else {
        const clean = Math.round(num * 10_000) / 10_000;
        totalShares += clean;
        participants.push({ userId: id, shares: clean });
      }
    }
    totalShares = Math.round(totalShares * 10_000) / 10_000;

    if (!hasValidNonZeroTotal || hasInvalidShares || totalShares <= 0) {
      return {
        ok: false,
        breakdown: participants.map((p) => ({
          userId: p.userId,
          shareCents: 0,
          shares: p.shares,
          percentage:
            totalShares > 0
              ? Math.round((p.shares / totalShares) * 10_000) / 100
              : 0,
        })),
        assignedCents: 0,
        totalBps: totalShares > 0 && !hasInvalidShares ? 10_000 : 0,
        totalShares,
        errorMessage: !hasValidNonZeroTotal
          ? amountErrorMsg
          : hasInvalidShares
            ? "Share weights must be non-negative numbers."
            : "At least one member must have shares greater than 0.",
      };
    }

    const preview = computeSplitPreview({
      method: "SHARES",
      amountCents: totalCents,
      paidBy,
      participants,
    });
    const sharesByUserId = new Map(
      participants.map((p) => [p.userId, p.shares]),
    );
    return {
      ok: true,
      breakdown: preview.lines.map((line) => ({
        userId: line.userId,
        shareCents: line.shareCents,
        shares: sharesByUserId.get(line.userId) ?? 0,
        percentage: line.percentage,
      })),
      assignedCents: preview.allocatedCents,
      totalBps: 10_000,
      totalShares,
      errorMessage: null,
    };
  }

  const exactParticipants: Array<{ userId: string; exactCents: number }> = [];
  let hasInvalidExact = false;
  let sumCents = 0;

  for (const id of selectedMemberIds) {
    const raw = (exactInputs[id] ?? "").trim();
    const parsed =
      raw === ""
        ? 0
        : isAdjustmentMode
          ? parseSignedCurrencyInputToMinorUnits(raw, baseCurrency)
          : parseCurrencyInputToMinorUnits(raw, baseCurrency);
    const invalidSign =
      parsed === null || (totalCents < 0 ? parsed > 0 : parsed < 0);
    if (invalidSign) {
      hasInvalidExact = true;
      exactParticipants.push({ userId: id, exactCents: 0 });
    } else {
      sumCents += parsed;
      exactParticipants.push({ userId: id, exactCents: parsed });
    }
  }

  if (!hasValidNonZeroTotal || hasInvalidExact) {
    return {
      ok: false,
      breakdown: exactParticipants.map((p) => ({
        userId: p.userId,
        shareCents: p.exactCents,
      })),
      assignedCents: sumCents,
      totalBps: 0,
      totalShares: 0,
      errorMessage: !hasValidNonZeroTotal
        ? amountErrorMsg
        : totalCents < 0
          ? "Enter valid zero or negative currency amounts."
          : "Enter valid non-negative currency amounts.",
    };
  }

  const preview = computeSplitPreview({
    method: "EXACT",
    amountCents: totalCents,
    participants: exactParticipants,
  });
  const isExactBalanced = preview.remainingCents === 0;
  return {
    ok: isExactBalanced,
    breakdown: preview.lines.map((line) => ({
      userId: line.userId,
      shareCents: line.shareCents,
      percentage: line.percentage,
    })),
    assignedCents: preview.allocatedCents,
    totalBps: isExactBalanced ? 10_000 : 0,
    totalShares: 0,
    errorMessage: isExactBalanced
      ? null
      : "Exact amounts must equal the expense total.",
  };
}
