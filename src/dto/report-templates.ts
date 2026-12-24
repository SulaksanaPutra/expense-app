import { assertPresentKey, createTransformer } from "@/lib/transform";
import {
  REPORT_ICON,
  REPORT_ICON_COLOR,
  type ReportDataset,
  type ReportFilterControl,
  type ReportFilterKey,
  type ReportGroupBy,
  type ReportIcon,
  type ReportIconColor,
  type ReportMetric,
  type ReportSearchableField,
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
  date?: string;
  dateFrom?: string;
  dateTo?: string;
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
  columns?: string[];
  filters: ReportSpecFiltersRequest;
  filterControls: Array<{
    key: ReportFilterKey;
    label: string;
    control: ReportFilterControl;
    searchFields?: ReportSearchableField[];
  }>;
  sort: ReportSpecSortRequest;
  sorts?: ReportSpecSortRequest[];
  allowedSortFields?: ReportSortField[];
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
  columns: string[];
  filterDate: string | null;
  filterDateFrom: string | null;
  filterDateTo: string | null;
  filterCategories: string[];
  filterPaidByIds: string[];
  filterSplitMethods: SplitMethod[];
  filterIsLocked: boolean | null;
  filterSearch: string | null;
  filterControlTypes: Partial<Record<ReportFilterKey, ReportFilterControl>>;
  filterControlLabels?: Partial<Record<ReportFilterKey, string>>;
  filterSearchFields: ReportSearchableField[];
  sortField: ReportSortField;
  sortDirection: ReportSortDirection;
  sortFields?: ReportSortField[];
  sortDirections?: ReportSortDirection[];
  allowedSortFields?: ReportSortField[] | null;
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
  columns: (src) => cloneFilterList(src.columns),
  filterDate: (src) =>
    src.filters.date === undefined ? null : src.filters.date,
  filterDateFrom: (src) =>
    src.filters.dateFrom === undefined ? null : src.filters.dateFrom,
  filterDateTo: (src) =>
    src.filters.dateTo === undefined ? null : src.filters.dateTo,
  filterCategories: (src) => cloneFilterList(src.filters.categories),
  filterPaidByIds: (src) => cloneFilterList(src.filters.paidByIds),
  filterSplitMethods: (src) => cloneFilterList(src.filters.splitMethods),
  filterIsLocked: (src) =>
    src.filters.isLocked === undefined ? null : src.filters.isLocked,
  filterSearch: (src) =>
    src.filters.search === undefined ? null : src.filters.search,
  filterControlTypes: (src) => {
    const map: Partial<Record<ReportFilterKey, ReportFilterControl>> = {};
    for (const ctrl of src.filterControls) {
      map[ctrl.key] = ctrl.control;
    }
    return map;
  },
  filterControlLabels: (src) => {
    const map: Partial<Record<ReportFilterKey, string>> = {};
    for (const ctrl of src.filterControls) {
      map[ctrl.key] = ctrl.label;
    }
    return map;
  },
  filterSearchFields: (src) => {
    const searchCtrl = src.filterControls.find((c) => c.key === "search");
    return cloneFilterList(searchCtrl?.searchFields);
  },
  sortField: (src) => src.sort.field,
  sortDirection: (src) => src.sort.direction,
  sortFields: (src) =>
    src.sorts?.length ? src.sorts.map((s) => s.field) : [src.sort.field],
  sortDirections: (src) =>
    src.sorts?.length ? src.sorts.map((s) => s.direction) : [src.sort.direction],
  allowedSortFields: (src) =>
    src.allowedSortFields !== undefined
      ? [...src.allowedSortFields]
      : null,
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
