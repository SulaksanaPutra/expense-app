import { createTransformer } from "@/lib/transform";
import type {
  AiChatRole,
  AiChatStatus,
  AiReportStatusReason,
  GroupStatus,
  ReportDataset,
  ReportEntityType,
  ReportFilterControl,
  ReportFilterKey,
  ReportGroupBy,
  ReportIcon,
  ReportIconColor,
  ReportMetric,
  ReportSearchableField,
  ReportSortDirection,
  ReportSortField,
  ReportTimeWindow,
  SplitMethod,
} from "@/types";
import type { ApiResponse } from "./common";
import type { ReportSpecRequest } from "./report-templates";
import type { ReportExecutionDataResource } from "./reports";

export interface AiReportStatusOutput {
  liveAvailable: boolean;
  reason: AiReportStatusReason;
}

export interface AiReportStatusResource {
  liveAvailable: boolean;
  reason: AiReportStatusReason;
}

export const AiReportStatusResource = createTransformer<
  AiReportStatusOutput,
  AiReportStatusResource
>("AiReportStatusResource", {
  liveAvailable: "liveAvailable",
  reason: "reason",
});

export type AiReportStatusResponse = ApiResponse<AiReportStatusResource>;

export interface AiBuilderChatRequest {
  messages: Array<{ role: AiChatRole; content: string }>;
  groupId?: string;
  currentSpec?: ReportSpecRequest | null;
  anchorCycleSlug?: string;
  groups?: Array<{
    id: string;
    name: string;
    status: GroupStatus;
    baseCurrency?: string;
  }>;
}

export interface AiLivePreviewRequest {
  groupId?: string;
  cycleSlug?: string;
  page?: number;
  pageSize?: number;
  export?: boolean;
  spec: ReportSpecRequest;
  groups?: Array<{
    id: string;
    name: string;
    status: GroupStatus;
    baseCurrency?: string;
  }>;
}

export interface AiQuickChatRequest {
  messages: Array<{ role: AiChatRole; content: string }>;
  activeGroupId?: string | null;
  anchorCycleSlug?: string;
  groups?: Array<{
    id: string;
    name: string;
    status: GroupStatus;
    baseCurrency?: string;
  }>;
}

export interface AiReportInterpretationOutput {
  status: AiChatStatus;
  assistantMessage: string;
  suggestedName: string | null;
  suggestedDescription: string | null;
  spec: ReportSpecRequest | null;
  scopeOverride: { groupId?: string; cycleSlug?: string } | null;
  resolvedEntities: Array<{
    entityType: ReportEntityType;
    id: string;
    label: string;
  }>;
  clarificationCandidates: Array<{
    entityType: ReportEntityType;
    id: string;
    label: string;
  }>;
}

export interface AiBuilderChatDataResource {
  status: AiChatStatus;
  assistantMessage: string;
  suggestedName: string | null;
  suggestedDescription: string | null;
  spec: {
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
    filterSearchFields: ReportSearchableField[];
    sortField: ReportSortField;
    sortDirection: ReportSortDirection;
    icon?: ReportIcon;
    iconColor?: ReportIconColor;
  } | null;
  resolvedEntities: Array<{
    entityType: ReportEntityType;
    id: string;
    label: string;
  }>;
  clarificationCandidates: Array<{
    entityType: ReportEntityType;
    id: string;
    label: string;
  }>;
  previewColumns: ReportExecutionDataResource["columns"];
  previewRows: ReportExecutionDataResource["rows"];
  previewFilters: ReportExecutionDataResource["filters"];
  previewEntities: ReportExecutionDataResource["entities"];
}

export interface AiQuickChatDataResource {
  status: AiChatStatus;
  assistantMessage: string;
  suggestedName: string | null;
  suggestedDescription: string | null;
  spec: {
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
    filterSearchFields: ReportSearchableField[];
    sortField: ReportSortField;
    sortDirection: ReportSortDirection;
    icon?: ReportIcon;
    iconColor?: ReportIconColor;
  } | null;
  scopeOverride: { groupId?: string; cycleSlug?: string } | null;
  resolvedEntities: Array<{
    entityType: ReportEntityType;
    id: string;
    label: string;
  }>;
  clarificationCandidates: Array<{
    entityType: ReportEntityType;
    id: string;
    label: string;
  }>;
  columns: ReportExecutionDataResource["columns"];
  rows: ReportExecutionDataResource["rows"];
  filters: ReportExecutionDataResource["filters"];
  entities: ReportExecutionDataResource["entities"];
}

export type AiBuilderChatResponse = ApiResponse<
  AiBuilderChatDataResource,
  {
    isMock: boolean;
    truncated?: boolean;
    totalCount?: number;
    limit?: number;
    lastSyncedAt?: string | null;
  }
>;

export type AiQuickChatResponse = ApiResponse<
  AiQuickChatDataResource,
  {
    isMock: boolean;
    truncated: boolean;
    totalCount: number;
    limit: number;
    groupId?: string;
    cycleSlug?: string;
    lastSyncedAt: string | null;
  }
>;
