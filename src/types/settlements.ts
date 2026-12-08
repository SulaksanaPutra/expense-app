export type SettlementStatus = "PENDING_CONFIRMATION" | "CONFIRMED";

export type PaymentRail =
  | "VENMO"
  | "ZELLE"
  | "CASH_APP"
  | "CASH"
  | "BANK_SETTLEMENT"
  | "AUTO_SETTLED"
  | "APPLE_CARD"
  | "OTHER";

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
