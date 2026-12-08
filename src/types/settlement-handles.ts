export const SETTLEMENT_HANDLE_PROVIDER = {
  VENMO: "VENMO",
  ZELLE: "ZELLE",
  CASH_APP: "CASH_APP",
  PAYPAL: "PAYPAL",
  WISE: "WISE",
  REVOLUT: "REVOLUT",
  BANK_TRANSFER: "BANK_TRANSFER",
  CUSTOM: "CUSTOM",
} as const;

export type SettlementHandleProvider =
  (typeof SETTLEMENT_HANDLE_PROVIDER)[keyof typeof SETTLEMENT_HANDLE_PROVIDER];

export interface SettlementHandle {
  id: string;
  user_id: string;
  provider: SettlementHandleProvider;
  handle: string;
  display_note: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export type SettlementHandleInsert = Pick<
  SettlementHandle,
  "user_id" | "provider" | "handle"
> &
  Partial<Omit<SettlementHandle, "user_id" | "provider" | "handle">>;

export type SettlementHandleUpdate = Partial<SettlementHandle>;
