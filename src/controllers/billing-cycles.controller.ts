import { z } from "zod";
import {
  BillingCycleResource,
  CloseBillingCycleResource,
  type CloseBillingCycleRequest,
  type CloseBillingCycleResponse,
  type ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
import {
  assertActiveGroupAdmin,
  assertActiveGroupMember,
} from "@/lib/auth/guards";
import { authSession } from "@/lib/auth/session";
import { parseInput } from "@/lib/validation";
import { billingCyclesService } from "@/services/billing-cycles.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { transactionsService } from "@/services/transactions.service";
import {
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  MEMBER_STATUS,
} from "@/types";
import { clampAnchorDay, parseCycleParam } from "@/utils/cycles";

async function list(
  rawInput: unknown = {},
): Promise<ListBillingCyclesResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1).optional(),
    }),
    rawInput,
  );

  if (request.groupId) {
    const targetGroupId = request.groupId;
    await assertActiveGroupMember(
      () => authSession.getUserId(),
      (userId) => groupMembersService.getByGroupAndUser(targetGroupId, userId),
    );
    const billingCycles = await billingCyclesService.listByGroup(targetGroupId);
    return {
      data: BillingCycleResource.fromMany(billingCycles),
    };
  }

  const userId = await authSession.getUserId();
  const memberships = await groupMembersService.listByUser(userId);
  const memberGroupIds = memberships
    .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
    .map((m) => m.group_id);
  const activeGroupIds =
    memberGroupIds.length > 0
      ? (await groupsService.listByIds(memberGroupIds))
          .filter((g) => g.status === GROUP_STATUS.ACTIVE)
          .map((g) => g.id)
      : [];

  if (activeGroupIds.length === 0) {
    return { data: [] };
  }

  const billingCycles = await billingCyclesService.listByGroups(activeGroupIds);
  return {
    data: BillingCycleResource.fromMany(billingCycles),
  };
}

async function close(rawInput: unknown): Promise<CloseBillingCycleResponse> {
  const request: CloseBillingCycleRequest = parseInput(
    z.object({
      groupId: z.string().min(1),
      cycleSlug: z.string().optional(),
      billingCycleAnchorDay: z.coerce.number().int().min(1).max(28).optional(),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, userId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

  const cycleSlug = parseCycleParam(request.cycleSlug);
  const [yearStr, monthStr] = cycleSlug.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = clampAnchorDay(request.billingCycleAnchorDay ?? 1);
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
