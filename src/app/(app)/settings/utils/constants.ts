import type { SelectOptionProps } from "@/components/ui/select";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupResource } from "@/dto/groups";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import {
  COMMON_DEFAULT,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  type MemberStatus,
} from "@/types";

export const PROVIDER_LABELS: Record<
  SettlementHandleResource["provider"],
  string
> = {
  VENMO: "Venmo",
  ZELLE: "Zelle",
  CASH_APP: "Cash App",
  PAYPAL: "PayPal",
  WISE: "Wise",
  REVOLUT: "Revolut",
  BANK_TRANSFER: "Bank Transfer",
  CUSTOM: "Custom",
};

export const PROVIDER_OPTIONS: SelectOptionProps[] = [
  { value: "VENMO", label: "Venmo" },
  { value: "ZELLE", label: "Zelle" },
  { value: "CASH_APP", label: "Cash App" },
  { value: "PAYPAL", label: "PayPal" },
  { value: "WISE", label: "Wise" },
  { value: "REVOLUT", label: "Revolut" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
  { value: "CUSTOM", label: "Custom (QRIS / Local / Other)" },
];

export const HANDLE_PLACEHOLDERS: Record<
  SettlementHandleResource["provider"],
  string
> = {
  VENMO: "@jordan-davis",
  ZELLE: "+1 (415) 890-3412",
  CASH_APP: "$jordandavis",
  PAYPAL: "paypal.me/jordandavis or email",
  WISE: "wise.com/pay/me/jordandavis",
  REVOLUT: "@jordandavis",
  BANK_TRANSFER: "BCA 1234567890 or IBAN / BSB",
  CUSTOM: "e.g., GoPay +62 812... or QRIS ID",
};

export const NOTE_PLACEHOLDERS: Record<
  SettlementHandleResource["provider"],
  string
> = {
  VENMO: "e.g., Personal Venmo",
  ZELLE: "e.g., Chase Zelle",
  CASH_APP: "e.g., Main Cash App",
  PAYPAL: "e.g., USD / EUR PayPal",
  WISE: "e.g., Multi-currency Wise",
  REVOLUT: "e.g., Revolut EUR",
  BANK_TRANSFER: "e.g., BCA · Jordan Doe",
  CUSTOM: "e.g., QRIS / GoPay / PromptPay",
};

export const SPLIT_METHOD_OPTIONS: SelectOptionProps[] = [
  { value: "EQUAL", label: "Equal Split" },
  { value: "PERCENTAGE", label: "Percentage Split" },
  { value: "EXACT", label: "Exact Amounts" },
  { value: "SHARES", label: "Share Units" },
];

export function computeAccountBalances(
  groupBalances: GroupBalanceResource[],
  groups: GroupResource[],
) {
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const balanceByGroup = groupBalances.reduce((acc, row) => {
    const current = acc.get(row.groupId) ?? 0;
    acc.set(row.groupId, current + Math.trunc(Number(row.balanceCents)));
    return acc;
  }, new Map<string, number>());

  const groupIds = Array.from(
    new Set([
      ...groups.map((group) => group.id),
      ...groupBalances.map((row) => row.groupId),
    ]),
  );

  const balances = groupIds.map((groupId) => {
    const group = groupsById.get(groupId);
    const matchingBalance = groupBalances.find(
      (row) => row.groupId === groupId,
    );
    return {
      groupId,
      groupName: group?.name ?? COMMON_DEFAULT.GROUP_NAME,
      groupStatus: group?.status ?? GROUP_STATUS.ACTIVE,
      baseCurrency:
        group?.baseCurrency ??
        matchingBalance?.currency ??
        COMMON_DEFAULT.CURRENCY,
      memberStatus: MEMBER_STATUS.ACTIVE as MemberStatus,
      role: group?.currentUserRole ?? MEMBER_ROLE.MEMBER,
      balanceCents: balanceByGroup.get(groupId) ?? 0,
    };
  });

  const unsettledGroups = balances.filter(
    (balance) => balance.balanceCents !== 0,
  );

  return {
    canDelete: unsettledGroups.length === 0,
    balances,
    unsettledGroups,
  };
}

export async function parseJsonResponse<T extends { error?: string }>(
  response: Response,
): Promise<T> {
  const rawText = await response.text();
  if (!rawText.trim()) {
    return {} as T;
  }
  try {
    return JSON.parse(rawText) as T;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Invalid JSON response from server.";
    return { error: message } as T;
  }
}
