import { createTransformer } from "@/lib/transform";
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

export const BillingCycleResource = createTransformer<
  BillingCycle,
  BillingCycleResource
>("BillingCycleResource", {
  id: "id",
  groupId: "group_id",
  periodStart: "period_start",
  periodEnd: "period_end",
  status: "status",
  closedBy: "closed_by",
  closedAt: "closed_at",
});

export interface CloseBillingCycleResource {
  billingCycle: BillingCycleResource;
  lockedExpenseCount: number;
}

export const CloseBillingCycleResource = createTransformer<
  CloseBillingCycleOutput,
  CloseBillingCycleResource
>("CloseBillingCycleResource", {
  billingCycle: (source) => BillingCycleResource.from(source.billingCycle),
  lockedExpenseCount: "lockedExpenseCount",
});

export type ListBillingCyclesResponse = ApiResponse<BillingCycleResource[]>;

export type CloseBillingCycleResponse = ApiResponse<CloseBillingCycleResource>;
