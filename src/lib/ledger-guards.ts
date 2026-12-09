import type {
  ExpenseSplitItemRequest,
  ResolveLedgerSplitOutput,
  ResolveLedgerSplitRequest,
} from "@/dto/expenses";
import { RecordNotFoundError } from "@/lib/errors";
import {
  MEMBER_STATUS,
  SPLIT_METHOD,
  type ExpenseSplitMethod,
  type SplitBreakdownItem,
} from "@/types";

export type {
  ResolveLedgerSplitOutput,
  ResolveLedgerSplitRequest,
} from "@/dto/expenses";

export async function requireGroup<T>(
  loadGroup: () => Promise<T>,
): Promise<T> {
  try {
    return await loadGroup();
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      throw new RecordNotFoundError({ code: "GROUP_NOT_FOUND" });
    }
    throw err;
  }
}

export function toSplitBreakdownItems(
  items: readonly ExpenseSplitItemRequest[],
): SplitBreakdownItem[] {
  return items.map((item) => ({
    user_id: item.userId,
    share_cents: Math.trunc(item.shareCents),
    ...(item.percentage !== undefined ? { percentage: item.percentage } : {}),
    ...(item.shares !== undefined ? { shares: item.shares } : {}),
  }));
}

export function resolveLedgerSplit(
  params: ResolveLedgerSplitRequest,
  handlers: {
    computeEqualSplit: (params: {
      amountCents: number;
      paidBy: string;
      participantIds: readonly string[];
    }) => SplitBreakdownItem[];
    resolveSplitBreakdown: (params: {
      amountCents: number;
      splitMethod: ExpenseSplitMethod;
      splitBreakdown: readonly SplitBreakdownItem[];
      activeMemberIds: readonly string[];
      allowNegative?: boolean;
      paidBy?: string;
    }) => SplitBreakdownItem[];
  },
): ResolveLedgerSplitOutput {
  const activeMemberIds = params.members
    .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
    .map((m) => m.user_id);
  const paidBy = params.paidBy ?? params.actorId;
  const splitMethod = params.splitMethod ?? SPLIT_METHOD.EQUAL;
  const rawBreakdown =
    params.splitBreakdown && params.splitBreakdown.length > 0
      ? toSplitBreakdownItems(params.splitBreakdown)
      : handlers.computeEqualSplit({
          amountCents: params.amountCents,
          paidBy,
          participantIds: activeMemberIds,
        });
  const breakdown = handlers.resolveSplitBreakdown({
    amountCents: params.amountCents,
    splitMethod,
    splitBreakdown: rawBreakdown,
    activeMemberIds,
    ...(params.allowNegative !== undefined
      ? { allowNegative: params.allowNegative }
      : {}),
    paidBy,
  });

  return {
    paidBy,
    splitMethod,
    breakdown,
  };
}
