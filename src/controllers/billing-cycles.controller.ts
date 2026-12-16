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
import { requireGroup } from "@/lib/security/ledger-guards";
import { parseInput } from "@/lib/validation";
import { billingCyclesService } from "@/services/billing-cycles.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { GROUP_MEMBER_ERROR_CODES } from "@/types";
import { parseCycleParam } from "@/utils/cycles";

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
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

  const group = await requireGroup(() =>
    groupsService.getById(request.groupId),
  );

  const cycleSlug = parseCycleParam(request.cycleSlug);
  const [yearStr, monthStr] = cycleSlug.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(
    Math.max(Math.trunc(group.billing_cycle_anchor_day ?? 1), 1),
    28,
  );
  const periodStart = new Date(
    Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0),
  )
    .toISOString()
    .slice(0, 10);
  const periodEnd = new Date(
    Date.UTC(year, monthIdx + 1, clampedAnchor - 1, 0, 0, 0, 0),
  )
    .toISOString()
    .slice(0, 10);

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
