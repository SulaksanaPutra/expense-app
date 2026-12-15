import { z } from "zod";
import {
  type CreateReportTemplateRequest,
  type CreateReportTemplateResponse,
  type DeleteReportTemplateResponse,
  type GetReportTemplateResponse,
  type ListReportTemplatesRequest,
  type ListReportTemplatesResponse,
  ReportTemplateResource,
  type UpdateReportTemplateRequest,
  type UpdateReportTemplateResponse,
} from "@/dto/report-templates";
import { buildPaginationMeta } from "@/lib/pagination";
import { parseInput } from "@/lib/validation";
import {
  createReportTemplateSchema,
  listReportTemplatesSchema,
  reportTemplateIdSchema,
  updateReportTemplateSchema,
} from "@/lib/validation-schemas";
import { reportTemplatesService } from "@/services/report-templates.service";
import { sessionService } from "@/services/session.service";
import {
  REPORT_TEMPLATE_DEFAULTS,
  REPORT_TEMPLATE_LIMITS,
} from "@/types";

async function list(rawInput: unknown = {}): Promise<ListReportTemplatesResponse> {
  const request: ListReportTemplatesRequest = parseInput(
    z.unknown().pipe(listReportTemplatesSchema),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const result = await reportTemplatesService.list(userId, request);

  return {
    data: ReportTemplateResource.fromMany(result.templates),
    meta: {
      pagination: buildPaginationMeta(result.totalCount, request.page, request.pageSize, {
        defaultPageSize: 20,
        maxPageSize: REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE,
      }),
      totalCount: result.totalCount,
    },
  };
}

async function get(rawInput: unknown): Promise<GetReportTemplateResponse> {
  const request = parseInput(z.unknown().pipe(reportTemplateIdSchema), rawInput);
  const userId = await sessionService.getUserId();
  const template = await reportTemplatesService.get(request.templateId, userId);

  return { data: ReportTemplateResource.from(template) };
}

async function create(rawInput: unknown): Promise<CreateReportTemplateResponse> {
  const request: CreateReportTemplateRequest = parseInput(
    z.unknown().pipe(createReportTemplateSchema),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const created = await reportTemplatesService.create(userId, request);

  return { data: ReportTemplateResource.from(created) };
}

async function update(rawInput: unknown): Promise<UpdateReportTemplateResponse> {
  const request: UpdateReportTemplateRequest = parseInput(
    z.unknown().pipe(updateReportTemplateSchema),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const updated = await reportTemplatesService.update(request.templateId, userId, {
    name: request.name,
    description: request.description,
    isPinned: request.isPinned,
    spec: request.spec,
  });

  return { data: ReportTemplateResource.from(updated) };
}

async function duplicate(rawInput: unknown): Promise<CreateReportTemplateResponse> {
  const request = parseInput(z.unknown().pipe(reportTemplateIdSchema), rawInput);
  const userId = await sessionService.getUserId();
  const existing = await reportTemplatesService.get(request.templateId, userId);
  const suffix = REPORT_TEMPLATE_DEFAULTS.COPY_SUFFIX;
  const copyName = `${existing.name.slice(0, 120 - suffix.length).trimEnd()}${suffix}`;
  const created = await reportTemplatesService.create(userId, {
    name: copyName,
    description: existing.description,
    isPinned: false,
    spec: existing.spec_json,
  });

  return { data: ReportTemplateResource.from(created) };
}

async function remove(rawInput: unknown): Promise<DeleteReportTemplateResponse> {
  const request = parseInput(z.unknown().pipe(reportTemplateIdSchema), rawInput);
  const userId = await sessionService.getUserId();
  const deleted = await reportTemplatesService.remove(request.templateId, userId);

  return { data: { deletedTemplateId: deleted.id } };
}

export const reportTemplatesController = {
  list,
  get,
  create,
  update,
  duplicate,
  remove,
};
