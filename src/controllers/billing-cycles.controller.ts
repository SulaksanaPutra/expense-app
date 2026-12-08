import { z } from "zod";
import {
  BillingCycleResource,
  CloseBillingCycleResource,
  type CloseBillingCycleResponse,
  type ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
import { parseInput } from "@/lib/validation";
import { appendGroupAuditLog } from "@/services/audit-logs.service";
import {
  closeBillingCycle,
  listBillingCycles,
} from "@/services/billing-cycles.service";

export async function listBillingCyclesController(
  rawInput: unknown,
): Promise<ListBillingCyclesResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
    }),
    rawInput,
  );
  const output = await listBillingCycles(request);

  return {
    data: BillingCycleResource.fromMany(output.billingCycles),
  };
}

export async function closeBillingCycleController(
  rawInput: unknown,
): Promise<CloseBillingCycleResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      cycleSlug: z.string().optional(),
    }),
    rawInput,
  );
  const output = await closeBillingCycle(request);
  const resource = CloseBillingCycleResource.from(output);

  try {
    await appendGroupAuditLog({
      groupId: resource.billingCycle.groupId,
      eventType: "BILLING_CYCLE_CLOSED",
      summary: `Closed billing cycle ${resource.billingCycle.periodStart} to ${resource.billingCycle.periodEnd}`,
      metadata: {
        billingCycleId: resource.billingCycle.id,
        lockedExpenseCount: resource.lockedExpenseCount,
      },
    });
  } catch {
    // Audit logging is non-fatal for cycle close.
  }

  return {
    data: resource,
  };
}
