import { fetchResponse, parseJsonSafe } from "@/utils/http";
import type {
  AiBuilderChatRequest,
  AiBuilderChatResponse,
  AiLivePreviewRequest,
} from "@/dto/ai-reports";
import type { ApiErrorResponse } from "@/dto/common";
import type {
  CreateReportTemplateResponse,
  ReportSpecRequest,
  ReportSpecResource,
} from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import { generateSampleReportPreview } from "@/lib/transform/report-sample-preview";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

export const MAX_CHAT_HISTORY_TURNS = 10;

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException || err instanceof Error) &&
    err.name === "AbortError"
  );
}

export function createDefaultReportSpec(): ReportSpecRequest {
  return {
    schemaVersion: 1,
    dataset: "EXPENSE_REPORTS",
    timeWindow: "SINGLE_CYCLE",
    groupBy: [],
    metrics: ["SUM_AMOUNT"],
    columns: [
      "expenseDate",
      "description",
      "splitMethod",
      "amountCents",
      "isLocked",
    ],
    filters: {},
    filterControls: [],
    sort: { field: "expense_date", direction: "DESC" },
  };
}

export const FILTER_CONTROL_DEFAULT_LABELS: Record<string, string> = {
  expenseDate: "Expense Date",
  categories: "Categories",
  paidByIds: "Paid By",
  splitMethods: "Split Method",
  isLocked: "Locked Only",
  search: "Search",
};

export function toReportSpecRequest(
  spec: ReportSpecResource,
): ReportSpecRequest {
  const filterControls: ReportSpecRequest["filterControls"] = Object.entries(
    spec.filterControlTypes ?? {},
  ).flatMap(([key, control]) => {
    if (!control) return [];
    const typedKey = key as ReportSpecRequest["filterControls"][number]["key"];
    return [
      {
        key: typedKey,
        label: FILTER_CONTROL_DEFAULT_LABELS[key] ?? key,
        control,
        ...(typedKey === "search" && spec.filterSearchFields?.length
          ? { searchFields: [...spec.filterSearchFields] }
          : {}),
      },
    ];
  });
  return {
    schemaVersion: spec.schemaVersion,
    dataset: spec.dataset,
    timeWindow: spec.timeWindow,
    groupBy: [...spec.groupBy],
    metrics: [...spec.metrics],
    ...(spec.columns?.length ? { columns: [...spec.columns] } : {}),
    filters: {
      date: spec.filterDate ?? undefined,
      dateFrom: spec.filterDateFrom ?? undefined,
      dateTo: spec.filterDateTo ?? undefined,
      categories:
        spec.filterCategories.length > 0
          ? [...spec.filterCategories]
          : undefined,
      paidByIds:
        spec.filterPaidByIds.length > 0 ? [...spec.filterPaidByIds] : undefined,
      splitMethods:
        spec.filterSplitMethods.length > 0
          ? [...spec.filterSplitMethods]
          : undefined,
      isLocked: spec.filterIsLocked,
      search: spec.filterSearch ?? undefined,
    },
    filterControls,
    sort: { field: spec.sortField, direction: spec.sortDirection },
    icon: spec.icon,
    iconColor: spec.iconColor,
  };
}

export function buildSamplePreviewExecution(
  spec: ReportSpecRequest,
  cycleSlug: string,
): ReportExecutionResponse {
  const data = generateSampleReportPreview(
    spec as Parameters<typeof generateSampleReportPreview>[0],
    cycleSlug,
  );
  return {
    data,
    meta: {
      isMock: true,
      truncated: false,
      totalCount: data.rows.length,
      limit: 25,
      cycleSlug,
      lastSyncedAt: null,
    },
  };
}

export function toPreviewExecution(
  payload: AiBuilderChatResponse,
  cycle: string,
): ReportExecutionResponse {
  return {
    data: {
      dataset: "EXPENSE_REPORTS",
      columns: payload.data.previewColumns,
      rows: payload.data.previewRows,
      filters: payload.data.previewFilters,
      entities: payload.data.previewEntities,
    },
    meta: {
      isMock: payload.meta?.isMock ?? true,
      truncated: Boolean(payload.meta?.truncated),
      totalCount: payload.meta?.totalCount ?? payload.data.previewRows.length,
      limit: payload.meta?.limit ?? 25,
      cycleSlug: cycle,
      lastSyncedAt: payload.meta?.lastSyncedAt ?? null,
    },
  };
}

export async function readBuilderErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  const rawText = await response.text();
  if (!rawText) return fallback;
  try {
    const parsed = JSON.parse(rawText) as Partial<ApiErrorResponse>;
    if (typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export class BuilderApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "BuilderApiError";
    this.status = status;
  }
}

export async function postBuilderChat(
  params: {
    messages: AiBuilderChatRequest["messages"];
    currentSpec: ReportSpecRequest;
    anchorCycleSlug: string;
    groups?: AiBuilderChatRequest["groups"];
  },
  signal?: AbortSignal,
): Promise<AiBuilderChatResponse> {
  const response = await fetchResponse("/api/ai/reports/builder", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: params.messages,
      currentSpec: params.currentSpec,
      anchorCycleSlug: params.anchorCycleSlug,
      ...(params.groups ? { groups: params.groups } : {}),
    }),
    signal,
  });
  if (!response.ok) {
    throw new BuilderApiError(
      await readBuilderErrorMessage(
        response,
        response.status === 429
          ? "Too many AI requests right now. Please wait a moment before trying again."
          : `AI assistant unavailable (${response.status}). You can still edit the title and filters manually.`,
      ),
      response.status,
    );
  }
  const parsed = await parseJsonSafe<AiBuilderChatResponse | null>(
    response,
    null,
    "postBuilderChat",
  );
  if (!parsed) {
    throw new BuilderApiError(
      "AI assistant returned an unreadable response. Please try again.",
      response.status,
    );
  }
  return parsed;
}

export async function postLivePreview(
  params: {
    spec: ReportSpecRequest;
    activeGroupId: string;
    anchorCycleSlug: string;
    page: number;
    exportAll?: boolean;
    groups?: AiLivePreviewRequest["groups"];
  },
  signal?: AbortSignal,
): Promise<ReportExecutionResponse> {
  const response = await fetchResponse("/api/ai/reports/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      spec: params.spec,
      groupId:
        params.activeGroupId !== ALL_GROUPS_VALUE
          ? params.activeGroupId
          : undefined,
      cycleSlug: params.anchorCycleSlug,
      page: params.exportAll ? 1 : params.page,
      pageSize: 25,
      ...(params.exportAll ? { export: true } : {}),
      ...(params.groups ? { groups: params.groups } : {}),
    }),
    signal,
  });
  if (!response.ok) {
    throw new Error(
      await readBuilderErrorMessage(
        response,
        `Live preview failed (${response.status})`,
      ),
    );
  }
  const parsed = await parseJsonSafe<ReportExecutionResponse | null>(
    response,
    null,
    "postLivePreview",
  );
  if (!parsed) {
    throw new Error("Live preview returned an unreadable response.");
  }
  return parsed;
}

export async function saveAndRunReportTemplate(params: {
  templateId?: string | null;
  name: string;
  description: string | null;
  spec: ReportSpecRequest;
  activeGroupId: string;
  groupIds?: string[];
  cycle: string;
}): Promise<CreateReportTemplateResponse> {
  const isEdit = Boolean(params.templateId);
  const endpoint = isEdit
    ? `/api/report-templates/${encodeURIComponent(params.templateId!)}`
    : "/api/report-templates";
  const response = await fetchResponse(endpoint, {
    method: isEdit ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: params.name,
      description: params.description,
      spec: params.spec,
    }),
  });
  if (!response.ok) {
    throw new Error(
      await readBuilderErrorMessage(
        response,
        `Failed to save report template (${response.status})`,
      ),
    );
  }
  const saved = await parseJsonSafe<CreateReportTemplateResponse | null>(
    response,
    null,
    "saveAndRunReportTemplate",
  );
  if (!saved) {
    throw new Error("Saved report template returned an unreadable response.");
  }
  const hasSpecificGroup =
    Boolean(params.activeGroupId) && params.activeGroupId !== ALL_GROUPS_VALUE;
  try {
    const execRes = await fetchResponse("/api/reports/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spec: params.spec,
        ...(hasSpecificGroup
          ? { groupId: params.activeGroupId }
          : params.groupIds && params.groupIds.length > 0
            ? { groupIds: params.groupIds }
            : {}),
        ...(params.cycle ? { cycleSlug: params.cycle } : {}),
        page: 1,
        pageSize: 25,
        export: false,
      }),
    });
    if (execRes.ok) {
      const execPayload = await parseJsonSafe<Partial<ReportExecutionResponse>>(
        execRes,
        {},
        "saveAndRunReportTemplateExecute",
      );
      const rowCount =
        typeof execPayload.meta?.totalCount === "number"
          ? execPayload.meta.totalCount
          : Array.isArray(execPayload.data?.rows)
            ? execPayload.data.rows.length
            : 0;
      const patchRes = await fetchResponse(
        `/api/report-templates/${encodeURIComponent(saved.data.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lastRunAt: new Date().toISOString(),
            lastRunRowCount: rowCount,
          }),
        },
      );
      if (!patchRes.ok) {
        console.warn(
          "[saveAndRunReportTemplate] Failed to update template run metadata",
          { templateId: saved.data.id, status: patchRes.status },
        );
      }
    }
  } catch (err) {
    console.warn(
      "[saveAndRunReportTemplate] Post-save run metadata update failed",
      { templateId: saved.data.id, error: err },
    );
    return saved;
  }
  return saved;
}
