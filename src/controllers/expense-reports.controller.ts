import { z } from "zod";
import {
  ExpenseReportResource,
  type ListExpenseReportsResponse,
} from "@/dto/expense-reports";
import { UserResource } from "@/dto/users";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { authSession } from "@/lib/auth/session";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import {
  buildFallbackUserResource,
  hydrateMapById,
} from "@/lib/transform/hydration";
import { parseInput } from "@/lib/validation";
import { expenseReportsService } from "@/services/expense-reports.service";
import { groupMembersService } from "@/services/group-members.service";
import { usersService } from "@/services/users.service";
import { EXPENSE_REPORT_ERROR_CODES, MEMBER_STATUS } from "@/types";

async function list(
  rawInput: unknown = {},
): Promise<ListExpenseReportsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      cycleSlug: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .optional(),
      category: z.string().min(1).optional(),
      paidBy: z.uuid().optional(),
      searchQuery: z.string().optional(),
      limit: z.coerce.number().int().positive().max(5000).optional(),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();
  let output: Awaited<ReturnType<typeof expenseReportsService.list>>;
  if (request.groupId) {
    const groupId = request.groupId;
    try {
      await assertActiveGroupMember(
        async () => userId,
        (uid) => groupMembersService.getByGroupAndUser(groupId, uid),
        EXPENSE_REPORT_ERROR_CODES.ACTIVE_GROUP_MEMBERSHIP_REQUIRED,
      );
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({
          code: EXPENSE_REPORT_ERROR_CODES.ACTIVE_GROUP_MEMBERSHIP_REQUIRED,
        });
      }
      throw err;
    }
    output = await expenseReportsService.list(request);
  } else {
    if (request.paidBy && request.paidBy !== userId) {
      throw new AccessDeniedError({
        code: EXPENSE_REPORT_ERROR_CODES.FORBIDDEN,
      });
    }
    const rawOutput = await expenseReportsService.list({
      cycleSlug: request.cycleSlug,
      category: request.category,
      paidBy: request.paidBy,
      searchQuery: request.searchQuery,
      limit: request.limit,
    });
    if (rawOutput.reports.length === 0) {
      output = rawOutput;
    } else {
      const memberships = await groupMembersService.listByUser(userId);
      const activeGroupIds = new Set(
        memberships
          .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
          .map((m) => m.group_id),
      );
      const scopedReports = rawOutput.reports.filter((report) =>
        activeGroupIds.has(report.group_id),
      );
      output = {
        ...rawOutput,
        reports: scopedReports,
        totalCount: scopedReports.length,
      };
    }
  }

  const userById = await hydrateMapById(
    output.reports.map((row) => row.paid_by),
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );

  const data = ExpenseReportResource.fromMany(
    output.reports.map((report) => ({
      ...report,
      payer:
        userById.get(report.paid_by) ??
        buildFallbackUserResource(report.paid_by),
    })),
  );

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
  list,
};
