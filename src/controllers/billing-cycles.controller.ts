import { z } from "zod";
import {
  BillingCycleResource,
  CloseBillingCycleResource,
  type CloseBillingCycleResponse,
  type ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { billingCyclesService } from "@/services/billing-cycles.service";
import { listGroups } from "@/services/groups.service";
import { transactionsService } from "@/services/transactions.service";
import { parseCycleParam } from "@/utils/cycles";

function computeCycleDateRange(
  cycleSlug: string,
  anchorDay = 1,
): { periodStart: string; periodEnd: string } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);

  const startMs = Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0);
  const endInclusiveMs = Date.UTC(
    year,
    monthIdx + 1,
    clampedAnchor - 1,
    0,
    0,
    0,
    0,
  );

  return {
    periodStart: new Date(startMs).toISOString().slice(0, 10),
    periodEnd: new Date(endInclusiveMs).toISOString().slice(0, 10),
  };
}

async function list(rawInput: unknown): Promise<ListBillingCyclesResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
    }),
    rawInput,
  );

  try {
    const billingCycles = await billingCyclesService.listByGroup(
      request.groupId,
    );
    return {
      data: BillingCycleResource.fromMany(billingCycles),
    };
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
      };
    }
    throw err;
  }
}

async function close(rawInput: unknown): Promise<CloseBillingCycleResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      cycleSlug: z.string().optional(),
    }),
    rawInput,
  );

  const groupsRes = await listGroups({ includeArchived: true });
  const group = groupsRes.groups.find((g) => g.id === request.groupId);
  if (!group) {
    throw new RecordNotFoundError({ code: "GROUP_NOT_FOUND" });
  }

  const cycleSlug = parseCycleParam(request.cycleSlug);
  const { periodStart, periodEnd } = computeCycleDateRange(
    cycleSlug,
    group.billing_cycle_anchor_day ?? 1,
  );

  const atomicResult = await transactionsService.closeBillingCycleAtomic({
    groupId: request.groupId,
    periodStart,
    periodEnd,
  });

  const billingCycle = await billingCyclesService.getById(
    atomicResult.billingCycleId,
    request.groupId,
  );

  return {
    data: CloseBillingCycleResource.from({
      billingCycle,
      lockedExpenseCount: atomicResult.lockedExpenseCount,
    }),
  };
}

export const billingCyclesController = {
  list,
  close,
};
