import type { SplitMode } from "@/types";
import type { CurrencyCode, IsoDateString, Uuid } from "./common";

export interface CloseBillingCycleAtomicRequest {
  groupId: Uuid;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  autoSettlements?: Array<{
    payerId: Uuid;
    recipientId: Uuid;
    amountCents: number;
    currency: CurrencyCode;
  }>;
}

export interface CloseBillingCycleAtomicOutput {
  billingCycleId: Uuid;
  autoSettlementsCreated: number;
  lockedExpenseCount: number;
}

export interface CreateGroupAtomicRequest {
  name: string;
  slug: string;
  groupType: string;
  category: string;
  baseCurrency: CurrencyCode;
  splitMode: SplitMode;
  billingCycleAnchorDay: number;
}

export interface CreateGroupAtomicOutput {
  groupId: Uuid;
  slug: string;
}

export interface SetDefaultSettlementHandleAtomicRequest {
  handleId: Uuid;
}

export interface SetDefaultSettlementHandleAtomicOutput {
  handleId: Uuid;
}
