import type { ReportSpecRequest } from "@/dto/report-templates";
import type {
  AiChatMode,
  AiChatRole,
  ReportGroupBy,
  ReportKpiKey,
  ReportMetric,
  ReportSortDirection,
  ReportSortField,
} from "@/types";

export interface InterpretReportPromptRequest {
  mode: AiChatMode;
  messages: Array<{ role: AiChatRole; content: string }>;
  currentSpec?: ReportSpecRequest | null;
  activeGroupId?: string | null;
  anchorCycleSlug?: string;
  timeoutMs?: number;
}

export interface RunExpenseReportQueryRequest {
  groupIds?: string[] | null;
  cycleSlugs?: string[] | null;
  categories?: string[] | null;
  paidByIds?: string[] | null;
  splitMethods?: readonly string[] | null;
  isLocked?: boolean | null;
  description?: string | null;
  groupBy?: ReportGroupBy[];
  metrics?: ReportMetric[];
  sortField?: ReportSortField;
  sortDirection?: ReportSortDirection;
  kpis?: ReportKpiKey[];
  page?: number;
  pageSize?: number;
  exportAll?: boolean;
}

export interface RunExpenseReportQueryOutput {
  rows: Array<Record<string, string | number | boolean | null>>;
  totalCount: number;
  truncated: boolean;
  lastSyncedAt: string | null;
  summary: Array<{
    kpiKey: ReportKpiKey;
    currency: string | null;
    amountCents: number | null;
    count: number | null;
    lockedCount: number | null;
    totalCount: number | null;
    percentage: number | null;
    entityId: string | null;
    otherCurrencyCount: number | null;
  }>;
}

export interface InviteTokenResource {
  g: string;
  s: string;
  v: number;
  iat: number;
  exp?: number;
}

export type VerifyInviteTokenResponse =
  | {
      ok: true;
      payload: InviteTokenResource;
    }
  | {
      ok: false;
      code:
        | "MISSING_TOKEN"
        | "MALFORMED_TOKEN"
        | "INVALID_SIGNATURE"
        | "MISMATCHED_SLUG"
        | "EXPIRED"
        | "REVOKED";
      message: string;
    };
