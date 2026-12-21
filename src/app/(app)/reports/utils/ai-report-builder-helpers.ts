import { fetchResponse } from "@/utils/http";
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
    groupBy: ["paid_by", "category"],
    metrics: ["SUM_AMOUNT", "COUNT"],
    filters: {},
    sort: { field: "SUM_AMOUNT", direction: "DESC" },
  };
}

export function toReportSpecRequest(
  spec: ReportSpecResource,
): ReportSpecRequest {
  return {
    schemaVersion: spec.schemaVersion,
    dataset: spec.dataset,
    timeWindow: spec.timeWindow,
    groupBy: [...spec.groupBy],
    metrics: [...spec.metrics],
    filters: {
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
  const rawText = await response.text();
  if (!rawText.trim()) {
    throw new BuilderApiError(
      "Received an empty response from the AI assistant. Please try again.",
      response.status,
    );
  }
  try {
    return JSON.parse(rawText) as AiBuilderChatResponse;
  } catch {
    throw new BuilderApiError(
      "Received an invalid response from the AI assistant. Please try again.",
      response.status,
    );
  }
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
  return (await response.json()) as ReportExecutionResponse;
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
  const saved = (await response.json()) as CreateReportTemplateResponse;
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
      const execPayload = (await execRes.json()) as Partial<ReportExecutionResponse>;
      const rowCount =
        typeof execPayload.meta?.totalCount === "number"
          ? execPayload.meta.totalCount
          : Array.isArray(execPayload.data?.rows)
            ? execPayload.data.rows.length
            : 0;
      await fetchResponse(`/api/report-templates/${encodeURIComponent(saved.data.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lastRunAt: new Date().toISOString(),
          lastRunRowCount: rowCount,
        }),
      });
    }
  } catch {
    return saved;
  }
  return saved;
}
