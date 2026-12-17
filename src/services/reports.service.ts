import { sessionService } from "@/services/session.service";
import {
  COMMON_DB_SELECT,
  REPORT_TEMPLATE_COLUMN,
  REPORT_TEMPLATE_TABLE,
  type Group,
  type ReportTemplate,
  type ReportTemplateUpdate,
} from "@/types";

async function getTemplate(
  templateId: string,
  userId: string,
): Promise<ReportTemplate> {
  const supabase = await sessionService.getClient();
  return supabase
    .from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES)
    .select(COMMON_DB_SELECT.ALL)
    .eq(REPORT_TEMPLATE_COLUMN.ID, templateId)
    .eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId)
    .single();
}

async function recordTemplateRun(
  templateId: string,
  userId: string,
  lastRunRowCount: number,
): Promise<ReportTemplate> {
  const supabase = await sessionService.getClient();
  const nowIso = new Date().toISOString();
  const payload: ReportTemplateUpdate = {
    last_run_at: nowIso,
    last_run_row_count: lastRunRowCount,
    updated_at: nowIso,
  };
  return supabase
    .from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES)
    .update(payload)
    .eq(REPORT_TEMPLATE_COLUMN.ID, templateId)
    .eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId)
    .select(COMMON_DB_SELECT.ALL)
    .single();
}

async function listGroupsByIds(groupIds: string[]): Promise<Group[]> {
  const uniqueIds = Array.from(new Set(groupIds.filter(Boolean)));
  const supabase = await sessionService.getClient();
  return supabase
    .from("groups")
    .select("*")
    .in("id", uniqueIds)
    .order("created_at", { ascending: true });
}

export const reportsService = {
  getTemplate,
  recordTemplateRun,
  listGroupsByIds,
};
