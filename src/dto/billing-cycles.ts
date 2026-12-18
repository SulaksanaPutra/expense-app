import { createTransformer } from "@/lib/transform";
import type { BillingCycle, BillingCycleStatus } from "@/types";
import type { ApiResponse } from "./common";

export interface CloseBillingCycleRequest {
  groupId: string;
  cycleSlug?: string;
  billingCycleAnchorDay?: number;
}

interface CloseBillingCycleOutput {
  billingCycle: BillingCycle;
  lockedExpenseCount: number;
}

export interface BillingCycleResource {
  id: string;
  groupId: string;
  periodStart: string;
  periodEnd: string;
  status: BillingCycleStatus;
  closedBy?: string | null;
  closedAt?: string | null;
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
