import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupSettingResource } from "@/dto/group-settings";
import type { GroupResource } from "@/dto/groups";

export function composeSplitGroupViewModel({
  group,
  members,
  balances,
  debts,
  cycleSummaries,
  settings,
  currentUserId,
}: {
  group: GroupResource;
  members: GroupMemberResource[];
  balances: GroupBalanceResource[];
  debts: GroupDebtResource[];
  cycleSummaries: GroupCycleSummaryResource[];
  settings: GroupSettingResource | null;
  currentUserId?: string | null;
}) {
  const balanceByUser = new Map(
    balances.map((b) => [b.userId, b.balanceCents]),
  );
  const primarySummary = cycleSummaries[0] ?? null;
  const memberTotalsByUser = new Map(
    (primarySummary?.memberTotals ?? []).map((mt) => [mt.userId, mt]),
  );

  const cycleTurnoverCents = primarySummary?.totalExpensesCents ?? 0;
  const totalSettledCents = primarySummary?.totalSettledCents ?? 0;

  const hydratedMembers = members.map((member) => {
    const totals = memberTotalsByUser.get(member.userId);
    const shareCents =
      totals?.shareCents ??
      Math.round((cycleTurnoverCents * member.sharePercentage) / 100);
    return {
      ...member,
      balanceCents: balanceByUser.get(member.userId) ?? 0,
      paidThisPeriodCents: totals?.paidCents ?? 0,
      shareThisPeriodCents: shareCents,
    };
  });

  const selfMember = hydratedMembers.find(
    (m) =>
      m.isCurrentUser || (currentUserId ? m.userId === currentUserId : false),
  );
  const userNetLedgerCents =
    selfMember?.balanceCents ??
    (currentUserId ? (balanceByUser.get(currentUserId) ?? 0) : 0);

  const isFullySettled =
    debts.length === 0 && hydratedMembers.every((m) => m.balanceCents === 0);

  return {
    ...group,
    autoSettleOnReset: settings?.autoSettleOnReset ?? true,
    allowAnyMemberAddExpense: settings?.allowAnyMemberAddExpense ?? true,
    requireReceiptOver100: settings?.requireReceiptOver100 ?? false,
    sendCycleCloseReminders: settings?.sendCycleCloseReminders ?? true,
    members: hydratedMembers,
    debts,
    cycleTurnoverCents,
    totalSettledCents,
    userNetLedgerCents,
    isFullySettled,
  };
}
