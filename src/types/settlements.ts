export const SETTLEMENT_STATUS = {
  PENDING_CONFIRMATION: "PENDING_CONFIRMATION",
  CONFIRMED: "CONFIRMED",
} as const;

export type SettlementStatus =
  (typeof SETTLEMENT_STATUS)[keyof typeof SETTLEMENT_STATUS];

export const PAYMENT_RAIL = {
  VENMO: "VENMO",
  ZELLE: "ZELLE",
  CASH_APP: "CASH_APP",
  CASH: "CASH",
  BANK_SETTLEMENT: "BANK_SETTLEMENT",
  AUTO_SETTLED: "AUTO_SETTLED",
  APPLE_CARD: "APPLE_CARD",
  OTHER: "OTHER",
} as const;

export type PaymentRail = (typeof PAYMENT_RAIL)[keyof typeof PAYMENT_RAIL];

export interface Settlement {
  id: string;
  group_id: string;
  payer_id: string;
  recipient_id: string;
  amount_cents: number;
  currency: string;
  payment_rail: PaymentRail;
  settlement_handle_id: string | null;
  status?: SettlementStatus;
  confirmed_by?: string | null;
  confirmed_at?: string | null;
  settled_at: string;
}

export type SettlementInsert = Omit<
  Settlement,
  | "id"
  | "settlement_handle_id"
  | "status"
  | "confirmed_by"
  | "confirmed_at"
  | "settled_at"
> &
  Partial<
    Pick<
      Settlement,
      | "id"
      | "settlement_handle_id"
      | "status"
      | "confirmed_by"
      | "confirmed_at"
      | "settled_at"
    >
  >;

export type SettlementUpdate = Partial<Settlement>;
