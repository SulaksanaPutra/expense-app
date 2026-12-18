import type { SelectOptionProps } from "@/components/ui/select";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import { getCurrencyMinorDigits } from "@/utils/money";

export const MANUAL_HANDLE_VALUE = "__manual__";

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

export const PAYMENT_RAIL_OPTIONS: SelectOptionProps[] = [
  { value: "VENMO", label: "Venmo" },
  { value: "ZELLE", label: "Zelle" },
  { value: "CASH_APP", label: "Cash App" },
  { value: "CASH", label: "Cash / In-Person" },
  { value: "BANK_SETTLEMENT", label: "Bank Transfer" },
  { value: "OTHER", label: "Other" },
];

export const MANUAL_RAIL_OPTIONS: SelectOptionProps[] = [
  { value: "CASH", label: "Cash / In-Person" },
  { value: "BANK_SETTLEMENT", label: "Bank Transfer" },
  { value: "OTHER", label: "Other" },
];

export function generateIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}-${Math.random().toString(36).slice(2, 11)}`;
}

export function formatMinorPlain(minorUnits: number, currency: string): string {
  const digits = getCurrencyMinorDigits(currency);
  return (minorUnits / 10 ** digits).toFixed(digits);
}

export function formatSettlementTag(
  tag: string | null | undefined,
  provider?: SettlementHandleResource["provider"],
): string | null {
  const trimmed = tag?.trim() ?? "";
  if (!trimmed) return null;
  if (
    provider === "ZELLE" ||
    provider === "BANK_TRANSFER" ||
    provider === "CUSTOM" ||
    provider === "WISE" ||
    provider === "PAYPAL"
  ) {
    return trimmed;
  }
  if (provider === "CASH_APP") {
    return trimmed.startsWith("$") ? trimmed : `$${trimmed.replace(/^@+/, "")}`;
  }
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

export function mapHandleProviderToPaymentRail(
  provider: SettlementHandleResource["provider"],
): NonNullable<SettlementResource["paymentRail"]> {
  if (provider === "VENMO" || provider === "ZELLE" || provider === "CASH_APP") {
    return provider;
  }
  if (provider === "BANK_TRANSFER") {
    return "BANK_SETTLEMENT";
  }
  return "OTHER";
}

export function getSortedRecipientHandles(
  debt:
    | (GroupDebtResource & {
        groupName?: string;
        recipientSettlementHandles?: SettlementHandleResource[];
      })
    | null,
): SettlementHandleResource[] {
  const handles = debt?.recipientSettlementHandles ?? [];
  if (handles.length === 0) return [];
  return [...handles].sort((a, b) =>
    a.isDefault === b.isDefault ? 0 : a.isDefault ? -1 : 1,
  );
}

export function getDefaultHandle(
  handles: readonly SettlementHandleResource[],
): SettlementHandleResource | null {
  if (handles.length === 0) return null;
  return handles.find((h) => h.isDefault) ?? handles[0] ?? null;
}

export function getSettlementDebtKey(
  d: Pick<GroupDebtResource, "groupId" | "payerId" | "recipientId">,
): string {
  return `${d.groupId}::${d.payerId}::${d.recipientId}`;
}

export function buildPaymentDeepLink(params: {
  selectedDebt:
    | (GroupDebtResource & {
        groupName?: string;
        recipientSettlementHandles?: SettlementHandleResource[];
      })
    | null;
  isAmountValid: boolean;
  parsedAmountCents: number | null;
  currency: string;
  effectivePaymentRail: NonNullable<SettlementResource["paymentRail"]>;
  effectiveRecipientTag: string | null;
}): { href: string; label: string } | null {
  const {
    selectedDebt,
    isAmountValid,
    parsedAmountCents,
    currency,
    effectivePaymentRail,
    effectiveRecipientTag,
  } = params;
  if (!selectedDebt || !isAmountValid || parsedAmountCents === null)
    return null;
  const majorAmount = formatMinorPlain(parsedAmountCents, currency);

  if (effectivePaymentRail === "VENMO") {
    const recipientHandle = effectiveRecipientTag
      ? effectiveRecipientTag.trim().replace(/^@+/, "")
      : "";
    const note = encodeURIComponent(
      `LedgerSplit settlement — ${selectedDebt.groupName ?? "Group"}`,
    );
    const recParam = recipientHandle
      ? `&recipients=${encodeURIComponent(recipientHandle)}`
      : "";
    return {
      href: `venmo://paycharge?txn=pay${recParam}&amount=${majorAmount}&note=${note}`,
      label: "Open Venmo",
    };
  }

  if (effectivePaymentRail === "CASH_APP" && effectiveRecipientTag) {
    const cleanCashtag = effectiveRecipientTag.trim().replace(/^[$@]+/, "");
    if (cleanCashtag) {
      return {
        href: `https://cash.app/$${encodeURIComponent(cleanCashtag)}/${majorAmount}`,
        label: "Open Cash App",
      };
    }
  }

  return null;
}
