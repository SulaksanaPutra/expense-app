// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  downloadDynamicReportCsv,
  downloadExpensesReport,
  getDynamicReportCellValue,
  mapReportToExportRow,
  serializeDynamicReportCsv,
  serializeExpensesReportCsv,
  type ReportExportRowInput,
} from "@/utils/export";
import type { ExpenseReportResource } from "@/dto/expense-reports";
import type { ReportExecutionDataResource } from "@/dto/reports";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("export utilities (mutation)", () => {
  it("maps ExpenseReportResource to ReportExportRowInput with and without groupNameById", () => {
    const report: ExpenseReportResource = {
      expenseId: "exp-1",
      groupId: "grp-1",
      cycleSlug: "2026-04",
      paidBy: "u-1",
      syncedAt: "2026-04-05T12:00:00Z",
      expenseDate: "2026-04-05T12:00:00Z",
      description: "Dinner",
      category: "Dining & Social",
      payer: {
        id: "u-1",
        fullName: "Alice",
        email: "alice@example.com",
        avatarUrl: null,
      },
      amountCents: 2500,
      currency: "USD",
      splitMethod: "EQUAL",
      isLocked: true,
    };

    const withMap = mapReportToExportRow(report, new Map([["grp-1", "Trip"]]));
    expect(withMap).toEqual({
      id: "exp-1",
      groupName: "Trip",
      expenseDate: "2026-04-05T12:00:00Z",
      description: "Dinner",
      category: "Dining & Social",
      payer: report.payer,
      amountCents: 2500,
      currency: "USD",
      splitMethod: "EQUAL",
      isLocked: true,
    });

    const withoutMap = mapReportToExportRow(report);
    expect(withoutMap.groupName).toBe("Group");
  });

  it("serializes expenses CSV with null/undefined cells, formula neutralization, null-byte stripping, and quoting", () => {
    const rows: ReportExportRowInput[] = [
      {
        id: "e1",
        groupName: "Home",
        expenseDate: "2026-05-01T08:00:00Z",
        description: '=SUM(A1:A2), "quoted"\0',
        category: "+Danger",
        payer: { fullName: "Alice" },
        amountCents: 1234,
        currency: "USD",
        splitMethod: "EQUAL",
        isLocked: true,
      },
      {
        id: "e2",
        groupName: "Home",
        expenseDate: "2026-05-02",
        description: "\tLeadingTab",
        category: "-Minus",
        payerFullName: "@AtUser",
        amountCents: 500,
        currency: "USD",
        splitMethod: "EXACT",
        isLocked: false,
      },
      {
        id: "e3",
        groupName: "Home",
        expenseDate: "2026-05-03",
        description: null as unknown as string,
        category: undefined as unknown as string,
        amountCents: 0,
        currency: "USD",
        splitMethod: "SHARES",
        isLocked: false,
      },
    ];

    const csv = serializeExpensesReportCsv(rows);
    const lines = csv.split("\n");
    expect(lines[0]).toBe(
      "ID,Group,Date,Description,Category,Paid By,Amount,Currency,Split Method,Locked",
    );
    expect(lines[1]).toBe(
      'e1,Home,2026-05-01,"\'=SUM(A1:A2), ""quoted""",\'+Danger,Alice,12.34,USD,EQUAL,Yes',
    );
    expect(lines[2]).toBe(
      "e2,Home,2026-05-02,'\tLeadingTab,'-Minus,'@AtUser,5.00,USD,EXACT,No",
    );
    expect(lines[3]).toBe("e3,Home,2026-05-03,,,,0.00,USD,SHARES,No");
    expect(lines[4]).toBe("");
  });

  it("downloads expenses report in CSV and JSON formats, validates blob contents and cleanup, and guards non-DOM env", async () => {
    vi.useFakeTimers();
    const capturedBlobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      capturedBlobs.push(blob);
      return "blob:mock-url";
    });
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURL,
      configurable: true,
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const createdAnchors: HTMLAnchorElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreate(tag);
      if (tag === "a") createdAnchors.push(el as HTMLAnchorElement);
      return el;
    }) as typeof document.createElement);

    downloadExpensesReport({
      scopeLabel: "  ..My   Group..v1.2!!--  ",
      cycleSlug: "...---",
      expenses: [],
    });

    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(createdAnchors[0]?.getAttribute("download")).toBe(
      "ledgersplit-my-group-v1.2-report.csv",
    );
    expect(createdAnchors[0]?.getAttribute("href")).toBe("blob:mock-url");
    expect(createdAnchors[0]?.style.display).toBe("none");
    expect(createdAnchors[0]?.isConnected).toBe(false);
    expect(capturedBlobs[0]?.type).toBe("text/csv;charset=utf-8");
    expect(await capturedBlobs[0]?.text()).toContain("ID,Group,Date");

    downloadExpensesReport({
      scopeLabel: "Trip..2026",
      cycleSlug: "2026-05",
      expenses: [],
      format: "json",
      filename: "custom.json",
    });

    expect(clickSpy).toHaveBeenCalledTimes(2);
    expect(createdAnchors[1]?.getAttribute("download")).toBe("custom.json");
    expect(capturedBlobs[1]?.type).toBe("application/json;charset=utf-8");
    const parsedJson = JSON.parse((await capturedBlobs[1]?.text()) ?? "{}");
    expect(parsedJson).toEqual({
      scopeLabel: "Trip..2026",
      cycleSlug: "2026-05",
      expenses: [],
    });

    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);

    vi.stubGlobal("document", undefined);
    expect(() =>
      downloadExpensesReport({
        scopeLabel: "SSR",
        cycleSlug: "2026-05",
        expenses: [],
      }),
    ).not.toThrow();
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });

  it("extracts every dynamic report cell key alias cleanly", () => {
    const row: ReportExecutionDataResource["rows"][number] = {
      rowKey: "rk-1",
      expenseId: "exp-1",
      groupId: "grp-1",
      paidById: "u-1",
      category: "Groceries",
      cycleSlug: "2026-04",
      expenseDate: "2026-04-10",
      description: "Milk",
      splitMethod: "EQUAL",
      isLocked: true,
      lockState: "ALL_LOCKED",
      currency: "EUR",
      amountCents: 1000,
      sumAmountCents: 2000,
      count: 3,
      avgAmountCents: 667,
      maxExpenseDate: "2026-04-20",
    };

    expect(getDynamicReportCellValue(row, "rowKey")).toBe("rk-1");
    expect(getDynamicReportCellValue(row, "expenseId")).toBe("exp-1");
    expect(getDynamicReportCellValue(row, "expense_id")).toBe("exp-1");
    expect(getDynamicReportCellValue(row, "groupId")).toBe("grp-1");
    expect(getDynamicReportCellValue(row, "group_id")).toBe("grp-1");
    expect(getDynamicReportCellValue(row, "paidById")).toBe("u-1");
    expect(getDynamicReportCellValue(row, "paid_by")).toBe("u-1");
    expect(getDynamicReportCellValue(row, "category")).toBe("Groceries");
    expect(getDynamicReportCellValue(row, "cycleSlug")).toBe("2026-04");
    expect(getDynamicReportCellValue(row, "cycle_slug")).toBe("2026-04");
    expect(getDynamicReportCellValue(row, "expenseDate")).toBe("2026-04-10");
    expect(getDynamicReportCellValue(row, "expense_date")).toBe("2026-04-10");
    expect(getDynamicReportCellValue(row, "description")).toBe("Milk");
    expect(getDynamicReportCellValue(row, "splitMethod")).toBe("EQUAL");
    expect(getDynamicReportCellValue(row, "split_method")).toBe("EQUAL");
    expect(getDynamicReportCellValue(row, "isLocked")).toBe(true);
    expect(getDynamicReportCellValue(row, "is_locked")).toBe(true);
    expect(getDynamicReportCellValue(row, "lockState")).toBe("ALL_LOCKED");
    expect(getDynamicReportCellValue(row, "lock_state")).toBe("ALL_LOCKED");
    expect(getDynamicReportCellValue(row, "currency")).toBe("EUR");
    expect(getDynamicReportCellValue(row, "amountCents")).toBe(1000);
    expect(getDynamicReportCellValue(row, "amount_cents")).toBe(1000);
    expect(getDynamicReportCellValue(row, "sumAmountCents")).toBe(2000);
    expect(getDynamicReportCellValue(row, "SUM_AMOUNT")).toBe(2000);
    expect(getDynamicReportCellValue(row, "sum_amount")).toBe(2000);
    expect(getDynamicReportCellValue(row, "count")).toBe(3);
    expect(getDynamicReportCellValue(row, "COUNT")).toBe(3);
    expect(getDynamicReportCellValue(row, "avgAmountCents")).toBe(667);
    expect(getDynamicReportCellValue(row, "AVG_AMOUNT")).toBe(667);
    expect(getDynamicReportCellValue(row, "avg_amount")).toBe(667);
    expect(getDynamicReportCellValue(row, "maxExpenseDate")).toBe("2026-04-20");
    expect(getDynamicReportCellValue(row, "MAX_EXPENSE_DATE")).toBe(
      "2026-04-20",
    );
    expect(getDynamicReportCellValue(row, "max_expense_date")).toBe(
      "2026-04-20",
    );
    expect(getDynamicReportCellValue(row, "nonexistent")).toBeUndefined();
  });

  it("serializes dynamic report CSV across all column types, fallback entity lookup, and date/badge edge cases", () => {
    const columns: ReportExecutionDataResource["columns"] = [
      {
        key: "amountCents",
        label: "Amount",
        type: "MONEY",
        currencyKey: "currency",
        sortable: false,
      },
      { key: "sumAmountCents", label: "Sum", type: "MONEY", sortable: false },
      { key: "count", label: "Count", type: "NUMBER", sortable: false },
      { key: "expenseDate", label: "Date", type: "DATE", sortable: false },
      { key: "isLocked", label: "Locked", type: "BOOLEAN", sortable: false },
      { key: "lockState", label: "State", type: "BADGE", sortable: false },
      {
        key: "groupId",
        label: "Group",
        type: "STRING",
        entityType: "GROUP",
        sortable: false,
      },
      {
        key: "paidById",
        label: "Payer",
        type: "STRING",
        entityType: "USER",
        sortable: false,
      },
      { key: "description", label: "Desc", type: "STRING", sortable: false },
    ];

    const entities: ReportExecutionDataResource["entities"] = [
      {
        entityType: "GROUP",
        id: "shared-id",
        label: "Group Label",
        secondaryLabel: null,
        avatarUrl: null,
      },
      {
        entityType: "USER",
        id: "shared-id",
        label: "User Label",
        secondaryLabel: null,
        avatarUrl: null,
      },
      {
        entityType: "GROUP",
        id: "fallback-id",
        label: "First Fallback",
        secondaryLabel: null,
        avatarUrl: null,
      },
      {
        entityType: "GROUP",
        id: "fallback-id",
        label: "Second Fallback",
        secondaryLabel: null,
        avatarUrl: null,
      },
    ];

    const rows: ReportExecutionDataResource["rows"] = [
      {
        rowKey: "r1",
        amountCents: 1500,
        sumAmountCents: 3000,
        currency: " eur ",
        count: 4,
        expenseDate: "2026-04-10T10:00:00Z",
        isLocked: true,
        lockState: "ALL_LOCKED",
        groupId: "shared-id",
        paidById: "shared-id",
        description: "Lunch",
      },
      {
        rowKey: "r2",
        amountCents: Number.NaN,
        sumAmountCents: 250,
        currency: "   ",
        count: Number.POSITIVE_INFINITY,
        expenseDate: "prefix 2026-04-10",
        isLocked: false,
        lockState: "PARTIAL",
        groupId: "missing-g",
        paidById: "fallback-id",
      },
      {
        rowKey: "r3",
        expenseDate: "2026-04-1",
        lockState: "OPEN",
        groupId: "",
        paidById: "",
      },
      {
        rowKey: "r4",
        lockState: "" as unknown as "OPEN",
        description: null as unknown as string,
      },
      {
        rowKey: "r5",
        lockState: null as unknown as "OPEN",
      },
      {
        rowKey: "r6",
        lockState: "CUSTOM" as unknown as "OPEN",
      },
    ];

    const csv = serializeDynamicReportCsv({ columns, rows, entities });
    const lines = csv.split("\n");
    expect(lines[0]).toBe(
      "Amount,Sum,Count,Date,Locked,State,Group,Payer,Desc",
    );
    expect(lines[1]).toBe(
      "15.00 EUR,30.00 EUR,4,2026-04-10,Yes,Locked,Group Label,User Label,Lunch",
    );
    expect(lines[2]).toBe(
      ",2.50 USD,,prefix 2026-04-10,No,Partial,Unknown Group,First Fallback,",
    );
    expect(lines[3]).toBe(",,,2026-04-1,,Open,Unknown Group,Unknown Member,");
    expect(lines[4]).toBe(",,,,,,Unknown Group,Unknown Member,");
    expect(lines[5]).toBe(",,,,,,Unknown Group,Unknown Member,");
    expect(lines[6]).toBe(",,,,,CUSTOM,Unknown Group,Unknown Member,");
  });

  it("downloads dynamic report CSV with and without cycleSlug and verifies blob mime type", async () => {
    const capturedBlobs: Blob[] = [];
    Object.defineProperty(URL, "createObjectURL", {
      value: vi.fn((blob: Blob) => {
        capturedBlobs.push(blob);
        return "blob:dyn";
      }),
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: vi.fn(),
      configurable: true,
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const createdAnchors: HTMLAnchorElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreate(tag);
      if (tag === "a") createdAnchors.push(el as HTMLAnchorElement);
      return el;
    }) as typeof document.createElement);

    const csvWithCycle = downloadDynamicReportCsv({
      templateName: "Monthly Spend",
      cycleSlug: "2026-04",
      columns: [
        { key: "category", label: "Category", type: "STRING", sortable: false },
      ],
      rows: [{ rowKey: "1", category: "Food" }],
      entities: [],
    });
    expect(csvWithCycle).toBe("Category\nFood\n");
    expect(createdAnchors[0]?.getAttribute("download")).toBe(
      "ledgersplit-monthly-spend-2026-04.csv",
    );
    expect(capturedBlobs[0]?.type).toBe("text/csv;charset=utf-8");

    downloadDynamicReportCsv({
      templateName: "All Time",
      columns: [
        { key: "category", label: "Category", type: "STRING", sortable: false },
      ],
      rows: [],
      entities: [],
    });
    expect(createdAnchors[1]?.getAttribute("download")).toBe(
      "ledgersplit-all-time.csv",
    );
  });
});
