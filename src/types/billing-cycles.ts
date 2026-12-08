export const BILLING_CYCLE_STATUS = {
  OPEN: "OPEN",
  CLOSED: "CLOSED",
} as const;

export type BillingCycleStatus =
  (typeof BILLING_CYCLE_STATUS)[keyof typeof BILLING_CYCLE_STATUS];

export interface BillingCycle {
  id: string;
  group_id: string;
  period_start: string;
  period_end: string;
  status: BillingCycleStatus;
  closed_by: string | null;
  closed_at: string | null;
  created_at: string;
}

export type BillingCycleInsert = Omit<
  BillingCycle,
  "id" | "status" | "closed_by" | "closed_at" | "created_at"
> &
  Partial<
    Pick<
      BillingCycle,
      "id" | "status" | "closed_by" | "closed_at" | "created_at"
    >
  >;

export type BillingCycleUpdate = Partial<BillingCycle>;
