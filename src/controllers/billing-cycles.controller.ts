import type {
  BillingCycleResource,
  CloseBillingCycleRequest,
  CloseBillingCycleResponse,
  ListBillingCyclesRequest,
  ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
import type { ActionResult } from "@/dto/common";
import { appendGroupAuditLog } from "@/services/audit-logs.service";
import {
  closeBillingCycle,
  listBillingCycles,
} from "@/services/billing-cycles.service";
import type { BillingCycle } from "@/types";

export function mapBillingCycleToResource(
  cycle: BillingCycle,
): BillingCycleResource {
  return {
    id: cycle.id,
    groupId: cycle.group_id,
    periodStart: cycle.period_start,
    periodEnd: cycle.period_end,
    status: cycle.status,
    closedBy: cycle.closed_by,
    closedAt: cycle.closed_at,
  };
}

export async function listBillingCyclesController(
  request: ListBillingCyclesRequest,
): Promise<ActionResult<ListBillingCyclesResponse>> {
  const result = await listBillingCycles(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: result.data.billingCycles.map(mapBillingCycleToResource),
    },
  };
}

export async function closeBillingCycleController(
  request: CloseBillingCycleRequest,
): Promise<ActionResult<CloseBillingCycleResponse>> {
  const result = await closeBillingCycle(request);
  if (!result.ok) {
    return result;
  }

  const billingCycle = mapBillingCycleToResource(result.data.billingCycle);
  try {
    await appendGroupAuditLog({
      groupId: billingCycle.groupId,
      eventType: "BILLING_CYCLE_CLOSED",
      summary: `Closed billing cycle ${billingCycle.periodStart} to ${billingCycle.periodEnd}`,
      metadata: {
        billingCycleId: billingCycle.id,
        lockedExpenseCount: result.data.lockedExpenseCount,
      },
    });
  } catch {
    // Audit logging is non-fatal for cycle close.
  }

  return {
    ok: true,
    data: {
      data: {
        billingCycle,
        lockedExpenseCount: result.data.lockedExpenseCount,
      },
    },
  };
}
