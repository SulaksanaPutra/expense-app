import type { PaginationResponse } from "@/dto/common";
import { fetchJsonOrEmptyList, HttpRequestError } from "@/utils/http";
import type {
  ListReportTemplatesRequest,
  ReportTemplateResource,
} from "@/dto/report-templates";

export async function parseJsonResponse(res: Response): Promise<unknown> {
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return null;
  }
  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch (err) {
    console.error("[reports-gallery-api] Failed to parse JSON response:", err);
  }
  return parsed;
}

export function extractErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    if (
      typeof payload.error === "string" &&
      payload.error.trim().length > 0
    ) {
      return payload.error;
    }
    if (
      payload.error &&
      typeof payload.error === "object" &&
      "message" in payload.error &&
      typeof payload.error.message === "string" &&
      payload.error.message.trim().length > 0
    ) {
      return payload.error.message;
    }
  }
  return fallback;
}

export async function listReportTemplatesApi(
  params: {
    page: number;
    pageSize: number;
    sort: NonNullable<ListReportTemplatesRequest["sort"]>;
    search: string;
    pinnedOnly: boolean;
  },
  signal?: AbortSignal,
): Promise<{
  ok: boolean;
  status: number;
  data: {
    templates: ReportTemplateResource[];
    pagination: PaginationResponse;
    totalCount: number;
  } | null;
  errorMessage: string | null;
}> {
  const query = new URLSearchParams();
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  query.set("sort", params.sort);
  if (params.search.length > 0) query.set("search", params.search);
  if (params.pinnedOnly) query.set("pinned", "true");

  let record: {
    data?: unknown;
    meta?: { pagination?: PaginationResponse; totalCount?: number };
  } | null = null;
  try {
    record = await fetchJsonOrEmptyList<{
      data: ReportTemplateResource[];
      meta?: { pagination?: PaginationResponse; totalCount?: number };
    }>(`/api/report-templates?${query.toString()}`, {
      method: "GET",
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    const status = err instanceof HttpRequestError ? err.status : 500;
    const message =
      err instanceof Error && err.message.trim().length > 0
        ? err.message
        : "Please try again in a moment.";
    return {
      ok: false,
      status,
      data: null,
      errorMessage: message,
    };
  }

  const templates = Array.isArray(record?.data)
    ? (record.data as ReportTemplateResource[])
    : [];
  const totalItems =
    typeof record?.meta?.pagination?.totalItems === "number"
      ? record.meta.pagination.totalItems
      : typeof record?.meta?.totalCount === "number"
        ? record.meta.totalCount
        : templates.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / params.pageSize));
  const pagination: PaginationResponse = record?.meta?.pagination ?? {
    page: params.page,
    pageSize: params.pageSize,
    totalItems,
    totalPages,
    hasNextPage: params.page < totalPages,
    hasPreviousPage: params.page > 1,
  };
  const totalCount =
    typeof record?.meta?.totalCount === "number"
      ? record.meta.totalCount
      : pagination.totalItems;

  return {
    ok: true,
    status: 200,
    data: { templates, pagination, totalCount },
    errorMessage: null,
  };
}

export async function runReportTemplateApi(
  templateId: string,
  body: { groupId?: string; cycleSlug?: string },
): Promise<{
  ok: boolean;
  status: number;
  data: { rowCount: number | null; executedAt: string } | null;
  errorMessage: string | null;
}> {
  const res = await fetch(`/api/report-templates/${encodeURIComponent(templateId)}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await parseJsonResponse(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      data: null,
      errorMessage: extractErrorMessage(payload, "Could not run report."),
    };
  }

  const payloadRecord =
    payload && typeof payload === "object"
      ? (payload as {
          data?: unknown;
          meta?: { totalCount?: unknown };
        })
      : null;
  const dataRecord =
    payloadRecord?.data && typeof payloadRecord.data === "object"
      ? (payloadRecord.data as {
          rowCount?: unknown;
          rows?: unknown;
          executedAt?: unknown;
        })
      : null;

  const rowCount =
    typeof payloadRecord?.meta?.totalCount === "number"
      ? payloadRecord.meta.totalCount
      : typeof dataRecord?.rowCount === "number"
        ? dataRecord.rowCount
        : Array.isArray(dataRecord?.rows)
          ? dataRecord.rows.length
          : 0;
  const executedAt =
    typeof dataRecord?.executedAt === "string"
      ? dataRecord.executedAt
      : new Date().toISOString();

  return {
    ok: true,
    status: res.status,
    data: { rowCount, executedAt },
    errorMessage: null,
  };
}

export async function patchReportTemplateApi(
  templateId: string,
  patch: { name?: string; isPinned?: boolean },
): Promise<{
  ok: boolean;
  status: number;
  data: ReportTemplateResource | null;
  errorMessage: string | null;
}> {
  const res = await fetch(`/api/report-templates/${encodeURIComponent(templateId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const payload = await parseJsonResponse(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      data: null,
      errorMessage: extractErrorMessage(payload, "Could not update template."),
    };
  }
  const data =
    payload && typeof payload === "object" && "data" in payload
      ? ((payload.data ?? null) as ReportTemplateResource | null)
      : null;
  return { ok: true, status: res.status, data, errorMessage: null };
}

export async function duplicateReportTemplateApi(
  templateId: string,
): Promise<{
  ok: boolean;
  status: number;
  data: ReportTemplateResource | null;
  errorMessage: string | null;
}> {
  const res = await fetch(`/api/report-templates/${encodeURIComponent(templateId)}/duplicate`, {
    method: "POST",
  });
  const payload = await parseJsonResponse(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      data: null,
      errorMessage: extractErrorMessage(
        payload,
        res.status === 409
          ? "You have reached the maximum of 50 saved templates. Delete an existing template before duplicating or creating a new one."
          : "Could not duplicate template.",
      ),
    };
  }
  const data =
    payload && typeof payload === "object" && "data" in payload
      ? ((payload.data ?? null) as ReportTemplateResource | null)
      : null;
  return { ok: true, status: res.status, data, errorMessage: null };
}

export async function deleteReportTemplateApi(
  templateId: string,
): Promise<{
  ok: boolean;
  status: number;
  data: { deletedTemplateId: string } | null;
  errorMessage: string | null;
}> {
  const res = await fetch(`/api/report-templates/${encodeURIComponent(templateId)}`, {
    method: "DELETE",
  });
  const payload = await parseJsonResponse(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      data: null,
      errorMessage: extractErrorMessage(payload, "Could not delete template."),
    };
  }
  const data =
    payload && typeof payload === "object" && "data" in payload
      ? ((payload.data ?? null) as { deletedTemplateId: string } | null)
      : null;
  return { ok: true, status: res.status, data, errorMessage: null };
}
