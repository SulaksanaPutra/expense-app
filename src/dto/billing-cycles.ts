import type { BillingCycle, BillingCycleStatus } from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";

export interface ListBillingCyclesRequest {
  groupId: Uuid;
}

export interface CloseBillingCycleRequest {
  groupId: Uuid;
  cycleSlug?: string;
}

export interface ListBillingCyclesOutput {
  billingCycles: BillingCycle[];
}

export interface CloseBillingCycleOutput {
  billingCycle: BillingCycle;
  lockedExpenseCount: number;
}

export interface BillingCycleResource {
  id: Uuid;
  groupId: Uuid;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  status: BillingCycleStatus;
  closedBy?: Uuid | null;
  closedAt?: IsoDateString | null;
}

export interface CloseBillingCycleResource {
  billingCycle: BillingCycleResource;
  lockedExpenseCount: number;
}

export type ListBillingCyclesResponse = ApiResponse<BillingCycleResource[]>;

export type CloseBillingCycleResponse = ApiResponse<CloseBillingCycleResource>;
