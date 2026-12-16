import type {
  CreateReportTemplateRequest,
  ListReportTemplatesOutput,
  ListReportTemplatesRequest,
  UpdateReportTemplateRequest,
} from "@/dto/report-templates";
import { RecordNotFoundError } from "@/lib/errors";
import { getPaginationRange } from "@/lib/api/pagination";
import { sessionService } from "@/services/session.service";
import {
  COMMON_DB_COUNT,
  COMMON_DB_SELECT,
  COMMON_POSTGREST_FILTER,
  REPORT_TEMPLATE_COLUMN,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TEMPLATE_SORT,
  REPORT_TEMPLATE_TABLE,
  type ReportTemplate,
  type ReportTemplateInsert,
  type ReportTemplateUpdate,
} from "@/types";

async function list(
  userId: string,
  request: ListReportTemplatesRequest = {},
): Promise<ListReportTemplatesOutput> {
  const supabase = await sessionService.getClient();
  const { from, to } = getPaginationRange(
    {
      page: request.page,
      pageSize: request.pageSize,
    },
    {
      defaultPageSize: 20,
      maxPageSize: REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE,
    },
  );

  let query = supabase
    .from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES)
    .select(COMMON_DB_SELECT.ALL, { count: COMMON_DB_COUNT.EXACT })
    .eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId);

  if (request.pinned !== undefined) {
    query = query.eq(REPORT_TEMPLATE_COLUMN.IS_PINNED, request.pinned);
  }

  const trimmedSearch = request.search?.trim();
  if (trimmedSearch && trimmedSearch.length > 0) {
    const sanitizedSearch = trimmedSearch.replace(/[,()]/g, " ").trim();
    if (sanitizedSearch.length > 0) {
      const escapedSearch = sanitizedSearch.replace(/[\\%_*]/g, "\\$&");
      const ilikeClause =
        COMMON_POSTGREST_FILTER.ILIKE_PREFIX +
        escapedSearch +
        COMMON_POSTGREST_FILTER.ILIKE_SUFFIX;
      query = query.or(
        [
          REPORT_TEMPLATE_COLUMN.NAME + ilikeClause,
          REPORT_TEMPLATE_COLUMN.DESCRIPTION + ilikeClause,
        ].join(COMMON_POSTGREST_FILTER.OR_SEPARATOR),
      );
    }
  }

  if (request.sort === REPORT_TEMPLATE_SORT.NAME) {
    query = query
      .order(REPORT_TEMPLATE_COLUMN.IS_PINNED, { ascending: false })
      .order(REPORT_TEMPLATE_COLUMN.NAME, { ascending: true });
  } else if (request.sort === REPORT_TEMPLATE_SORT.ROWS) {
    query = query
      .order(REPORT_TEMPLATE_COLUMN.IS_PINNED, { ascending: false })
      .order(REPORT_TEMPLATE_COLUMN.LAST_RUN_ROW_COUNT, {
        ascending: false,
        nullsFirst: false,
      })
      .order(REPORT_TEMPLATE_COLUMN.UPDATED_AT, { ascending: false });
  } else {
    query = query
      .order(REPORT_TEMPLATE_COLUMN.IS_PINNED, { ascending: false })
      .order(REPORT_TEMPLATE_COLUMN.LAST_RUN_AT, {
        ascending: false,
        nullsFirst: false,
      })
      .order(REPORT_TEMPLATE_COLUMN.UPDATED_AT, { ascending: false });
  }

  try {
    const { data, count } = await query.range(from, to);
    const templates = data as ReportTemplate[];

    return {
      templates,
      totalCount: count ?? templates.length,
    };
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        templates: [],
        totalCount: 0,
      };
    }
    throw err;
  }
}

async function get(templateId: string, userId: string): Promise<ReportTemplate> {
  const supabase = await sessionService.getClient();
  return supabase
    .from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES)
    .select(COMMON_DB_SELECT.ALL)
    .eq(REPORT_TEMPLATE_COLUMN.ID, templateId)
    .eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId)
    .single();
}

async function create(
  userId: string,
  request: CreateReportTemplateRequest,
): Promise<ReportTemplate> {
  const supabase = await sessionService.getClient();
  const payload: ReportTemplateInsert = {
    user_id: userId,
    name: request.name.trim(),
    description:
      request.description !== undefined
        ? request.description?.trim() || null
        : null,
    dataset: request.spec.dataset,
    schema_version: request.spec.schemaVersion,
    spec_json: request.spec,
    is_pinned: Boolean(request.isPinned),
    last_run_at: null,
    last_run_row_count: null,
  };

  return supabase
    .from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES)
    .insert(payload)
    .select(COMMON_DB_SELECT.ALL)
    .single();
}

async function update(
  templateId: string,
  userId: string,
  request: Omit<UpdateReportTemplateRequest, "templateId">,
): Promise<ReportTemplate> {
  const supabase = await sessionService.getClient();
  const payload: ReportTemplateUpdate = {
    ...(request.name !== undefined ? { name: request.name.trim() } : {}),
    ...(request.description !== undefined
      ? { description: request.description?.trim() || null }
      : {}),
    ...(request.isPinned !== undefined
      ? { is_pinned: request.isPinned }
      : {}),
    ...(request.spec !== undefined
      ? {
          dataset: request.spec.dataset,
          schema_version: request.spec.schemaVersion,
          spec_json: request.spec,
        }
      : {}),
    ...(request.lastRunAt !== undefined
      ? { last_run_at: request.lastRunAt }
      : {}),
    ...(request.lastRunRowCount !== undefined
      ? { last_run_row_count: request.lastRunRowCount }
      : {}),
    updated_at: new Date().toISOString(),
  };

  return supabase
    .from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES)
    .update(payload)
    .eq(REPORT_TEMPLATE_COLUMN.ID, templateId)
    .eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId)
    .select(COMMON_DB_SELECT.ALL)
    .single();
}

async function remove(
  templateId: string,
  userId: string,
): Promise<ReportTemplate> {
  const supabase = await sessionService.getClient();
  return supabase
    .from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES)
    .delete()
    .eq(REPORT_TEMPLATE_COLUMN.ID, templateId)
    .eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId)
    .select(COMMON_DB_SELECT.ALL)
    .single();
}

export const reportTemplatesService = {
  list,
  get,
  create,
  update,
  remove,
};
