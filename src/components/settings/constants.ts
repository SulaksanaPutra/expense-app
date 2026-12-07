import type { SettlementHandleResource } from "@/dto/settings";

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
