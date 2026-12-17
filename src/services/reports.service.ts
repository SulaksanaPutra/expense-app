import { queryGroupsByIds } from "@/services/readers/groups";
import {
  queryReportTemplateById,
  updateReportTemplateRun,
} from "@/services/readers/report-templates";
import { sessionService } from "@/services/session.service";
import type { Group, ReportTemplate } from "@/types";

async function getTemplate(
  templateId: string,
  userId: string,
): Promise<ReportTemplate> {
  const supabase = await sessionService.getClient();
  return queryReportTemplateById(supabase, templateId, userId);
}

async function recordTemplateRun(
  templateId: string,
  userId: string,
  lastRunRowCount: number,
): Promise<ReportTemplate> {
  const supabase = await sessionService.getClient();
  return updateReportTemplateRun(supabase, templateId, userId, lastRunRowCount);
}

async function listGroupsByIds(groupIds: string[]): Promise<Group[]> {
  const supabase = await sessionService.getClient();
  return queryGroupsByIds(supabase, groupIds);
}

export const reportsService = {
  getTemplate,
  recordTemplateRun,
  listGroupsByIds,
};
