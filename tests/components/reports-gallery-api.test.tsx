import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteReportTemplateApi,
  duplicateReportTemplateApi,
  extractErrorMessage,
  listReportTemplatesApi,
  parseJsonResponse,
  patchReportTemplateApi,
  runReportTemplateApi,
} from "@/app/(app)/reports/utils/reports-gallery-api";
import type { ReportTemplateResource } from "@/dto/report-templates";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeTemplate(
  overrides: Partial<ReportTemplateResource> = {},
): ReportTemplateResource {
  return {
    id: "tpl-1",
    userId: "usr-1",
    name: "Monthly Groceries",
    description: "Grocery spend by payer",
    dataset: "EXPENSE_REPORTS",
    schemaVersion: 1,
    spec: {
      schemaVersion: 1,
      dataset: "EXPENSE_REPORTS",
      timeWindow: "SINGLE_CYCLE",
      groupBy: ["category"],
      metrics: ["SUM_AMOUNT", "COUNT"],
      columns: [],
      filterDate: null,
      filterDateFrom: null,
      filterDateTo: null,
      filterCategories: ["Groceries"],
      filterPaidByIds: [],
      filterSplitMethods: [],
      filterIsLocked: null,
      filterSearch: null,
      filterControlTypes: {},
      filterSearchFields: [],
      sortField: "SUM_AMOUNT",
      sortDirection: "DESC",
    },
    isPinned: false,
    lastRunAt: "2026-12-14T12:00:00.000Z",
    lastRunRowCount: 4,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-14T12:00:00.000Z",
    ...overrides,
  };
}

const fetchMock = vi.fn<
  (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
>(async () => {
  throw new Error("Unexpected fetch call");
});

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reports-gallery-api edge cases", () => {
  describe("parseJsonResponse", () => {
    it("returns null for non-JSON content types and malformed JSON bodies", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const textRes = new Response("plain text error", {
        status: 502,
        headers: { "Content-Type": "text/plain" },
      });
      await expect(parseJsonResponse(textRes)).resolves.toBeNull();
      expect(errorSpy).not.toHaveBeenCalled();

      const badJsonRes = new Response("{not-valid-json", {
        status: 500,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
      await expect(parseJsonResponse(badJsonRes)).resolves.toBeNull();
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("extractErrorMessage", () => {
    it("extracts direct string errors and nested error.message values", () => {
      expect(
        extractErrorMessage({ error: "Template limit exceeded" }, "Fallback"),
      ).toBe("Template limit exceeded");
      expect(
        extractErrorMessage(
          { error: { message: "Nested validation failure" } },
          "Fallback",
        ),
      ).toBe("Nested validation failure");
    });

    it("falls back when error payload is blank, missing, or non-object", () => {
      expect(extractErrorMessage({ error: "   " }, "Fallback")).toBe(
        "Fallback",
      );
      expect(
        extractErrorMessage({ error: { message: "  \t " } }, "Fallback"),
      ).toBe("Fallback");
      expect(extractErrorMessage({ error: { message: 404 } }, "Fallback")).toBe(
        "Fallback",
      );
      expect(extractErrorMessage({}, "Fallback")).toBe("Fallback");
      expect(extractErrorMessage(null, "Fallback")).toBe("Fallback");
      expect(extractErrorMessage(undefined, "Fallback")).toBe("Fallback");
      expect(extractErrorMessage("raw error string", "Fallback")).toBe(
        "Fallback",
      );
    });
  });

  describe("listReportTemplatesApi", () => {
    it("builds query parameters cleanly, passes AbortSignal, and derives pagination fallbacks", async () => {
      const template = makeTemplate();
      const controller = new AbortController();
      fetchMock.mockResolvedValueOnce(
        jsonResponse({
          data: [template],
          meta: { totalCount: 25 },
        }),
      );

      const res = await listReportTemplatesApi(
        {
          page: 2,
          pageSize: 10,
          sort: "name",
          search: "groceries",
          pinnedOnly: true,
        },
        controller.signal,
      );

      expect(fetchMock).toHaveBeenCalledWith(
        "/api/report-templates?page=2&pageSize=10&sort=name&search=groceries&pinned=true",
        { method: "GET", signal: controller.signal },
      );
      expect(res).toEqual({
        ok: true,
        status: 200,
        data: {
          templates: [template],
          pagination: {
            page: 2,
            pageSize: 10,
            totalItems: 25,
            totalPages: 3,
            hasNextPage: true,
            hasPreviousPage: true,
          },
          totalCount: 25,
        },
        errorMessage: null,
      });
    });

    it("normalizes canonical 404 RECORD_NOT_FOUND responses into an empty list", async () => {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          { error: "Record not found.", code: "RECORD_NOT_FOUND" },
          404,
        ),
      );

      const res = await listReportTemplatesApi({
        page: 1,
        pageSize: 12,
        sort: "recent",
        search: "",
        pinnedOnly: false,
      });

      expect(fetchMock).toHaveBeenCalledWith(
        "/api/report-templates?page=1&pageSize=12&sort=recent",
        { method: "GET", signal: undefined },
      );
      expect(res).toEqual({
        ok: true,
        status: 200,
        data: {
          templates: [],
          pagination: {
            page: 1,
            pageSize: 12,
            totalItems: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
          totalCount: 0,
        },
        errorMessage: null,
      });
    });

    it("surfaces route-level 404 NOT_FOUND and 500 server failures without swallowing them", async () => {
      fetchMock
        .mockResolvedValueOnce(
          jsonResponse({ error: "Not found", code: "NOT_FOUND" }, 404),
        )
        .mockResolvedValueOnce(
          jsonResponse(
            { error: "An unexpected error occurred.", code: "INTERNAL_ERROR" },
            500,
          ),
        )
        .mockRejectedValueOnce(new Error("   "));

      const routeNotFound = await listReportTemplatesApi({
        page: 1,
        pageSize: 12,
        sort: "recent",
        search: "",
        pinnedOnly: false,
      });
      expect(routeNotFound).toEqual({
        ok: false,
        status: 404,
        data: null,
        errorMessage: "Not found",
      });

      const serverError = await listReportTemplatesApi({
        page: 1,
        pageSize: 12,
        sort: "rows",
        search: "",
        pinnedOnly: false,
      });
      expect(serverError).toEqual({
        ok: false,
        status: 500,
        data: null,
        errorMessage: "An unexpected error occurred.",
      });

      const blankError = await listReportTemplatesApi({
        page: 1,
        pageSize: 12,
        sort: "recent",
        search: "",
        pinnedOnly: false,
      });
      expect(blankError).toEqual({
        ok: false,
        status: 500,
        data: null,
        errorMessage: "Please try again in a moment.",
      });
    });

    it("rethrows AbortError unchanged so callers can ignore cancelled requests", async () => {
      const abortErr = new DOMException(
        "The operation was aborted.",
        "AbortError",
      );
      fetchMock.mockRejectedValueOnce(abortErr);

      await expect(
        listReportTemplatesApi({
          page: 1,
          pageSize: 12,
          sort: "recent",
          search: "",
          pinnedOnly: false,
        }),
      ).rejects.toBe(abortErr);
    });
  });

  describe("duplicateReportTemplateApi", () => {
    it("uses the 50-template cap fallback on 409 without an explicit server message", async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse({}, 409))
        .mockResolvedValueOnce(
          jsonResponse(
            { error: "Custom cap error", code: "DOMAIN_CONFLICT" },
            409,
          ),
        )
        .mockResolvedValueOnce(
          new Response("Service Unavailable", {
            status: 503,
            headers: { "Content-Type": "text/plain" },
          }),
        );

      const capFallback = await duplicateReportTemplateApi("tpl/with space");
      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        "/api/report-templates/tpl%2Fwith%20space/duplicate",
        { method: "POST" },
      );
      expect(capFallback).toEqual({
        ok: false,
        status: 409,
        data: null,
        errorMessage:
          "You have reached the maximum of 50 saved templates. Delete an existing template before duplicating or creating a new one.",
      });

      const explicit409 = await duplicateReportTemplateApi("tpl-2");
      expect(explicit409).toEqual({
        ok: false,
        status: 409,
        data: null,
        errorMessage: "Custom cap error",
      });

      const non409Fallback = await duplicateReportTemplateApi("tpl-3");
      expect(non409Fallback).toEqual({
        ok: false,
        status: 503,
        data: null,
        errorMessage: "Could not duplicate template.",
      });
    });

    it("returns duplicated template data on success", async () => {
      const duplicated = makeTemplate({
        id: "tpl-copy",
        name: "Monthly Groceries (Copy)",
      });
      fetchMock.mockResolvedValueOnce(jsonResponse({ data: duplicated }, 201));

      const res = await duplicateReportTemplateApi("tpl-1");
      expect(res).toEqual({
        ok: true,
        status: 201,
        data: duplicated,
        errorMessage: null,
      });
    });
  });

  describe("runReportTemplateApi", () => {
    it("applies rowCount fallback precedence: meta.totalCount > data.rowCount > data.rows.length > 0", async () => {
      const template = makeTemplate();
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ data: template }))
        .mockResolvedValueOnce(
          jsonResponse({
            data: {
              rowCount: 12,
              rows: [{ id: 1 }, { id: 2 }],
            },
            meta: { totalCount: 42 },
          }),
        )
        .mockResolvedValueOnce(jsonResponse({ data: template }))
        .mockResolvedValueOnce(jsonResponse({ data: template }))
        .mockResolvedValueOnce(
          jsonResponse({
            data: {
              rowCount: 12,
              rows: [{ id: 1 }, { id: 2 }],
            },
          }),
        )
        .mockResolvedValueOnce(jsonResponse({ data: template }))
        .mockResolvedValueOnce(jsonResponse({ data: template }))
        .mockResolvedValueOnce(
          jsonResponse({
            data: {
              rows: [{ id: 1 }, { id: 2 }, { id: 3 }],
            },
          }),
        )
        .mockResolvedValueOnce(jsonResponse({ data: template }))
        .mockResolvedValueOnce(jsonResponse({ data: template }))
        .mockResolvedValueOnce(jsonResponse({ data: {} }))
        .mockResolvedValueOnce(jsonResponse({ data: template }));

      const fromMeta = await runReportTemplateApi("tpl-1", {
        groupId: "grp-1",
        cycleSlug: "2026-12",
      });
      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        "/api/report-templates/tpl-1",
        { method: "GET" },
      );
      expect(fetchMock).toHaveBeenNthCalledWith(
        2,
        "/api/reports/execute",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
        }),
      );
      expect(fetchMock).toHaveBeenNthCalledWith(
        3,
        "/api/report-templates/tpl-1",
        expect.objectContaining({ method: "PATCH" }),
      );
      expect(fromMeta.ok).toBe(true);
      expect(fromMeta.status).toBe(200);
      expect(fromMeta.data?.rowCount).toBe(42);
      expect(Number.isNaN(Date.parse(fromMeta.data?.executedAt ?? ""))).toBe(
        false,
      );

      const fromRowCount = await runReportTemplateApi("tpl-1", {});
      expect(fromRowCount.ok).toBe(true);
      expect(fromRowCount.status).toBe(200);
      expect(fromRowCount.data?.rowCount).toBe(12);

      const fromRowsArray = await runReportTemplateApi("tpl-1", {});
      expect(fromRowsArray.ok).toBe(true);
      expect(fromRowsArray.data?.rowCount).toBe(3);
      expect(
        Number.isNaN(Date.parse(fromRowsArray.data?.executedAt ?? "")),
      ).toBe(false);

      const fromZeroFallback = await runReportTemplateApi("tpl-1", {});
      expect(fromZeroFallback.ok).toBe(true);
      expect(fromZeroFallback.data?.rowCount).toBe(0);
    });

    it("returns structured error responses for failed report runs", async () => {
      const template = makeTemplate();
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ data: template }))
        .mockResolvedValueOnce(
          jsonResponse(
            {
              error: "This report query timed out.",
              code: "QUERY_TIMEOUT",
            },
            504,
          ),
        )
        .mockResolvedValueOnce(jsonResponse({ data: template }))
        .mockResolvedValueOnce(
          new Response("Internal error", {
            status: 500,
            headers: { "Content-Type": "text/plain" },
          }),
        );

      await expect(runReportTemplateApi("tpl-1", {})).resolves.toEqual({
        ok: false,
        status: 504,
        data: null,
        errorMessage: "This report query timed out.",
      });

      await expect(runReportTemplateApi("tpl-1", {})).resolves.toEqual({
        ok: false,
        status: 500,
        data: null,
        errorMessage: "Could not run report.",
      });
    });
  });

  describe("patchReportTemplateApi and deleteReportTemplateApi", () => {
    it("handles fallback messages on non-JSON failure and returns payloads on success", async () => {
      const updated = makeTemplate({ isPinned: true });
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ data: updated }, 200))
        .mockResolvedValueOnce(
          new Response("Bad Gateway", {
            status: 502,
            headers: { "Content-Type": "text/plain" },
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse({ data: { deletedTemplateId: "tpl-1" } }, 200),
        )
        .mockResolvedValueOnce(
          new Response("Forbidden", {
            status: 403,
            headers: { "Content-Type": "text/plain" },
          }),
        );

      await expect(
        patchReportTemplateApi("tpl-1", { isPinned: true }),
      ).resolves.toEqual({
        ok: true,
        status: 200,
        data: updated,
        errorMessage: null,
      });

      await expect(
        patchReportTemplateApi("tpl-1", { name: "Renamed" }),
      ).resolves.toEqual({
        ok: false,
        status: 502,
        data: null,
        errorMessage: "Could not update template.",
      });

      await expect(deleteReportTemplateApi("tpl-1")).resolves.toEqual({
        ok: true,
        status: 200,
        data: { deletedTemplateId: "tpl-1" },
        errorMessage: null,
      });

      await expect(deleteReportTemplateApi("tpl-1")).resolves.toEqual({
        ok: false,
        status: 403,
        data: null,
        errorMessage: "Could not delete template.",
      });
    });
  });
});
