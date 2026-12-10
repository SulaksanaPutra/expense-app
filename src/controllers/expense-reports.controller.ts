import { z } from "zod";
import {
  ExpenseReportResource,
  type ExpensesReportExportRequest,
  type ListExpenseReportsResponse,
} from "@/dto/expense-reports";
import { UserResource } from "@/dto/users";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { buildFallbackUserResource, hydrateMapById } from "@/lib/hydration";
import { parseInput } from "@/lib/validation";
import { expenseReportsService } from "@/services/expense-reports.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { usersService } from "@/services/users.service";
import { MEMBER_STATUS } from "@/types";

async function getReport(
  rawInput: unknown = {},
): Promise<ListExpenseReportsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      cycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
      category: z.string().min(1).optional(),
      paidBy: z.uuid().optional(),
      searchQuery: z.string().optional(),
      limit: z.coerce.number().int().positive().max(5000).optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  if (request.groupId) {
    let membershipStatus: string;
    try {
      const membership = await groupMembersService.getByGroupAndUser(
        request.groupId,
        userId,
      );
      membershipStatus = membership.status;
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({
          code: "ACTIVE_GROUP_MEMBERSHIP_REQUIRED",
        });
      }
      throw err;
    }
    if (membershipStatus !== MEMBER_STATUS.ACTIVE) {
      throw new AccessDeniedError({ code: "ACTIVE_GROUP_MEMBERSHIP_REQUIRED" });
    }
  } else if (request.paidBy && request.paidBy !== userId) {
    throw new AccessDeniedError({ code: "FORBIDDEN" });
  }

  const output = await expenseReportsService.list(request);

  const [groupById, userById] = await Promise.all([
    hydrateMapById(
      output.reports.map((row) => row.group_id),
      (ids) => groupsService.listByIds(ids),
    ),
    hydrateMapById(
      output.reports.map((row) => row.paid_by),
      (ids) => usersService.listByIds(ids),
      (rows) => UserResource.fromMany(rows),
    ),
  ]);

  const data = ExpenseReportResource.fromMany(
    output.reports.map((report) => ({
      ...report,
      groupName: groupById.get(report.group_id)?.name ?? "Group",
      payer:
        userById.get(report.paid_by) ??
        buildFallbackUserResource(report.paid_by),
    })),
  );

  const exportPreview: ExpensesReportExportRequest | undefined = data[0]
    ? { ...data[0], id: data[0].expenseId }
    : undefined;
  void exportPreview;
  return {
    data,
    meta: {
      truncated: output.truncated,
      totalCount: output.totalCount,
      limit: output.limit,
      ...(request.groupId ? { groupId: request.groupId } : {}),
      ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
      lastSyncedAt: output.lastSyncedAt,
    },
  };
}

export const expenseReportsController = {
  getReport,
};
