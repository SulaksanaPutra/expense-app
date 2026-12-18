import { describe, expect, it } from "vitest";
import type { ApiResponse } from "@/dto/common";
import {
  AiServiceUnavailableError,
  DOMAIN_ERROR_CODES,
  DomainConflictError,
  DomainError,
  QueryTimeoutError,
} from "@/lib/errors";
import { mapDomainErrorToHttp } from "@/lib/errors/http";
import { translatePostgresError } from "@/lib/supabase/wrapper";
import {
  REPORT_COLUMN_TYPE,
  REPORT_DATASET,
  REPORT_FILTER_CONTROL,
  REPORT_GROUP_BY,
  REPORT_KPI_KEY,
  REPORT_LOCK_AGGREGATE_STATE,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TIME_WINDOW,
  type ReportTemplate,
} from "@/types/report-templates";

describe("report templates domain contracts and error mapping", () => {
  describe("AiServiceUnavailableError HTTP mapping", () => {
    it("creates a transport-agnostic DomainError with canonical AI_SERVICE_UNAVAILABLE code", () => {
      const err = new AiServiceUnavailableError({ reason: "MISSING_API_KEY" });
      expect(err).toBeInstanceOf(DomainError);
      expect(err).toBeInstanceOf(AiServiceUnavailableError);
      expect(err.code).toBe(DOMAIN_ERROR_CODES.AI_SERVICE_UNAVAILABLE);
      expect(err.details).toEqual({ reason: "MISSING_API_KEY" });
    });

    it("maps AiServiceUnavailableError centrally to HTTP 503 without leaking internal details", () => {
      const mapped = mapDomainErrorToHttp(
        new AiServiceUnavailableError({ provider: "gemini", cause: "timeout" }),
      );
      expect(mapped.status).toBe(503);
      expect(mapped.code).toBe(DOMAIN_ERROR_CODES.AI_SERVICE_UNAVAILABLE);
      expect(mapped.message).toBe("AI service is currently unavailable.");
      expect(mapped.details).toBeUndefined();
    });
  });

  describe("Postgres P0001 quota error mapping", () => {
    it("translates Postgres P0001 into DomainConflictError and maps to HTTP 409", () => {
      const domainError = translatePostgresError({
        code: "P0001",
        message:
          "Report template quota exceeded (maximum 50 templates per user)",
      });

      expect(domainError).toBeInstanceOf(DomainConflictError);
      expect(domainError.code).toBe(DOMAIN_ERROR_CODES.DOMAIN_CONFLICT);

      const mapped = mapDomainErrorToHttp(domainError);
      expect(mapped.status).toBe(409);
      expect(mapped.code).toBe(DOMAIN_ERROR_CODES.DOMAIN_CONFLICT);
      expect(mapped.details).toEqual({
        code: "P0001",
        supabaseMessage:
          "Report template quota exceeded (maximum 50 templates per user)",
      });
    });
  });

  describe("Postgres 57014 statement timeout mapping", () => {
    it("translates Postgres 57014 into QueryTimeoutError and maps to HTTP 504 with actionable message", () => {
      const domainError = translatePostgresError({
        code: "57014",
        message: "canceling statement due to statement timeout",
      });

      expect(domainError).toBeInstanceOf(QueryTimeoutError);
      expect(domainError.code).toBe(DOMAIN_ERROR_CODES.QUERY_TIMEOUT);

      const mapped = mapDomainErrorToHttp(domainError);
      expect(mapped.status).toBe(504);
      expect(mapped.code).toBe(DOMAIN_ERROR_CODES.QUERY_TIMEOUT);
      expect(mapped.message).toBe(
        "This report query timed out. Try narrowing your date range or filters.",
      );
      expect(mapped.details).toBeUndefined();
    });
  });

  describe("canonical as const report domain enums", () => {
    it("exposes exact canonical values for datasets, time windows, column types, and filter controls", () => {
      expect(Object.values(REPORT_DATASET)).toEqual(["EXPENSE_REPORTS"]);
      expect(Object.values(REPORT_TIME_WINDOW)).toEqual([
        "SINGLE_CYCLE",
        "TRAILING_3_CYCLES",
        "TRAILING_6_CYCLES",
        "YEAR_TO_DATE",
      ]);
      expect(Object.values(REPORT_COLUMN_TYPE)).toEqual([
        "STRING",
        "MONEY",
        "NUMBER",
        "DATE",
        "BOOLEAN",
        "BADGE",
      ]);
      expect(Object.values(REPORT_FILTER_CONTROL)).toEqual([
        "CATEGORY_MULTI_SELECT",
        "MEMBER_SELECT",
        "SPLIT_METHOD_SELECT",
        "BOOLEAN",
        "SEARCH",
      ]);
      expect(Object.values(REPORT_LOCK_AGGREGATE_STATE)).toEqual([
        "ALL_LOCKED",
        "PARTIAL",
        "OPEN",
      ]);
    });

    it("exposes exact canonical values for metrics, groupBy, KPIs, sorting, and template limits", () => {
      expect(Object.values(REPORT_METRIC)).toEqual([
        "SUM_AMOUNT",
        "COUNT",
        "AVG_AMOUNT",
        "MAX_EXPENSE_DATE",
      ]);
      expect(Object.values(REPORT_GROUP_BY)).toEqual([
        "group_id",
        "paid_by",
        "category",
        "cycle_slug",
        "split_method",
        "is_locked",
      ]);
      expect(Object.values(REPORT_KPI_KEY)).toEqual([
        "TOTAL_SPEND",
        "TOP_SPENDER",
        "LOCK_COVERAGE",
      ]);
      expect(Object.values(REPORT_SORT_DIRECTION)).toEqual(["ASC", "DESC"]);
      expect(Object.values(REPORT_SORT_FIELD)).toContain("expense_date");
      expect(Object.values(REPORT_SORT_FIELD)).toContain("amount_cents");
      expect(Object.values(REPORT_SORT_FIELD)).toContain("SUM_AMOUNT");
      expect(Object.values(REPORT_SORT_FIELD)).toContain("COUNT");
      expect(REPORT_TEMPLATE_LIMITS.MAX_TEMPLATES_PER_USER).toBe(50);
    });

    it("supports typed ReportTemplate spec_json v1 and ApiResponse isMock scalar metadata", () => {
      const spec: ReportTemplate["spec_json"] = {
        schemaVersion: 1,
        dataset: REPORT_DATASET.EXPENSE_REPORTS,
        timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
        filters: {
          categories: ["Groceries"],
          isLocked: false,
        },
        sort: {
          field: REPORT_SORT_FIELD.SUM_AMOUNT,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
        kpis: [REPORT_KPI_KEY.TOTAL_SPEND, REPORT_KPI_KEY.LOCK_COVERAGE],
      };

      const response: ApiResponse<{ spec: ReportTemplate["spec_json"] }> = {
        data: { spec },
        meta: {
          isMock: true,
          lastSyncedAt: null,
        },
      };

      expect(response.data.spec.schemaVersion).toBe(1);
      expect(response.meta?.isMock).toBe(true);
    });
  });
});
