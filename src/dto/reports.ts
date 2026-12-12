import type {
  ReportColumnAlign,
  ReportColumnType,
  ReportDataset,
  ReportEntityType,
  ReportFilterControl,
  ReportFilterKey,
  ReportKpiKey,
  ReportLockAggregateState,
  ReportTemplate,
  SplitMethod,
} from "@/types";
import type { ApiResponse, PaginationResponse } from "./common";

export interface ReportPreviewRequest {
  spec: ReportTemplate["spec_json"];
  anchorCycleSlug?: string;
}

export interface ReportExecutionDataResource {
  dataset: ReportDataset;
  columns: Array<{
    key: string;
    label: string;
    type: ReportColumnType;
    currencyKey?: string;
    align?: ReportColumnAlign;
    sortable: boolean;
    entityType?: ReportEntityType;
  }>;
  rows: Array<{
    rowKey: string;
    expenseId?: string;
    groupId?: string;
    paidById?: string;
    category?: string;
    cycleSlug?: string;
    expenseDate?: string;
    description?: string;
    splitMethod?: SplitMethod;
    isLocked?: boolean;
    lockState?: ReportLockAggregateState;
    currency?: string;
    amountCents?: number;
    sumAmountCents?: number;
    count?: number;
    avgAmountCents?: number;
    maxExpenseDate?: string;
  }>;
  filters: Array<{
    key: ReportFilterKey;
    label: string;
    control: ReportFilterControl;
    activeValue?: string | null;
    activeBoolean?: boolean | null;
  }>;
  summary: Array<{
    kpiKey: ReportKpiKey;
    label: string;
    currency?: string;
    amountCents?: number;
    count?: number;
    totalCount?: number;
    percentage?: number;
    entityId?: string;
    entityType?: ReportEntityType;
    otherCurrencyCount?: number;
  }>;
  entities: Array<{
    entityType: ReportEntityType;
    id: string;
    label: string;
    secondaryLabel: string | null;
    avatarUrl: string | null;
  }>;
}

export type ReportExecutionResponse = ApiResponse<
  ReportExecutionDataResource,
  {
    pagination?: PaginationResponse;
    isMock: boolean;
    truncated: boolean;
    totalCount: number;
    limit: number;
    groupId?: string;
    cycleSlug?: string;
    lastSyncedAt: string | null;
  }
>;
