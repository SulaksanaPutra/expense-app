import { assertPresentKey, createTransformer } from "@/lib/transform";
import {
  REPORT_ICON,
  REPORT_ICON_COLOR,
  type ReportDataset,
  type ReportGroupBy,
  type ReportIcon,
  type ReportIconColor,
  type ReportMetric,
  type ReportSortDirection,
  type ReportSortField,
  type ReportTemplate,
  type ReportTemplateSort,
  type ReportTimeWindow,
  type SplitMethod,
} from "@/types";
import type {
  ApiResponse,
  PaginationRequest,
  PaginationResponse,
} from "./common";

function cloneFilterList<T>(values: readonly T[] | undefined): T[] {
  if (values === undefined) {
    return [];
  }
  return [...values];
}

export interface ReportSpecFiltersRequest {
  categories?: string[];
  paidByIds?: string[];
  splitMethods?: SplitMethod[];
  isLocked?: boolean | null;
  search?: string;
}

export interface ReportSpecSortRequest {
  field: ReportSortField;
  direction: ReportSortDirection;
}

export interface ReportSpecRequest {
  schemaVersion: 1;
  dataset: ReportDataset;
  timeWindow: ReportTimeWindow;
  groupBy: ReportGroupBy[];
  metrics: ReportMetric[];
  filters: ReportSpecFiltersRequest;
  sort: ReportSpecSortRequest;
  icon?: ReportIcon;
  iconColor?: ReportIconColor;
}

export interface ListReportTemplatesRequest extends PaginationRequest {
  search?: string;
  pinned?: boolean;
  sort?: ReportTemplateSort;
}

export interface CreateReportTemplateRequest {
  name: string;
  description?: string | null;
  isPinned?: boolean;
  spec: ReportSpecRequest;
}

export interface UpdateReportTemplateRequest {
  templateId: string;
  name?: string;
  description?: string | null;
  isPinned?: boolean;
  spec?: ReportSpecRequest;
  lastRunAt?: string | null;
  lastRunRowCount?: number | null;
}

export interface ListReportTemplatesOutput {
  templates: ReportTemplate[];
  totalCount: number;
}

export interface ReportSpecResource {
  schemaVersion: 1;
  dataset: ReportDataset;
  timeWindow: ReportTimeWindow;
  groupBy: ReportGroupBy[];
  metrics: ReportMetric[];
  filterCategories: string[];
  filterPaidByIds: string[];
  filterSplitMethods: SplitMethod[];
  filterIsLocked: boolean | null;
  filterSearch: string | null;
  sortField: ReportSortField;
  sortDirection: ReportSortDirection;
  icon?: ReportIcon;
  iconColor?: ReportIconColor;
}

export const ReportSpecResource = createTransformer<
  ReportTemplate["spec_json"],
  ReportSpecResource
>("ReportSpecResource", {
  schemaVersion: "schemaVersion",
  dataset: "dataset",
  timeWindow: "timeWindow",
  groupBy: "groupBy",
  metrics: "metrics",
  filterCategories: (src) => cloneFilterList(src.filters.categories),
  filterPaidByIds: (src) => cloneFilterList(src.filters.paidByIds),
  filterSplitMethods: (src) => cloneFilterList(src.filters.splitMethods),
  filterIsLocked: (src) =>
    src.filters.isLocked === undefined ? null : src.filters.isLocked,
  filterSearch: (src) =>
    src.filters.search === undefined ? null : src.filters.search,
  sortField: (src) => src.sort.field,
  sortDirection: (src) => src.sort.direction,
  icon: (src) => src.icon ?? REPORT_ICON.BAR_CHART,
  iconColor: (src) => src.iconColor ?? REPORT_ICON_COLOR.BLUE,
});

export interface ReportTemplateResource {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  dataset: ReportDataset;
  schemaVersion: number;
  spec: ReportSpecResource;
  isPinned: boolean;
  lastRunAt: string | null;
  lastRunRowCount: number | null;
  createdAt: string;
  updatedAt: string;
}

export const ReportTemplateResource = createTransformer<
  ReportTemplate,
  ReportTemplateResource
>("ReportTemplateResource", {
  id: "id",
  userId: "user_id",
  name: "name",
  description: "description",
  dataset: "dataset",
  schemaVersion: "schema_version",
  spec: (src) =>
    ReportSpecResource.from(
      assertPresentKey("ReportTemplateResource", src, "spec_json"),
    ),
  isPinned: (src) => Boolean(src.is_pinned),
  lastRunAt: "last_run_at",
  lastRunRowCount: "last_run_row_count",
  createdAt: "created_at",
  updatedAt: "updated_at",
});

export type ListReportTemplatesResponse = ApiResponse<
  ReportTemplateResource[],
  {
    pagination?: PaginationResponse;
    totalCount?: number;
  }
>;

export type GetReportTemplateResponse = ApiResponse<ReportTemplateResource>;

export type CreateReportTemplateResponse = ApiResponse<ReportTemplateResource>;

export type UpdateReportTemplateResponse = ApiResponse<ReportTemplateResource>;

export type DeleteReportTemplateResponse = ApiResponse<{
  deletedTemplateId: string;
}>;

export { REPORT_TEMPLATE_LIMITS } from "@/types";
