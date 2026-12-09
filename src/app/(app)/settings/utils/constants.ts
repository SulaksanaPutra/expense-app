import type { SelectOption } from "@/components/ui/Select";
import type { SettlementHandleResource } from "@/dto/settlement-handles";

type SettlementHandleProvider = SettlementHandleResource["provider"];

export const PROVIDER_LABELS: Record<SettlementHandleProvider, string> = {
  VENMO: "Venmo",
  ZELLE: "Zelle",
  CASH_APP: "Cash App",
  PAYPAL: "PayPal",
  WISE: "Wise",
  REVOLUT: "Revolut",
  BANK_TRANSFER: "Bank Transfer",
  CUSTOM: "Custom",
};

export const PROVIDER_OPTIONS: SelectOption[] = [
  { value: "VENMO", label: "Venmo" },
  { value: "ZELLE", label: "Zelle" },
  { value: "CASH_APP", label: "Cash App" },
  { value: "PAYPAL", label: "PayPal" },
  { value: "WISE", label: "Wise" },
  { value: "REVOLUT", label: "Revolut" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
  { value: "CUSTOM", label: "Custom (QRIS / Local / Other)" },
];

export const HANDLE_PLACEHOLDERS: Record<SettlementHandleProvider, string> = {
  VENMO: "@jordan-davis",
  ZELLE: "+1 (415) 890-3412",
  CASH_APP: "$jordandavis",
  PAYPAL: "paypal.me/jordandavis or email",
  WISE: "wise.com/pay/me/jordandavis",
  REVOLUT: "@jordandavis",
  BANK_TRANSFER: "BCA 1234567890 or IBAN / BSB",
  CUSTOM: "e.g., GoPay +62 812... or QRIS ID",
};

export const NOTE_PLACEHOLDERS: Record<SettlementHandleProvider, string> = {
  VENMO: "e.g., Personal Venmo",
  ZELLE: "e.g., Chase Zelle",
  CASH_APP: "e.g., Main Cash App",
  PAYPAL: "e.g., USD / EUR PayPal",
  WISE: "e.g., Multi-currency Wise",
  REVOLUT: "e.g., Revolut EUR",
  BANK_TRANSFER: "e.g., BCA · Jordan Doe",
  CUSTOM: "e.g., QRIS / GoPay / PromptPay",
};

export const SPLIT_METHOD_OPTIONS: SelectOption[] = [
  { value: "EQUAL", label: "Equal Split" },
  { value: "PERCENTAGE", label: "Percentage Split" },
  { value: "EXACT", label: "Exact Amounts" },
  { value: "SHARES", label: "Share Units" },
];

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
