import { z } from "zod";
import type {
  BillingCycleResource,
  CloseBillingCycleRequest,
  CloseBillingCycleResponse,
  ListBillingCyclesRequest,
  ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
import { ValidationError } from "@/lib/errors";
import { appendGroupAuditLog } from "@/services/audit-logs.service";
import {
  closeBillingCycle,
  listBillingCycles,
} from "@/services/billing-cycles.service";
import type { BillingCycle } from "@/types";

const listBillingCyclesInputSchema: z.ZodType<ListBillingCyclesRequest> =
  z.object({
    groupId: z.string().min(1),
  });

const closeBillingCycleInputSchema: z.ZodType<CloseBillingCycleRequest> =
  z.object({
    groupId: z.string().min(1),
    cycleSlug: z.string().optional(),
  });

function parseOrThrow<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(
      firstIssue?.message || "Validation failed",
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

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
  rawInput: unknown,
): Promise<ListBillingCyclesResponse> {
  const request = parseOrThrow(listBillingCyclesInputSchema, rawInput);
  const output = await listBillingCycles(request);

  return {
    data: output.billingCycles.map(mapBillingCycleToResource),
  };
}

export async function closeBillingCycleController(
  rawInput: unknown,
): Promise<CloseBillingCycleResponse> {
  const request = parseOrThrow(closeBillingCycleInputSchema, rawInput);
  const output = await closeBillingCycle(request);

  const billingCycle = mapBillingCycleToResource(output.billingCycle);
  try {
    await appendGroupAuditLog({
      groupId: billingCycle.groupId,
      eventType: "BILLING_CYCLE_CLOSED",
      summary: `Closed billing cycle ${billingCycle.periodStart} to ${billingCycle.periodEnd}`,
      metadata: {
        billingCycleId: billingCycle.id,
        lockedExpenseCount: output.lockedExpenseCount,
      },
    });
  } catch {
    // Audit logging is non-fatal for cycle close.
  }

  return {
    data: {
      billingCycle,
      lockedExpenseCount: output.lockedExpenseCount,
    },
  };
}
