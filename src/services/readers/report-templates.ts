import type { createWrappedClient } from "@/lib/supabase/server";
import {
  COMMON_DB_SELECT,
  REPORT_TEMPLATE_COLUMN,
  REPORT_TEMPLATE_TABLE,
  type ReportTemplate,
  type ReportTemplateUpdate,
} from "@/types";

export async function queryReportTemplateById(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  templateId: string,
  userId: string,
): Promise<ReportTemplate> {
  return supabase.from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES).select(COMMON_DB_SELECT.ALL).eq(REPORT_TEMPLATE_COLUMN.ID, templateId).eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId).single();
}

export async function updateReportTemplateRun(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  templateId: string, userId: string, lastRunRowCount: number,
): Promise<ReportTemplate> {
  const now = new Date().toISOString();
  return supabase.from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES).update({ last_run_at: now, last_run_row_count: lastRunRowCount, updated_at: now } satisfies ReportTemplateUpdate).eq(REPORT_TEMPLATE_COLUMN.ID, templateId).eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId).select(COMMON_DB_SELECT.ALL).single();
}
