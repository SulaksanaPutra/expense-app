import { z } from "zod";
import {
  BillingCycleResource,
  CloseBillingCycleResource,
  type CloseBillingCycleResponse,
  type ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
import {
  assertActiveGroupAdmin,
  assertActiveGroupMember,
} from "@/lib/auth/guards";
import { requireGroup } from "@/lib/ledger-guards";
import { parseInput } from "@/lib/validation";
import { billingCyclesService } from "@/services/billing-cycles.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { computeCycleDateRange, parseCycleParam } from "@/utils/cycles";

async function list(rawInput: unknown): Promise<ListBillingCyclesResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
    }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => sessionService.getUserId(),
    (userId) => groupMembersService.getByGroupAndUser(request.groupId, userId),
  );

  const billingCycles = await billingCyclesService.listByGroup(request.groupId);
  return {
    data: BillingCycleResource.fromMany(billingCycles),
  };
}

async function close(rawInput: unknown): Promise<CloseBillingCycleResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      cycleSlug: z.string().optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, userId),
    "GROUP_ADMIN_REQUIRED",
  );

  const group = await requireGroup(() =>
    groupsService.getById(request.groupId),
  );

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
