import type { ReportExecutionResponse } from "@/dto/reports";
import type { ReportSpec } from "@/lib/transform/report-dataset-registry";
import { executeLiveReportQuery } from "@/lib/transform/report-live-execution";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { reportTemplatesService } from "@/services/report-templates.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import type { ReportTemplate } from "@/types";

async function getTemplate(
  templateId: string,
  userId: string,
): Promise<ReportTemplate> {
  return reportTemplatesService.get(templateId, userId);
}

async function recordTemplateRun(
  templateId: string,
  userId: string,
  lastRunRowCount: number,
): Promise<ReportTemplate> {
  return reportTemplatesService.update(templateId, userId, {
    lastRunAt: new Date().toISOString(),
    lastRunRowCount,
  });
}

async function executeLiveQuery(
  userId: string,
  spec: ReportSpec,
  options: {
    groupId?: string;
    cycleSlug?: string;
    page?: number;
    pageSize?: number;
    exportAll: boolean;
  },
): Promise<ReportExecutionResponse> {
  return executeLiveReportQuery(userId, spec, options, {
    getByGroupAndUser: groupMembersService.getByGroupAndUser,
    listMembersByUser: groupMembersService.listByUser,
    listGroupsByIds: groupsService.listByIds,
    listUsersByIds: usersService.listByIds,
    runExpenseReportQuery: transactionsService.runExpenseReportQuery,
  });
}

export const reportsService = {
  getTemplate,
  recordTemplateRun,
  executeLiveQuery,
};
